"""Pure Zen Board logic (no Home Assistant imports), so it runs under plain pytest."""

from __future__ import annotations

import re
import secrets
import unicodedata
from dataclasses import dataclass, field

# No 0/O, 1/I/L: the code is read off a TV across the room.
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LEN = 6
CODE_TTL = 600  # seconds the TV code is valid
PICKUP_TTL = 120  # seconds the TV has to fetch its token after the user typed the code
MAX_PENDING = 20
MAX_PENDING_PER_IP = 3
MAX_BAD_CODES = 5  # wrong codes typed in a row before linking is locked
LOCK_SECONDS = 60
PROTOCOL = 1  # TV <-> integration protocol; bump on breaking changes (docs/link-protocol.md)

DEFAULT_CARDS = [
    "heading", "tile", "entities", "button", "glance", "grid",
    "thermostat", "picture-entity", "markdown",
]
DEFAULTS = {
    "resolution": [1920, 1080],
    "zoom": 1.0,
    "safe_area": 0.05,
    "max_live_video": 1,
    "fill_width": True,  # sections share the whole usable width instead of HA's 500 px column cap
    "cards": DEFAULT_CARDS,
}


class LinkError(Exception):
    """Reason is a short code the panel translates: bad_code, locked, busy."""


def new_code() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(CODE_LEN))


def normalize_code(text: str) -> str:
    return re.sub(r"[\s-]", "", text or "").upper()


@dataclass
class Pending:
    pair_id: str
    secret: str
    code: str
    ip: str
    device_id: str
    name: str
    profile: dict
    expires: float
    result: dict | None = None  # set once the user typed the code


@dataclass
class Pairing:
    """Codes waiting to be typed in the panel. In memory only: a HA restart drops them."""

    pending: dict[str, Pending] = field(default_factory=dict)
    bad_codes: int = 0
    locked_until: float = 0.0

    def _expire(self, now: float) -> None:
        for pid in [p.pair_id for p in self.pending.values() if p.expires <= now]:
            del self.pending[pid]

    def start(self, ip: str, device_id: str, name: str, profile: dict, now: float) -> Pending:
        self._expire(now)
        mine = sorted((p for p in self.pending.values() if p.ip == ip), key=lambda p: p.expires)
        # A TV that restarts asks again: drop its oldest code instead of refusing it.
        while len(mine) >= MAX_PENDING_PER_IP:
            del self.pending[mine.pop(0).pair_id]
        if len(self.pending) >= MAX_PENDING:
            raise LinkError("busy")
        used = {p.code for p in self.pending.values()}
        code = new_code()
        while code in used:
            code = new_code()
        p = Pending(
            pair_id=secrets.token_urlsafe(16), secret=secrets.token_urlsafe(32), code=code,
            ip=ip, device_id=device_id, name=name, profile=profile, expires=now + CODE_TTL,
        )
        self.pending[p.pair_id] = p
        return p

    def poll(self, pair_id: str, secret: str, now: float) -> dict:
        """TV side. The token is handed out once, then the pending entry is gone."""
        self._expire(now)
        p = self.pending.get(pair_id)
        if p is None or not secrets.compare_digest(p.secret, secret):
            return {"status": "expired"}
        if p.result is None:
            return {"status": "pending", "expires_in": int(p.expires - now)}
        del self.pending[pair_id]
        return {"status": "linked", **p.result}

    def claim(self, code: str, now: float) -> Pending:
        """Panel side: the code the user typed. Raises LinkError."""
        self._expire(now)
        if now < self.locked_until:
            raise LinkError("locked")
        code = normalize_code(code)
        p = next((p for p in self.pending.values() if p.result is None and p.code == code), None)
        if p is None:
            self.bad_codes += 1
            if self.bad_codes >= MAX_BAD_CODES:
                self.bad_codes = 0
                self.locked_until = now + LOCK_SECONDS
            raise LinkError("bad_code")
        self.bad_codes = 0
        return p

    def complete(self, p: Pending, result: dict, now: float) -> None:
        p.result = result
        p.expires = now + PICKUP_TTL


