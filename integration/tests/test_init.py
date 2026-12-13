"""HA-level smoke test: config flow, setup, pairing endpoint and WS. Needs pytest-homeassistant-custom-component."""

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from homeassistant import config_entries  # noqa: E402
from homeassistant.setup import async_setup_component  # noqa: E402


async def test_setup_pair_and_ws(hass, hass_client_no_auth, hass_ws_client):
    import sys, custom_components
    from homeassistant import loader
    found = await loader.async_get_custom_components(hass)
    print("DBG", custom_components.__path__, sys.path[:4], list(found), hass.data.get(loader.DATA_CUSTOM_COMPONENTS))
    assert await async_setup_component(hass, "http", {})
    result = await hass.config_entries.flow.async_init("zenboard", context={"source": config_entries.SOURCE_USER})
    assert result["type"] == "create_entry"
    await hass.async_block_till_done()
    assert hass.data["zenboard"]

    client = await hass_client_no_auth()
    resp = await client.post("/api/zenboard/pair", json={"device_id": "dev1", "name": "TV Teste"})
    assert resp.status == 200
    body = await resp.json()
    assert len(body["code"]) == 6

    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "zenboard/tvs"})
    msg = await ws.receive_json()
    assert msg["success"] and msg["result"] == []

    entry = hass.config_entries.async_entries("zenboard")[0]
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert "zenboard" not in hass.data
