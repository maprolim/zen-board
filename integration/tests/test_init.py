"""HA-level tests: config flow, pairing endpoints, WS commands, live profile and removal.

Needs pytest-homeassistant-custom-component.
"""

import asyncio
from unittest.mock import patch

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from homeassistant import config_entries  # noqa: E402
from homeassistant.setup import async_setup_component  # noqa: E402


async def _setup(hass):
    assert await async_setup_component(hass, "http", {})
    result = await hass.config_entries.flow.async_init("zenboard", context={"source": config_entries.SOURCE_USER})
    assert result["type"] == "create_entry"
    await hass.async_block_till_done()
    return hass.config_entries.async_entries("zenboard")[0]


async def _link(client, ws):
    """Pairs a fake TV like the app does and types its code as the admin. Returns (tv_id, token)."""
    resp = await client.post("/api/zenboard/pair", json={"device_id": "dev1", "name": "Test TV", "protocol": 1})
    assert resp.status == 200
    pair = await resp.json()
    assert pair["protocol"] == 1
    await ws.send_json({"id": 1, "type": "zenboard/link", "code": pair["code"]})
    assert (await ws.receive_json())["success"]
    resp = await client.post("/api/zenboard/pair/status", json={"pair_id": pair["pair_id"], "secret": pair["secret"]})
    status = await resp.json()
    assert status["status"] == "linked"
    return status["tv_id"], status["access_token"]


async def _events(ws, msg_id, count):
    """Next `count` events of subscription `msg_id` (other messages are skipped)."""
    out = []
    while len(out) < count:
        async with asyncio.timeout(5):
            msg = await ws.receive_json()
        if msg["id"] == msg_id and msg["type"] == "event":
            out.append(msg["event"])
    return out


async def test_setup_pair_and_ws(hass, hass_client_no_auth, hass_ws_client):
    entry = await _setup(hass)
    assert hass.data["zenboard"]

    client = await hass_client_no_auth()
    resp = await client.post("/api/zenboard/pair", json={"device_id": "dev1", "name": "Test TV"})
    assert resp.status == 200
    body = await resp.json()
    assert len(body["code"]) == 6

    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "zenboard/tvs"})
    msg = await ws.receive_json()
    assert msg["success"] and msg["result"] == []

    assert await hass.config_entries.async_unload(entry.entry_id)
    assert "zenboard" not in hass.data


async def test_pairing_lan_only_and_protocol(hass, hass_client_no_auth):
    await _setup(hass)
    client = await hass_client_no_auth()
    resp = await client.post("/api/zenboard/pair", json={"device_id": "dev1", "protocol": 2})
    assert resp.status == 409
    assert (await resp.json())["protocol"] == 1
    with patch("custom_components.zenboard.is_local", return_value=False):
        for url in ("/api/zenboard/pair", "/api/zenboard/pair/status"):
            resp = await client.post(url, json={"device_id": "dev1", "pair_id": "x", "secret": "y"})
            assert resp.status == 403


async def test_live_profile_rename_and_connected(hass, hass_client_no_auth, hass_ws_client):
    await _setup(hass)
    admin = await hass_ws_client(hass)
    tv_id, token = await _link(await hass_client_no_auth(), admin)

    await admin.send_json({"id": 2, "type": "zenboard/profile/subscribe", "tv": tv_id})
    (first,) = await _events(admin, 2, 1)
    assert first["protocol"] == 1 and first["fill_width"] is True and first["connected"] is False

    tv = await hass_ws_client(hass, access_token=token)
    await tv.send_json({"id": 1, "type": "zenboard/profile/subscribe"})  # the TV app itself, no `tv`
    assert (await _events(tv, 1, 1))[0]["connected"] is True
    assert (await _events(admin, 2, 1))[0]["connected"] is True
    await admin.send_json({"id": 3, "type": "zenboard/tvs"})
    async with asyncio.timeout(5):
        while (msg := await admin.receive_json())["id"] != 3:
            pass
    assert msg["result"][0]["connected"] is True

    await admin.send_json({"id": 4, "type": "zenboard/update", "tv": tv_id, "name": "Den",
                           "overrides": {"fill_width": False}})
    (ev,) = await _events(tv, 1, 1)
    assert ev["name"] == "Den" and ev["fill_width"] is False
    user = await hass.auth.async_get_user(hass.data["zenboard"].tvs[tv_id]["user_id"])
    assert user.name == "Zen Board · Den"

    await tv.close()
    assert (await _events(admin, 2, 2))[-1]["connected"] is False  # the update event, then the drop