def _num(v, lo, hi, kind=float):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
        raise ValueError(f"out of range {lo}..{hi}: {v!r}")
    return kind(v)


def clean_profile(raw) -> dict:
    """What the TV reports, from an unauthenticated request: keep only known, bounded fields."""
    if not isinstance(raw, dict):
        raise ValueError("profile is not an object")
    out = {}
    for key in ("model", "tizen", "firmware"):
        if key in raw:
            out[key] = str(raw[key])[:64]
    if raw.get("link") in ("wired", "wireless"):  # same words as Samsung's :8001 `networkType`
        out["link"] = raw["link"]
    if "chromium" in raw:
        out["chromium"] = _num(raw["chromium"], 1, 999, int)
    if "resolution" in raw:
        r = raw["resolution"]
        if not isinstance(r, list) or len(r) != 2:
            raise ValueError("resolution must be [width, height]")
        out["resolution"] = [_num(r[0], 320, 7680, int), _num(r[1], 240, 4320, int)]
    if "memory_mb" in raw:
        out["memory_mb"] = _num(raw["memory_mb"], 0, 1 << 20, int)
    if "zoom" in raw:
        out["zoom"] = _num(raw["zoom"], 0.5, 4)
    if "safe_area" in raw:
        out["safe_area"] = _num(raw["safe_area"], 0, 0.2)
    if "max_live_video" in raw:
        out["max_live_video"] = _num(raw["max_live_video"], 0, 16, int)
    for key, limit in (("cards", 64), ("codecs", 32), ("badges", 16), ("header", 16)):
        if key in raw:
            v = raw[key]
            if not isinstance(v, list) or len(v) > limit:
                raise ValueError(f"{key} must be a list of up to {limit}")
            out[key] = [str(x)[:48] for x in v]
    return out


def clean_overrides(raw: dict) -> dict:
    """What the user sets in the panel. None clears an override."""
    out = {}
    for key, v in raw.items():
        if v is None:
            out[key] = None
        elif key == "zoom":
            out[key] = _num(v, 0.5, 4)
        elif key == "safe_area":
            out[key] = _num(v, 0, 0.2)
        elif key == "max_live_video":
            out[key] = _num(v, 0, 16, int)
        elif key == "fill_width":
            if not isinstance(v, bool):
                raise ValueError("fill_width must be true or false")
            out[key] = v
        elif key == "aspect":
            if not isinstance(v, str) or not re.fullmatch(r"\d{1,2}:\d{1,2}", v) or "0" in v.split(":"):
                raise ValueError("aspect as W:H, e.g. 16:9")
            out[key] = v
        else:
            raise ValueError(f"unknown field: {key}")
    return out


CALL_DEFAULT = {"name": "", "entity": "", "dashboard": "", "minutes": 5, "when_off": False, "when_on": False}
# Entity domains a Dashboard Call can watch; see `called` for which change calls it.
CALL_DOMAINS = ("alarm_control_panel", "binary_sensor", "event", "input_boolean", "input_button")
MAX_CALLS = 16


def clean_call(raw) -> dict:
    """One Dashboard Call as the user sets it in the tab. The entity is optional: without one,
    only the `zenboard.call_dashboard` action calls it. A `player` from tabs before 0.4.0 is dropped."""
    if not isinstance(raw, dict):
        raise ValueError("dashboard call is not an object")
    out = dict(CALL_DEFAULT)
    v = raw.get("name", "")
    if not isinstance(v, str) or not 1 <= len(v.strip()) <= 40:
        raise ValueError("name must be 1 to 40 characters")
    out["name"] = v.strip()
    v = raw.get("entity", "")
    if v and (not isinstance(v, str) or v.split(".")[0] not in CALL_DOMAINS):
        raise ValueError(f"entity must be a {'/'.join(CALL_DOMAINS)} entity")
    out["entity"] = v or ""
    v = raw.get("dashboard", "")
    if v and not (isinstance(v, str) and re.fullmatch(r"[a-z0-9_-]{1,64}", v)):
        raise ValueError("invalid dashboard path")
    out["dashboard"] = v or ""
    out["minutes"] = _num(raw.get("minutes", 5), 1, 120, int)
    for key in ("when_off", "when_on"):
        if not isinstance(raw.get(key, False), bool):
            raise ValueError(f"{key} must be true or false")
        out[key] = raw.get(key, False)
    return out


