"""The HTTP API through aiohttp's test client (no TV, no GitHub)."""

import io
import json

import pytest
from aiohttp.test_utils import TestClient, TestServer
from conftest import make_p12, make_wgt

from installer import server, tv


@pytest.fixture
async def client(data):
    app = server.make_app(data, {"port": 8737}, trust_all=True)
    async with TestClient(TestServer(app)) as c:
        yield c


async def test_status_and_upload(client):
    status = await (await client.get("/api/status")).json()
    assert status["api"] == 1
    assert status["certificates"] == {"author": None, "distributor": None}
    assert (await client.post("/api/app/upload", data=make_wgt("0.4.0"))).status == 200
    assert (await (await client.get("/api/status")).json())["uploaded_version"] == "0.4.0"
    bad = await client.post("/api/app/upload", data=b"junk")
    assert bad.status == 400 and (await bad.json())["error"] == "bad_package"
    await client.delete("/api/app/upload")
    assert (await (await client.get("/api/status")).json())["uploaded_version"] is None


async def test_import_and_export(client):
    form = {"role": "distributor", "password": "secret", "file": io.BytesIO(make_p12(duids=["D1"]))}
    response = await client.post("/api/certs/import", data=form)
    assert response.status == 200
    assert (await response.json())["distributor"]["duids"] == ["D1"]
    export = await client.post("/api/certs/export", json={"role": "distributor", "password": "abcd"})
    assert export.status == 200 and export.content_type == "application/x-pkcs12"


async def test_bad_ip_and_signin_without_tv(client):
    response = await client.post("/api/tvs", json={"ip": "not-an-ip"})
    assert (await response.json())["error"] == "bad_ip"
    response = await client.post("/api/certs/signin", json={})
    assert (await response.json())["error"] == "no_tv"


async def test_signin_relay(client):
    inst = client.app[server.INST]
    inst.remember("10.0.0.9", duid="D9")
    started = await (await client.post("/api/certs/signin", json={"tvs": ["10.0.0.9"]})).json()
    assert started["duids"] == ["D9"] and "helper.ps1 | iex" in started["windows"]
    code = started["code"]
    url = await (await client.get(f"/signin/{code}")).json()
    assert url["sign_in_url"].startswith("https://account.samsung.com/")
    script = await (await client.get(f"/signin/{code}/helper.ps1")).text()
    assert f"/signin/{code}'" in script
    # A callback without account data fails cleanly and is reported to the UI.
    response = await client.post(f"/signin/{code}", json={"body": "code=%7B%7D"})
    assert response.status == 400
    status = await (await client.get(f"/api/certs/signin/{code}")).json()
    assert status["status"] == "error"
    assert (await client.get("/signin/unknown")).status == 400


async def test_guard_blocks_the_lan(data):
    app = server.make_app(data, {}, trust_all=False)
    async with TestClient(TestServer(app, host="127.0.0.1")) as c:
        # The test client connects from loopback, which counts as Home Assistant itself.
        assert (await c.get("/api/status")).status == 200
    assert not server.trusted(type("R", (), {"remote": "192.168.1.20"})(), app[server.INST])
    assert server.trusted(type("R", (), {"remote": "172.30.32.2"})(), app[server.INST])


def old_state(data, tvs):
    data.mkdir(parents=True, exist_ok=True)
    (data / "state.json").write_text(json.dumps({"tvs": tvs}))


def test_migration_merges_one_tv_seen_at_two_addresses(data):
    old_state(data, {
        "10.0.0.5": {"ip": "10.0.0.5", "name": "TV", "duid": "D1", "installed_version": "0.3.0", "seen": "2026-01-01T00:00:00"},
        "10.0.0.6": {"ip": "10.0.0.6", "name": "TV", "duid": "D1", "installed_version": "0.4.0", "seen": "2026-02-01T00:00:00"},
        "10.0.0.7": {"ip": "10.0.0.7", "name": "Other"},
    })
    inst = server.Installer(data, {})
    assert set(inst.state["tvs"]) == {"D1", "10.0.0.7"}
    entry = inst.state["tvs"]["D1"]
    assert (entry["ip"], entry["ips"], entry["installed_version"]) == ("10.0.0.6", ["10.0.0.6", "10.0.0.5"], "0.4.0")
    assert inst.find("10.0.0.5") is entry and inst.find("D1") is entry
    assert server.Installer(data, {}).state == inst.state  # migrated state is saved and stable


def test_learning_the_duid_merges_the_new_address_into_the_old_entry(data):
    inst = server.Installer(data, {})
    inst.remember("10.0.0.5", duid="D1", installed_version="0.3.0")
    inst.remember("10.0.0.6", name="TV")  # a second address, DUID not read yet
    assert set(inst.state["tvs"]) == {"D1", "10.0.0.6"}
    inst.remember("10.0.0.6", duid="D1")
    assert list(inst.state["tvs"]) == ["D1"]
    assert inst.state["tvs"]["D1"]["ips"] == ["10.0.0.6", "10.0.0.5"]


