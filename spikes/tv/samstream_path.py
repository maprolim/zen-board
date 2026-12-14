"""Spike path 2: install without Tizen Studio, with Samstream's sdb client and signing.

Usage (Python 3.12 + cryptography; the whole aiosamstream package needs 3.14, so
we load only the sdb/signing modules, without the __init__):
  python samstream_path.py info <ip>
  python samstream_path.py install <ip> <file.wgt>             # .wgt already signed
  python samstream_path.py sign-install <ip> <app-folder>      # signs here and installs
  python samstream_path.py serve <ip> <app-folder>             # passwords once, then installs on request
The .p12 passwords are asked in the terminal (getpass); they never leave this machine.
"""

import asyncio
import getpass
import importlib.util
import io
import os
import sys
import time
import types
import zipfile
from pathlib import Path

SRC = Path(os.environ.get("SAMSTREAM_SRC", r"C:\Users\mapro\Downloads\samstream-src\samstream\lib\aiosamstream\src\aiosamstream"))
CERTS = Path.home() / "SamsungCertificate" / "zenboard"


def load():
    pkg = types.ModuleType("aiosamstream")
    pkg.__path__ = [str(SRC)]
    sys.modules["aiosamstream"] = pkg
    mods = {}
    for name in ["exceptions", "const", "apps", "signing", "sdb"]:
        spec = importlib.util.spec_from_file_location(f"aiosamstream.{name}", SRC / f"{name}.py")
        mod = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = mod
        spec.loader.exec_module(mod)
        mods[name] = mod
    return mods


def zip_dir(folder: Path) -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(folder.rglob("*")):
            if f.is_file() and not f.name.endswith(".wgt") and not f.name.startswith("."):
                z.write(f, f.relative_to(folder).as_posix())
    return out.getvalue()


async def main() -> None:
    m = load()
    cmd, ip = sys.argv[1], sys.argv[2]
    t0 = time.time()
    keyf = Path(__file__).with_name(".sdbkey.pem")  # the "PC" key for sdbd; outside git
    if not keyf.exists():
        keyf.write_bytes(m["sdb"].generate_key())
    async with m["sdb"].SdbClient(ip, keyf.read_bytes()) as tv:
        print("connected in", round(time.time() - t0, 2), "s")
        caps = await tv.capability()
        print("tizen", caps.get("platform_version"), "duid", await tv.duid())
        if cmd == "info":
            return
        if cmd == "install":
            wgt = Path(sys.argv[3]).read_bytes()
        else:
            sg = m["signing"]
            author = sg.SigningIdentity.from_p12((CERTS / "author.p12").read_bytes(), getpass.getpass("senha do author.p12: "))
            dist = sg.SigningIdentity.from_p12((CERTS / "distributor.p12").read_bytes(), getpass.getpass("senha do distributor.p12: "))
            t1 = time.time()
            wgt = sg.sign_wgt(zip_dir(Path(sys.argv[3])), author, dist)
            print("signed in", round(time.time() - t1, 2), "s,", len(wgt), "bytes")
        app_id = m["signing"].package_app_id(wgt)
        t2 = time.time()
        res = await tv.install(wgt, app_id, on_line=lambda line: print("  tv:", line))
        print("installed", res.app_id, "in", round(time.time() - t2, 1), "s")


async def serve() -> None:
    """Asks the passwords once and keeps the signing identities in memory only. Each time the trigger file
    `.install-request` appears next to this script, signs <app-folder> (fixed at start: the trigger carries no
    path) and installs it on the TV, then writes the outcome to `.install-result`. Holds no TV connection while idle."""
    m = load()
    ip, folder = sys.argv[2], Path(sys.argv[3])
    sg = m["signing"]
    author = sg.SigningIdentity.from_p12((CERTS / "author.p12").read_bytes(), getpass.getpass("senha do author.p12: "))
    dist = sg.SigningIdentity.from_p12((CERTS / "distributor.p12").read_bytes(), getpass.getpass("senha do distributor.p12: "))
    here = Path(__file__).parent
    req, res = here / ".install-request", here / ".install-result"
    print("ready: waiting for", req, "(Ctrl-C to stop; the passwords go away with this process)")
    while True:
        if req.exists():
            req.unlink()
            try:
                wgt = sg.sign_wgt(zip_dir(folder), author, dist)
                async with m["sdb"].SdbClient(ip, (here / ".sdbkey.pem").read_bytes()) as tv:
                    r = await tv.install(wgt, sg.package_app_id(wgt), on_line=lambda line: print("  tv:", line))
                out = "ok " + r.app_id
            except Exception as e:  # report to the requester instead of dying with the passwords in memory
                out = "error " + repr(e)
            print(out)
            res.write_text(out)
        await asyncio.sleep(1)


asyncio.run(serve() if sys.argv[1] == "serve" else main())
