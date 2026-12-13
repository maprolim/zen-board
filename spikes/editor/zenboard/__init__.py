"""Zen Board spike: sidebar panel, TV view module and a fake TV profile."""

from pathlib import Path

import voluptuous as vol

from homeassistant.components import panel_custom, websocket_api
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.typing import ConfigType

DOMAIN = "zenboard"
STATIC = "/zenboard_static"

# Fake profile: the real one comes from the TV when it is linked.
PROFILES = {
    "living_room": {
        "name": "Living room (QN55Q80R, fake)",
        "resolution": [1920, 1080],
        "zoom": 1.0,
        "safe_area": 0.05,
        "chromium": 63,
        "max_live_video": 1,
        "cards": [
            "heading", "tile", "entities", "button", "glance", "grid",
            "thermostat", "picture-entity", "markdown",
        ],
    }
}


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    await hass.http.async_register_static_paths(
        [StaticPathConfig(STATIC, str(Path(__file__).parent / "www"), False)]
    )
    # Loaded on every frontend page, so the view type exists without a Lovelace resource.
    add_extra_js_url(hass, f"{STATIC}/zenboard-tv-view.js")
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path="zenboard",
        webcomponent_name="zenboard-panel",
        sidebar_title="Zen Board",
        sidebar_icon="mdi:television",
        module_url=f"{STATIC}/zenboard-panel.js",
        require_admin=True,
    )
    websocket_api.async_register_command(hass, ws_profile)
    return True


@websocket_api.websocket_command(
    {vol.Required("type"): "zenboard/profile", vol.Optional("tv", default="living_room"): str}
)
@callback
def ws_profile(hass: HomeAssistant, connection, msg) -> None:
    profile = PROFILES.get(msg["tv"])
    if profile is None:
        connection.send_error(msg["id"], "not_found", f"unknown TV {msg['tv']}")
        return
    connection.send_result(msg["id"], profile)
