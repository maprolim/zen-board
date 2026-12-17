"""Zen Board: sidebar panel, TV link by code, TV profiles and the TV view for the native editor."""

from __future__ import annotations

import asyncio
import inspect
import json
import logging
import socket
import time
from datetime import timedelta
from ipaddress import ip_address, ip_network
from pathlib import Path

import aiohttp
import voluptuous as vol

from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.auth.models import TOKEN_TYPE_LONG_LIVED_ACCESS_TOKEN
from homeassistant.components import frontend, network, panel_custom, websocket_api
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.event import async_call_later, async_track_state_change_event
from homeassistant.helpers.http import KEY_HASS
from homeassistant.helpers.network import is_cloud_connection
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util, slugify as ha_slugify
from homeassistant.util.network import is_local

from . import samsung
from .logic import (
    PROTOCOL, LinkError, Pairing, called, clean_calls, clean_mac, clean_overrides, clean_profile, effective_profile,
    find_call, key_message, launch_message, magic_packet, migrate_created, migrate_doorbell, powered, remember, unique_slug,
)

DOMAIN = "zenboard"
# The release workflow writes the tag's version into the manifest; it busts the browser cache of our JS.
VERSION = json.loads((Path(__file__).parent / "manifest.json").read_text(encoding="utf-8"))["version"]
STATIC = "/zenboard_static"
VIEW_JS = f"{STATIC}/zenboard-tv-view.js?v={VERSION}"
TOKEN_DAYS = 3650  # revoked by unlinking (the TV's user is deleted), not by time
_LOGGER = logging.getLogger(__name__)
APP_ID = "ZenBoardTV.ZenBoard"  # tv/config.xml
LAUNCH_TRIES = 25  # a TV woken by Wake-on-LAN answers in ~10 s, the app starts a few seconds later
LAUNCH_EVERY = 4  # seconds
GRACE = 30  # seconds the TV app may be away before the dashboard call is dropped
SIGNAL = f"{DOMAIN}_tv_changed"  # payload: tv_id whose profile, name or connected state changed
APP_BUTTONS = ("zenboard", "netflix", "prime_video", "hbo_max", "disney_plus", "apple_tv", "youtube", "apps")  # button.py APPS
PLATFORMS = ["switch", "remote", "button", "media_player"]
WAKE_TRIES = 20  # Wake-on-LAN packets before giving up: a TV off for hours can miss the first ones
WAKE_EVERY = 3  # seconds


