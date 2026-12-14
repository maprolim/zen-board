# Zen Board TV: MVP (session E of wave 2)

Date: 2026-12-13. TV: QN55Q80R (Tizen 5.0, Chromium 63). HA 2026.12.2 with the integration from branch `claude/integracao-mvp-fcec18`.
Code: `core/` (card renderer) and `tv/` (Tizen app). State: **works on a real TV**, end to end.

## What worked on the TV

| Item | Result |
|---|---|
| Finding HA | Scanning the TV's `/24` network on port 8123 found `192.168.1.10` by itself, in under 15 s. One HA: goes straight on; several: a list; none: a field to type the address |
| Link by code | The TV shows the code (`BB3-DDE`), the user types it in the Zen Board tab, the TV gets the token and keeps it in `localStorage`. No token in the code and no password on the TV |
| Profile sent when linking | model `QN55Q80RAGXZD`, Tizen 5.0, firmware, Chromium 63, 1920×1080, 1913 MB, h264/hevc/vp9 codecs, supported cards |
| Dashboard | Reads `zenboard/profile` → `lovelace/config` of the TV's dashboard. Uses the first `custom:zenboard-tv-view` view or, if there is none, the first one with `sections` |
| Layout | Same as HA's: 4 sections on a 1920 TV with a 5% border, a `column_span: 2` section with 24 columns, tile 6 columns × 1 row, `grid_options`, old `layout_options`, old section `title` becomes a heading |
| Live | The TV subscribes **only to the entities on screen** (`subscribe_entities` with `entity_ids`; the TV has ~200 MB free). Saving the dashboard in HA redraws the TV by itself (`lovelace_updated`), also when the user changed the whole layout |
| On/off | OK on the living room table light tile turned the light on (yellow icon, "On"); OK again turned it off |
| Confirmation | Actions with `confirmation` (e.g. "Garage gate: are you sure?") open a Yes/No dialog on the TV. Focus starts on **No**, and Back answers "No" |
| D-pad | Arrows find the nearest item in that direction, staying in the same column when possible. Focus is a white outline, and the focused item always stays inside the safe border (the screen scrolls). With no item in that direction, ↑/↓ scroll (sensor-only dashboards) |
| Back | On the dashboard: back to the top and the first card; already at the top, it leaves the app. On the code screen: goes back to change the address |
| Border and zoom | Same math as the editor view: screen = resolution ÷ zoom, inset by the safe border. Tested with the profile (zoom 1, border 5%) and with `zenboard: {zoom: 1.25, safe_area: 0.08}` on the view (1536×864, 3 columns) |
| `mdi:` icons | Come from HA itself (`/static/mdi/*.json`, as its frontend loads them). The default icons per domain ship with the app (`@mdi/js`, only the used ones) |
| `glance`, `vertical-stack`, `horizontal-stack`, `grid` | Added after the MVP, at the author's request. Tested with their real dashboard: 6 `glance` and a stack (with thermostats inside, not supported yet) |
| OK safety | Lock, cover (gate, blind), valve, siren and alarm **do not act by default**: in HA a tap on them only opens the details. They only act with a `tap_action` written in the card (and they respect `confirmation`). Test: `core/test/actions.test.ts` |
| `thermostat`, `history-graph`, `picture-elements`, camera, mini-graph | Added for the author's real dashboard (see "Wave 3 cards" below) |
| Card not on the list | Shows as "Card not supported: <type>" |
| Install | Samstream path (`spikes/tv/samstream_path.py sign-install`), `zenboard` certificate, passwords typed by the user in the terminal. Signs in 0.1 s, installs in 1.8 s |

## Wave 3 cards