async def test_remove_entry_deletes_tv_users_and_tokens(hass, hass_client_no_auth, hass_ws_client, hass_storage):
    entry = await _setup(hass)
    tv_id, token = await _link(await hass_client_no_auth(), await hass_ws_client(hass))
    user_id = hass.data["zenboard"].tvs[tv_id]["user_id"]
    assert await hass.auth.async_get_user(user_id)
    assert hass.auth.async_validate_access_token(token)

    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert await hass.auth.async_get_user(user_id) is None
    assert hass.auth.async_validate_access_token(token) is None
    assert not [u for u in await hass.auth.async_get_users() if u.name and u.name.startswith("Zen Board")]
    assert "zenboard.tvs" not in hass_storage


async def test_tv_dashboards_hidden_from_sidebar(hass, hass_client_no_auth, hass_ws_client):
    entry = await _setup(hass)
    client = await hass_client_no_auth()
    ws = await hass_ws_client(hass)
    tv_id, _ = await _link(client, ws)

    ids = iter(range(2, 100))

    async def call(**msg):
        await ws.send_json({"id": next(ids), **msg})
        reply = await ws.receive_json()
        assert reply["success"], reply
        return reply["result"]

    async def sidebar():
        return {d["url_path"]: d["show_in_sidebar"] for d in await call(type="lovelace/dashboards/list")}

    tv_dash = await call(type="lovelace/dashboards/create", url_path="zenboard-test-tv", title="TV",
                         show_in_sidebar=True, mode="storage")
    await call(type="lovelace/dashboards/create", url_path="other-dash", title="Other", show_in_sidebar=True,
               mode="storage")
    await call(type="zenboard/update", tv=tv_id, dashboard="zenboard-test-tv")
    shown = await sidebar()
    assert (shown["zenboard-test-tv"], shown["other-dash"]) == (False, True)

    # Shown again by hand: hidden at the next startup, nothing else changed.
    await call(type="lovelace/dashboards/update", dashboard_id=tv_dash["id"], show_in_sidebar=True)
    assert (await sidebar())["zenboard-test-tv"] is True
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    dashes = {d["url_path"]: d for d in await call(type="lovelace/dashboards/list")}
    assert dashes["zenboard-test-tv"] == {**tv_dash, "show_in_sidebar": False}
    assert dashes["other-dash"]["show_in_sidebar"] is True


async def test_tv_reports_its_profile(hass, hass_client_no_auth, hass_ws_client):
    await _setup(hass)
    admin = await hass_ws_client(hass)
    tv_id, token = await _link(await hass_client_no_auth(), admin)
    await admin.send_json({"id": 2, "type": "zenboard/update", "tv": tv_id, "overrides": {"zoom": 2}})
    await admin.receive_json()

    tv = await hass_ws_client(hass, access_token=token)
    await tv.send_json({"id": 1, "type": "zenboard/report",
                        "profile": {"cards": ["glance", "x" * 99], "zoom": 1.5, "evil": 1}})
    assert (await tv.receive_json())["success"] is True
    stored = hass.data["zenboard"].tvs[tv_id]
    assert stored["profile"]["cards"] == ["glance", "x" * 48] and "evil" not in stored["profile"]
    assert stored["overrides"] == {"zoom": 2}  # the user's overrides are untouched

    await tv.send_json({"id": 2, "type": "zenboard/report", "profile": {"cards": "glance"}})
    assert (await tv.receive_json())["error"]["code"] == "invalid"

    # Not a TV (an admin), and a TV naming another one: both refused.
    await admin.send_json({"id": 3, "type": "zenboard/report", "profile": {"zoom": 1}})
    assert (await admin.receive_json())["error"]["code"] == "not_found"
    await tv.send_json({"id": 3, "type": "zenboard/report", "tv": "other", "profile": {"zoom": 3}})
    assert (await tv.receive_json())["success"] is False
    assert stored["profile"]["zoom"] == 1.5


