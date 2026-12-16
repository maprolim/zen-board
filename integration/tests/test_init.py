"""HA-level tests: config flow, pairing endpoints, WS commands, live profile and removal.

Needs pytest-homeassistant-custom-component.
"""

import asyncio
from unittest.mock import patch

import pytest

pytest.importorskip("pytest_homeassistant_custom_component")

from homeassistant import config_entries  # noqa: E402
from homeassistant.exceptions import HomeAssistantError  # noqa: E402
from homeassistant.setup import async_setup_component  # noqa: E402


class FakeTV:
    """The Samsung TV on the network: REST info while it has power, the remote channel, Wake-on-LAN."""

    def __init__(self) -> None:
        self.on = False  # off: nothing answers
        self.sent: list[dict] = []
        self.wakes = 0
        self.wakes_it = False  # whether a Wake-on-LAN packet turns it on
        self.refuse = False
        self.drops = 0  # power keys the TV ignores

    async def info(self, session, ip):
        return {"PowerState": "on", "wifiMac": "00:11:22:33:44:55", "ip": ip} if self.on else None

    async def send(self, session, ip, token, messages):
        from custom_components.zenboard import samsung

        if self.refuse:
            raise samsung.Unauthorized
        self.sent += messages
        if {"KEY_POWER"} & {m["params"].get("DataOfCmd") for m in messages}:
            self.on, self.drops = self.on and self.drops > 0, max(self.drops - 1, 0)
        return "tok"

    async def wake(self, zb, tv_id):
        self.wakes += 1
        self.on = self.on or self.wakes_it


@pytest.fixture(autouse=True)
def fake_tv():
    tv = FakeTV()

    async def wake(zb, tv_id):
        await tv.wake(zb, tv_id)

    with (patch("custom_components.zenboard.samsung.info", tv.info),
          patch("custom_components.zenboard.samsung.send", tv.send),
          patch("custom_components.zenboard.ZenBoard.wake", wake),
          patch("custom_components.zenboard.WAKE_EVERY", 0)):
        yield tv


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


async def test_doorbell_cases(hass, hass_client_no_auth, hass_ws_client, fake_tv):
    import custom_components.zenboard as zenboard
    from custom_components.zenboard.logic import key_message, launch_message

    entry = await _setup(hass)
    zb = hass.data["zenboard"]
    admin = await hass_ws_client(hass)
    tv_id, token = await _link(await hass_client_no_auth(), admin)
    tv = await hass_ws_client(hass, access_token=token)
    await tv.send_json({"id": 1, "type": "zenboard/profile/subscribe"})  # the app is connected: no launch retries
    assert (await tv.receive_json())["success"]

    zenboard.LAUNCH_EVERY, zenboard.LAUNCH_TRIES = 0, 2  # the TV never turns "on" here: do not wait for it
    power = key_message("KEY_POWER")
    door = {"player": "media_player.tv", "name": "Doorbell", "entity": "binary_sensor.bell", "dashboard": "zenboard-door",
            "minutes": 2, "when_off": True, "when_on": True}
    await admin.send_json({"id": 2, "type": "zenboard/update", "tv": tv_id, "calls": [{**door, "minutes": 999}]})
    assert (await admin.receive_json())["error"]["code"] == "invalid"
    await admin.send_json({"id": 3, "type": "zenboard/update", "tv": tv_id, "calls": [door]})
    assert (await admin.receive_json())["success"]

    # Case A: TV off -> turned on, doorbell dashboard shown, a key press keeps it on.
    # (`player` comes from tabs before 0.4.0: it is accepted and dropped.)
    assert "player" not in zb.tvs[tv_id]["calls"][0]
    hass.states.async_set("binary_sensor.bell", "off")
    hass.states.async_set("binary_sensor.bell", "on")
    await hass.async_block_till_done()
    assert fake_tv.wakes == 3  # the ring, then each launch try while it stays off
    assert zb.show[tv_id] == {"name": "Doorbell", "dashboard": "zenboard-door", "auto_off": True}
    assert zb.profile(tv_id)["doorbell"] == "zenboard-door" and tv_id in zb.timers
    await tv.send_json({"id": 4, "type": "zenboard/doorbell/keep"})
    while (reply := await tv.receive_json())["id"] != 4:  # profile events arrive in between
        pass
    assert reply["success"]
    assert zb.show[tv_id]["auto_off"] is False and tv_id not in zb.timers
    fake_tv.on = True
    await zb.finish(tv_id)  # the countdown would do this: no auto-off after a key press
    assert power not in fake_tv.sent and tv_id not in zb.show
    fake_tv.on = False

    # Case A to the end: nobody touched the remote.
    hass.states.async_set("binary_sensor.bell", "off")
    hass.states.async_set("binary_sensor.bell", "on")
    await hass.async_block_till_done()
    fake_tv.on = True  # it woke up
    await zb.finish(tv_id)
    assert fake_tv.sent[-1] == power and zb.profile(tv_id)["doorbell"] is None

    # Case B: TV on -> dashboard shown, no timer, Back dismisses it.
    fake_tv.on = True
    wakes = fake_tv.wakes
    hass.states.async_set("binary_sensor.bell", "off")
    hass.states.async_set("binary_sensor.bell", "on")
    await hass.async_block_till_done()
    assert fake_tv.wakes == wakes and fake_tv.sent[-1] == launch_message(zenboard.APP_ID)
    assert zb.show[tv_id]["auto_off"] is False and tv_id not in zb.timers
    await tv.send_json({"id": 5, "type": "zenboard/doorbell/dismiss"})
    while (reply := await tv.receive_json())["id"] != 5:  # profile events arrive in between
        pass
    assert reply["success"]
    assert tv_id not in zb.show

    # Case off: nothing happens.
    await admin.send_json({"id": 6, "type": "zenboard/update", "tv": tv_id, "calls": [{**door, "when_on": False}]})
    assert (await admin.receive_json())["success"]
    hass.states.async_set("binary_sensor.bell", "off")
    hass.states.async_set("binary_sensor.bell", "on")
    await hass.async_block_till_done()
    assert tv_id not in zb.show

    assert await hass.config_entries.async_unload(entry.entry_id)