class ZenBoard:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store = Store(hass, 1, f"{DOMAIN}.tvs")
        self.tvs: dict[str, dict] = {}
        self.pairing = Pairing()
        self.online: dict[str, int] = {}  # tv_id -> profile subscriptions held by the TV itself
        self.show: dict[str, dict] = {}  # tv_id -> {"name", "dashboard", "auto_off"}: a dashboard call is on screen
        self.fetched: set[str] = set()  # tv_id whose app read the profile since it was called: it is drawing it
        self.timers: dict[str, callable] = {}  # tv_id -> cancel of its auto-off (or grace) timer
        self.unsubs: list = []
        self.add_power = None  # set by switch.py: adds the power switch of a newly linked TV
        self.add_remote = None  # set by remote.py: adds the remote entity of a newly linked TV
        self.add_media_player = None  # set by media_player.py: adds the media player of a newly linked TV
        self.add_buttons = None  # set by button.py: adds the key and app buttons of a newly linked TV
        self.remote_lock = asyncio.Lock()  # one remote connection at a time: the TV asks to allow each new one

    @callback
    def changed(self, tv_id: str) -> None:
        async_dispatcher_send(self.hass, SIGNAL, tv_id)

    def connected(self, tv_id: str) -> bool:
        return self.online.get(tv_id, 0) > 0

    def profile(self, tv_id: str) -> dict:
        """What `zenboard/profile` and its subscription send."""
        tv = self.tvs[tv_id]
        return {
            "protocol": PROTOCOL, "tv": tv_id, "name": tv["name"], "dashboard": tv.get("dashboard"),
            "connected": self.connected(tv_id), **effective_profile(tv["profile"], tv["overrides"]),
            # While a Dashboard Call is up: the dashboard to show instead of `dashboard`, and whether a key press keeps
            # the TV on. The key keeps its 0.5.0 name: the TV app reads it, and the app is not reinstalled for this.
            "doorbell": (self.show.get(tv_id) or {}).get("dashboard"),
            "auto_off": bool((self.show.get(tv_id) or {}).get("auto_off")),
        }

    async def load(self) -> None:
        self.tvs = ((await self.store.async_load()) or {}).get("tvs", {})
        # `|` not `or`: every TV must be migrated, the doorbell first (it makes the calls).
        if any([migrate_doorbell(tv) | migrate_created(tv_id, tv) for tv_id, tv in self.tvs.items()]):
            self.save()

    @callback
    def save(self) -> None:
        self.store.async_delay_save(lambda: {"tvs": self.tvs}, 1)

    def public(self, tv_id: str) -> dict:
        tv = self.tvs[tv_id]
        return {
            "id": tv_id, "name": tv["name"], "dashboard": tv.get("dashboard"),
            "linked_at": tv["linked_at"], "profile": tv["profile"], "overrides": tv["overrides"],
            "effective": effective_profile(tv["profile"], tv["overrides"]),
            "connected": self.connected(tv_id), "calls": tv.get("calls", []), "created": tv.get("created", []),
            "showing": (self.show.get(tv_id) or {}).get("name"), "power": self.power_entity(tv_id),
            "remote": er.async_get(self.hass).async_get_entity_id("remote", DOMAIN, f"{tv_id}_remote"),
            "media_player": er.async_get(self.hass).async_get_entity_id("media_player", DOMAIN, f"{tv_id}_media_player"),
            "apps": {a: er.async_get(self.hass).async_get_entity_id("button", DOMAIN, f"{tv_id}_app_{a}") for a in APP_BUTTONS},
        }

    def power_entity(self, tv_id: str) -> str | None:
        return er.async_get(self.hass).async_get_entity_id("switch", DOMAIN, f"{tv_id}_power")

    # --- Power and remote: Zen Board talks to the TV itself (REST :8001, remote WebSocket :8002, Wake-on-LAN) ----

    def ips(self, tv_id: str) -> list[str]:
        tv = self.tvs[tv_id]
        return tv.get("ips") or [ip for ip in [tv.get("ip")] if ip]  # links before 0.4.0 kept one `ip`

    @callback
    def learn(self, tv_id: str, ips=(), macs=()) -> None:
        """Remember where the TV is: it can move between Wi-Fi and cable, each with its own MAC and address."""
        if not (tv := self.tvs.get(tv_id)):
            return
        new_ips = remember(self.ips(tv_id), *ips)
        new_macs = remember(tv.get("macs"), *(clean_mac(m) for m in macs))
        if (new_ips, new_macs) != (tv.get("ips"), tv.get("macs")):
            tv.pop("ip", None)
            tv.update(ips=new_ips, macs=new_macs)
            self.save()

    def known_macs(self, tv_id: str) -> list[str]:
        """MACs other integrations already know for the TV's address: a TV linked before Zen Board kept them."""
        ips = set(self.ips(tv_id))
        entries = {e.entry_id for e in self.hass.config_entries.async_entries() if e.data.get("host") in ips}
        return [mac for d in dr.async_get(self.hass).devices.values() if entries & d.config_entries
                for kind, mac in d.connections if kind == dr.CONNECTION_NETWORK_MAC]

    async def device(self, tv_id: str) -> tuple[str, dict] | None:
        """The address that answers and the TV's REST info there; None when nothing answers (the TV is off)."""
        session = async_get_clientsession(self.hass)
        ips = self.ips(tv_id)
        for ip, d in zip(ips, await asyncio.gather(*(samsung.info(session, ip) for ip in ips))):
            if d is not None:
                self.learn(tv_id, [ip], [d.get("wifiMac")])
                return ip, d
        return None

    async def is_on(self, tv_id: str) -> bool:
        if not self.ips(tv_id):
            return self.connected(tv_id)
        found = await self.device(tv_id)
        return powered(found and found[1])

    async def wake(self, tv_id: str) -> None:
        """One Wake-on-LAN packet to every MAC the TV ever had."""
        if not self.tvs[tv_id].get("macs"):
            self.learn(tv_id, macs=self.known_macs(tv_id))
        macs = self.tvs[tv_id].get("macs") or []
        if not macs:
            _LOGGER.warning("Zen Board does not know the MAC of TV %s yet: turn it on once by hand with the app open", tv_id)
            return
        # The global broadcast alone does not always leave the host: also send to each network's own broadcast address.
        targets = {"255.255.255.255"}
        for ad in await network.async_get_adapters(self.hass):
            for ip in ad["ipv4"]:
                targets.add(str(ip_network(f"{ip['address']}/{ip['network_prefix']}", strict=False).broadcast_address))

        def send() -> None:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
                for mac in macs:
                    for target in targets:
                        try:
                            sock.sendto(magic_packet(mac), (target, 9))
                        except OSError:  # one network down must not stop the others
                            pass

        await self.hass.async_add_executor_job(send)

    async def turn_on(self, tv_id: str) -> bool:
        """Wake-on-LAN again and again until the TV answers that it is on."""
        for _ in range(WAKE_TRIES):
            if await self.is_on(tv_id):
                return True
            await self.wake(tv_id)
            await asyncio.sleep(WAKE_EVERY)
        if on := await self.is_on(tv_id):
            return on
        _LOGGER.warning("TV %s did not turn on: check that it is on the network and that Wake-on-LAN is on", tv_id)
        return False

    async def turn_off(self, tv_id: str) -> bool:
        """The remote's power key toggles: press it only when the TV is on. Returns once the TV says it is off."""
        for _ in range(2):  # the TV sometimes drops the key, e.g. right after leaving an app
            if not (await self.is_on(tv_id) and await self.remote(tv_id, [key_message("KEY_POWER")])):
                return False
            for _ in range(5):  # it may still answer "on" for a moment
                await asyncio.sleep(WAKE_EVERY)
                if not await self.is_on(tv_id):
                    return True
        return True

    async def remote(self, tv_id: str, messages: list[dict]) -> bool:
        """Sends `messages` on the TV's remote channel, keeping the token the TV gives Zen Board."""
        if not (found := await self.device(tv_id)):
            return False
        tv = self.tvs[tv_id]
        async with self.remote_lock:
            try:
                token = await samsung.send(async_get_clientsession(self.hass), found[0], tv.get("token"), messages)
            except samsung.Unauthorized:
                tv.pop("token", None)
                self.save()
                _LOGGER.warning("TV %s refused Zen Board's remote: allow Zen Board in the TV's Device Connection "
                                "Manager (Settings > General > External Device Manager)", tv_id)
                return False
            except (aiohttp.ClientError, TimeoutError, TypeError) as err:
                _LOGGER.warning("Remote of TV %s failed: %r", tv_id, err)
                return False
        if token and token != tv.get("token"):
            tv["token"] = token
            self.save()
        return True

    # --- Dashboard Calls: an entity changes or the action is called -> show the dashboard, waking the TV and
    # opening the app when needed. The newest call wins: it replaces what is on screen and restarts the countdown.

    def rearm(self) -> None:
        """Listen to the entities of every Dashboard Call that is on. Call after any change of the settings."""
        self.stop(keep_show=True)
        by_entity: dict[str, list[tuple[str, str]]] = {}
        for tv_id, tv in self.tvs.items():
            for c in tv.get("calls") or []:
                if c["entity"] and c["dashboard"] and (c["when_on"] or c["when_off"]):
                    by_entity.setdefault(c["entity"], []).append((tv_id, c["name"]))
        if not by_entity:
            return

        @callback
        def on_change(event) -> None:
            new, old = event.data["new_state"], event.data["old_state"]
            if new and called(old and old.state, new.state, new.domain):
                for tv_id, name in by_entity[new.entity_id]:
                    self.hass.async_create_task(self.call(tv_id, name))

        self.unsubs.append(async_track_state_change_event(self.hass, list(by_entity), on_change))

    def stop(self, keep_show: bool = False) -> None:
        for off in self.unsubs:
            off()
        self.unsubs = []
        if not keep_show:
            for tv_id in list(self.timers):
                self._timer(tv_id)

    def _timer(self, tv_id: str, seconds: float | None = None, action=None) -> None:
        """Replaces the TV's timer (cancels it when no `action`)."""
        if cancel := self.timers.pop(tv_id, None):
            cancel()
        if action:
            @callback
            def fire(_now) -> None:  # without @callback HA runs it in a thread, where async_create_task is refused
                self.timers.pop(tv_id, None)
                self.hass.async_create_task(action())
            self.timers[tv_id] = async_call_later(self.hass, seconds, fire)

    async def call(self, tv_id: str, name: str) -> None:
        tv = self.tvs.get(tv_id)
        c = tv and find_call(tv, name)
        if not c or not c["dashboard"]:
            return
        on = await self.is_on(tv_id)
        was = self.show.get(tv_id)
        if not (c["when_on"] if on else c["when_off"]) and not was:
            return
        # A TV woken by an earlier call is "on" by now but is still case A: it turns off at the end.
        # A TV that is off while a case B call is "up" was switched off meanwhile (its socket lingers): that call is stale.
        auto_off = bool(was and was["auto_off"]) or not on
        if not was:
            self.fetched.discard(tv_id)
        self.show[tv_id] = {"name": c["name"], "dashboard": c["dashboard"], "auto_off": auto_off}
        if auto_off:  # a new call restarts the countdown, with its own minutes
            self._timer(tv_id, c["minutes"] * 60, lambda: self.finish(tv_id))
        self.changed(tv_id)
        if not on:
            await self.wake(tv_id)
        # Even if the app looks connected: it may sit hidden behind another app, and launching brings it forward.
        self.hass.async_create_task(self._launch(tv_id))

    async def _launch(self, tv_id: str) -> None:
        """Opens Zen Board on the TV (over any other app) until the app connects, waking the TV while it is off."""
        launched = False
        for _ in range(LAUNCH_TRIES):
            if tv_id not in self.show:
                return
            if await self.is_on(tv_id):
                launched = await self.remote(tv_id, [launch_message(APP_ID)]) or launched
            else:
                await self.wake(tv_id)
            # The app may fail to subscribe while HA is still starting (and never retry): reading the profile proves it shows.
            if launched and (self.connected(tv_id) or tv_id in self.fetched):
                return
            await asyncio.sleep(LAUNCH_EVERY)
        _LOGGER.warning("The Zen Board app of TV %s did not connect after a dashboard call was called", tv_id)

    async def finish(self, tv_id: str) -> None:
        """End of case A: back to the normal dashboard and the TV off."""
        self._timer(tv_id)
        show = self.show.pop(tv_id, None)
        _LOGGER.debug("Dashboard call on %s: time is up, auto-off %s", tv_id, bool(show and show["auto_off"]))
        self.changed(tv_id)
        if show and show["auto_off"] and tv_id in self.tvs:
            await self.turn_off(tv_id)

    def dismiss(self, tv_id: str, keep_on: bool = False) -> None:
        """The TV left the dashboard call (Back), or someone used the remote: no auto-off any more."""
        self._timer(tv_id)
        _LOGGER.debug("Dashboard call on %s: %s", tv_id, "kept on (key pressed)" if keep_on else "dismissed")
        if keep_on and tv_id in self.show:
            self.show[tv_id]["auto_off"] = False
        else:
            self.show.pop(tv_id, None)
        self.changed(tv_id)

    async def link(self, code: str, name: str | None) -> str:
        p = self.pairing.claim(code, time.time())
        tv_id = next((k for k, v in self.tvs.items() if v["device_id"] == p.device_id), None)
        if tv_id:  # same TV linked again (reset, new app): keep its dashboard and overrides
            await self._remove_user(self.tvs[tv_id]["user_id"])
            tv = self.tvs[tv_id]
            tv.update(profile=p.profile, linked_at=dt_util.utcnow().isoformat())
            if name:
                tv["name"] = name
        else:
            name = name or p.name
            tv_id = unique_slug(name, self.tvs)
            tv = self.tvs[tv_id] = {
                "name": name, "device_id": p.device_id, "profile": p.profile, "overrides": {},
                "dashboard": None, "linked_at": dt_util.utcnow().isoformat(),
            }
            if self.add_power:
                self.add_power(tv_id)
            if self.add_remote:
                self.add_remote(tv_id)
            if self.add_media_player:
                self.add_media_player(tv_id)
            if self.add_buttons:
                self.add_buttons(tv_id)
        self.learn(tv_id, [p.ip])
        # One non-admin, local-only user per TV: unlinking deletes it, which revokes its token.
        user = await self.hass.auth.async_create_user(
            f"Zen Board · {tv['name']}", group_ids=[GROUP_ID_USER], local_only=True
        )
        refresh = await self.hass.auth.async_create_refresh_token(
            user, client_name=f"Zen Board TV {tv_id}",
            token_type=TOKEN_TYPE_LONG_LIVED_ACCESS_TOKEN,
            access_token_expiration=timedelta(days=TOKEN_DAYS),
        )
        tv["user_id"] = user.id
        self.save()
        self.changed(tv_id)
        self.pairing.complete(
            p, {"tv_id": tv_id, "access_token": self.hass.auth.async_create_access_token(refresh)},
            time.time(),
        )
        # Meet the remote now, while the user is at the TV: some TVs ask to allow Zen Board. Also learns the MAC.
        self.hass.async_create_task(self.remote(tv_id, []))
        return tv_id

    async def unlink(self, tv_id: str) -> None:
        tv = self.tvs.pop(tv_id)
        self.save()
        self.dismiss(tv_id)
        self.rearm()
        await self._remove_user(tv["user_id"])
        devices = dr.async_get(self.hass)
        if dev := devices.async_get_device({(DOMAIN, tv_id)}):
            devices.async_remove_device(dev.id)  # and its power switch and remote

    def device_info(self, tv_id: str) -> DeviceInfo:
        tv = self.tvs[tv_id]
        return DeviceInfo(identifiers={(DOMAIN, tv_id)}, name=tv["name"], manufacturer="Samsung", model=tv["profile"].get("model"))

    def rename_device(self, tv_id: str, old: str, new: str, rename_ids: bool) -> None:
        """The TV's device follows its name, so entity names do. Entity IDs only when asked: they break automations."""
        devices = dr.async_get(self.hass)
        # Not async_get_device nor `.devices.values()`: newer HA refuses both, and older HA has no replacement.
        entries = (e for entry in self.hass.config_entries.async_entries(DOMAIN) for e in dr.async_entries_for_config_entry(devices, entry.entry_id))
        if not (dev := next((d for d in entries if (DOMAIN, tv_id) in d.identifiers), None)):
            return
        devices.async_update_device(dev.id, name=new)
        if not rename_ids:
            return
        registry = er.async_get(self.hass)
        for e in er.async_entries_for_device(registry, dev.id, include_disabled_entities=True):
            part = ha_slugify(e.original_name or "")
            # Only IDs HA built from a name the TV had (the first name made the TV's id): a customised one is left alone.
            if not part or e.entity_id not in {f"{e.domain}.{p}_{part}" for p in (ha_slugify(old), tv_id)}:
                continue
            target = f"{e.domain}.{ha_slugify(new)}_{part}"
            if registry.async_get(target) is None and target not in self.hass.states.async_entity_ids(e.domain):
                registry.async_update_entity(e.entity_id, new_entity_id=target)

    async def _remove_user(self, user_id: str) -> None:
        if user := await self.hass.auth.async_get_user(user_id):
            await self.hass.auth.async_remove_user(user)


