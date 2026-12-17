# Remote keys in Home Assistant

![The Remote tab of the Zen Board panel](img/panel-remote.png)

Each linked TV gets three entities on its Zen Board device: a **Remote** (`remote.<tv>_remote`), a **button** per key and
app (see [Buttons](#buttons)) and a **media player** (see [Voice (Assist)](#voice-assist)). The Remote tab of the Zen Board
panel uses the remote, and so can any automation, script or dashboard: `remote.send_command` presses Samsung remote
keys on the TV over the same channel as the power key (see [tv-power.md](tv-power.md)). Use the buttons when something
picks one key or app (Assist, a dashboard tile), the media player for the usual media services.

The **Media Control** tab shows the media player: previous/next channel, play/pause, mute, volume, stop, a source menu (the
apps) and power.

The Remote tab has a collapsed **Use in automations** footer with the entity id and this example (copy buttons), and a
**Show commands** switch that prints each key's name under its button.

```yaml
action: remote.send_command
target:
  entity_id: remote.living_room_remote
data:
  command: [KEY_HOME, KEY_RIGHT, KEY_ENTER]   # several keys in order
  num_repeats: 3                              # optional: repeat the whole list
  delay_secs: 0.4                             # optional: pause between repeats
```

- `remote.turn_on` / `remote.turn_off` do what the Power switch does (Wake-on-LAN, `KEY_POWER`).
- The entity is **on** when the TV answers on its network API, like the Power switch.
- Key names are the Samsung ones. `KEY_VOLUP`, `VOLUP` and `volup` mean the same key.
- A key the TV does not have is ignored by the TV, not reported: Zen Board only learns whether the TV took the message.
- If the TV refuses Zen Board (removed from its Device Connection Manager), the action fails and the TV asks again.

## Buttons

Every TV also gets one **button** entity per key and per app, on the same device, so Assist, dashboards and automations
can use them (`button.press`) without writing `remote.send_command`.

- Keys: every key of the Remote tab, digits included, is enabled. Extra keys (`KEY_MENU`, `KEY_SOURCE`, `KEY_INFO`,
  `KEY_PLAY`, `KEY_PAUSE`, `KEY_REWIND`, `KEY_FF`, `KEY_STOP` and the four colour keys) exist but are disabled; enable
  them in the entity settings. `KEY_POWER` has no button: the Power switch does it.
- Apps: Zen Board, Netflix, Prime Video, HBO Max, Disney+, Apple TV and YouTube launch the app; **Apps** opens the TV's
  own Apps screen (`KEY_APPS`). The app ids were taken from a QN55Q80R in Brazil; an app that is not installed on your
  TV does nothing.
- Entity ids come from the names (`button.<tv>_volume_up`, `button.<tv>_disney`), so look them up in the entity list.

## Voice (Assist)

Each TV has a `media_player` named after the TV, so Assist's built-in media phrases reach it: turn on/off, volume up/down,
mute, pause, continue, next/previous (channel up/down). Expose it to Assist (Settings > Voice assistants > Expose) and give
it an alias such as "TV" if you like. Add the TV's own name as an alias too: Assist matches names and aliases, not the
device name a nameless entity inherits. Notes:

- There is no volume level: the key channel cannot read it, so "set the volume to 30%" does not work (up and down do).
- Mute and pause/play send the TV's own keys, which toggle.
- Zen Board reports the player as playing while the TV is on, because Assist's pause and next only match a playing player.
- Home Assistant has no built-in phrase for choosing a source, so apps are not reachable through the media player by voice
  (`media_player.select_source` works in automations). For an app, expose its `button` entity and say "press the Netflix button".

The Remote keys and apps are also `button` entities you can expose. How Assist understands what you say (sentences, aliases,
languages) is set up in Home Assistant, not in Zen Board: see
[custom sentences](https://www.home-assistant.io/voice_control/custom_sentences/) and
[aliases](https://www.home-assistant.io/voice_control/aliases/).
"Channel 123" is not one key: use a script that sends `KEY_1`, `KEY_2`, `KEY_3`, `KEY_ENTER` with `remote.send_command`.

## Key names

| Button | Key |
| --- | --- |
| Volume up / down, mute | `KEY_VOLUP`, `KEY_VOLDOWN`, `KEY_MUTE` |
| Channel up / down | `KEY_CHUP`, `KEY_CHDOWN` |
| Up, down, left, right, OK | `KEY_UP`, `KEY_DOWN`, `KEY_LEFT`, `KEY_RIGHT`, `KEY_ENTER` |
| Back, Home | `KEY_RETURN`, `KEY_HOME` |
| Play / pause (toggles) | `KEY_PLAY_BACK` |
| Guide | `KEY_GUIDE` |
| Digits | `KEY_0` … `KEY_9` |
| Power (toggles) | `KEY_POWER` |

Other Samsung keys work the same way, for example `KEY_MENU`, `KEY_SOURCE`, `KEY_INFO`, `KEY_PLAY`, `KEY_PAUSE`,
`KEY_REWIND`, `KEY_FF`, `KEY_STOP`, `KEY_RED`, `KEY_GREEN`, `KEY_YELLOW`, `KEY_CYAN`.
