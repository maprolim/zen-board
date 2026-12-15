# Remote keys in Home Assistant

![The Remote tab of the Zen Board panel](img/panel-remote.png)

Each linked TV gets a **Remote** entity (`remote.<tv>_remote`, on the TV's Zen Board device). The Remote tab of the
Zen Board panel uses it, and so can any automation, script or dashboard: `remote.send_command` presses Samsung remote
keys on the TV over the same channel as the power key (see [tv-power.md](tv-power.md)).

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
