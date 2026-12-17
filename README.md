<p align="center"><img src="custom_components/zenboard/brand/icon@2x.png" alt="Zen Board logo" width="128"></p>

<h1 align="center">Zen Board</h1>

<p align="center">☕ Zen Board is free, open source, and took a great deal of effort to create. If you find it useful, you can support its development:<br>
<a href="https://ko-fi.com/omathma"><img src="https://img.shields.io/badge/Support%20on-Ko--fi-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support Zen Board on Ko-fi" height="56"></a><br>
Thank you for using Zen Board! 💙<br>
<br>
<br></p>

Home Assistant dashboards on Samsung Tizen TVs whose built-in browser cannot run Home Assistant's frontend.
You design the TV's dashboard in Home Assistant, from your computer, with Home Assistant's own editor; the TV
shows it live and you use it with the remote.

![A Home Assistant dashboard on a Samsung Q80R](docs/img/tv-dashboard.webp)

## What you get

1. **A dashboard on the TV.** Your Home Assistant dashboard, drawn live on the TV, and driven with the TV remote. When the
   doorbell rings, the mailbox opens or an automation calls it, the TV turns on (or switches) to a dashboard with your
   cameras ([docs/dashboard-calls.md](docs/dashboard-calls.md)). Removing a call also deletes the dashboard Zen Board
   created for it (after you confirm).
2. **The TV remote inside Home Assistant.** Each linked TV gets a `remote` entity and a **Remote** tab in the Zen Board
   panel: volume, channels, D-pad, back, home, play/pause, guide and number keys. Any automation, script or dashboard can
   press the same keys with `remote.send_command`, and every key and app (Netflix, YouTube and others) is also a `button`
   entity, so Assist can press it by voice ([docs/remote.md](docs/remote.md)). The TV on and off switch comes with it,
   and so does a `media_player` (power, volume, mute, play and pause, channel up and down, the apps as sources), so Assist's
   built-in phrases work: "turn off the TV", "volume up", "pause".

The **Zen Board** tab in the Home Assistant sidebar has one block per TV, with four tabs:

