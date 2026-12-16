"""Plain pytest for the pure part (no Home Assistant needed): python -m pytest integration/tests"""

import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parents[2] / "custom_components" / "zenboard"))
import logic as L  # noqa: E402


def test_code_shape():
    for _ in range(200):
        c = L.new_code()
        assert len(c) == 6 and set(c) <= set(L.ALPHABET)
    assert L.normalize_code(" abc-d e f ") == "ABCDEF"


def test_full_link_round_trip():
    pr = L.Pairing()
    p = pr.start("10.0.0.5", "duid1", "Living room", {}, now=0)
    assert pr.poll(p.pair_id, p.secret, now=1)["status"] == "pending"
    assert pr.poll(p.pair_id, "wrong", now=1) == {"status": "expired"}
    got = pr.claim(p.code.lower()[:3] + "-" + p.code[3:], now=2)
    assert got is p
    pr.complete(p, {"token": "t"}, now=2)
    with pytest.raises(L.LinkError):  # a used code cannot be typed again
        pr.claim(p.code, now=3)
    assert pr.poll(p.pair_id, p.secret, now=3) == {"status": "linked", "token": "t"}
    assert pr.poll(p.pair_id, p.secret, now=4) == {"status": "expired"}  # handed out once


def test_code_expires():
    pr = L.Pairing()
    p = pr.start("ip", "d", "n", {}, now=0)
    with pytest.raises(L.LinkError, match="bad_code"):
        pr.claim(p.code, now=L.CODE_TTL + 1)
    assert pr.poll(p.pair_id, p.secret, now=L.CODE_TTL + 1)["status"] == "expired"


def test_token_pickup_window():
    pr = L.Pairing()
    p = pr.start("ip", "d", "n", {}, now=0)
    pr.complete(pr.claim(p.code, now=590), {"token": "t"}, now=590)
    assert pr.poll(p.pair_id, p.secret, now=650)["status"] == "linked"  # past CODE_TTL, inside pickup


def test_lock_after_bad_codes():
    pr = L.Pairing()
    p = pr.start("ip", "d", "n", {}, now=0)
    for _ in range(L.MAX_BAD_CODES):
        with pytest.raises(L.LinkError, match="bad_code"):
            pr.claim("ZZZZZZ" if p.code != "ZZZZZZ" else "YYYYYY", now=1)
    with pytest.raises(L.LinkError, match="locked"):
        pr.claim(p.code, now=2)  # even the right code, while locked
    assert pr.claim(p.code, now=2 + L.LOCK_SECONDS) is p


def test_pending_limits():
    pr = L.Pairing()
    first = pr.start("ip1", "d", "n", {}, now=0)
    for i in range(L.MAX_PENDING_PER_IP):
        pr.start("ip1", "d", "n", {}, now=i + 1)
    assert first.pair_id not in pr.pending  # oldest of that IP dropped
    assert sum(p.ip == "ip1" for p in pr.pending.values()) == L.MAX_PENDING_PER_IP
    for i in range(L.MAX_PENDING - L.MAX_PENDING_PER_IP):
        pr.start(f"other{i}", "d", "n", {}, now=10)
    with pytest.raises(L.LinkError, match="busy"):
        pr.start("new", "d", "n", {}, now=10)


def test_clean_profile_bounds():
    raw = {"model": "QN55Q80R", "chromium": 63, "resolution": [1920, 1080], "evil": "x",
           "cards": ["tile"], "zoom": 1.25, "badges": ["entity"], "header": ["markdown"]}
    assert L.clean_profile(raw) == {"model": "QN55Q80R", "chromium": 63, "resolution": [1920, 1080],
                                    "cards": ["tile"], "zoom": 1.25, "badges": ["entity"], "header": ["markdown"]}
    for bad in ({"resolution": [1, 1]}, {"zoom": 100}, {"chromium": True}, {"cards": "tile"},
                {"resolution": "1920x1080"}, [], {"cards": ["x"] * 65}, {"badges": "entity"}):
        with pytest.raises(ValueError):
            L.clean_profile(bad)