async def test_power_switch_remote_and_net(hass, hass_client_no_auth, hass_ws_client, fake_tv):
    from custom_components.zenboard.logic import key_message

    entry = await _setup(hass)
    admin = await hass_ws_client(hass)
    tv_id, token = await _link(await hass_client_no_auth(), admin)
    await hass.async_block_till_done()
    await admin.send_json({"id": 2, "type": "zenboard/tvs"})
    power = (await admin.receive_json())["result"][0]["power"]
    assert power and hass.states.get(power).state == "off"  # nothing answers

    fake_tv.wakes_it = True
    await hass.services.async_call("switch", "turn_on", {"entity_id": power}, blocking=True)
    assert fake_tv.wakes == 1 and hass.states.get(power).state == "on"

    await admin.send_json({"id": 3, "type": "zenboard/tvs"})
    remote = (await admin.receive_json())["result"][0]["remote"]
    assert remote == f"remote.{tv_id}_remote"
    send = lambda command, **kw: hass.services.async_call(  # noqa: E731
        "remote", "send_command", {"entity_id": remote, "command": command, **kw}, blocking=True)
    await send("KEY_VOLUP")
    assert fake_tv.sent[-1] == key_message("KEY_VOLUP")
    await send(["play_back", "1"], num_repeats=2, delay_secs=0)  # bare names work; the list is one press each repeat
    assert fake_tv.sent[-2:] == [key_message("KEY_PLAY_BACK"), key_message("KEY_1")]
    with pytest.raises(ValueError):
        await send("volume up!")
    fake_tv.refuse = True
    with pytest.raises(HomeAssistantError):
        await send("KEY_MUTE")
    assert "token" not in zb_tv(hass, tv_id)
    fake_tv.refuse = False

    fake_tv.drops, sent = 1, len(fake_tv.sent)
    await hass.services.async_call("switch", "turn_off", {"entity_id": power}, blocking=True)
    assert fake_tv.sent[sent:] == [key_message("KEY_POWER")] * 2 and hass.states.get(power).state == "off"

    # The TV app tells where it is and its MACs (a TV moves between Wi-Fi and cable).
    tv = await hass_ws_client(hass, access_token=token)
    await tv.send_json({"id": 1, "type": "zenboard/net", "ip": "192.0.2.7", "macs": ["00-11-22-33-44-66", "bad", ""]})
    assert (await tv.receive_json())["success"]
    assert zb_tv(hass, tv_id)["ips"][0] == "192.0.2.7"
    assert zb_tv(hass, tv_id)["macs"] == ["00:11:22:33:44:66", "00:11:22:33:44:55"]
    await tv.send_json({"id": 2, "type": "zenboard/net", "ip": "nope", "macs": []})
    assert not (await tv.receive_json())["success"]

    # A TV linked before Zen Board kept MACs: another integration's device at its address gives them.
    from pytest_homeassistant_custom_component.common import MockConfigEntry

    from homeassistant.helpers import device_registry as dr

    zb_tv(hass, tv_id)["macs"] = []
    other = MockConfigEntry(domain="other", data={"host": "192.0.2.7"})
    other.add_to_hass(hass)
    dr.async_get(hass).async_get_or_create(config_entry_id=other.entry_id,
                                           connections={(dr.CONNECTION_NETWORK_MAC, "00:11:22:33:44:77")})
    assert hass.data["zenboard"].known_macs(tv_id) == ["00:11:22:33:44:77"]

    await tv.close()  # unlinking revokes its token: an open socket would leave its heartbeat timer behind
    await hass.async_block_till_done()
    await admin.send_json({"id": 6, "type": "zenboard/unlink", "tv": tv_id})
    assert (await admin.receive_json())["success"]
    await hass.async_block_till_done()
    assert hass.states.get(power) is None
    await admin.close()
    assert await hass.config_entries.async_unload(entry.entry_id)


