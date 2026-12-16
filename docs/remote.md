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

Assist only acts on entities you expose to it (Settings > Voice assistants > Expose), and its built-in sentences cannot
call `remote.send_command`. Expose the button entities you want (not all 30: names such as "5" or "Up" are easy to
mishear) and say:

- English: "press TV Volume up", "push TV Netflix".
- Portuguese (pt-BR): Home Assistant has no built-in sentence for buttons. "liga TV Netflix" is understood but looks for
  a switch or light and answers that no such device exists. Add a custom sentence file,
  `config/custom_sentences/pt-BR/zenboard.yaml`, then restart Home Assistant (or reload Assist):

```yaml
language: "pt-BR"
intents:
  HassTurnOn:
    data:
      - sentences:
          - "(aperta|pressiona|aperte|pressione) {name}"
        slots:
          domain: button
```

  `conversation.reload` also loads it. Say the button's full name, TV name included: with a TV named "TV Sala",
  "aperta TV Sala Netflix" presses the button and Assist answers "botão ligado"; "aperta TV Netflix" answers that no
  such device exists.
- Give a button an alias in its entity settings to say it differently ("cinco" for "5", "netflix" for "TV Netflix").
- "Channel 123" is not one key: use a script that sends `KEY_1`, `KEY_2`, `KEY_3`, `KEY_ENTER` with
  `remote.send_command`, or an LLM-backed Assist agent that may call it.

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
