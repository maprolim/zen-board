"""One remote entity per linked TV: `remote.send_command` presses Samsung keys by name, for automations and scripts."""

from __future__ import annotations

import asyncio
from collections.abc import Iterable
from datetime import timedelta
from typing import Any

from homeassistant.components.remote import ATTR_DELAY_SECS, ATTR_NUM_REPEATS, DEFAULT_DELAY_SECS, RemoteEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.event import async_track_time_interval

from . import DOMAIN, ZenBoard
from .logic import key_message, normalize_key

EVERY = timedelta(seconds=10)
PARALLEL_UPDATES = 0


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    zb: ZenBoard = hass.data[DOMAIN]
    zb.add_remote = lambda tv_id: add([Remote(zb, tv_id)], True)
    add([Remote(zb, tv_id) for tv_id in zb.tvs], True)


class Remote(RemoteEntity):
    _attr_has_entity_name = True
    _attr_name = "Remote"
    _attr_should_poll = False  # own timer, like the power switch: it stops with the entity

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_track_time_interval(
            self.hass, callback(lambda _: self.async_schedule_update_ha_state(True)), EVERY))

    def __init__(self, zb: ZenBoard, tv_id: str) -> None:
        self.zb, self.tv_id = zb, tv_id
        self._attr_unique_id = f"{tv_id}_remote"
        tv = zb.tvs[tv_id]
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, tv_id)}, name=tv["name"], manufacturer="Samsung", model=tv["profile"].get("model"),
        )

    async def async_update(self) -> None:
        if self.tv_id in self.zb.tvs:
            self._attr_is_on = await self.zb.is_on(self.tv_id)

    async def async_turn_on(self, **kwargs: Any) -> None:
        self._attr_is_on = await self.zb.turn_on(self.tv_id)

    async def async_turn_off(self, **kwargs: Any) -> None:
        if await self.zb.turn_off(self.tv_id):
            self._attr_is_on = False

    async def async_send_command(self, command: Iterable[str], **kwargs: Any) -> None:
        keys = [normalize_key(c) for c in command]  # all checked before the first press
        repeats, delay = kwargs.get(ATTR_NUM_REPEATS, 1), kwargs.get(ATTR_DELAY_SECS, DEFAULT_DELAY_SECS)
        for i in range(repeats):
            if i:
                await asyncio.sleep(delay)
            if not await self.zb.remote(self.tv_id, [key_message(k) for k in keys]):
                raise HomeAssistantError("The TV did not take the key: is it on, and is Zen Board allowed on it?")