def zb_tv(hass, tv_id):
    return hass.data["zenboard"].tvs[tv_id]


async def _doorbell_tv(hass, hass_client_no_auth, hass_ws_client, minutes=2):
    """A linked TV with the Dashboard Call "Doorbell" set up. Returns (zb, tv_id, tv ws)."""
    await _setup(hass)
    admin = await hass_ws_client(hass)
    tv_id, token = await _link(await hass_client_no_auth(), admin)
    tv = await hass_ws_client(hass, access_token=token)
    door = {"name": "Doorbell", "entity": "binary_sensor.bell", "dashboard": "zenboard-door",
            "minutes": minutes, "when_off": True, "when_on": True}
    box = {**door, "name": "Mailbox", "entity": "", "dashboard": "zenboard-box", "minutes": 7}
    await admin.send_json({"id": 3, "type": "zenboard/update", "tv": tv_id, "calls": [door, box]})
    assert (await admin.receive_json())["success"]
    return hass.data["zenboard"], tv_id, tv


async def test_no_false_warning_when_the_app_cannot_subscribe(hass, hass_client_no_auth, hass_ws_client, caplog, fake_tv):
    """After an HA restart the app's subscription can fail for good; its profile read still proves it shows the dashboard."""
    import custom_components.zenboard as zenboard

    zb, tv_id, tv = await _doorbell_tv(hass, hass_client_no_auth, hass_ws_client)
    zenboard.LAUNCH_EVERY, zenboard.LAUNCH_TRIES = 0.05, 10  # the read below lands well inside this window
    fake_tv.on = True
    await zb.call(tv_id, "Doorbell")
    await tv.send_json({"id": 1, "type": "zenboard/profile"})  # no subscription: `connected` stays false
    assert (await tv.receive_json())["result"]["doorbell"] == "zenboard-door"
    await hass.async_block_till_done()
    assert not zb.connected(tv_id) and "did not connect" not in caplog.text

    zb.dismiss(tv_id)  # nobody reads the doorbell profile this time: the warning is right
    await zb.call(tv_id, "Doorbell")
    await hass.async_block_till_done()
    assert "did not connect" in caplog.text


async def test_second_ring_restarts_the_timer(hass, hass_client_no_auth, hass_ws_client, fake_tv):
    import custom_components.zenboard as zenboard

    zenboard.LAUNCH_EVERY, zenboard.LAUNCH_TRIES = 0, 2
    zb, tv_id, tv = await _doorbell_tv(hass, hass_client_no_auth, hass_ws_client)
    await zb.call(tv_id, "Doorbell")
    first = zb.timers[tv_id]
    fake_tv.on = True  # it woke up: the second ring must still keep case A
    with patch.object(zb, "_timer", wraps=zb._timer) as timer:
        await zb.call(tv_id, "Doorbell")
    assert timer.call_args.args[:2] == (tv_id, 120) and zb.timers[tv_id] is not first
    assert zb.show[tv_id]["auto_off"] is True


