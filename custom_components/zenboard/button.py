"""Buttons per linked TV, so Assist can press them (it cannot call `remote.send_command`): one per remote key, and one per app."""

from __future__ import annotations

from homeassistant.components.button import ButtonEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import APP_ID, DOMAIN, ZenBoard
from .logic import KEYS, key_message, launch_message

PARALLEL_UPDATES = 0

# The apps: id -> (name, mdi icon, Tizen app id). The Remote tab's app buttons use the same ids (zenboard-remote.js).
# Tizen ids differ by model year and region. Checked on a QN55Q80R (Tizen 5.0, Brazil) by asking the TV for its installed
# apps (remote channel event `ed.installedApp.get`) and matching by name. Not checked elsewhere: ask your TV the same way.
APPS = {
    "zenboard": ("Zen Board", "mdi:view-dashboard", APP_ID),
    "netflix": ("Netflix", "mdi:netflix", "3201907018807"),
    "prime_video": ("Prime Video", "mdi:amazon", "3201512006785"),
    "hbo_max": ("HBO Max", "mdi:movie-open", "3202301029760"),
    "disney_plus": ("Disney+", "mdi:movie-star", "3201901017640"),
    "apple_tv": ("Apple TV", "mdi:apple", "3201807016597"),
    "youtube": ("YouTube", "mdi:youtube", "111299001912"),
    "apps": ("Apps", "mdi:apps", "KEY_APPS"),  # not an app id: the TV's own Apps screen is a remote key
}


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    zb: ZenBoard = hass.data[DOMAIN]
    zb.add_buttons = lambda tv_id: add(buttons(zb, tv_id))
    add([b for tv_id in zb.tvs for b in buttons(zb, tv_id)])


def buttons(zb: ZenBoard, tv_id: str) -> list[ButtonEntity]:
    return [KeyButton(zb, tv_id, *k) for k in KEYS] + [AppButton(zb, tv_id, k, *a) for k, a in APPS.items()]


class TvButton(ButtonEntity):
    _attr_has_entity_name = True

    def __init__(self, zb: ZenBoard, tv_id: str, uid: str, name: str, icon: str) -> None:
        self.zb, self.tv_id = zb, tv_id
        self._attr_unique_id, self._attr_name, self._attr_icon = f"{tv_id}_{uid}", name, icon
        tv = zb.tvs[tv_id]
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, tv_id)}, name=tv["name"], manufacturer="Samsung", model=tv["profile"].get("model"),
        )

    def message(self) -> dict:
        raise NotImplementedError

    async def async_press(self) -> None:
        if not await self.zb.remote(self.tv_id, [self.message()]):
            raise HomeAssistantError("The TV did not take it: is it on, and is Zen Board allowed on it?")


class KeyButton(TvButton):
    def __init__(self, zb: ZenBoard, tv_id: str, key: str, name: str, icon: str, enabled: bool) -> None:
        super().__init__(zb, tv_id, f"key_{key.removeprefix('KEY_').lower()}", name, icon)
        self.key = key
        self._attr_entity_registry_enabled_default = enabled

    def message(self) -> dict:
        return key_message(self.key)


class AppButton(TvButton):
    def __init__(self, zb: ZenBoard, tv_id: str, uid: str, name: str, icon: str, app_id: str) -> None:
        super().__init__(zb, tv_id, f"app_{uid}", name, icon)
        self.app_id = app_id

    def message(self) -> dict:
        return key_message(self.app_id) if self.app_id.startswith("KEY_") else launch_message(self.app_id)