def _from_lan(request) -> bool:
    """The pairing endpoints need no login: answer only on the local network, never through Nabu Casa."""
    try:
        ip = ip_address(request.remote)
    except ValueError:
        return False
    return is_local(ip) and not is_cloud_connection(request.app[KEY_HASS])


def _cors(resp):
    # Unauthenticated, cookie-free endpoints: the TV app's origin is not a web origin we can list.
    resp.headers["Access-Control-Allow-Origin"] = "*"
    return resp


class PairView(HomeAssistantView):
    url = "/api/zenboard/pair"
    name = "api:zenboard:pair"
    requires_auth = False

    async def post(self, request):
        if not _from_lan(request):
            return _cors(self.json_message("local network only", 403))
        zb: ZenBoard = request.app[KEY_HASS].data[DOMAIN]
        try:
            body = await request.json()
            protocol = int(body.get("protocol", PROTOCOL))  # TVs from before the field speak protocol 1
            device_id = str(body["device_id"])[:64]
            name = str(body.get("name") or "TV")[:40]
            profile = clean_profile(body.get("profile", {}))
        except (ValueError, KeyError, TypeError) as err:
            return _cors(self.json_message(f"invalid request: {err}", 400))
        if protocol != PROTOCOL:
            return _cors(self.json({"message": "protocol mismatch: update the TV app or the integration",
                                    "protocol": PROTOCOL}, 409))
        try:
            p = zb.pairing.start(request.remote or "?", device_id, name, profile, time.time())
        except LinkError:
            return _cors(self.json_message("too many pending codes, try again shortly", 429))
        return _cors(self.json({
            "pair_id": p.pair_id, "secret": p.secret, "code": p.code,
            "expires_in": int(p.expires - time.time()), "poll_interval": 2, "protocol": PROTOCOL,
        }))


