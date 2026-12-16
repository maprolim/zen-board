"""One media player per linked TV, so Assist's built-in media intents ("turn off the TV", "volume up", "pause") reach it.

Everything is a remote key or the power paths of the power switch; there is no new connection. The TV's volume cannot
be read back over the key channel, so there is no `VOLUME_SET`.
"""

from __future__ import annotations

from datetime import timedelta

from homeassistant.components.media_player import (
    MediaPlayerDeviceClass, MediaPlayerEntity, MediaPlayerEntityFeature, MediaPlayerState)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.event import async_track_time_interval

from . import DOMAIN, SIGNAL, ZenBoard
from .button import APPS
from .logic import key_message, launch_message

EVERY = timedelta(seconds=10)
PARALLEL_UPDATES = 0
F = MediaPlayerEntityFeature
FEATURES = (F.TURN_ON | F.TURN_OFF | F.VOLUME_STEP | F.VOLUME_MUTE | F.PLAY | F.PAUSE | F.STOP
            | F.NEXT_TRACK | F.PREVIOUS_TRACK | F.SELECT_SOURCE)
# Service -> key. Mute, play/pause keys toggle on most Samsung TVs; next/previous are the channel keys.
KEYS = {"volume_up": "KEY_VOLUP", "volume_down": "KEY_VOLDOWN", "mute_volume": "KEY_MUTE", "media_play": "KEY_PLAY",
        "media_pause": "KEY_PAUSE", "media_stop": "KEY_STOP", "media_next_track": "KEY_CHUP",
        "media_previous_track": "KEY_CHDOWN"}
SOURCES = {name: app_id for name, _, app_id in APPS.values()}


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    zb: ZenBoard = hass.data[DOMAIN]
    zb.add_media_player = lambda tv_id: add([Tv(zb, tv_id)], True)
    add([Tv(zb, tv_id) for tv_id in zb.tvs], True)


class Tv(MediaPlayerEntity):
    _attr_has_entity_name = True
    _attr_name = None  # the device's own name, so it answers to just the TV's name
    _attr_device_class = MediaPlayerDeviceClass.TV
    _attr_supported_features = FEATURES
    _attr_source_list = list(SOURCES)
    _attr_should_poll = False  # own timer, like the power switch: it stops with the entity

    def __init__(self, zb: ZenBoard, tv_id: str) -> None:
        self.zb, self.tv_id = zb, tv_id
        self._attr_unique_id = f"{tv_id}_media_player"
        self._attr_state = MediaPlayerState.OFF

    @property
    def device_info(self) -> DeviceInfo:  # read live: HA re-adds an entity whose ID changed, and its old name would undo a rename
        return self.zb.device_info(self.tv_id)

    async def async_added_to_hass(self) -> None:
        @callback
        def changed(tv_id: str) -> None:
            if tv_id == self.tv_id and tv_id in self.zb.tvs:
                self.async_schedule_update_ha_state(True)

        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL, changed))
        self.async_on_remove(async_track_time_interval(
            self.hass, callback(lambda _: self.async_schedule_update_ha_state(True)), EVERY))

    async def async_update(self) -> None:
        if self.tv_id in self.zb.tvs:
            self._set_on(await self.zb.is_on(self.tv_id))

    def _set_on(self, on: bool) -> None:
        # PLAYING, not ON: Assist's pause and next/previous only match a PLAYING player, and the TV cannot say more.
        self._attr_state = MediaPlayerState.PLAYING if on else MediaPlayerState.OFF

    async def async_turn_on(self) -> None:
        self._set_on(await self.zb.turn_on(self.tv_id))
        self.async_write_ha_state()

    async def async_turn_off(self) -> None:
        if await self.zb.turn_off(self.tv_id):
            self._set_on(False)
            self.zb.dismiss(self.tv_id)  # same as the power switch: an alert on a TV just switched off is over
            self.async_write_ha_state()

    async def press(self, message: dict) -> None:
        if not await self.zb.remote(self.tv_id, [message]):
            raise HomeAssistantError("The TV did not take it: is it on, and is Zen Board allowed on it?")

    async def async_select_source(self, source: str) -> None:
        app_id = SOURCES.get(source)
        if app_id is None:
            raise HomeAssistantError(f"Unknown source: {source}")
        await self.press(key_message(app_id) if app_id.startswith("KEY_") else launch_message(app_id))

    async def async_volume_up(self) -> None:
        await self.press(key_message(KEYS["volume_up"]))

    async def async_volume_down(self) -> None:
        await self.press(key_message(KEYS["volume_down"]))

    async def async_mute_volume(self, mute: bool) -> None:
        await self.press(key_message(KEYS["mute_volume"]))  # the key toggles: it cannot be told which way

    async def async_media_play(self) -> None:
        await self.press(key_message(KEYS["media_play"]))

    async def async_media_pause(self) -> None:
        await self.press(key_message(KEYS["media_pause"]))

    async def async_media_stop(self) -> None:
        await self.press(key_message(KEYS["media_stop"]))

    async def async_media_next_track(self) -> None:
        await self.press(key_message(KEYS["media_next_track"]))

    async def async_media_previous_track(self) -> None:
        await self.press(key_message(KEYS["media_previous_track"]))