async def test_doorbell_cases(hass, hass_client_no_auth, hass_ws_client):
    from pytest_homeassistant_custom_component.common import async_mock_service

    import custom_components.zenboard as zenboard

    entry = await _setup(hass)
    zb = hass.data["zenboard"]
    admin = await hass_ws_client(hass)
    tv_id, token = await _link(await hass_client_no_auth(), admin)
    tv = await hass_ws_client(hass, access_token=token)
    await tv.send_json({"id": 1, "type": "zenboard/profile/subscribe"})  # the app is connected: no launch retries
    assert (await tv.receive_json())["success"]

    turn_on = async_mock_service(hass, "media_player", "turn_on")
    play = async_mock_service(hass, "media_player", "play_media")
    zenboard.LAUNCH_EVERY, zenboard.LAUNCH_TRIES = 0, 2  # the TV never turns "on" here: do not wait for it
    turn_off = async_mock_service(hass, "media_player", "turn_off")
    door = {"player": "media_player.tv", "entity": "binary_sensor.bell", "dashboard": "zenboard-door",
            "minutes": 2, "when_off": True, "when_on": True}
    await admin.send_json({"id": 2, "type": "zenboard/update", "tv": tv_id, "doorbell": {**door, "minutes": 999}})
    assert (await admin.receive_json())["error"]["code"] == "invalid"
    await admin.send_json({"id": 3, "type": "zenboard/update", "tv": tv_id, "doorbell": door})
    assert (await admin.receive_json())["success"]

    # Case A: TV off -> turned on, doorbell dashboard shown, a key press keeps it on.
    hass.states.async_set("media_player.tv", "off")
    hass.states.async_set("binary_sensor.bell", "off")
    hass.states.async_set("binary_sensor.bell", "on")
    await hass.async_block_till_done()
    assert len(turn_on) == 1
    assert zb.show[tv_id] == {"dashboard": "zenboard-door", "auto_off": True}
    assert zb.profile(tv_id)["doorbell"] == "zenboard-door" and tv_id in zb.timers
    await tv.send_json({"id": 4, "type": "zenboard/doorbell/keep"})
    while (reply := await tv.receive_json())["id"] != 4:  # profile events arrive in between
        pass
    assert reply["success"]
    assert zb.show[tv_id]["auto_off"] is False and tv_id not in zb.timers
    await zb.finish(tv_id)  # the countdown would do this: no auto-off after a key press
    assert not turn_off and tv_id not in zb.show

    # Case A to the end: nobody touched the remote.
    hass.states.async_set("binary_sensor.bell", "off")
    hass.states.async_set("binary_sensor.bell", "on")
    await hass.async_block_till_done()
    await zb.finish(tv_id)
    assert len(turn_off) == 1 and zb.profile(tv_id)["doorbell"] is None

    # Case B: TV on -> dashboard shown, no timer, Back dismisses it.
    hass.states.async_set("media_player.tv", "on")
    hass.states.async_set("binary_sensor.bell", "off")
    hass.states.async_set("binary_sensor.bell", "on")
    await hass.async_block_till_done()
    assert len(turn_on) == 2 and len(play) == 1 and play[0].data["media_content_id"] == zenboard.APP_ID
    assert zb.show[tv_id]["auto_off"] is False and tv_id not in zb.timers
    await tv.send_json({"id": 5, "type": "zenboard/doorbell/dismiss"})
    while (reply := await tv.receive_json())["id"] != 5:  # profile events arrive in between
        pass
    assert reply["success"]
    assert tv_id not in zb.show

    # Case off: nothing happens.
    await admin.send_json({"id": 6, "type": "zenboard/update", "tv": tv_id, "doorbell": {**door, "when_on": False}})
    assert (await admin.receive_json())["success"]
    hass.states.async_set("binary_sensor.bell", "off")
    hass.states.async_set("binary_sensor.bell", "on")
    await hass.async_block_till_done()
    assert tv_id not in zb.show

    # No player set and none to find (no entity registered): the ring has nothing to turn on.
    await admin.send_json({"id": 7, "type": "zenboard/update", "tv": tv_id, "doorbell": {**door, "player": ""}})
    assert (await admin.receive_json())["success"]
    assert zb.player_guess(tv_id) == "" and zb.player_of(tv_id) == ""
    await zb.ring(tv_id)
    assert tv_id not in zb.show

    assert await hass.config_entries.async_unload(entry.entry_id)