def clean_calls(raw) -> list[dict]:
    """The TV's list of Dashboard Calls; names are unique per TV (the action calls them by name)."""
    if not isinstance(raw, list) or len(raw) > MAX_CALLS:
        raise ValueError(f"calls must be a list of up to {MAX_CALLS}")
    out = [clean_call(c) for c in raw]
    names = [c["name"].casefold() for c in out]
    if len(set(names)) != len(names):
        raise ValueError("two dashboard calls have the same name")
    return out


def migrate_created(tv_id: str, tv: dict) -> bool:
    """Before 0.6.1 nothing recorded who created a dashboard. The tab names its own `zenboard-<tv>[-<call>]`:
    those, among the dashboards the TV uses, count as created by Zen Board. True if the TV changed."""
    if "created" in tv:
        return False
    base = "zenboard-" + tv_id.replace("_", "-")
    used = [tv.get("dashboard")] + [c.get("dashboard") for c in tv.get("calls") or []]
    tv["created"] = sorted({p for p in used if p and (p == base or p.startswith(base + "-"))})
    return True


def migrate_doorbell(tv: dict) -> bool:
    """0.5.0 kept one `doorbell` per TV: it becomes the Dashboard Call "Doorbell". True if the TV changed."""
    if "doorbell" not in tv:
        return False
    old = tv.pop("doorbell") or {}
    # A downgrade to 0.5.0 keeps `calls`: its doorbell replaces the "Doorbell" there instead of doubling it.
    calls = [c for c in tv.get("calls") or [] if c["name"].casefold() != "doorbell"]
    if old.get("entity") or old.get("dashboard"):
        calls.insert(0, clean_call({**old, "name": "Doorbell"}))
    tv["calls"] = calls
    return True


def find_call(tv: dict, name: str) -> dict | None:
    return next((c for c in tv.get("calls") or [] if c["name"].casefold() == str(name).strip().casefold()), None)


def called(old: str | None, new: str | None, domain: str) -> bool:
    """Did this state change call the dashboard? An event or input_button calls on every new event (its state is a
    time), an alarm panel on turning `triggered`, the rest on turning `on`."""
    if new in (None, "unavailable", "unknown") or new == old:
        return False
    if domain in ("event", "input_button"):
        return True
    return new == ("triggered" if domain == "alarm_control_panel" else "on")


def clean_mac(v) -> str | None:
    """`aa:bb:cc:dd:ee:ff`, or None for anything else (Tizen reports an absent adapter as empty or all zeros)."""
    s = str(v or "").strip().lower().replace("-", ":")
    return s if re.fullmatch(r"[0-9a-f]{2}(:[0-9a-f]{2}){5}", s) and s != "00:00:00:00:00:00" else None


def remember(known, *new, limit: int = 4) -> list:
    """Newest first, no repeats, at most `limit`: a TV moves between Wi-Fi and cable, and DHCP moves it."""
    return list(dict.fromkeys([x for x in new if x] + list(known or [])))[:limit]


def powered(device: dict | None) -> bool:
    """From the TV's REST info: it answers in standby for a few seconds after turning off. Older TVs have no PowerState."""
    return device is not None and device.get("PowerState", "on") == "on"


def normalize_key(name: str) -> str:
    """`volup`, `VOLUP` and `KEY_VOLUP` all mean the Samsung key KEY_VOLUP. ValueError for anything else."""
    key = str(name).strip().upper().replace(" ", "_")
    key = key if key.startswith("KEY_") else f"KEY_{key}"
    if not re.fullmatch(r"KEY_[A-Z0-9_]{1,30}", key):
        raise ValueError(f"invalid key name: {name!r}")
    return key


