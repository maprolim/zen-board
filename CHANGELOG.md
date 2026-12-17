# Changelog

Versions of the integration and the TV app (one tag, `vX.Y.Z`). The installer add-on has its own:
[addon/CHANGELOG.md](addon/CHANGELOG.md).

## Unreleased

- **Media Control tab**: a new tab with the TV's `media_player` (previous/next channel, play/pause, mute, volume, stop, a source
  menu with the apps, power). The Remote tab's "Use in automations" footer and docs/remote.md now point to the button and media player entities.

## 0.8.0

- **Media player**: each TV gets a `media_player` (turn on/off, volume up/down, mute, play, pause, stop, next/previous as channel
  up/down, and the apps as sources), so Assist's built-in phrases ("turn off the TV", "volume up", "pause") work. No volume level:
  the TV's keys cannot read it. See [docs/remote.md](docs/remote.md#voice-assist).
- **Renaming a TV** in the tab now renames its device at once (before, only after a restart), so the names of its entities follow.
  The tab asks whether to rename the entity IDs that still use the old name too (`button.tv_sala_netflix` to
  `button.televisao_netflix`): IDs you changed yourself, or whose new name is taken, are left alone. Exposure to Assist and aliases stay.

## 0.7.0

- **Remote buttons**: each TV gets a `button` entity for every Remote-tab key (extra keys are disabled by default) and for the apps Zen Board, Netflix, Prime Video, HBO Max, Disney+, Apple TV, YouTube and the TV Apps screen, so Assist can press them ("press TV Volume up"). The Remote tab shows the app buttons under the digits. See [docs/remote.md](docs/remote.md#voice-assist).
- **Tab**: the result of a save (or any action) stays visible at the top while you scroll, so saving far down a form no longer
  looks like nothing happened.
- **Dashboard Calls**: removing a call also deletes the dashboard Zen Board created for it. The confirmation says so
  ("Remove \"X\" and its dashboard?") and has an unchecked "Keep the dashboard" box. A dashboard you picked yourself,
  or one another call or TV still uses, is never deleted; the confirmation says why. Unlinking a TV applies the same
  rule to all its dashboards. The "already exists" prompt now says why it exists and what OK and Cancel do. Zen Board
  remembers which dashboards it created (in its own storage); dashboards from earlier versions are recognised by name.

## 0.6.0

- **Dashboard Calls** (pt-BR: **Chamar Painel**) replace the Doorbell: a TV can have several, each with a name, an
  optional entity (now also `alarm_control_panel` and `input_button`) and its dashboard. Any of them can also be called
  by the new action `zenboard.call_dashboard` (automations, scripts, voice). The newest call takes over the screen and
  the countdown. The 0.5.0 doorbell becomes the Dashboard Call "Doorbell"; the TV app needs no update. See
  [docs/dashboard-calls.md](docs/dashboard-calls.md).
- **Remote tab**: a collapsed footer "Use in automations" shows the TV's remote entity and a
  ready `remote.send_command` example (both with a copy button, which also works over plain http), links to
  [docs/remote.md](docs/remote.md), and "Show commands" prints each key's name under its button.
- **Remote tab**: the power button icon is drawn as an SVG (the text glyph broke on phones); play/pause is as tall as
  back and home; less space above the keypad.

## 0.5.0

- **Doorbell**: an alert no longer lingers after the TV is switched off (Zen Board's Power switch, or the remote). The next
  ring turns the TV off at the end again.
- **Remote entity**: each TV gets `remote.<tv>_remote`; `remote.send_command` presses Samsung keys from any automation,
  script or dashboard (the Zen Board tab uses it too). See [docs/remote.md](docs/remote.md).
- **Remote tab**: new layout with play/pause, guide and a numeric keypad.

## 0.4.1

- **Zen Board tab**: the title shows the installed version.

## 0.4.0

- **Doorbell**: per TV, when an entity rings, the TV turns on and shows a chosen dashboard for X minutes (a key press
  keeps it on), or switches to it if already on (Back returns to the previous app). See [docs/dashboard-calls.md](docs/dashboard-calls.md).
- **TV power**: each TV gets a **Power** switch that Zen Board runs by itself: the state from the TV's own API,
  Wake-on-LAN repeated until it answers (both MACs, cable and Wi-Fi), off and remote keys over the TV's remote
  channel. The Samsung TV integration is no longer needed. See [docs/tv-power.md](docs/tv-power.md).

## 0.3.0

First stable release (earlier versions were test pre-releases).

- **Integration**: Zen Board sidebar tab; link a TV by the code it shows; one non-admin, local-only Home Assistant
  user per TV, deleted on unlink; per-TV profile (resolution, zoom, safe border, fill width) with overrides; one
  dashboard per TV, edited in Home Assistant's native editor inside a frame of the TV's screen; warnings for cards,
  badges and header parts the TV cannot draw; protocol version check.
- **TV app**: finds Home Assistant on the network or takes its address; link screen; draws `sections` views with
  `tile`, `entities`, `button`, `heading`, `glance`, stacks, `grid`, `thermostat`, `history-graph`,
  `picture-elements`, camera (`custom:advanced-camera-card`) and `custom:mini-graph-card`, entity badges and a
  `markdown` header; live updates; remote navigation with confirmation and safe defaults for locks and covers;
  smooth camera video through go2rtc MSE for Frigate cameras, MJPEG otherwise; token kept in Tizen's Key Manager;
  reconnection.
- Tested on a Samsung QN55Q80R (2019, Tizen 5.0).