async def test_wake_from_the_tab(hass, hass_ws_client):
    from pytest_homeassistant_custom_component.common import async_mock_service

    await _setup(hass)
    admin = await hass_ws_client(hass)
    turn_on = async_mock_service(hass, "media_player", "turn_on")
    await admin.send_json({"id": 1, "type": "zenboard/wake", "player": "light.x"})
    assert (await admin.receive_json())["error"]["code"] == "invalid"
    await admin.send_json({"id": 2, "type": "zenboard/wake", "player": "media_player.tv"})  # no device: only turn_on
    assert (await admin.receive_json())["success"]
    assert [c.data["entity_id"] for c in turn_on] == ["media_player.tv"]


async def _doorbell_tv(hass, hass_client_no_auth, hass_ws_client, minutes=2):
    """A linked TV whose doorbell dashboard is set up. Returns (zb, tv_id, tv ws, mocked services)."""
    from pytest_homeassistant_custom_component.common import async_mock_service

    await _setup(hass)
    admin = await hass_ws_client(hass)
    tv_id, token = await _link(await hass_client_no_auth(), admin)
    tv = await hass_ws_client(hass, access_token=token)
    door = {"player": "media_player.tv", "entity": "binary_sensor.bell", "dashboard": "zenboard-door",
            "minutes": minutes, "when_off": True, "when_on": True}
    await admin.send_json({"id": 3, "type": "zenboard/update", "tv": tv_id, "doorbell": door})
    assert (await admin.receive_json())["success"]
    return hass.data["zenboard"], tv_id, tv, {s: async_mock_service(hass, "media_player", s) for s in ("turn_on", "play_media")}


async def test_no_false_warning_when_the_app_cannot_subscribe(hass, hass_client_no_auth, hass_ws_client, caplog):
    """After an HA restart the app's subscription can fail for good; its profile read still proves it shows the dashboard."""
    import custom_components.zenboard as zenboard

    zb, tv_id, tv, _ = await _doorbell_tv(hass, hass_client_no_auth, hass_ws_client)
    zenboard.LAUNCH_EVERY, zenboard.LAUNCH_TRIES = 0.05, 10  # the read below lands well inside this window
    hass.states.async_set("media_player.tv", "on")
    await zb.ring(tv_id)
    await tv.send_json({"id": 1, "type": "zenboard/profile"})  # no subscription: `connected` stays false
    assert (await tv.receive_json())["result"]["doorbell"] == "zenboard-door"
    await hass.async_block_till_done()
    assert not zb.connected(tv_id) and "did not connect" not in caplog.text

    zb.dismiss(tv_id)  # nobody reads the doorbell profile this time: the warning is right
    await zb.ring(tv_id)
    await hass.async_block_till_done()
    assert "did not connect" in caplog.text


async def test_second_ring_restarts_the_timer(hass, hass_client_no_auth, hass_ws_client):
    import custom_components.zenboard as zenboard

    zenboard.LAUNCH_EVERY, zenboard.LAUNCH_TRIES = 0, 2
    zb, tv_id, tv, _ = await _doorbell_tv(hass, hass_client_no_auth, hass_ws_client)
    hass.states.async_set("media_player.tv", "off")
    await zb.ring(tv_id)
    first = zb.timers[tv_id]
    hass.states.async_set("media_player.tv", "on")  # it woke up: the second ring must still keep case A
    with patch.object(zb, "_timer", wraps=zb._timer) as timer:
        await zb.ring(tv_id)
    assert timer.call_args.args[:2] == (tv_id, 120) and zb.timers[tv_id] is not first
    assert zb.show[tv_id]["auto_off"] is True