async def test_list_tries_known_addresses_and_shows_one_row(client, monkeypatch):
    inst = client.app[server.INST]
    inst.remember("10.0.0.5", duid="D1", name="TV", installed_version="0.4.0")
    inst.remember("10.0.0.6", duid="D1")  # now at .6; .5 is a known old address

    async def probe(session, ip):
        info = tv.TvInfo(ip=ip)
        if ip == "10.0.0.5":  # only the old address answers (the TV moved back to its cable)
            info.reachable, info.name, info.link = True, "TV", "wired"
        return info

    monkeypatch.setattr(tv, "probe", probe)
    rows = (await (await client.get("/api/tvs")).json())["tvs"]
    assert len(rows) == 1
    assert (rows[0]["id"], rows[0]["ip"], rows[0]["link"], rows[0]["installed_version"]) == ("D1", "10.0.0.5", "wired", "0.4.0")
    assert rows[0]["ips"] == ["10.0.0.5", "10.0.0.6"]
    assert (await client.delete("/api/tvs/10.0.0.6")).status == 200  # any known address forgets the TV
    assert inst.state["tvs"] == {}


async def test_progress_follows_a_check_and_clears(client, monkeypatch):
    inst = client.app[server.INST]
    seen = []

    async def probe(session, ip):
        seen.append((await (await client.get("/api/tvs/10.0.0.5/progress")).json())["step"])
        return tv.TvInfo(ip=ip)  # not reachable: the check fails

    monkeypatch.setattr(tv, "probe", probe)
    response = await client.post("/api/tvs/10.0.0.5/check")
    assert (await response.json())["error"] == "tv_unreachable"
    assert seen == ["probe"] and inst.steps == {}
    assert (await (await client.get("/api/tvs/10.0.0.5/progress")).json()) == {"step": None}


async def test_an_address_given_to_another_tv_is_not_adopted(client, monkeypatch):
    inst = client.app[server.INST]
    inst.remember("10.0.0.5", duid="D1", name="TV A", model="M")
    inst.remember("10.0.0.6", duid="D1")  # D1 moved to .6, which does not answer

    async def probe(session, ip):
        return tv.TvInfo(ip=ip, name="TV B", model="M", reachable=ip == "10.0.0.5")  # .5 is now another TV

    monkeypatch.setattr(tv, "probe", probe)
    assert not (await inst.probe_tv("D1")).reachable or inst.find("D1")["ip"] == "10.0.0.6"
    inst.remember("10.0.0.5", duid="D2")  # a check over sdb finds a different DUID there
    assert inst.find("D1")["ips"] == ["10.0.0.6"] and inst.find("D2")["ips"] == ["10.0.0.5"]


async def test_python_helper_survives_idle_and_aborted_connections(data, monkeypatch):
    """Browsers open idle or aborted connections to localhost:4794 before the real POST."""
    import asyncio
    import socket
    import subprocess
    import sys
    from urllib.parse import quote

    from installer import signin
    from installer.vendor.samstream.samsung_cert import SamsungCertError

    async def refused(*_args, **_kwargs):
        raise SamsungCertError("refused in test")

    monkeypatch.setattr(signin, "request_author", refused)
    app = server.make_app(data, {"port": 0}, trust_all=True)
    async with TestClient(TestServer(app)) as c:
        item = app[server.INST].signins.start(["D9"])
        script = signin.python_helper(str(c.make_url(f"/signin/{item.code}"))).replace("webbrowser.open(url)", "pass")
        helper = data.parent / "helper.py"
        helper.write_text(script)
        proc = subprocess.Popen([sys.executable, str(helper)], stdout=subprocess.DEVNULL)
        try:
            for _ in range(50):
                try:
                    socket.create_connection(("127.0.0.1", 4794), 0.2).close()  # aborted probe
                    break
                except OSError:
                    await asyncio.sleep(0.2)
            idle = socket.create_connection(("127.0.0.1", 4794))  # never sends anything
            form = "code=" + quote('{"access_token":"t","userId":"u","inputEmailID":"a@b.c"}')
            request = f"POST /signin/callback HTTP/1.1\r\nHost: localhost\r\nContent-Length: {len(form)}\r\n\r\n{form}"
            reply = await asyncio.to_thread(lambda: _post(request))
            assert reply.startswith(b"HTTP/1.0 200")
            assert await asyncio.to_thread(proc.wait, 10) == 0
            idle.close()
        finally:
            proc.kill()
        for _ in range(50):
            if item.status != "issuing":
                break
            await asyncio.sleep(0.1)
        assert item.status == "error" and item.error["error"] == "samsung_refused"


def _post(request: str) -> bytes:
    import socket

    with socket.create_connection(("127.0.0.1", 4794), 10) as s:
        s.settimeout(15)
        s.sendall(request.encode())
        return s.recv(300)
