"""HTTP server: the Ingress UI, the JSON API (for the UI and the Zen Board tab) and the sign-in relay."""

from __future__ import annotations

import asyncio
import ipaddress
import json
import logging
import os
import time
from datetime import UTC, datetime
from pathlib import Path

import aiohttp
from aiohttp import web

from . import APP_ID, release, tv
from .certs import CertStore
from .errors import InstallerError
from .signin import SignIns, powershell_helper, python_helper
from .vendor.samstream.sdb import generate_key

_LOGGER = logging.getLogger("zenboard_installer")
WWW = Path(__file__).parent / "www"
API_VERSION = 1
# Supervisor's Ingress proxy and, with host networking, Home Assistant Core on the same host.
TRUSTED = {"127.0.0.1", "::1", "172.30.32.1", "172.30.32.2"}
# Reachable from the LAN: only the sign-in relay, guarded by its one-time code.
PUBLIC_PREFIX = "/signin/"


class Installer:
    def __init__(self, data: Path, options: dict, *, trust_all: bool = False) -> None:
        self.data = data
        self.options = options
        self.trust_all = trust_all
        self.certs = CertStore(data / "certs")
        self.signins = SignIns(self.certs)
        self.state_path = data / "state.json"
        self.state = json.loads(self.state_path.read_text()) if self.state_path.exists() else {"tvs": {}}
        self.migrate()
        self.lock = asyncio.Lock()  # one sdb session at a time (sdbd takes one connection)
        self.last_activity = time.monotonic()
        self.busy = 0
        self.steps: dict[str, str] = {}  # what each TV is doing now, for the UI ("read", "sign", "send")
        self.session: aiohttp.ClientSession | None = None
        key = data / "sdbkey.pem"
        if not key.exists():
            data.mkdir(parents=True, exist_ok=True)
            key.write_bytes(generate_key())
            key.chmod(0o600)
        self.sdb_key = key.read_bytes()

    # --- persistence ---------------------------------------------------------------

    def save_state(self) -> None:
        self.state_path.write_text(json.dumps(self.state, indent=1))

    def migrate(self) -> None:
        """TVs used to be keyed by IP: key them by DUID and merge the entries of one TV (one per address it had)."""
        tvs: dict[str, dict] = {}
        for key, entry in self.state["tvs"].items():
            entry.setdefault("ip", key)
            entry.setdefault("ips", [entry["ip"]])
            entry["id"] = entry.get("duid") or key
            other = tvs.get(entry["id"])
            tvs[entry["id"]] = merge_entries(other, entry) if other else entry
        if tvs != self.state["tvs"]:
            self.state["tvs"] = tvs
            self.save_state()

    def find(self, key: str) -> dict | None:
        """A TV by its id (DUID, or IP before the first check) or by any address it has had."""
        tvs = self.state["tvs"]
        return tvs.get(key) or next((e for e in tvs.values() if key in e["ips"]), None)

    def remember(self, ip: str, **fields: object) -> dict:
        """Record what `ip` told us; `ip` becomes the TV's current address. Learning the DUID re-keys the entry."""
        tvs = self.state["tvs"]
        entry = self.find(ip)
        if entry and entry.get("duid") and fields.get("duid") and entry["duid"] != fields["duid"]:
            # The address now belongs to another TV: let go of it here instead of overwriting this TV's identity.
            entry["ips"].remove(ip)
            if entry["ip"] == ip:
                entry["ip"] = entry["ips"][0] if entry["ips"] else ip
            if not entry["ips"]:
                self.state["tvs"].pop(entry["id"], None)
            entry = None
        entry = entry or {"id": ip, "ips": []}
        entry.update({k: v for k, v in fields.items() if v not in (None, "")} | {"ip": ip, "seen": datetime.now(UTC).isoformat()})
        entry["ips"] = [ip, *(a for a in entry["ips"] if a != ip)]
        tvs.pop(entry["id"], None)
        entry["id"] = entry.get("duid") or entry["id"]
        if entry["id"] in tvs:
            entry = merge_entries(tvs[entry["id"]], entry)
        tvs[entry["id"]] = entry
        self.save_state()
        return entry

    async def probe_tv(self, key: str) -> tv.TvInfo:
        """Probe the TV's current address, then the others it has had; remember the one that answers."""
        entry = self.find(key)
        info = None
        for ip in entry["ips"] if entry else [key]:
            info = await tv.probe(self.session, ip)
            # An older address may have been given to another TV: adopt it only when name and model still match.
            if info.reachable and (not entry or ip == entry["ip"] or (info.name, info.model) == (entry.get("name", ""), entry.get("model", ""))):
                self.remember(ip, name=info.name, model=info.model, link=info.link)
                return info
        if entry:
            info.ip, info.name, info.model = entry["ip"], entry.get("name", entry["ip"]), entry.get("model", "")
        return info

    def merged(self, info: tv.TvInfo) -> dict:
        """REST facts plus what sdb told us earlier (DUID, installed version)."""
        known = self.find(info.ip) or {}
        out = info.as_json()
        for key in ("duid", "tizen", "installed_version", "link"):
            out[key] = out.get(key) or known.get(key)
        out["id"] = known.get("id", info.ip)
        out["ips"] = known.get("ips", [info.ip])
        duids = (self.certs.summary().get("distributor") or {}).get("duids", [])
        out["covered"] = bool(out["duid"]) and out["duid"] in duids
        return out

    # --- package -------------------------------------------------------------------

    @property
    def upload_path(self) -> Path:
        return self.data / "uploaded.wgt"

    async def package(self, source: str) -> tuple[bytes, str]:
        if source == "upload":
            if not self.upload_path.exists():
                raise InstallerError("no_upload", "No uploaded package")
            data = self.upload_path.read_bytes()
            return data, release.check_package(data)
        rel = await release.latest(self.session, self.options.get("release_repo", "maprolim/zen-board"), self.options.get("app_channel", "stable"))
        data = await release.download(self.session, rel, self.data / "releases")
        return data, release.check_package(data)