# The remote keys Assist can press as `button` entities: (key, name, mdi icon, on by default). The first ones are the
# Remote tab's (www/zenboard-remote.js; a test keeps them in step); the rest are the extra keys of docs/remote.md.
KEYS = (
    ("KEY_VOLUP", "Volume up", "mdi:volume-plus", True),
    ("KEY_VOLDOWN", "Volume down", "mdi:volume-minus", True),
    ("KEY_MUTE", "Mute", "mdi:volume-mute", True),
    ("KEY_CHUP", "Channel up", "mdi:chevron-up-circle-outline", True),
    ("KEY_CHDOWN", "Channel down", "mdi:chevron-down-circle-outline", True),
    ("KEY_UP", "Up", "mdi:arrow-up-bold", True),
    ("KEY_DOWN", "Down", "mdi:arrow-down-bold", True),
    ("KEY_LEFT", "Left", "mdi:arrow-left-bold", True),
    ("KEY_RIGHT", "Right", "mdi:arrow-right-bold", True),
    ("KEY_ENTER", "OK", "mdi:checkbox-blank-circle-outline", True),
    ("KEY_RETURN", "Back", "mdi:keyboard-return", True),
    ("KEY_HOME", "Home", "mdi:home", True),
    ("KEY_PLAY_BACK", "Play pause", "mdi:play-pause", True),
    ("KEY_GUIDE", "Guide", "mdi:television-guide", True),
    *((f"KEY_{d}", str(d), f"mdi:numeric-{d}", True) for d in range(10)),
    ("KEY_MENU", "Menu", "mdi:menu", False),
    ("KEY_SOURCE", "Source", "mdi:video-input-hdmi", False),
    ("KEY_INFO", "Info", "mdi:information-outline", False),
    ("KEY_PLAY", "Play", "mdi:play", False),
    ("KEY_PAUSE", "Pause", "mdi:pause", False),
    ("KEY_REWIND", "Rewind", "mdi:rewind", False),
    ("KEY_FF", "Fast forward", "mdi:fast-forward", False),
    ("KEY_STOP", "Stop", "mdi:stop", False),
    ("KEY_RED", "Red", "mdi:square-rounded", False),
    ("KEY_GREEN", "Green", "mdi:square-rounded", False),
    ("KEY_YELLOW", "Yellow", "mdi:square-rounded", False),
    ("KEY_CYAN", "Blue", "mdi:square-rounded", False),
)


def key_message(key: str) -> dict:
    return {"method": "ms.remote.control",
            "params": {"Cmd": "Click", "DataOfCmd": key, "Option": "false", "TypeOfRemote": "SendRemoteKey"}}


def launch_message(app_id: str) -> dict:
    return {"method": "ms.channel.emit",
            "params": {"event": "ed.apps.launch", "to": "host", "data": {"appId": app_id, "action_type": "DEEP_LINK"}}}


def magic_packet(mac: str) -> bytes:
    return b"\xff" * 6 + bytes.fromhex(mac.replace(":", "")) * 16


def effective_profile(profile: dict, overrides: dict) -> dict:
    """Defaults < what the TV reported < what the user set."""
    out = {**DEFAULTS, **profile}
    for key in ("zoom", "safe_area", "fill_width", "max_live_video"):
        if overrides.get(key) is not None:
            out[key] = overrides[key]
    if overrides.get("aspect"):
        w = out["resolution"][0]
        aw, ah = (int(x) for x in overrides["aspect"].split(":"))
        out["resolution"] = [w, round(w * ah / aw)]
    return out


def slugify(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "_", s).strip("_")[:32] or "tv"


def unique_slug(name: str, taken) -> str:
    base = slug = slugify(name)
    n = 2
    while slug in taken:
        slug = f"{base}_{n}"
        n += 1
    return slug