def test_clean_profile_link():
    assert L.clean_profile({"link": "wired"}) == {"link": "wired"}
    assert L.clean_profile({"link": "wireless"}) == {"link": "wireless"}
    assert L.clean_profile({"link": "lte"}) == {}  # unknown values are dropped, the tab shows "unknown"


def test_effective_profile_and_overrides():
    prof = {"resolution": [1920, 1080], "zoom": 1.0}
    assert L.effective_profile(prof, {})["safe_area"] == 0.05  # default
    eff = L.effective_profile(prof, {"zoom": 1.5, "safe_area": None, "aspect": "21:9"})
    assert eff["zoom"] == 1.5 and eff["resolution"] == [1920, 823] and eff["safe_area"] == 0.05
    assert L.clean_overrides({"aspect": "16:9", "zoom": None}) == {"aspect": "16:9", "zoom": None}
    assert eff["fill_width"] is True  # on by default
    assert L.effective_profile(prof, L.clean_overrides({"fill_width": False}))["fill_width"] is False
    assert L.effective_profile(prof, L.clean_overrides({"max_live_video": 4}))["max_live_video"] == 4
    for bad in ({"aspect": "16x9"}, {"aspect": "0:9"}, {"zoom": 9}, {"other": 1}, {"fill_width": 0}):
        with pytest.raises(ValueError):
            L.clean_overrides(bad)


def test_slugs():
    assert L.slugify("Living Room") == "living_room"
    assert L.slugify("Crème Brûlée!") == "creme_brulee"  # lang-ok: accents on purpose
    assert L.slugify("***") == "tv"
    assert L.unique_slug("Den", {"den", "den_2"}) == "den_3"


def test_clean_calls():
    c = L.clean_call({"player": "media_player.tv", "name": " Mailbox ", "entity": "binary_sensor.box",
                      "dashboard": "zenboard-box", "minutes": 3, "when_off": True})
    assert c == {"name": "Mailbox", "entity": "binary_sensor.box", "dashboard": "zenboard-box",
                 "minutes": 3, "when_off": True, "when_on": False}  # `player` (tabs before 0.4.0) is dropped
    assert L.clean_call({"name": "Voice"}) == {**L.CALL_DEFAULT, "name": "Voice"}  # no entity: the action calls it
    assert L.clean_call({"name": "Alarm", "entity": "alarm_control_panel.home"})["entity"] == "alarm_control_panel.home"
    for bad in ({"name": "x", "entity": "switch.x"}, {"name": "x", "dashboard": "../x"}, {"name": "x", "minutes": 0},
                {"name": "x", "minutes": True}, {"name": "x", "when_on": "yes"}, {}, {"name": " "}, {"name": "x" * 41}, []):
        with pytest.raises(ValueError):
            L.clean_call(bad)
    assert L.clean_calls([]) == []
    with pytest.raises(ValueError):
        L.clean_calls([{"name": "Box"}, {"name": "box"}])  # the action finds them by name
    with pytest.raises(ValueError):
        L.clean_calls([{"name": str(i)} for i in range(L.MAX_CALLS + 1)])
    assert L.find_call({"calls": [c]}, "mailbox ") is c and L.find_call({}, "Mailbox") is None


def test_migrate_doorbell():
    door = {"entity": "binary_sensor.bell", "dashboard": "zenboard-den-doorbell", "minutes": 4, "when_off": True, "when_on": True}
    tv = {"name": "Den", "doorbell": door}
    assert L.migrate_doorbell(tv) and "doorbell" not in tv
    assert tv["calls"] == [{"name": "Doorbell", **door}]
    assert not L.migrate_doorbell(tv)  # once
    tv = {"doorbell": {"entity": "", "dashboard": "", "minutes": 5, "when_off": False, "when_on": False}}
    assert L.migrate_doorbell(tv) and tv == {"calls": []}  # never set up: nothing to keep
    box = {**door, "name": "Mailbox"}
    tv = {"doorbell": {**door, "minutes": 9}, "calls": [{"name": "Doorbell", **door}, box]}  # back from a 0.5.0 downgrade
    assert L.migrate_doorbell(tv) and tv["calls"] == [{"name": "Doorbell", **door, "minutes": 9}, box]