def merge_entries(a: dict, b: dict) -> dict:
    """One TV seen at two addresses: the newest entry's facts and address win; both address lists are kept."""
    old, new = sorted((a, b), key=lambda e: e.get("seen", ""))
    return {**old, **new, "ips": [*new["ips"], *(x for x in old["ips"] if x not in new["ips"])]}


def json_error(err: InstallerError) -> web.Response:
    return web.json_response(err.as_json(), status=err.status)


def trusted(request: web.Request, inst: Installer) -> bool:
    if inst.trust_all:
        return True
    remote = request.remote or ""
    try:
        return remote in TRUSTED or ipaddress.ip_address(remote).is_loopback
    except ValueError:
        return False


@web.middleware
async def guard(request: web.Request, handler):
    inst: Installer = request.app[INST]
    if not request.path.startswith(PUBLIC_PREFIX) and not trusted(request, inst):
        return web.json_response({"error": "forbidden", "message": "Open the installer from Home Assistant"}, status=403)
    inst.last_activity = time.monotonic()
    inst.busy += 1
    try:
        response = await handler(request)
        if request.path.startswith("/static/"):
            response.headers["Cache-Control"] = "no-cache"  # a new add-on version must not run the old script
        return response
    except InstallerError as err:
        return json_error(err)
    finally:
        inst.busy -= 1
        inst.last_activity = time.monotonic()


routes = web.RouteTableDef()
INST = web.AppKey("inst", Installer)
IDLE = web.AppKey("idle", asyncio.Task)


@routes.get("/")
async def index(request: web.Request) -> web.StreamResponse:
    return web.FileResponse(WWW / "index.html", headers={"Cache-Control": "no-cache"})