class PairStatusView(HomeAssistantView):
    url = "/api/zenboard/pair/status"
    name = "api:zenboard:pair:status"
    requires_auth = False

    async def post(self, request):
        if not _from_lan(request):
            return _cors(self.json_message("local network only", 403))
        zb: ZenBoard = request.app[KEY_HASS].data[DOMAIN]
        try:
            body = await request.json()
            res = zb.pairing.poll(str(body["pair_id"]), str(body["secret"]), time.time())
        except (ValueError, KeyError, TypeError):
            return _cors(self.json_message("invalid request", 400))
        return _cors(self.json(res))


def _dashboards_collection(hass: HomeAssistant):
    """HA's storage dashboards collection, or None.

    shortcut: HA keeps no public handle to it; found through the bound method behind `lovelace/dashboards/update`.
    If HA changes that, hiding TV dashboards from the sidebar is skipped (the tab still creates them hidden).
    """
    handler = hass.data.get(websocket_api.DOMAIN, {}).get("lovelace/dashboards/update", (None,))[0]
    return getattr(getattr(inspect.unwrap(handler), "__self__", None), "storage_collection", None) if handler else None


async def hide_tv_dashboards(hass: HomeAssistant, zb: ZenBoard) -> None:
    """TV dashboards are opened from the Zen Board tab, never from HA's sidebar. Idempotent."""
    if (dashboards := _dashboards_collection(hass)) is None:
        _LOGGER.debug("Dashboards collection not found: TV dashboards stay as they are in the sidebar")
        return
    paths = {p for tv in zb.tvs.values() for p in [tv.get("dashboard")] + [c["dashboard"] for c in tv.get("calls") or []] if p}
    for item_id, item in list(dashboards.data.items()):
        if item.get("url_path") in paths and item.get("show_in_sidebar", True):
            await dashboards.async_update_item(item_id, {"show_in_sidebar": False})


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    zb = hass.data[DOMAIN] = ZenBoard(hass)
    await zb.load()
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    if not hass.data.get(f"{DOMAIN}_static"):  # HTTP routes and WS commands cannot be unregistered
        hass.data[f"{DOMAIN}_static"] = True
        await hass.http.async_register_static_paths(
            [StaticPathConfig(STATIC, str(Path(__file__).parent / "www"), False)]
        )
        hass.http.register_view(PairView)
        hass.http.register_view(PairStatusView)
        for cmd in (ws_tvs, ws_link, ws_unlink, ws_update, ws_report, ws_profile, ws_profile_subscribe,
                    ws_doorbell_keep, ws_doorbell_dismiss, ws_call_test, ws_net):
            websocket_api.async_register_command(hass, cmd)
    # Loaded on every frontend page, so the view type exists without a Lovelace resource.
    frontend.add_extra_js_url(hass, VIEW_JS)
    await panel_custom.async_register_panel(
        hass, frontend_url_path=DOMAIN, webcomponent_name="zenboard-panel",
        sidebar_title="Zen Board", sidebar_icon="mdi:television",
        module_url=f"{STATIC}/zenboard-panel.js?v={VERSION}", require_admin=True,
    )
    await hide_tv_dashboards(hass, zb)
    zb.rearm()

    async def call_dashboard(service: ServiceCall) -> None:
        """Shows the Dashboard Call of that name on every TV that has one (voice, scripts, automations)."""
        name = service.data["name"]
        tvs = [tv_id for tv_id, tv in zb.tvs.items() if find_call(tv, name)]
        if not tvs:
            raise ServiceValidationError(f"No TV has a dashboard call named {name!r}")
        await asyncio.gather(*(zb.call(tv_id, name) for tv_id in tvs))

    hass.services.async_register(DOMAIN, "call_dashboard", call_dashboard, vol.Schema({vol.Required("name"): str}))
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    frontend.async_remove_panel(hass, DOMAIN)
    hass.services.async_remove(DOMAIN, "call_dashboard")
    frontend.remove_extra_js_url(hass, VIEW_JS)
    if zb := hass.data.pop(DOMAIN, None):
        zb.stop()
        # write a pending delayed save now: removal reads the store
        await zb.store.async_save({"tvs": zb.tvs})
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Removing the integration unlinks every TV: no TV token outlives it."""
    zb = ZenBoard(hass)
    await zb.load()
    for tv_id in list(zb.tvs):
        await zb.unlink(tv_id)
    await zb.store.async_remove()


def _zb(hass, connection, msg) -> ZenBoard | None:
    zb = hass.data.get(DOMAIN)
    if zb is None:
        connection.send_error(msg["id"], "not_loaded", "Zen Board is not loaded")
    elif "tv" in msg and msg["tv"] not in zb.tvs:
        connection.send_error(msg["id"], "not_found", f"unknown TV {msg['tv']}")
        return None
    return zb


@websocket_api.websocket_command({vol.Required("type"): "zenboard/tvs"})
@websocket_api.require_admin
@callback
def ws_tvs(hass, connection, msg):
    if zb := _zb(hass, connection, msg):
        connection.send_result(msg["id"], [zb.public(k) for k in zb.tvs])


@websocket_api.websocket_command(
    {vol.Required("type"): "zenboard/link", vol.Required("code"): str,
     vol.Optional("name"): vol.All(str, vol.Length(1, 40))}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_link(hass, connection, msg):
    if not (zb := _zb(hass, connection, msg)):
        return
    try:
        tv_id = await zb.link(msg["code"], msg.get("name"))
    except LinkError as err:
        connection.send_error(msg["id"], str(err), str(err))
        return
    connection.send_result(msg["id"], zb.public(tv_id))


@websocket_api.websocket_command({vol.Required("type"): "zenboard/unlink", vol.Required("tv"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_unlink(hass, connection, msg):
    if zb := _zb(hass, connection, msg):
        await zb.unlink(msg["tv"])
        connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {vol.Required("type"): "zenboard/update", vol.Required("tv"): str,
     vol.Optional("name"): vol.All(str, vol.Length(1, 40)),
     vol.Optional("dashboard"): vol.Any(None, str), vol.Optional("rename_ids"): bool,
     vol.Optional("overrides"): dict, vol.Optional("calls"): list,
     vol.Optional("created"): [str]}  # dashboards Zen Board created for this TV (the panel deletes only those)
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_update(hass, connection, msg):
    if not (zb := _zb(hass, connection, msg)):
        return
    tv = zb.tvs[msg["tv"]]
    try:
        overrides = clean_overrides(msg.get("overrides", {}))
    except ValueError as err:
        connection.send_error(msg["id"], "invalid", str(err))
        return
    try:
        if "calls" in msg:
            old = [c["name"] for c in tv.get("calls") or []]
            tv["calls"] = clean_calls(msg["calls"])
            # A rename keeps its place in the list, so the call on screen keeps its "on screen now" badge.
            if (show := zb.show.get(msg["tv"])) and show["name"] in old and len(old) == len(tv["calls"]):
                show["name"] = tv["calls"][old.index(show["name"])]["name"]
    except ValueError as err:
        connection.send_error(msg["id"], "invalid", str(err))
        return
    if "created" in msg:
        tv["created"] = sorted(set(msg["created"]))
    tv["overrides"] = {k: v for k, v in {**tv["overrides"], **overrides}.items() if v is not None}
    old_name = tv["name"]
    for key in ("name", "dashboard"):
        if key in msg:
            tv[key] = msg[key]
    if tv["name"] != old_name:
        zb.rename_device(msg["tv"], old_name, tv["name"], msg.get("rename_ids", False))
    if "name" in msg and (user := await hass.auth.async_get_user(tv["user_id"])):
        await hass.auth.async_update_user(user, name=f"Zen Board · {msg['name']}")
    zb.save()
    zb.rearm()
    if msg.get("dashboard") or "calls" in msg:  # also an existing dashboard the tab reuses for a TV
        await hide_tv_dashboards(hass, zb)
    zb.changed(msg["tv"])
    connection.send_result(msg["id"], zb.public(msg["tv"]))


def _tv_id(zb, connection, msg) -> str | None:
    """`tv` from the message, or the TV whose user is asking (the TV app itself)."""
    tv_id = msg.get("tv") or next(
        (k for k, v in zb.tvs.items() if v["user_id"] == connection.user.id), None
    )
    if tv_id is None:
        connection.send_error(msg["id"], "not_found", "this user is not a linked TV")
    return tv_id


@websocket_api.websocket_command({vol.Required("type"): "zenboard/profile", vol.Optional("tv"): str})
@callback
def ws_profile(hass, connection, msg):
    """Effective profile of a TV. Without `tv`, the TV whose user is asking."""
    if (zb := _zb(hass, connection, msg)) and (tv_id := _tv_id(zb, connection, msg)):
        if zb.tvs[tv_id]["user_id"] == connection.user.id and tv_id in zb.show:
            zb.fetched.add(tv_id)
        connection.send_result(msg["id"], zb.profile(tv_id))


@websocket_api.websocket_command({vol.Required("type"): "zenboard/report", vol.Required("profile"): dict})
@callback
def ws_report(hass, connection, msg):
    """The TV app reports what it can do now (every connect). Only its own TV: there is no `tv` field."""
    if not ((zb := _zb(hass, connection, msg)) and (tv_id := _tv_id(zb, connection, msg))):
        return
    try:
        profile = clean_profile(msg["profile"])
    except ValueError as err:
        connection.send_error(msg["id"], "invalid", str(err))
        return
    if profile and {**zb.tvs[tv_id]["profile"], **profile} != zb.tvs[tv_id]["profile"]:
        zb.tvs[tv_id]["profile"].update(profile)  # overrides stay as the user set them
        zb.save()
        zb.changed(tv_id)
    connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {vol.Required("type"): "zenboard/profile/subscribe", vol.Optional("tv"): str}
)
@callback
def ws_profile_subscribe(hass, connection, msg):
    """The profile as an event now and again on every change. The TV's own subscription marks it connected."""
    if not ((zb := _zb(hass, connection, msg)) and (tv_id := _tv_id(zb, connection, msg))):
        return
    is_tv = zb.tvs[tv_id]["user_id"] == connection.user.id

    @callback
    def send(changed_id: str) -> None:
        if changed_id == tv_id and tv_id in zb.tvs:
            connection.send_message(websocket_api.event_message(msg["id"], zb.profile(tv_id)))

    unsub = async_dispatcher_connect(hass, SIGNAL, send)

    @callback
    def stop() -> None:  # unsubscribe, or the connection closed
        unsub()
        if is_tv:
            zb.online[tv_id] -= 1
            if zb.online[tv_id] == 0 and tv_id in zb.show and tv_id not in zb.timers:
                async def drop() -> None:  # case B: the TV left and did not come back, forget the dashboard call
                    if not zb.connected(tv_id):
                        zb.dismiss(tv_id)

                zb._timer(tv_id, GRACE, drop)
            zb.changed(tv_id)

    connection.subscriptions[msg["id"]] = stop
    connection.send_result(msg["id"])
    if is_tv:
        zb.online[tv_id] = zb.online.get(tv_id, 0) + 1
        zb.changed(tv_id)  # everyone watching this TV sees it connected, this subscriber included
    else:
        send(tv_id)