async def test_alert_ends_when_the_tv_is_switched_off(hass, hass_client_no_auth, hass_ws_client, fake_tv):
    import custom_components.zenboard as zenboard

    zenboard.LAUNCH_EVERY, zenboard.LAUNCH_TRIES = 0, 2
    zb, tv_id, tv = await _doorbell_tv(hass, hass_client_no_auth, hass_ws_client)
    await hass.async_block_till_done()
    fake_tv.on = True
    await zb.call(tv_id, "Doorbell")  # case B: the TV was on
    assert zb.show[tv_id]["auto_off"] is False
    await hass.services.async_call("switch", "turn_off", {"entity_id": zb.power_entity(tv_id)}, blocking=True)
    assert tv_id not in zb.show  # no stale alert after the power switch

    # The TV went off by other means (remote): the next ring still turns it off at the end.
    fake_tv.on = True
    await zb.call(tv_id, "Doorbell")
    fake_tv.on = False
    await zb.call(tv_id, "Doorbell")
    assert zb.show[tv_id]["auto_off"] is True


async def test_newest_call_wins_and_the_action(hass, hass_client_no_auth, hass_ws_client, fake_tv):
    """A second Dashboard Call replaces the first one on screen, with its own countdown; the action calls by name."""
    import custom_components.zenboard as zenboard
    from homeassistant.exceptions import ServiceValidationError

    zenboard.LAUNCH_EVERY, zenboard.LAUNCH_TRIES = 0, 2
    zb, tv_id, tv = await _doorbell_tv(hass, hass_client_no_auth, hass_ws_client)
    await zb.call(tv_id, "Doorbell")
    fake_tv.on = True  # it woke up
    with patch.object(zb, "_timer", wraps=zb._timer) as timer:
        await hass.services.async_call("zenboard", "call_dashboard", {"name": "mailbox"}, blocking=True)
    assert zb.show[tv_id] == {"name": "Mailbox", "dashboard": "zenboard-box", "auto_off": True}
    assert timer.call_args.args[:2] == (tv_id, 7 * 60)
    assert zb.profile(tv_id)["doorbell"] == "zenboard-box"  # the TV app's 0.5.0 field
    with pytest.raises(ServiceValidationError):
        await hass.services.async_call("zenboard", "call_dashboard", {"name": "Nope"}, blocking=True)


async def test_rename_keeps_the_call_on_screen(hass, hass_client_no_auth, hass_ws_client, fake_tv):
    """Renaming the call on screen moves its "on screen now" badge to the new name."""
    import custom_components.zenboard as zenboard

    zenboard.LAUNCH_EVERY, zenboard.LAUNCH_TRIES = 0, 2
    zb, tv_id, _ = await _doorbell_tv(hass, hass_client_no_auth, hass_ws_client)
    await zb.call(tv_id, "Mailbox")
    calls = [dict(c) for c in zb.tvs[tv_id]["calls"]]
    calls[1]["name"] = "Parcel box"
    admin = await hass_ws_client(hass)
    await admin.send_json({"id": 1, "type": "zenboard/update", "tv": tv_id, "calls": calls})
    assert (await admin.receive_json())["success"]
    assert zb.show[tv_id]["name"] == "Parcel box"
    assert zb.public(tv_id)["showing"] == "Parcel box"


async def test_doorbell_of_0_5_0_becomes_a_dashboard_call(hass, hass_storage):
    """An upgrade keeps the one doorbell of 0.5.0 working, as the Dashboard Call "Doorbell"."""
    door = {"entity": "binary_sensor.bell", "dashboard": "zenboard-den-doorbell", "minutes": 4,
            "when_off": True, "when_on": False}
    hass_storage["zenboard.tvs"] = {"version": 1, "key": "zenboard.tvs", "data": {"tvs": {"den": {
        "name": "Den", "user_id": "u", "linked_at": "2026-01-01T00:00:00", "profile": {}, "overrides": {},
        "dashboard": "zenboard-den", "doorbell": door}}}}
    await _setup(hass)
    zb = hass.data["zenboard"]
    assert zb.tvs["den"]["calls"] == [{"name": "Doorbell", **door}] and "doorbell" not in zb.tvs["den"]
    with patch.object(zb, "call") as call:
        hass.states.async_set("binary_sensor.bell", "off")
        hass.states.async_set("binary_sensor.bell", "on")
        await hass.async_block_till_done()
    call.assert_called_once_with("den", "Doorbell")


