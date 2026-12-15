"""One power switch per linked TV: its state from the TV itself, on by Wake-on-LAN, off by the remote's power key."""

from __future__ import annotations

from datetime import timedelta

from homeassistant.components.switch import SwitchDeviceClass, SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.event import async_track_time_interval

from . import DOMAIN, SIGNAL, ZenBoard

EVERY = timedelta(seconds=10)
PARALLEL_UPDATES = 0


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    zb: ZenBoard = hass.data[DOMAIN]
    zb.add_power = lambda tv_id: add([Power(zb, tv_id)], True)
    add([Power(zb, tv_id) for tv_id in zb.tvs], True)


class Power(SwitchEntity):
    _attr_has_entity_name = True
    _attr_name = "Power"
    _attr_device_class = SwitchDeviceClass.SWITCH
    _attr_icon = "mdi:television"
    _attr_should_poll = False  # own timer: it stops with the entity, also when the TV is unlinked

    def __init__(self, zb: ZenBoard, tv_id: str) -> None:
        self.zb, self.tv_id = zb, tv_id
        self._attr_unique_id = f"{tv_id}_power"
        tv = zb.tvs[tv_id]
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, tv_id)}, name=tv["name"], manufacturer="Samsung", model=tv["profile"].get("model"),
        )

    async def async_added_to_hass(self) -> None:
        @callback
        def changed(tv_id: str) -> None:  # the app connecting or leaving is a good moment to look again
            if tv_id == self.tv_id and tv_id in self.zb.tvs:
                self.async_schedule_update_ha_state(True)

        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL, changed))
        self.async_on_remove(async_track_time_interval(
            self.hass, callback(lambda _: self.async_schedule_update_ha_state(True)), EVERY))

    async def async_update(self) -> None:
        if self.tv_id in self.zb.tvs:
            self._attr_is_on = await self.zb.is_on(self.tv_id)

    async def async_turn_on(self, **kwargs) -> None:
        self._attr_is_on = await self.zb.turn_on(self.tv_id)
        self.async_write_ha_state()

    async def async_turn_off(self, **kwargs) -> None:
        if await self.zb.turn_off(self.tv_id):
            self._attr_is_on = False  # it answers "standby" for a few seconds, then nothing
            self.zb.dismiss(self.tv_id)  # an alert on a TV just switched off is over: its app's socket lingers for a while
            self.async_write_ha_state()
