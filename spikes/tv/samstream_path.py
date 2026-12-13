"""Caminho 2 do spike: instalar sem Tizen Studio, com o cliente sdb e a assinatura do Samstream.

Uso (Python 3.12 + cryptography; o pacote aiosamstream inteiro exige 3.14, por isso
carregamos só os módulos sdb/signing, sem o __init__):
  python samstream_path.py info <ip>
  python samstream_path.py install <ip> <arquivo.wgt>          # .wgt já assinado
  python samstream_path.py sign-install <ip> <pasta-do-app>    # assina aqui e instala
As senhas dos .p12 são pedidas no terminal (getpass); nunca saem desta máquina.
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
    keyf = Path(__file__).with_name(".sdbkey.pem")  # chave do "PC" para o sdbd; fora do git
    if not keyf.exists():
        keyf.write_bytes(m["sdb"].generate_key())
    async with m["sdb"].SdbClient(ip, keyf.read_bytes()) as tv:
        print("conectado em", round(time.time() - t0, 2), "s")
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
            print("assinado em", round(time.time() - t1, 2), "s,", len(wgt), "bytes")
        app_id = m["signing"].package_app_id(wgt)
        t2 = time.time()
        res = await tv.install(wgt, app_id, on_line=lambda line: print("  tv:", line))
        print("instalado", res.app_id, "em", round(time.time() - t2, 1), "s")


asyncio.run(main())