| Settings | Remote | Media Control | Dashboard Calls |
|---|---|---|---|
| ![The Settings tab: link a TV and open its dashboard editor](docs/img/link-tab.png) | ![The Remote tab: the TV remote keys](docs/img/panel-remote.png) | ![The Media Control tab: the TV's media player](docs/img/panel-media.png) | ![The Dashboard Calls tab: what the TV shows when something happens](docs/img/panel-calls.png) |
| Link the TV, set its screen, open the editor. Renaming the TV renames its device, and the tab offers to rename its entity IDs too | Press the TV's keys and open its apps from Home Assistant | The TV's `media_player` as a control: channel, play and pause, volume, source and power | Show a dashboard on the TV when the doorbell rings, the mailbox opens or an automation calls it |

**Design** opens the TV's dashboard in Home Assistant's own editor, inside a frame of the TV's screen:

![The editor with the TV frame](docs/img/editor.png)

## Supported TVs

| TV | Status |
|---|---|
| Samsung QN55Q80R (2019, Tizen 5.0, Chromium 63) | Tested |
| Other Samsung Tizen TVs (2017 and later) | Untested: they should work, reports welcome |

## How it works

| Piece | What it does |
|---|---|
| **Integration** (`custom_components/zenboard`, HACS) | A **Zen Board** tab in the sidebar: link TVs by a code shown on the TV, one profile per TV (screen, zoom, safe border), one dashboard per TV edited in Home Assistant's native editor inside a frame of the TV's screen, warnings for cards the TV cannot draw. |
| **TV app** (`tv/`, built from `core/`) | A Tizen web app that finds Home Assistant on the network, shows a link code, then draws the TV's dashboard and keeps it live. |
| **Installer add-on** (`addon/`) | Signs the TV app with your own Samsung developer certificates and installs or updates it over the TV's developer connection. It stops itself when idle. |

Each linked TV gets its own Home Assistant user (not admin, local network only). Unlinking deletes it.

## Prerequisites

Required:

- [ ] **Home Assistant 2026.10 or later**, and [HACS](https://hacs.xyz) to install the integration.
- [ ] **Home Assistant OS or Supervised** (64-bit: aarch64 or amd64) for the installer add-on. Without add-ons
  (Container or Core) the TV app must be signed and installed by hand, see [Limits](#limits).
- [ ] **A Samsung Tizen TV** from 2017 or later, see [Supported TVs](#supported-tvs).
- [ ] **Home Assistant and the TV on the same local network.** The installer, the TV app and Wake-on-LAN all work over the LAN.
- [ ] **Developer mode on the TV**, with Host PC IP set to your Home Assistant's IP (step 3 below).
- [ ] **Samsung developer certificates**: a free Samsung account to sign in, or `.p12` files from Tizen Studio
  ([addon/DOCS.md](addon/DOCS.md#4-certificates)).

Only for some features:

- [ ] **TV power-on and the doorbell wake-up**: **Settings > General > Network > Expert Settings > Power On with Mobile**
  switched on in the TV ([docs/tv-power.md](docs/tv-power.md)). The TV is also asked to allow Home Assistant's remote
  the first time ("Allow?").
- [ ] **Doorbell**: a `binary_sensor`, `input_boolean` or `event` entity for the bell, and a dashboard with your cameras
  ([docs/dashboard-calls.md](docs/dashboard-calls.md)).
- [ ] **Smooth camera video**: the Frigate add-on and its Home Assistant integration, with go2rtc streams
  ([docs/camera-video.md](docs/camera-video.md)). Without Frigate the cameras still work, as slower MJPEG.

The Samsung TV and Wake-on-LAN integrations are not needed.

## Install

1. **Integration.** In HACS, ⋮ → **Custom repositories**, add `https://github.com/maprolim/zen-board` as
   **Integration**, download **Zen Board** and restart Home Assistant. Then **Settings → Devices & services →
   Add integration → Zen Board**. A **Zen Board** tab appears in the sidebar.
2. **Add-on.** **Settings → Add-ons → Add-on store → ⋮ → Repositories**, add `https://github.com/maprolim/zen-board`,
   install **Zen Board Installer** and start it.
3. **TV developer mode.** On the TV open **Apps → ⚙ Settings** (top right), type FAST **1 2 3 4 5** with the remote, turn
   **Developer mode** on and set **Host PC IP** to your Home Assistant host's IP. Restart the TV completely (unplug it for 30 seconds).
4. **Certificates.** The TV only runs apps signed with Samsung developer certificates. In the installer:
   1. Press **Search the network** (or **Add by IP**), then **Check** on the TV.
   2. Press **Sign in to Samsung**. The installer shows a one-line command.
   3. Run it on the computer where you use your browser (PowerShell on Windows, a terminal on macOS or Linux).
   4. Your browser opens Samsung's page: sign in with a free Samsung account (create one if needed).
   5. The installer receives the certificates and shows them as ready. They last about a year.

   Already have `author.p12` and `distributor.p12` from Tizen Studio? Use **Import .p12 files** instead.
   Details and fixes: [addon/DOCS.md](addon/DOCS.md#4-certificates).
5. **Install** the app on the TV from the installer. It opens and shows a code.
6. **Link.** In the Zen Board tab, **Link a TV** and type the code.
7. **Design.** **Design dashboard** opens the TV's dashboard in Home Assistant's editor, framed like the TV's screen.
   Save, and the TV redraws by itself.

## What the TV draws

`sections` views with `tile`, `entities`, `button`, `heading`, `glance`, stacks, `grid`, `thermostat`,
`history-graph` and `picture-elements` cards; `custom:advanced-camera-card` (or `custom:frigate-card`) and
`custom:mini-graph-card`, redrawn by the TV app itself; entity badges and a `markdown` header. Any other card shows as "Card not supported" on
the TV, and the editor and the tab warn about it. Full list: [docs/tv-mvp.md](docs/tv-mvp.md).

## Camera video

Cameras in a `custom:advanced-camera-card` play live on the TV. Zen Board works without Frigate, but **smooth video
needs Frigate** (the add-on and its Home Assistant integration). Without it you get a slow picture.

| You have | The card shows | What to expect |
|---|---|---|
| **Frigate add-on + Frigate integration** (HACS); camera stream up to 1080p, or a `<camera>_sub` stream in go2rtc | **Smooth video** | About 10 to 15 frames per second (as many as the camera sends), under 1 s behind live |
| Frigate, but the camera has only a stream above 1080p (many 2K/4K main streams) | MJPEG | The TV cannot decode that size smoothly. Add a smaller `_sub` stream to get smooth video |
| **No Frigate** (generic, ONVIF or cloud cameras) | **MJPEG** from Home Assistant | A few frames per second (2 fps measured on one camera): it moves, but like a slideshow |
| More cameras than `max_live_video` allows, or off screen | Snapshots | A new still picture about twice a second |

The card tries them in this order and falls back by itself when one fails. Nothing breaks without Frigate. A smoother
path without Frigate is a possible future item, not promised.

To tell which one a camera uses: smooth and almost live is Frigate; a few pictures per second is MJPEG. The TV's
console says why a camera left the smooth path (`camera video failed, MJPEG instead: <camera> <reason>`).
Setup, measurements and limits: [docs/camera-video.md](docs/camera-video.md).

## Limits

- `custom:` cards do not run on the TV; only the ones above are redrawn.
- Locks, covers, valves, sirens and alarms only act with an explicit `tap_action` in the card.
- Dashboard Calls: when the doorbell rings, the mailbox opens, the alarm goes off or an automation calls it, the TV
  turns on (or switches) to a chosen dashboard. See [docs/dashboard-calls.md](docs/dashboard-calls.md).
- Camera video: smooth only with Frigate; other cameras get MJPEG, a few frames per second. See [Camera video](#camera-video).
- Samsung developer certificates last about one year; the installer warns 30 days before and reinstalls with new ones.
- A factory reset of the TV removes developer mode and the app.
- Home Assistant Container or Core (no add-ons): the TV app must be signed and installed by hand.

## Troubleshooting

- Installer messages and fixes: [addon/DOCS.md#troubleshooting](addon/DOCS.md#troubleshooting).
- Linking and the TV's token: [docs/link-protocol.md](docs/link-protocol.md).
- Bugs: [open an issue](https://github.com/maprolim/zen-board/issues/new/choose) with the TV model, firmware and Home Assistant version.

## Repository

| Folder | What it is |
|---|---|
| [`custom_components/zenboard/`](custom_components/zenboard/) | Home Assistant integration |
| [`integration/`](integration/) | Integration tests and a TV simulator |
| [`core/`](core/) | Card renderer (TypeScript) used by the TV app |
| [`tv/`](tv/) | Tizen web app |
| [`addon/`](addon/) | Installer add-on |
| [`docs/`](docs/) | [Documentation index](docs/README.md) |
| [`spikes/`](spikes/) | Early feasibility tests (history) |

Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Security: [SECURITY.md](SECURITY.md). Changes: [CHANGELOG.md](CHANGELOG.md).

## License and notice

Apache-2.0, see [LICENSE](LICENSE). The add-on vendors code from [Samstream](https://github.com/Mrslimon/samstream)
(Apache-2.0).

Zen Board is an independent project. It is not affiliated with, endorsed by or sponsored by Samsung, Home Assistant
or the Open Home Foundation. "Samsung" and "Tizen" are trademarks of Samsung Electronics; "Home Assistant" is a
trademark of the Open Home Foundation.