@routes.get("/api/status")
async def status(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    upload = None
    if inst.upload_path.exists():
        upload = release.check_package(inst.upload_path.read_bytes())
    return web.json_response(
        {
            "api": API_VERSION,
            "app_id": APP_ID,
            "addon_version": os.environ.get("ZB_ADDON_VERSION", "dev"),
            "certificates": inst.certs.summary(),
            "uploaded_version": upload,
            "channel": inst.options.get("app_channel", "stable"),
        }
    )


@routes.get("/api/release")
async def latest_release(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    rel = await release.latest(inst.session, inst.options.get("release_repo", "maprolim/zen-board"), inst.options.get("app_channel", "stable"))
    return web.json_response({"tag": rel.tag, "version": rel.version, "prerelease": rel.prerelease})


@routes.get("/api/tvs")
async def list_tvs(request: web.Request) -> web.Response:
    """Known TVs (one each, however many addresses they had) plus, with `?discover=1`, the ones answering SSDP now."""
    inst: Installer = request.app[INST]
    if request.query.get("discover") == "1":
        try:
            found = await tv.ssdp_search()
        except OSError as err:
            _LOGGER.warning("SSDP search failed: %s", err)
            found = set()
        for ip in sorted(found):
            if not inst.find(ip):
                await inst.probe_tv(ip)  # remembers it when it answers
    infos = await asyncio.gather(*(inst.probe_tv(key) for key in list(inst.state["tvs"])))
    return web.json_response({"tvs": [inst.merged(info) for info in infos]})


@routes.post("/api/tvs")
async def add_tv(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    ip = str((await request.json()).get("ip", "")).strip()
    try:
        ipaddress.IPv4Address(ip)
    except ValueError as err:
        raise InstallerError("bad_ip", "Type the TV's IPv4 address, e.g. 192.168.1.50") from err
    info = await inst.probe_tv(ip)
    if not info.reachable:
        raise InstallerError("tv_unreachable", f"No Samsung TV answers at {ip} (is it on?)")
    return web.json_response(inst.merged(info))


@routes.delete("/api/tvs/{ip}")
async def forget_tv(request: web.Request) -> web.Response:
    """`{ip}` is the TV's `id` or any address it has had."""
    inst: Installer = request.app[INST]
    entry = inst.find(request.match_info["ip"])
    if entry:
        inst.state["tvs"].pop(entry["id"])
        inst.save_state()
    return web.json_response({"ok": True})


async def ready_tv(inst: Installer, key: str) -> tv.TvInfo:
    info = await inst.probe_tv(key)
    if not info.reachable:
        raise InstallerError("tv_unreachable", f"The TV at {info.ip} does not answer (is it on?)")
    if not info.developer_mode:
        raise InstallerError("dev_mode_off", "Developer Mode is off on this TV", host_ip=info.host_ip)
    if not info.developer_ip_ok:
        raise InstallerError(
            "wrong_dev_ip",
            f"The TV's developer host IP is {info.developer_ip or 'empty'}; it must be {info.host_ip}",
            developer_ip=info.developer_ip,
            host_ip=info.host_ip,
        )
    return info


@routes.get("/api/tvs/{ip}/progress")
async def progress(request: web.Request) -> web.Response:
    """What the running check or install is doing: `{step: "probe"|"read"|"sign"|"send"|null}`."""
    return web.json_response({"step": request.app[INST].steps.get(request.match_info["ip"])})


@routes.post("/api/tvs/{ip}/check")
async def check_tv(request: web.Request) -> web.Response:
    """Read the DUID, Tizen version and installed Zen Board version over sdb."""
    inst: Installer = request.app[INST]
    key = request.match_info["ip"]
    inst.steps[key] = "probe"
    try:
        info = await ready_tv(inst, key)
        inst.steps[key] = "read"
        async with inst.lock:
            facts = await tv.inspect(info.ip, inst.sdb_key)
    finally:
        inst.steps.pop(key, None)
    info.duid, info.tizen, info.installed_version = facts["duid"] or "", facts["tizen"] or "", facts["installed_version"]
    inst.remember(info.ip, name=info.name, model=info.model, duid=info.duid, tizen=info.tizen)["installed_version"] = info.installed_version
    inst.save_state()
    return web.json_response(inst.merged(info))


@routes.post("/api/tvs/{ip}/install")
async def install_tv(request: web.Request) -> web.Response:
    """Install or update the app. Body: {"source": "release"|"upload", "replace": bool, "launch": bool}."""
    inst: Installer = request.app[INST]
    body = await request.json() if request.can_read_body else {}
    key = request.match_info["ip"]
    lines: list[str] = []
    inst.steps[key] = "probe"
    try:
        info = await ready_tv(inst, key)
        ip = info.ip
        inst.steps[key] = "download"
        wgt, version = await inst.package(str(body.get("source", "release")))
        lines.append(f"Zen Board {version}")
        async with inst.lock:
            try:
                facts = await tv.install(ip, inst.sdb_key, wgt, inst.certs.load(), replace=bool(body.get("replace")), log=lines.append, step=lambda name: inst.steps.__setitem__(key, name))
            except InstallerError as err:
                err.details["log"] = lines
                raise
            if body.get("launch", True):
                inst.steps[key] = "launch"
                await tv.launch(ip, inst.sdb_key)
    finally:
        inst.steps.pop(key, None)
    for line in lines:
        _LOGGER.info("%s: %s", ip, line)
    entry = inst.remember(ip, name=info.name, model=info.model, duid=facts["duid"], tizen=facts["tizen"], installed_at=datetime.now(UTC).isoformat())
    entry["installed_version"] = facts["installed_version"]
    inst.save_state()
    return web.json_response({"ok": True, "version": version, "log": lines, "tv": inst.merged(info)})


@routes.post("/api/app/upload")
async def upload(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    data = await request.read()
    version = release.check_package(data)
    inst.upload_path.write_bytes(data)
    return web.json_response({"version": version})


@routes.delete("/api/app/upload")
async def drop_upload(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    inst.upload_path.unlink(missing_ok=True)
    return web.json_response({"ok": True})


@routes.post("/api/certs/import")
async def import_certs(request: web.Request) -> web.Response:
    """Multipart form: `role` (author|distributor), `file` (.p12) and `password`."""
    inst: Installer = request.app[INST]
    form = await request.post()
    upload_field = form.get("file")
    if not isinstance(upload_field, web.FileField):
        raise InstallerError("bad_request", "Choose a .p12 file")
    inst.certs.import_p12(str(form.get("role", "")), upload_field.file.read(), str(form.get("password", "")))
    return web.json_response(inst.certs.summary())


@routes.post("/api/certs/export")
async def export_certs(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    body = await request.json()
    role = str(body.get("role", ""))
    data = inst.certs.export_p12(role, str(body.get("password", "")))
    return web.Response(
        body=data,
        content_type="application/x-pkcs12",
        headers={"Content-Disposition": f'attachment; filename="zenboard-{role}.p12"'},
    )


@routes.post("/api/certs/signin")
async def start_signin(request: web.Request) -> web.Response:
    """Start a Samsung sign-in for the checked TVs; returns the helper commands to run."""
    inst: Installer = request.app[INST]
    body = await request.json() if request.can_read_body else {}
    keys = body.get("tvs") or list(inst.state["tvs"])
    duids = [(inst.find(key) or {}).get("duid") for key in keys]
    item = inst.signins.start([d for d in duids if d])
    lan = tv.host_ip_toward("1.1.1.1") or request.host.split(":")[0]
    base = f"http://{lan}:{inst.options.get('port', 8737)}/signin/{item.code}"
    return web.json_response(
        {
            **item.as_json(),
            "windows": f"irm {base}/helper.ps1 | iex",
            "unix": f"curl -fsSL {base}/helper.py | python3 -",
        }
    )


@routes.get("/api/certs/signin/{code}")
async def signin_status(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    item = inst.signins.get(request.match_info["code"])
    if item is None:
        raise InstallerError("unknown_code", "Unknown or expired sign-in")
    return web.json_response({**item.as_json(), "certificates": inst.certs.summary()})


# --- public: the helper on the user's computer --------------------------------------


@routes.get("/signin/{code}")
async def helper_url(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    item = inst.signins.waiting(request.match_info["code"], request.remote or "")
    return web.json_response({"sign_in_url": inst.signins.url(item)})


@routes.post("/signin/{code}")
async def helper_callback(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    item = inst.signins.waiting(request.match_info["code"], request.remote or "")
    try:
        body = (await request.json())["body"]
    except (ValueError, KeyError, TypeError) as err:
        raise InstallerError("bad_request", 'Expected {"body": ...}') from err
    inst.signins.accept_callback(item, str(body), inst.session)
    return web.json_response({"ok": True})


@routes.get("/signin/{code}/helper.ps1")
async def helper_ps1(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    inst.signins.waiting(request.match_info["code"], request.remote or "")
    base = str(request.url.with_path(f"/signin/{request.match_info['code']}").with_query(None))
    return web.Response(text=powershell_helper(base), content_type="text/plain")


@routes.get("/signin/{code}/helper.py")
async def helper_py(request: web.Request) -> web.Response:
    inst: Installer = request.app[INST]
    inst.signins.waiting(request.match_info["code"], request.remote or "")
    base = str(request.url.with_path(f"/signin/{request.match_info['code']}").with_query(None))
    return web.Response(text=python_helper(base), content_type="text/plain")


# --- lifecycle ---------------------------------------------------------------------


async def idle_watch(app: web.Application) -> None:
    """Stop the add-on after `idle_minutes` without requests: it only needs to run while installing."""
    inst: Installer = app[INST]
    minutes = float(inst.options.get("idle_minutes", 15) or 0)
    token = os.environ.get("SUPERVISOR_TOKEN")
    if minutes <= 0 or not token:
        return
    while True:
        await asyncio.sleep(30)
        inst.signins.get("")  # drops expired sign-ins
        issuing = any(item.status == "issuing" for item in inst.signins.pending.values())
        waiting = any(item.status == "waiting" for item in inst.signins.pending.values())
        if inst.busy or issuing or waiting or time.monotonic() - inst.last_activity < minutes * 60:
            continue
        _LOGGER.info("Idle for %s minutes: stopping the add-on", minutes)
        async with inst.session.post("http://supervisor/addons/self/stop", headers={"Authorization": f"Bearer {token}"}) as response:
            _LOGGER.info("Supervisor answered %s", response.status)
        return


def make_app(data: Path, options: dict, *, trust_all: bool = False) -> web.Application:
    app = web.Application(middlewares=[guard], client_max_size=32 * 1024 * 1024)
    app[INST] = Installer(data, options, trust_all=trust_all)
    app.add_routes(routes)
    app.router.add_static("/static/", WWW)

    async def startup(app: web.Application) -> None:
        app[INST].session = aiohttp.ClientSession()
        app[IDLE] = asyncio.create_task(idle_watch(app))

    async def cleanup(app: web.Application) -> None:
        app[IDLE].cancel()
        await app[INST].session.close()

    app.on_startup.append(startup)
    app.on_cleanup.append(cleanup)
    return app