The renderer (`core/src/render.ts`) draws these cards too. `custom:` cards do not run on the TV (they depend on HA's frontend):
when the type is recognized, the TV swaps it for our own drawing. The list goes in the profile (`SUPPORTED`), so the editor warning does not flag these types.

| On the dashboard | On the TV |
|---|---|
| `thermostat` | Name, mode, big temperature (current, with `show_current_as_primary`, or target) and − and + buttons, which call `climate.set_temperature` with the entity's step. With the `climate-hvac-modes`, `climate-fan-modes` and `climate-swing-modes` features, one row of chips each (OK calls `climate.set_hvac_mode`, `set_fan_mode`, `set_swing_mode`; a feature's own `fan_modes`/`swing_modes`/`hvac_modes` list narrows the entity's; `style: icons|dropdown` is ignored, always chips). `custom:` features (such as `custom:service-call`) do not show. The low/high range is not adjustable |
| `history-graph` | Numeric entities become lines in a single chart (with legend and min/max); the others become state bands over time, as in HA |
| `picture-elements` | The image (`dark_mode_image`, because the TV is dark) with `state-icon`, `state-label` and `icon` placed by `style` (`left`, `top`, `transform`, `color`…). OK toggles the icons that have an action. An `icon`/`state-icon` of a `camera.*` entity with no `tap_action` (or `more-info`) opens that camera full screen over the dashboard (same video path as the camera card, so `max_live_video` applies; OK or Back closes it and frees the live slot; Frigate cameras play the smooth video, others MJPEG; it takes the only live slot, so a camera card that was live goes back to a snapshot until chosen again); the focused item shows name and state in a footer. Other element types (`service-button`, `image`, `conditional`) are skipped |
| `custom:advanced-camera-card` (and the old name `custom:frigate-card`) | One camera at a time, with the camera names as buttons below; OK switches. Video is go2rtc's MSE stream through the Frigate integration's proxy for Frigate cameras, else HA's MJPEG (`/api/camera_proxy_stream/<camera>?token=<access_token>`); see `docs/camera-video.md`. At most `max_live_video` live cameras on screen (profile; 1 today): the last chosen camera stays live, the others show a snapshot, refreshed about twice a second. Off-screen cameras stop playing and give the live slot back (checked on the Q80R). If the MJPEG drops: retries in 3 s with a fresh token. Nothing else from the card's configuration (`live`, `view`, menus, Frigate recordings) is used |
| `custom:mini-graph-card` | Icon, name, live value and the chart (line, or bars with `show.graph: bar`) of the **first** entity, in `hours_to_show × points_per_hour` points (time-weighted average) |

Test on the TV with the real dashboard: no "Card not supported"; camera Wall 1 live (1280 px), switching to the
intercom with the buttons with a single open stream; the centers of the floor plan icons measured on screen match the configured
`left`/`top`; OK on the living room table light icon turned the light on and off (confirmed in HA); the D-pad walks the floor plan and scrolls to the
second one; thermostats, mini-graph (60 bars, 1 h) and history (line + 3 bands) live. App JS memory: ~10 MB.
Names given as objects (`{type: entity}`) and `enum` states (moon phase) show raw, as in the rest of the MVP.

History: `history/history_during_period` over the WebSocket, `minimal_response` and no attributes, only for the card's entities on screen.
The TV asks again when a state on screen changes and the last request is older than one chart point (minimum 1 min). No timers.

Safety: the floor plan icons use the same rule (`canAct` in `core/src/hass.ts`, test in `core/test/actions.test.ts`):
the curtain with no `tap_action` gets no focus; the gate with `tap_action: toggle` and `confirmation` asks first. `icon` elements (the floor plan's cameras)
only act with a written `tap_action`.

## CORS: not a problem

The plan's biggest risk did not happen. The Tizen app runs from `file://` with `<access origin="*">`, and the TV's Chromium **does not apply CORS** to it:
the `fetch` of `/static/mdi/iconMetadata.json`, which **has no** `Access-Control-Allow-Origin`, returned `200` (`type: cors`).
The `/api/zenboard/pair*` routes work either way, because they already send `Access-Control-Allow-Origin: *`.
**Nothing to change in the integration** because of CORS. One effect: the TV could even use `/auth/token` (refresh token instead of the
long-lived token, an open item of the integration), since its closed CORS does not apply to the app.

## How to use

```
cd tv
npm install
npm run build          # tsc (lib es2017) + esbuild chrome63 → tv/app/
npm test               # layout, action and chart rules (node, no dependencies)
```

Install (from the repo root; stop Tizen Studio's `sdb` first, because the TV's `sdbd` takes a single connection):

```
uv run --python 3.12 --with cryptography python spikes/tv/samstream_path.py sign-install <tv-ip> tv/app
```

### Installing without typing the passwords each time (serve mode)

`python spikes/tv/samstream_path.py serve [dir]` asks the two certificate passwords once and keeps them in memory only.
While it runs, anything that can write to `<dir>/requests/` (default: next to the script) installs by dropping
`<name>.json` with `{"app": "<built app folder>", "ip": "<optional>"}`; the outcome is in `<dir>/results/<name>.txt`.
It only installs folders inside the Zen Board repository (or its worktrees) whose `config.xml` is `ZenBoardTV.ZenBoard`, and only on the
TV IPs listed in `ZB_TVS` (comma-separated). One request at a time. Development aid: the installer add-on replaces it for users.

### Development without reinstalling (`tv/dev.mjs`)

1. Install the development build once (`node build.mjs --dev`). Its `index.html` runs the code stored in `localStorage` (`zb_dev`), or the installed `main.js`.
2. `sdb connect <ip>`, `sdb shell 0 debug ZenBoardTV.ZenBoard` (shows the port) and `sdb forward tcp:<port> tcp:<port>`.
3. `node dev.mjs <port> push` builds and runs on the TV in ~10 s; `eval "<js>"` reads the state; `key 40 40 13` presses keys (37–40 arrows, 13 OK, 10009 Back).

Lessons from the test:
- The TV's DevTools takes **one client at a time**: a forgotten `dev.mjs` blocks the next ones.
- `Input.dispatchKeyEvent` does not respond on the TV. So `dev.mjs` schedules synthetic `keydown`s inside the app and reads the result afterwards.
- An evaluation that waits for the Back handling can hang. Hence the rule: no command waits for the TV, and each call gives up after 8 s.

## Tizen 5 / Chromium 63 findings

- **CSS read back comes with a decimal comma** (`zoom: 1,25`, `122,88px`, `pt-BR` locale). The applied value is right; only the reading comes out like that. Do not read numbers from `style`: the app keeps the border in a `data-pad`.
- With CSS `zoom`, `getBoundingClientRect` comes without the scale, but it is consistent across elements, so proximity navigation works.
- `fetch` has no timeout nor `AbortController` in Chromium 63: the link uses `XMLHttpRequest` with `timeout`.
- `tsc` with the `es2017` lib caught an icon that does not exist in `@mdi/js`. It only checks the ES lib: newer DOM APIs are not caught.
- `tizen.systeminfo` (BUILD, WIFI_NETWORK, memory) works without extra privileges. The user agent has no `Chrome/`: the version comes from a Tizen → Chromium table.

## Wave 4: robust TV (session T)

- **Token storage.** On the TV the token goes to Tizen's Key Manager (`tizen.keymanager`, `tv/src/token.ts`): the platform stores it encrypted and only this app's package can read it back; no privilege needed (measured on the Q80R). Trade-off: no Key Manager password, because one embedded in the `.wgt` would add nothing; so it protects against copying the app's data, not against someone with a developer-mode shell on the TV. A token left in `localStorage` by the MVP moves over by itself. If the Key Manager fails, the token stays in `localStorage` rather than losing the link. Off a TV (PC browser) it is `localStorage`.
- **Reconnection.** HA restarting or a short drop: a "Reconnecting" banner over the dashboard. After 30 s, or with no network at all: a full screen saying which (no network, or HA not answering at the address) with an "Another address" button. After 60 s the TV scans its network for a HA that accepts its token and moves to the new address by itself. A 30 s ping (and one when the TV wakes from standby or the network returns) drops a dead socket so the library reconnects. A revoked token (or this TV removed in HA) goes back to the code screen with a note.
- **Protocol version.** `protocol: 1` is sent when pairing; a different version from `/pair` or `zenboard/profile` shows "Update needed" and says which side is older.
- **Profile subscription** (`zenboard/profile/subscribe`): the TV redraws when its profile changes in the tab; the open subscription is also what the tab shows as "connected". Older integrations answer `unknown_command` and the TV ignores it.
- **App icon** (house with a TV, 512×423; the Q80R shows nothing for other sizes).

## Left for later

- The `grid` card's `square` is ignored.
- Special `entities` rows `weblink`, `attribute`, `call-service`… (`conditional`, `button`, `divider` and `section` are drawn, `conditional` only with `state`/`numeric_state`/`and`/`or`/`not` conditions), card `visibility` (today the card disappears),
  tile `features`, `name` as an object (`{type: device}` falls back to `friendly_name`), `hass:` icons/custom icon sets.
- `url`/`more-info` do nothing beyond the default: no details screen on the TV. `navigate` only leaves the doorbell
  dashboard for the TV's own (any path): there is no other place to go.
- **Zoom or border changed in the tab** only arrive when some dashboard is saved or the TV reconnects: the integration does not announce profile changes.
  Proposal for the integration: a `zenboard_profile_updated` event (or a `zenboard/subscribe_profile` WS).
- The TV does not learn the name the user gave when linking: it sends `"TV <model>"`, and the tab asks for the name.
- `homeassistant.local` (mDNS) was not tested: the scan found it by IP.
- The scan only covers the TV's `/24` network.
- Visual test done by the user looking at the TV; screenshots through DevTools still do not work.

## View badges and header (0.2.2)

The TV draws the top area of a sections view as the native editor shows it: the header card, then or before the
badges (`header.badges_position`, default bottom), `layout: start|center` (`responsive` is `start`: the TV is wide).

- **Badges**: type `entity` (or an entity id) with `icon`, `name`/`show_name`, `show_state`, `state_content` (`state` and
  attributes only), `show_entity_picture`, `color` and `visibility` (`state`, `numeric_state`, `and`/`or`/`not`; other
  conditions count as true). OK does something only with an explicit `toggle` or `perform-action` tap action (same
  `runAction`, so `confirmation` and the lock rules apply); no tap action or `more-info` does nothing, since the TV
  has no details dialog and an alarm badge must never fire by accident.
- **Header**: a `markdown` card. Its template is rendered by Home Assistant (`render_template` subscription, allowed for
  the TV's non-admin user: the frontend's own markdown card uses it for every user), so it follows state changes.
  The Markdown renderer is a small subset (headings, paragraphs, lists, bold, italic, code; links keep their text).
- **`{{ user }}` is the TV's own HA user** ("Zen Board · TV Living room"), not a person: the header says "Hello Zen Board · TV Living room".
  A later option may substitute a display name.
- **Not drawn, and warned about in the tab and the editor frame**: other badge types, other header cards, `footer`,
  `background`. The TV reports what it draws in `profile.badges` and `profile.header` (docs/link-protocol.md).
