<p align="center"><img src="custom_components/zenboard/brand/icon@2x.png" alt="Zen Board logo" width="128"></p>

<h1 align="center">Zen Board</h1>

Home Assistant dashboards on Samsung Tizen TVs whose built-in browser cannot run Home Assistant's frontend.
You design the TV's dashboard in Home Assistant, from your computer, with Home Assistant's own editor; the TV
shows it live and you use it with the remote.

![A Home Assistant dashboard on a Samsung Q80R](docs/img/tv-dashboard.webp)

| Link a TV from Home Assistant | Design its dashboard with the TV frame |
|---|---|
| ![The Zen Board tab in Home Assistant](docs/img/link-tab.png) | ![The editor with the TV frame](docs/img/editor.png) |

## Supported TVs

| TV | Status |
|---|---|
| Samsung QN55Q80R (2019, Tizen 5.0, Chromium 63) | Tested |
| Other Samsung Tizen TVs (2017 and later) | Untested: they should work, reports welcome |

Needs Home Assistant OS or Supervised for the installer add-on, and Home Assistant 2026.10 or later.

## How it works

| Piece | What it does |
|---|---|
| **Integration** (`custom_components/zenboard`, HACS) | A **Zen Board** tab in the sidebar: link TVs by a code shown on the TV, one profile per TV (screen, zoom, safe border), one dashboard per TV edited in Home Assistant's native editor inside a frame of the TV's screen, warnings for cards the TV cannot draw. |
| **TV app** (`tv/`, built from `core/`) | A Tizen web app that finds Home Assistant on the network, shows a link code, then draws the TV's dashboard and keeps it live. |
| **Installer add-on** (`addon/`) | Signs the TV app with your own Samsung developer certificates and installs or updates it over the TV's developer connection. It stops itself when idle. |

Each linked TV gets its own Home Assistant user (not admin, local network only). Unlinking deletes it.

## Install

1. **Integration.** In HACS, ⋮ → **Custom repositories**, add `https://github.com/maprolim/zen-board` as
   **Integration**, download **Zen Board** and restart Home Assistant. Then **Settings → Devices & services →
   Add integration → Zen Board**. A **Zen Board** tab appears in the sidebar.
2. **Add-on.** **Settings → Add-ons → Add-on store → ⋮ → Repositories**, add `https://github.com/maprolim/zen-board`,
   install **Zen Board Installer** and start it.
3. **TV developer mode.** On the TV open **Apps → ⚙ Settings** (top right), type FAST **1 2 3 4 5** with the remote, turn
   **Developer mode** on and set **Host PC IP** to your Home Assistant host's IP. Restart the TV completely (unplug it for 30 seconds).
4. **Certificates.** In the installer, check the TV, then either **Sign in to Samsung** (a free Samsung account; the
   installer shows a one-line command to run on the computer with your browser) or **Import .p12 files** from Tizen
   Studio. Details: [addon/DOCS.md](addon/DOCS.md).
5. **Install** the app on the TV from the installer. It opens and shows a code.
6. **Link.** In the Zen Board tab, **Link a TV** and type the code.
7. **Design.** **Design dashboard** opens the TV's dashboard in Home Assistant's editor, framed like the TV's screen.
   Save, and the TV redraws by itself.

## What the TV draws

`sections` views with `tile`, `entities`, `button`, `heading`, `glance`, stacks, `grid`, `thermostat`,
`history-graph` and `picture-elements` cards; `custom:advanced-camera-card` (or `custom:frigate-card`) and
`custom:mini-graph-card`, redrawn by the TV app itself; entity badges and a `markdown` header. Any other card shows as "Card not supported" on
the TV, and the editor and the tab warn about it. Full list: [docs/tv-mvp.md](docs/tv-mvp.md).

## Limits

- `custom:` cards do not run on the TV; only the ones above are redrawn.
- Locks, covers, valves, sirens and alarms only act with an explicit `tap_action` in the card.
- Doorbell: when it rings, the TV turns on (or switches) to a dashboard with the cameras. See [docs/doorbell.md](docs/doorbell.md).
- Camera video: smooth (go2rtc MSE) for Frigate cameras up to 1080p, MJPEG otherwise. See [docs/camera-video.md](docs/camera-video.md).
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
