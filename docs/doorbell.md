# Doorbell: show a dashboard with the cameras when it rings

Per TV, in the Zen Board tab (its own **Doorbell** card under the TV, in three steps). It needs a doorbell entity and
the TV's media player in Home Assistant (for Samsung: the Samsung Smart TV integration), because Zen Board turns the
TV on and off and launches its app through that player.

| Setting | Meaning |
| --- | --- |
| 1. Doorbell entity | `binary_sensor` or `input_boolean` (rings when it turns `on`), or an `event` entity (rings on every new event) |
| 1. Doorbell dashboard | a normal Zen Board TV dashboard (the tab can create one); put the cameras on it |
| 2. If the TV is off | case A: turn the TV on (the player's `turn_on` when it has one, plus a Wake-on-LAN packet to the MACs of its device), open Zen Board on the doorbell dashboard, turn the TV off after **Turn it off again after (minutes)** |
| 3. If the TV is on | case B: open Zen Board (over any other app) on the doorbell dashboard; no timer |
| Media player (advanced) | empty by default: found from the IP the TV had when it was linked (the player whose integration entry has that host), else the only Samsung player. Set it to override. A TV linked before this existed has no IP: relink it or set the player |

The dashboard the tab creates starts with a **Main dashboard** button (a `navigate` button card), so the first key press
lands on it and OK opens the TV's own dashboard. Dashboards you made earlier do not get it: add the button yourself.

"Ring now" runs the same flow with the saved settings, to test without the doorbell.

## Behaviour

- Case A: a key press on the remote while the dashboard is up keeps the TV on (no auto-off). Ringing again restarts
  the countdown. The countdown includes the TV's boot time (about 10 s plus the app start).
- Case B: **Back** leaves the doorbell dashboard and hides the app, returning to the previous app. If Tizen refuses
  to hide it, the TV's own dashboard is shown instead. The film is not paused.
- The integration listens to the entity itself: no automation to write.
- Waking the TV needs **Settings > General > Network > Expert Settings > Power On with Mobile** on, and on a 2019
  Samsung it only worked with the TV on Wi-Fi: with the network cable plugged in the packet was ignored.

## How it works

The integration sets `doorbell` (the dashboard path) and `auto_off` in the TV's profile
(`zenboard/profile/subscribe`); the app draws that dashboard instead of its own. It opens the app with
`media_player.play_media` (`media_content_type: app`, id `ZenBoardTV.ZenBoard`) until the app connects. The app sends
`zenboard/doorbell/keep` on the first key press when `auto_off` is true and `zenboard/doorbell/dismiss` on Back. If
the app stays away for 30 s in case B, the doorbell dashboard is dropped. Settings live in the TV's entry
(`doorbell`), validated by `logic.clean_doorbell`.

## Four cameras at once

The 2019 TVs (Tizen 5, Chromium 63) may struggle with four live streams. `max_live_video` (the TV's profile)
limits live video; cameras beyond it show snapshots. Raise it per TV with the `max_live_video` override (`zenboard/update`). See [camera-video.md](camera-video.md).

Not done: quiet hours or "only when someone is home" (use a template binary sensor as the doorbell entity), pausing
the film.
