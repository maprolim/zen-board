"""Zen Board: sidebar panel, TV link by code, TV profiles and the TV view for the native editor."""

from __future__ import annotations

import time
from datetime import timedelta
from pathlib import Path

import voluptuous as vol

from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.auth.models import TOKEN_TYPE_LONG_LIVED_ACCESS_TOKEN
from homeassistant.components import frontend, panel_custom, websocket_api
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.http import KEY_HASS
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .logic import LinkError, Pairing, clean_overrides, clean_profile, effective_profile, unique_slug

DOMAIN = "zenboard"
VERSION = "0.1.0"
STATIC = "/zenboard_static"
VIEW_JS = f"{STATIC}/zenboard-tv-view.js?v={VERSION}"
TOKEN_DAYS = 3650  # revoked by unlinking (the TV's user is deleted), not by time


class ZenBoard:
    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.store = Store(hass, 1, f"{DOMAIN}.tvs")
        self.tvs: dict[str, dict] = {}
        self.pairing = Pairing()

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


def _cors(resp):
    # Unauthenticated, cookie-free endpoints: the TV app's origin is not a web origin we can list.
    resp.headers["Access-Control-Allow-Origin"] = "*"
    return resp


class PairView(HomeAssistantView):
    url = "/api/zenboard/pair"
    name = "api:zenboard:pair"
    requires_auth = False

    async def post(self, request):
        zb: ZenBoard = request.app[KEY_HASS].data[DOMAIN]
        try:
            body = await request.json()
            device_id = str(body["device_id"])[:64]
            name = str(body.get("name") or "TV")[:40]
            profile = clean_profile(body.get("profile", {}))
        except (ValueError, KeyError, TypeError) as err:
            return _cors(self.json_message(f"pedido inválido: {err}", 400))
        try:
            p = zb.pairing.start(request.remote or "?", device_id, name, profile, time.time())
        except LinkError:
            return _cors(self.json_message("muitos códigos pendentes, tente daqui a pouco", 429))
        return _cors(self.json({
            "pair_id": p.pair_id, "secret": p.secret, "code": p.code,
            "expires_in": int(p.expires - time.time()), "poll_interval": 2,
        }))


class PairStatusView(HomeAssistantView):
    url = "/api/zenboard/pair/status"
    name = "api:zenboard:pair:status"
    requires_auth = False

    async def post(self, request):
        zb: ZenBoard = request.app[KEY_HASS].data[DOMAIN]
        try:
            body = await request.json()
            res = zb.pairing.poll(str(body["pair_id"]), str(body["secret"]), time.time())
        except (ValueError, KeyError, TypeError):
            return _cors(self.json_message("pedido inválido", 400))
        return _cors(self.json(res))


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
        for cmd in (ws_tvs, ws_link, ws_unlink, ws_update, ws_profile):
            websocket_api.async_register_command(hass, cmd)
    # Loaded on every frontend page, so the view type exists without a Lovelace resource.
    frontend.add_extra_js_url(hass, VIEW_JS)
    await panel_custom.async_register_panel(
        hass, frontend_url_path=DOMAIN, webcomponent_name="zenboard-panel",
        sidebar_title="Zen Board", sidebar_icon="mdi:television",
        module_url=f"{STATIC}/zenboard-panel.js?v={VERSION}", require_admin=True,
    )
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    frontend.async_remove_panel(hass, DOMAIN)
    frontend.remove_extra_js_url(hass, VIEW_JS)
    hass.data.pop(DOMAIN, None)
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
        connection.send_error(msg["id"], "not_loaded", "Zen Board não está carregado")
    elif "tv" in msg and msg["tv"] not in zb.tvs:
        connection.send_error(msg["id"], "not_found", f"TV {msg['tv']} desconhecida")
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
@callback
def ws_update(hass, connection, msg):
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
    zb.save()
    connection.send_result(msg["id"], zb.public(msg["tv"]))


@websocket_api.websocket_command({vol.Required("type"): "zenboard/profile", vol.Optional("tv"): str})
@callback
def ws_profile(hass, connection, msg):
    """Effective profile of a TV. Without `tv`, the TV whose user is asking (the TV app itself)."""
    if not (zb := _zb(hass, connection, msg)):
        return
    tv_id = msg.get("tv") or next(
        (k for k, v in zb.tvs.items() if v["user_id"] == connection.user.id), None
    )
    if tv_id is None:
        connection.send_error(msg["id"], "not_found", "este usuário não é uma TV linkada")
        return
    tv = zb.tvs[tv_id]
    connection.send_result(msg["id"], {
        "tv": tv_id, "name": tv["name"], "dashboard": tv.get("dashboard"),
        **effective_profile(tv["profile"], tv["overrides"]),
    })
