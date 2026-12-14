"""Zen Board: sidebar panel, TV link by code, TV profiles and the TV view for the native editor."""

from __future__ import annotations

import inspect
import json
import logging
import time
from datetime import timedelta
from ipaddress import ip_address
from pathlib import Path

import voluptuous as vol

from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.auth.models import TOKEN_TYPE_LONG_LIVED_ACCESS_TOKEN
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from homeassistant.helpers.http import KEY_HASS
from homeassistant.helpers.network import is_cloud_connection
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util.network import is_local

from .logic import (
    PROTOCOL, LinkError, Pairing, clean_overrides, clean_profile, effective_profile, unique_slug,
)

DOMAIN = "zenboard"
# The release workflow writes the tag's version into the manifest; it busts the browser cache of our JS.
VERSION = json.loads((Path(__file__).parent / "manifest.json").read_text(encoding="utf-8"))["version"]
STATIC = "/zenboard_static"
VIEW_JS = f"{STATIC}/zenboard-tv-view.js?v={VERSION}"
TOKEN_DAYS = 3650  # revoked by unlinking (the TV's user is deleted), not by time
_LOGGER = logging.getLogger(__name__)
SIGNAL = f"{DOMAIN}_tv_changed"  # payload: tv_id whose profile, name or connected state changed


class ZenBoard:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store = Store(hass, 1, f"{DOMAIN}.tvs")
        self.tvs: dict[str, dict] = {}
        self.pairing = Pairing()
        self.online: dict[str, int] = {}  # tv_id -> profile subscriptions held by the TV itself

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
        }

    async def load(self) -> None:
        self.tvs = ((await self.store.async_load()) or {}).get("tvs", {})

    @callback
    def save(self) -> None:
        self.store.async_delay_save(lambda: {"tvs": self.tvs}, 1)

    def public(self, tv_id: str) -> dict:
        tv = self.tvs[tv_id]
        return {
            "id": tv_id, "name": tv["name"], "dashboard": tv.get("dashboard"),
            "linked_at": tv["linked_at"], "profile": tv["profile"], "overrides": tv["overrides"],
            "effective": effective_profile(tv["profile"], tv["overrides"]),
            "connected": self.connected(tv_id),
        }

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
        return tv_id

    async def unlink(self, tv_id: str) -> None:
        tv = self.tvs.pop(tv_id)
        self.save()
        await self._remove_user(tv["user_id"])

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
    paths = {tv.get("dashboard") for tv in zb.tvs.values()}
    for item_id, item in list(dashboards.data.items()):
        if item.get("url_path") in paths and item.get("show_in_sidebar", True):
            await dashboards.async_update_item(item_id, {"show_in_sidebar": False})


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    zb = hass.data[DOMAIN] = ZenBoard(hass)
    await zb.load()
    if not hass.data.get(f"{DOMAIN}_static"):  # HTTP routes and WS commands cannot be unregistered
        hass.data[f"{DOMAIN}_static"] = True
        await hass.http.async_register_static_paths(
            [StaticPathConfig(STATIC, str(Path(__file__).parent / "www"), False)]
        )
        hass.http.register_view(PairView)
        hass.http.register_view(PairStatusView)
        for cmd in (ws_tvs, ws_link, ws_unlink, ws_update, ws_report, ws_profile, ws_profile_subscribe):
            websocket_api.async_register_command(hass, cmd)
    # Loaded on every frontend page, so the view type exists without a Lovelace resource.
    frontend.add_extra_js_url(hass, VIEW_JS)
    await panel_custom.async_register_panel(
        hass, frontend_url_path=DOMAIN, webcomponent_name="zenboard-panel",
        sidebar_title="Zen Board", sidebar_icon="mdi:television",
        module_url=f"{STATIC}/zenboard-panel.js?v={VERSION}", require_admin=True,
    )
    await hide_tv_dashboards(hass, zb)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    frontend.async_remove_panel(hass, DOMAIN)
    frontend.remove_extra_js_url(hass, VIEW_JS)
    if zb := hass.data.pop(DOMAIN, None):  # write a pending delayed save now: removal reads the store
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
     vol.Optional("dashboard"): vol.Any(None, str),
     vol.Optional("overrides"): dict}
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
    tv["overrides"] = {k: v for k, v in {**tv["overrides"], **overrides}.items() if v is not None}
    for key in ("name", "dashboard"):
        if key in msg:
            tv[key] = msg[key]
    if "name" in msg and (user := await hass.auth.async_get_user(tv["user_id"])):
        await hass.auth.async_update_user(user, name=f"Zen Board · {msg['name']}")
    zb.save()
    if msg.get("dashboard"):  # also an existing dashboard the tab reuses for a TV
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
            zb.changed(tv_id)

    connection.subscriptions[msg["id"]] = stop
    connection.send_result(msg["id"])
    if is_tv:
        zb.online[tv_id] = zb.online.get(tv_id, 0) + 1
        zb.changed(tv_id)  # everyone watching this TV sees it connected, this subscriber included
    else:
        send(tv_id)