def test_tv_power_helpers():
    assert L.clean_mac("00-11-22-33-44-AA") == "00:11:22:33:44:aa"
    assert [L.clean_mac(v) for v in ("", None, "00:00:00:00:00:00", "00:11:22:33:44", "zz:11:22:33:44:55")] == [None] * 5
    assert L.remember(["b", "c"], "a", None, "c") == ["a", "c", "b"]
    assert L.remember(["1", "2", "3", "4"], "5") == ["5", "1", "2", "3"]
    assert L.powered({"PowerState": "on"}) and L.powered({}) and not L.powered({"PowerState": "standby"})
    assert not L.powered(None)
    assert L.magic_packet("00:11:22:33:44:55") == b"\xff" * 6 + bytes([0, 0x11, 0x22, 0x33, 0x44, 0x55]) * 16
    assert L.key_message("KEY_POWER")["params"]["DataOfCmd"] == "KEY_POWER"
    assert [L.normalize_key(k) for k in ("volup", "KEY_VOLUP", " Vol Up ", "5")] == ["KEY_VOLUP", "KEY_VOLUP", "KEY_VOL_UP", "KEY_5"]
    for bad in ("", "KEY_", "a-b", "KEY_" + "X" * 31):
        with pytest.raises(ValueError):
            L.normalize_key(bad)
    assert L.launch_message("A.b")["params"]["data"]["appId"] == "A.b"


def test_called_on_the_right_changes():
    assert L.called("off", "on", "binary_sensor")
    assert not L.called("on", "off", "binary_sensor")
    assert not L.called("off", "unavailable", "binary_sensor")
    assert not L.called("unavailable", "off", "binary_sensor")
    assert L.called(None, "on", "input_boolean")
    # An event entity's (or input_button's) state is the time of its last event: every new one calls.
    assert L.called("2026-01-01T10:00:00", "2026-01-01T10:00:09", "event")
    assert L.called("2026-01-01T10:00:00", "2026-01-01T10:00:09", "input_button")
    assert not L.called("unknown", "unknown", "event")
    assert not L.called("2026-01-01T10:00:00", "unavailable", "event")
    assert L.called("armed_away", "triggered", "alarm_control_panel")
    assert not L.called("disarmed", "armed_away", "alarm_control_panel")


def test_migrate_created_marks_only_dashboards_zen_board_named():
    tv = {"dashboard": "zenboard-den-tv", "calls": [{"dashboard": "zenboard-den-tv-door"}, {"dashboard": "my-board"}, {}]}
    assert L.migrate_created("den_tv", tv) and tv["created"] == ["zenboard-den-tv", "zenboard-den-tv-door"]
    assert not L.migrate_created("den_tv", tv)


def test_keys_cover_the_remote_tab_and_the_docs():
    keys = [k for k, *_ in L.KEYS]
    assert len(set(keys)) == len(keys) and all(L.normalize_key(k) == k for k in keys)
    assert len({n for _, n, *_ in L.KEYS if n not in ("Red", "Green", "Yellow", "Blue")}) == len(L.KEYS) - 4  # readable, unique names
    enabled = {k for k, _, _, on in L.KEYS if on}
    js = (Path(__file__).parents[2] / "custom_components/zenboard/www/zenboard-remote.js").read_text(encoding="utf-8")
    tab = set(re.findall(r'key: "(KEY_\w+)"', js)) | {f"KEY_{d}" for d in range(10)}  # the digits are built in a loop
    assert tab == enabled  # the Remote tab's keys are exactly the ones on by default
    docs = (Path(__file__).parents[2] / "docs/remote.md").read_text(encoding="utf-8")
    assert set(re.findall(r"KEY_[A-Z]+\b", docs)) - {"KEY_POWER", "KEY_APPS"} <= set(keys)  # KEY_APPS is the Apps app button
