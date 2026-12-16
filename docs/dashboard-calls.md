# Dashboard Calls: show a dashboard on the TV when something happens

A **Dashboard Call** turns the TV on (or switches it) to a chosen dashboard when something happens: the doorbell
rings, the mailbox opens, the perimeter alarm goes off, or an automation, a script or a voice command calls it.
Set them per TV in the Zen Board tab, under **Dashboard Calls** (pt-BR: **Chamar Painel**). Zen Board turns the TV
on and off and opens its app by itself (see [tv-power.md](tv-power.md)): no media player or other integration.

![The Dashboard Calls tab](img/panel-calls.png)

| Setting | Meaning |
| --- | --- |
| Name | unique per TV (case ignored); the action finds it by this name, e.g. `Mailbox`. Edit it and press **Save** to rename; actions that use the old name must switch to the new one, and the dashboard keeps its path |
| Entity (optional) | what calls it, watched by the integration (see below). Leave it empty to call it only by the action |
| Dashboard | a normal Zen Board TV dashboard (the tab can create one); put the cameras on it |
| If the TV is off | case A: turn the TV on (Wake-on-LAN, repeated until the TV answers), open Zen Board on the dashboard, turn the TV off after **Turn it off again after (minutes)** |
| If the TV is on | case B: open Zen Board (over any other app) on the dashboard; no timer |

A Dashboard Call is called in either way, whichever comes first:

- **Its entity**: `binary_sensor` or `input_boolean` when it turns `on`; `alarm_control_panel` when it turns
  `triggered`; `event` or `input_button` on every new press.
- **The action** `zenboard.call_dashboard`, from an automation, a script or a voice command:

  ```yaml
  action: zenboard.call_dashboard
  data:
    name: Mailbox
  ```

  It calls every TV that has a Dashboard Call with that name, and fails if none has.

The dashboard the tab creates starts with a **Main dashboard** button (a `navigate` button card), so the first key press
lands on it and OK opens the TV's own dashboard. Dashboards you made earlier do not get it: add the button yourself.
When another Dashboard Call of the TV already has a dashboard, **Start from** can make the new one a copy of it
(cameras, button and all) instead of an empty one.

"Call now" runs the same flow with the saved settings, to test without the real trigger.

## The newest call wins

If another Dashboard Call is called while one is on screen, the newest takes over: its dashboard and its countdown
(the new one's minutes, started again). If the first call turned the TV on, the TV still turns off at the end.

## Behaviour

- Case A: a key press on the remote while the dashboard is up keeps the TV on (no auto-off). Calling again restarts
  the countdown. The countdown includes the TV's boot time (about 10 s plus the app start).
- Case B: **Back** leaves the dashboard and hides the app, returning to the previous app. If Tizen refuses to hide it,
  the TV's own dashboard is shown instead. The film is not paused.
- Switching the TV off ends the alert: the next call turns the TV off at the end again.
- Waking the TV needs **Settings > General > Network > Expert Settings > Power On with Mobile** on, and on a 2019
  Samsung it only worked with the TV on Wi-Fi: with the network cable plugged in the packet was ignored.

## Upgrading from 0.5.0

The single **Doorbell** of 0.5.0 becomes a Dashboard Call named `Doorbell`, with the same entity, dashboard and
settings. Nothing to do.

## How it works

The integration sets `doorbell` (the dashboard path to show) and `auto_off` in the TV's profile
(`zenboard/profile/subscribe`); the app draws that dashboard instead of its own. These names, and the app's
`zenboard/doorbell/keep` and `zenboard/doorbell/dismiss` messages, keep their 0.5.0 names, so the TV app needs no
update. The integration opens the app (`ZenBoardTV.ZenBoard`) over the TV's remote channel until the app connects. The
app sends `keep` on the first key press when `auto_off` is true and `dismiss` on Back. If the app stays away for 30 s
in case B, the dashboard is dropped. Settings live in the TV's entry (`calls`), validated by `logic.clean_calls`.

## Removing a call and its dashboard

Zen Board records the dashboards it created itself (`created` in the TV's entry, never in the dashboard). Dashboards
named `zenboard-<tv>[-<call>]` that exist before this was recorded count as created by Zen Board.

- Removing a call whose dashboard Zen Board created and nothing else uses deletes it too. The confirmation says so
  and has a "Keep the dashboard" box, unchecked by default.
- A dashboard you chose that already existed is never deleted; the call only stops using it.
- A dashboard another call or another TV uses stays, and the confirmation says why.
- Unlinking a TV applies the same rule to the TV's own dashboard and all its calls' dashboards.
- Creating a dashboard whose name already exists (for example left over from a removed call) asks before reusing it,
  without changing it.

## Four cameras at once

The 2019 TVs (Tizen 5, Chromium 63) may struggle with four live streams. `max_live_video` (the TV's profile)
limits live video; cameras beyond it show snapshots. Raise it per TV with the `max_live_video` override (`zenboard/update`). See [camera-video.md](camera-video.md).

Not done: quiet hours or "only when someone is home" (use a template binary sensor as the entity, or a condition in
the automation that calls the action), pausing the film.