async def test_dashboards_zen_board_created_are_recorded(hass, hass_storage, hass_ws_client):
    """An upgrade marks the dashboards Zen Board named itself; a dashboard the user picked stays theirs."""
    hass_storage["zenboard.tvs"] = {"version": 1, "key": "zenboard.tvs", "data": {"tvs": {"den_tv": {
        "name": "Den", "user_id": "u", "linked_at": "2026-01-01T00:00:00", "profile": {}, "overrides": {},
        "dashboard": "zenboard-den-tv",
        "calls": [{"name": "Door", "entity": "", "dashboard": "zenboard-den-tv-door"},
                  {"name": "Mine", "entity": "", "dashboard": "my-board"}, {"name": "None", "entity": "", "dashboard": ""}]}}}}
    await _setup(hass)
    zb = hass.data["zenboard"]
    assert zb.tvs["den_tv"]["created"] == ["zenboard-den-tv", "zenboard-den-tv-door"]
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "zenboard/update", "tv": "den_tv", "created": ["b", "a", "a"]})
    res = await ws.receive_json()
    assert res["success"] and res["result"]["created"] == ["a", "b"] == zb.tvs["den_tv"]["created"]


async def test_buttons_press_keys_and_launch_apps(hass, hass_client_no_auth, hass_ws_client, fake_tv):
    from custom_components.zenboard import APP_BUTTONS
    from custom_components.zenboard.button import APPS
    from custom_components.zenboard.logic import KEYS, key_message, launch_message
    from homeassistant.helpers import entity_registry as er

    await _setup(hass)
    admin = await hass_ws_client(hass)
    tv_id, _ = await _link(await hass_client_no_auth(), admin)  # linked after setup: the platform's hook adds them
    await hass.async_block_till_done()
    reg = er.async_get(hass)
    assert tuple(APPS) == APP_BUTTONS

    for key, name, icon, on in KEYS:
        entity_id = reg.async_get_entity_id("button", "zenboard", f"{tv_id}_key_{key.removeprefix('KEY_').lower()}")
        entry = reg.async_get(entity_id)
        assert entry and entry.disabled == (not on) and (entry.original_icon or icon) == icon
        assert hass.states.get(entity_id) is None if not on else hass.states.get(entity_id).name.endswith(name)
    vol = reg.async_get_entity_id("button", "zenboard", f"{tv_id}_key_volup")
    assert hass.states.get(vol).name == "Test TV Volume up"
    assert hass.states.get(reg.async_get_entity_id("button", "zenboard", f"{tv_id}_key_5")).name == "Test TV 5"

    fake_tv.on = True
    press = lambda e: hass.services.async_call("button", "press", {"entity_id": e}, blocking=True)  # noqa: E731
    await press(vol)
    assert fake_tv.sent[-1] == key_message("KEY_VOLUP")
    for app, (_, _, app_id) in APPS.items():
        await press(reg.async_get_entity_id("button", "zenboard", f"{tv_id}_app_{app}"))
        assert fake_tv.sent[-1] == (key_message(app_id) if app_id.startswith("KEY_") else launch_message(app_id))
    await admin.send_json({"id": 9, "type": "zenboard/tvs"})
    assert (await admin.receive_json())["result"][0]["apps"] == {
        a: reg.async_get_entity_id("button", "zenboard", f"{tv_id}_app_{a}") for a in APP_BUTTONS}

    fake_tv.refuse = True
    with pytest.raises(HomeAssistantError):
        await press(vol)


