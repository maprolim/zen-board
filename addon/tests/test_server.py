"""The HTTP API through aiohttp's test client (no TV, no GitHub)."""

import io

import pytest
from aiohttp.test_utils import TestClient, TestServer
from conftest import make_p12, make_wgt

from installer import server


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
    inst.state["tvs"]["10.0.0.9"] = {"ip": "10.0.0.9", "duid": "D9"}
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
