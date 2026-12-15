"""Finding Samsung TVs (SSDP + their REST API) and talking to sdbd on them."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import socket
from collections.abc import Callable
from dataclasses import asdict, dataclass

import aiohttp

from . import APP_ID
from .certs import Certificates, check_usable
from .errors import InstallerError
from .vendor.samstream.exceptions import SdbConnectionError, SdbError
from .vendor.samstream.apps import parse_app_list
from .vendor.samstream.sdb import SdbClient
from .vendor.samstream.signing import sign_wgt

_LOGGER = logging.getLogger(__name__)

SSDP_ADDR = ("239.255.255.250", 1900)
SSDP_TARGETS = ("urn:samsung.com:device:RemoteControlReceiver:1", "urn:dial-multiscreen-org:service:dial:1")
REST_PORT = 8001
_TIMEOUT = aiohttp.ClientTimeout(total=4)


@dataclass
class TvInfo:
    """What the TV's REST API (port 8001) says, plus what the add-on found over sdb."""

    ip: str
    name: str = ""
    model: str = ""
    reachable: bool = False
    developer_mode: bool = False
    developer_ip: str = ""
    host_ip: str = ""  # this machine's address as the TV sees it
    link: str = ""  # "wired" or "wireless" (Samsung's `networkType`), "" when unknown
    duid: str = ""
    tizen: str = ""
    installed_version: str | None = None

    @property
    def developer_ip_ok(self) -> bool:
        return self.developer_mode and self.developer_ip == self.host_ip

    def as_json(self) -> dict[str, object]:
        return {**asdict(self), "developer_ip_ok": self.developer_ip_ok}


def host_ip_toward(ip: str) -> str:
    """The local address used to reach `ip`: what the TV must have as developer host IP."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        try:
            sock.connect((ip, 9))
            return sock.getsockname()[0]
        except OSError:
            return ""


def parse_ssdp_reply(data: bytes) -> bool:
    """Tell whether an SSDP answer comes from a Samsung TV."""
    text = data.decode(errors="replace").lower()
    return "samsung" in text or "remotecontrolreceiver" in text


class _SsdpProtocol(asyncio.DatagramProtocol):
    def __init__(self) -> None:
        self.found: set[str] = set()

    def datagram_received(self, data: bytes, addr: tuple[str, int]) -> None:
        if parse_ssdp_reply(data):
            self.found.add(addr[0])


async def ssdp_search(wait: float = 3.0) -> set[str]:
    """Return the IPs of Samsung TVs answering an SSDP M-SEARCH."""
    loop = asyncio.get_running_loop()
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
    sock.bind(("", 0))
    transport, protocol = await loop.create_datagram_endpoint(_SsdpProtocol, sock=sock)
    try:
        for _ in range(2):
            for target in SSDP_TARGETS:
                message = (
                    "M-SEARCH * HTTP/1.1\r\n"
                    f"HOST: {SSDP_ADDR[0]}:{SSDP_ADDR[1]}\r\n"
                    'MAN: "ssdp:discover"\r\n'
                    "MX: 2\r\n"
                    f"ST: {target}\r\n\r\n"
                )
                transport.sendto(message.encode(), SSDP_ADDR)
            await asyncio.sleep(wait / 2)
    finally:
        transport.close()
    return protocol.found


async def probe(session: aiohttp.ClientSession, ip: str) -> TvInfo:
    """Read name, model and developer mode from http://<ip>:8001/api/v2/."""
    info = TvInfo(ip=ip, host_ip=host_ip_toward(ip))
    try:
        async with session.get(f"http://{ip}:{REST_PORT}/api/v2/", timeout=_TIMEOUT) as response:
            data = await response.json(content_type=None)
    except (aiohttp.ClientError, TimeoutError, ValueError):
        return info
    device = data.get("device") or {}
    info.reachable = True
    info.name = str(device.get("name") or data.get("name") or ip)
    info.model = str(device.get("modelName") or "")
    info.developer_mode = str(device.get("developerMode")) == "1"
    info.developer_ip = str(device.get("developerIP") or "")
    if device.get("networkType") in ("wired", "wireless"):
        info.link = device["networkType"]
    return info


def _installed_version(listing: str) -> str | None:
    """Zen Board's version in `vd_applist` output, or None when it is not installed."""
    for app in parse_app_list(listing):
        if APP_ID in (app.tizen_id, app.app_id):
            return app.version or "?"
    return None


def _sdb_error(err: Exception, ip: str) -> InstallerError:
    if isinstance(err, SdbConnectionError):
        return InstallerError(
            "sdb_refused",
            f"The TV at {ip} refused the developer connection. Is Developer Mode on with this "
            "Home Assistant's IP as the host, and was the TV restarted after changing it?",
        )
    return InstallerError("sdb_failed", str(err))


async def inspect(ip: str, key_pem: bytes) -> dict[str, str | None]:
    """DUID, Tizen version and the installed Zen Board version, over sdb."""
    try:
        async with SdbClient(ip, key_pem) as sdb:
            duid = await sdb.duid()
            facts = await sdb.capability()
            listing = await sdb.app_list()
    except (SdbError, OSError, TimeoutError) as err:
        raise _sdb_error(err, ip) from err
    return {
        "duid": duid,
        "tizen": facts.get("platform_version", ""),
        "installed_version": _installed_version(listing),
    }


async def install(
    ip: str,
    key_pem: bytes,
    wgt: bytes,
    certs: Certificates,
    *,
    replace: bool = False,
    log: Callable[[str], None] = lambda line: None,
    step: Callable[[str], None] = lambda name: None,
) -> dict[str, str | None]:
    """Sign `wgt` for this TV and install it; with `replace`, uninstall first if the update is refused."""
    try:
        async with SdbClient(ip, key_pem, timeout=20) as sdb:
            duid = await sdb.duid()
            facts = await sdb.capability()
            log(f"TV {ip}: Tizen {facts.get('platform_version', '?')}, DUID {duid}")
            step("sign")
            check_usable(certs, duid)
            assert certs.author and certs.distributor
            signed = await asyncio.to_thread(sign_wgt, wgt, certs.author, certs.distributor)
            log(f"Signed ({len(signed)} bytes)")
            step("send")  # pushing the package and installing it happen in one sdb call
            try:
                await sdb.install(signed, APP_ID, device_profile=certs.device_profile, on_line=log)
            except SdbError as err:
                if not replace:
                    raise InstallerError(
                        "install_failed",
                        f"{err}. If the app on the TV was signed with another author certificate, "
                        "use Reinstall (the TV must be linked again afterwards).",
                    ) from err
                log("Install refused; removing the old app and trying again")
                log((await sdb.uninstall(APP_ID)).strip())
                await sdb.install(signed, APP_ID, device_profile=certs.device_profile, on_line=log)
            listing = await sdb.app_list()
    except InstallerError:
        raise
    except (SdbError, OSError, TimeoutError) as err:
        raise _sdb_error(err, ip) from err
    version = _installed_version(listing)
    log(f"Installed Zen Board {version or ''} on {ip}")
    return {"duid": duid, "tizen": facts.get("platform_version", ""), "installed_version": version}


async def launch(ip: str, key_pem: bytes) -> None:
    """Open the app on the TV (best effort)."""
    with contextlib.suppress(SdbError, OSError, TimeoutError):
        async with SdbClient(ip, key_pem) as sdb:
            await sdb.shell(f"0 was_execute {APP_ID}")