async def test_rename_follows_device_and_optionally_ids(hass, hass_client_no_auth, hass_ws_client):
    """The device name follows at once; IDs built from the old name move only when asked, customised or taken ones stay."""
    from homeassistant.helpers import entity_registry as er

    await _setup(hass)
    admin = await hass_ws_client(hass)
    tv_id, _ = await _link(await hass_client_no_auth(), admin)
    reg = er.async_get(hass)
    reg.async_update_entity("button.test_tv_netflix", new_entity_id="button.my_netflix")  # customised by the user
    reg.async_update_entity("button.test_tv_5", aliases={"TV cinco"})
    reg.async_update_entity_options("button.test_tv_5", "conversation", {"should_expose": True})
    reg.async_get_or_create("button", "other", "x", suggested_object_id="renamed_tv_apps")  # the new ID is taken

    async def update(i, **kw):
        await admin.send_json({"id": i, "type": "zenboard/update", "tv": tv_id, **kw})
        assert (await admin.receive_json())["success"]

    await update(2, name="Other name")  # without rename_ids: only the device
    assert reg.async_get("button.test_tv_5")
    await update(3, name="Renamed TV", rename_ids=True)
    assert hass.data["zenboard"].tvs[tv_id]["name"] == "Renamed TV"
    from homeassistant.helpers import device_registry as dr
    assert {d.name for d in dr.async_entries_for_config_entry(dr.async_get(hass), hass.config_entries.async_entries("zenboard")[0].entry_id) if ("zenboard", tv_id) in d.identifiers} == {"Renamed TV"}
    assert reg.async_get("button.test_tv_5") is None
    five = reg.async_get("button.renamed_tv_5")
    assert five.aliases == {"TV cinco"} and five.options["conversation"]["should_expose"]
    assert reg.async_get("switch.renamed_tv_power") and reg.async_get("remote.renamed_tv_remote")
    assert reg.async_get("button.my_netflix")  # customised: left alone
    assert reg.async_get("button.test_tv_apps")  # target taken: skipped


async def test_media_player_maps_services_to_keys_and_apps(hass, hass_client_no_auth, hass_ws_client, fake_tv):
    from custom_components.zenboard.button import APPS
    from custom_components.zenboard.logic import key_message, launch_message
    from homeassistant.components.media_player import MediaPlayerEntityFeature as F
    from homeassistant.helpers import entity_registry as er

    await _setup(hass)
    admin = await hass_ws_client(hass)
    tv_id, _ = await _link(await hass_client_no_auth(), admin)
    await hass.async_block_till_done()
    entity_id = er.async_get(hass).async_get_entity_id("media_player", "zenboard", f"{tv_id}_media_player")
    assert entity_id == "media_player.test_tv"  # named after the device, nothing appended
    await admin.send_json({"id": 90, "type": "zenboard/tvs"})
    assert (await admin.receive_json())["result"][0]["media_player"] == entity_id  # the Remote tab's media player row
    state = hass.states.get(entity_id)
    assert state.state == "off"
    assert state.attributes["supported_features"] == (
        F.TURN_ON | F.TURN_OFF | F.VOLUME_STEP | F.VOLUME_MUTE | F.PLAY | F.PAUSE | F.STOP | F.NEXT_TRACK
        | F.PREVIOUS_TRACK | F.SELECT_SOURCE)  # no VOLUME_SET: the volume cannot be read back
    assert state.attributes["source_list"] == [name for name, _, _ in APPS.values()]

    fake_tv.on, fake_tv.wakes_it = True, True
    await hass.services.async_call("media_player", "turn_on", {"entity_id": entity_id}, blocking=True)
    assert hass.states.get(entity_id).state == "playing"  # on: Assist's pause and next only match a playing player
    call = lambda service, **data: hass.services.async_call(  # noqa: E731
        "media_player", service, {"entity_id": entity_id, **data}, blocking=True)
    for service, key, data in (
            ("volume_up", "KEY_VOLUP", {}), ("volume_down", "KEY_VOLDOWN", {}),
            ("volume_mute", "KEY_MUTE", {"is_volume_muted": True}), ("media_play", "KEY_PLAY", {}),
            ("media_pause", "KEY_PAUSE", {}), ("media_stop", "KEY_STOP", {}),
            ("media_next_track", "KEY_CHUP", {}), ("media_previous_track", "KEY_CHDOWN", {})):
        await call(service, **data)
        assert fake_tv.sent[-1] == key_message(key), service
    await call("select_source", source="Netflix")
    assert fake_tv.sent[-1] == launch_message(APPS["netflix"][2])
    await call("select_source", source="Apps")
    assert fake_tv.sent[-1] == key_message("KEY_APPS")
    with pytest.raises(Exception):  # not in source_list: refused by the service schema or the entity
        await call("select_source", source="Nope")
    await hass.services.async_call("media_player", "turn_off", {"entity_id": entity_id}, blocking=True)
    assert hass.states.get(entity_id).state == "off"

    fake_tv.refuse = True
    with pytest.raises(HomeAssistantError):
        await call("volume_up")