@websocket_api.websocket_command({vol.Required("type"): "zenboard/doorbell/keep"})
@callback
def ws_doorbell_keep(hass, connection, msg):
    """The TV app: a key was pressed while a dashboard call turned the TV on, so someone is watching. Keep it on.
    The message keeps its 0.5.0 name, as does `zenboard/doorbell/dismiss`: the installed TV app sends them."""
    if (zb := _zb(hass, connection, msg)) and (tv_id := _tv_id(zb, connection, msg)):
        zb.dismiss(tv_id, keep_on=True)
        connection.send_result(msg["id"])


@websocket_api.websocket_command({vol.Required("type"): "zenboard/doorbell/dismiss"})
@callback
def ws_doorbell_dismiss(hass, connection, msg):
    """The TV app: Back was pressed on the dashboard call. The normal dashboard is next."""
    if (zb := _zb(hass, connection, msg)) and (tv_id := _tv_id(zb, connection, msg)):
        zb.dismiss(tv_id)
        connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {vol.Required("type"): "zenboard/call/test", vol.Required("tv"): str, vol.Required("name"): str}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_call_test(hass, connection, msg):
    """The tab's "Call now": the same as its entity changing, with the saved settings."""
    if zb := _zb(hass, connection, msg):
        await zb.call(msg["tv"], msg["name"])
        connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {vol.Required("type"): "zenboard/net", vol.Required("ip"): str,
     vol.Required("macs"): vol.All([str], vol.Length(max=4))}
)
@callback
def ws_net(hass, connection, msg):
    """The TV app: its address and the MACs of its Wi-Fi and wired adapters, for Wake-on-LAN. Only its own TV."""
    if not ((zb := _zb(hass, connection, msg)) and (tv_id := _tv_id(zb, connection, msg))):
        return
    try:
        ip = ip_address(msg["ip"])
    except ValueError:
        connection.send_error(msg["id"], "invalid", "invalid ip")
        return
    zb.learn(tv_id, [str(ip)] if ip.is_private else [], msg["macs"])
    connection.send_result(msg["id"])
