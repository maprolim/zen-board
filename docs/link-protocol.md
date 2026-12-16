# Link protocol: TV ↔ Zen Board integration

Session F of wave 2. Code: `custom_components/zenboard/` (`logic.py` has the rules, `__init__.py` the routes).
TV simulator: `integration/tools/tv_sim.py`.

## Idea

The TV has no account or password. It asks HA for a code, shows the code on screen, and the user types that code
in the Zen Board tab, on the PC. The integration then creates a credential for that TV alone and hands it over.

## How the TV finds HA

The TV needs HA's address (e.g. `http://192.168.1.10:8123`) before anything else.
In the MVP it comes from the app's configuration (installed by hand). In v1 the installer add-on writes the address
into the `.wgt` when installing. The TV does not discover HA by itself (the web app cannot do mDNS).

## Step by step

```
TV                                        HA (integration)                    User on the PC (Zen Board tab)
 | POST /api/zenboard/pair  (no auth)   ->|
 |   {device_id, name, profile}           | keeps it pending (10 min)
 |<- {pair_id, secret, code, expires_in,  |
 |    poll_interval}                      |
 | shows "ABC-DEF"                        |
 | POST /api/zenboard/pair/status ------->|   (every 2 s)
 |<- {status: "pending"}                  |
 |                                        |<-- WS zenboard/link {code, name?} ---| types the code
 |                                        | creates the TV's user + token        |
 |                                        |--- result: TV linked --------------->|
 | POST /api/zenboard/pair/status ------->|
 |<- {status: "linked", tv_id,            | hands it over once and forgets
 |    access_token}                       |
 | WS /api/websocket with the token       |
 | zenboard/profile -> profile + dashboard|
```

## Protocol version

The TV app and the integration speak protocol **1** (`logic.PROTOCOL`). The TV sends `"protocol": 1` on `/pair`
(missing means 1, as the MVP app did); the pairing response and the profile carry `"protocol": 1` too. Any other
number on `/pair` gets `409 {"message": ..., "protocol": 1}`; a profile with another `protocol` means the
integration changed. In both cases the TV shows "update needed" instead of breaking silently. The number only goes
up on a change that an older TV app or integration cannot handle.

### 1. `POST /api/zenboard/pair` (no authentication, local network only)

Body (JSON; the TV should send `Content-Type: text/plain` so the request needs no CORS *preflight*):

```json
{
  "device_id": "DUID or another stable TV id",
  "name": "Living room",
  "protocol": 1,
  "profile": {
    "model": "QN55Q80R", "tizen": "5.0", "firmware": "...", "chromium": 63,
    "resolution": [1920, 1080], "memory_mb": 2560, "link": "wired",
    "zoom": 1.0, "safe_area": 0.05, "max_live_video": 1,
    "cards": ["heading", "tile", "..."], "codecs": ["h264", "hevc"],
    "badges": ["entity"], "header": ["markdown"]
  }
}
```

`badges` and `header` (protocol 1, added in 0.2.2) list the view badge types and header card types the TV draws;
the tab warns about the rest. A profile without them (an older app) draws neither, so the tab warns about a view's
badges and header until that TV's app is updated. Older integrations drop the two fields and keep working.

`link` is `"wired"` or `"wireless"`: how the TV is on the network (the same words as `networkType` in Samsung's
`:8001/api/v2/`). The tab shows it as an icon; a TV that never reported it shows "unknown".

Every profile field is optional. HA keeps only the known ones, with limits (text up to 64 characters,
resolution between 320×240 and 7680×4320, zoom 0.5 to 4, border 0 to 20%, short lists). What is missing comes from
the default (`logic.DEFAULTS`: 1920×1080, zoom 1, 5% border, 1 live video, the MVP cards).

Response `200`:

```json
{"pair_id": "...", "secret": "...", "code": "K7MP3Q", "expires_in": 600, "poll_interval": 2, "protocol": 1}
```

The TV shows the code as `K7M-P3Q`. The alphabet has no `0 O 1 I L` (read from across the room).
`400` if the body is invalid; `409` on a protocol mismatch; `429` if there are too many pending; `403` if the
request does not come from the local network (private, loopback or link-local address) or comes through
Nabu Casa's remote connection. The same `403` applies to `/pair/status`.

### 2. `POST /api/zenboard/pair/status` (no authentication)

Body: `{"pair_id": "...", "secret": "..."}`. Responses:

| `status` | Means | The TV does |
|---|---|---|
| `pending` | nobody typed it yet (`expires_in` = seconds left) | keeps asking |
| `linked` | carries `tv_id` and `access_token` | stores the token, stops asking, connects |
| `expired` | the code expired, wrong `secret`, or the token was already handed over | asks for a new code (step 1) |

### 3. In the tab: WS `zenboard/link` (admin only)

`{"type": "zenboard/link", "code": "k7m-p3q", "name": "Living room"}`. Case, spaces and hyphens do not matter.
Errors: `bad_code` (wrong or expired), `locked` (too many wrong ones in a row).

### 4. The TV uses the token

HA's normal WebSocket (`/api/websocket`, `{"type": "auth", "access_token": ...}`), as in the TV spike.
Then `{"type": "zenboard/profile"}` without `tv` returns the TV's own effective profile and its `dashboard`
(`url_path`, or `null` if not created yet). With the `url_path`, the TV reads `lovelace/config` and draws.

### 4b. Report: `zenboard/report`

`{"id": 6, "type": "zenboard/report", "profile": {...}}` (the TV only; no `tv` field, so it can only touch its own
entry). The app sends it on every connect, so the stored profile follows app updates; HA cleans it like the pairing
profile and keeps the user's overrides. Older integrations answer `unknown_command` and the app ignores it.

### 5. Live profile: `zenboard/profile/subscribe`

`{"id": 7, "type": "zenboard/profile/subscribe"}` (the TV, without `tv`) or with `"tv": "<id>"` (the editor view,
the tab). HA answers with a plain `result`, then sends the whole profile as an event right away and again on every
change: zoom, border, aspect, fill width, name, dashboard, relinking, and the TV connecting or dropping.

```json
{"id": 7, "type": "event", "event": {
  "protocol": 1, "tv": "living_room", "name": "Living room", "dashboard": "zenboard-living-room",
  "connected": true, "resolution": [1920, 1080], "zoom": 1.0, "safe_area": 0.05, "fill_width": true,
  "max_live_video": 1, "cards": ["..."], "model": "...", "tizen": "5.0"}}
```

**For the TV app (session T):** subscribe instead of calling `zenboard/profile` once, treat every event as the
new profile (re-lay out the screen; read `lovelace/config` again if `dashboard` changed), and keep the
subscription open. **Holding it is the "connected" signal**: while the TV's own subscription is open, `connected`
is `true` in the tab; when the WebSocket closes, HA drops it and the tab shows "not connected". `zenboard/profile`
(one-shot) still works and returns the same fields. `name` is the name the user gave when linking (or renamed to in
the tab), not the `"TV <model>"` the TV sent when pairing; the TV uses it as `{{ user }}` in the header.

### 6. Dashboard Calls (additive, protocol stays 1)

The profile also carries `"doorbell": "<dashboard path>" | null` and `"auto_off": bool`. While `doorbell` is set the
app draws that dashboard instead of `dashboard`. The TV sends `zenboard/doorbell/keep` (a key was pressed while
`auto_off` is true: HA stops the auto-off) and `zenboard/doorbell/dismiss` (Back on the doorbell dashboard).
The field and message names come from 0.5.0's doorbell; they now serve every Dashboard Call.
`zenboard/update` takes `calls` (the list, see [dashboard-calls.md](dashboard-calls.md)) and `zenboard/call/test`
(admin, `tv` and `name`) calls one. Apps without this ignore the fields and keep showing `dashboard`.

## The credential

- **One HA user per TV**, named `Zen Board · <name>`: "Users" group (not admin), **local network only**
  (`local_only`), no password (does not show on the login screen).
- **Long-lived token** (10 years) for that user. It is what worked in the TV spike, and it saves the TV from calling
  `/auth/token` (whose CORS is closed in HA). The long lifetime is not the protection: unlinking is.
- **Unlinking** (button in the tab, WS `zenboard/unlink`) deletes the user. HA invalidates the token and closes the
  TV's open WebSocket right away (the simulator shows it).
- **Linking the same TV again** (same `device_id`, e.g. app reinstalled) replaces the user and the token and keeps the
  name, the dashboard and what the user overrode.
- **Removing the integration** unlinks every TV (deletes the users) and deletes the storage.

## Security

| Risk | Defense |
|---|---|
| Guessing the code | The code is only typed in the tab, which needs a logged-in admin. 31⁶ ≈ 887 million codes. After 5 wrong codes in a row, linking locks for 1 minute |
| An old code used later | Expires in 10 minutes. Once typed it is no longer valid; the TV has 2 minutes to fetch the token |
| Another device grabbing the TV's token | The token only goes to whoever has `pair_id` + `secret` (random, 128 and 256 bits), which only the TV got. It goes out once. Constant-time comparison |
| Flooding HA with requests | At most 3 pending per IP (the oldest drops: a TV that restarts does not get stuck) and 20 in total (`429`). All in memory, gone when HA restarts |
| The TV sending a malicious profile | Only known fields, with type and limit. The panel escapes the TV's name and texts before showing them |
| Token leak | User without admin, local network only; unlinking revokes it |
| Unauthenticated endpoint on the internet (Nabu Casa, port forwarding) | Both pairing endpoints answer `403` unless the request comes from a local address and not through Nabu Casa. Even then it only creates pending entries; nothing happens unless the admin types the code |

The token travels over HTTP on the LAN, like all of HA without TLS. Whoever uses local HTTPS has HTTPS here too.

## Profile and overrides

- Kept in HA's `Store` (`.storage/zenboard.tvs`, part of the backup): `name`, `device_id`, `user_id`, `profile`
  (what the TV said), `overrides` (what the user changed), `dashboard`, `linked_at`.
- Effective profile = default < what the TV said < what the user set in the tab (`logic.effective_profile`).
- Overrides in the tab: **name** (also renames the TV's HA user), **aspect** (`16:9`, `16:10`, `21:9`, `4:3`; keeps
  the width and recomputes the height), **zoom**, **safe border** and **fill width**. An empty field goes back to
  the TV's value.
- **Fill width** (`fill_width`, default `true`): the sections share the whole usable width (screen minus safe border)
  instead of stopping at HA's 500 px column cap, and the cards grow with them. The rule is
  `columnMaxWidth`/`gridMaxWidth` in `core/src/layout.ts`; the editor frame applies the same rule through
  `--ha-view-sections-column-max-width`. Off: the grid looks like HA's plain `sections` view, centered.
- The TV view (`custom:zenboard-tv-view`) subscribes to `zenboard/profile/subscribe` with the view's `tv` and draws
  the frame with the effective profile, again on every change (no reload). If the view has `zenboard.zoom`/`safe_area` in its own YAML, those win (from the spike).

## Dashboard per TV

"Create dashboard" button in the tab: creates `zenboard-<id>` (e.g. `zenboard-living_room`) through HA's public WebSocket
(`lovelace/dashboards/create` + `lovelace/config/save`), without `require_admin` (the TV's user is not an admin),
with a `custom:zenboard-tv-view` view and a title. TV dashboards never show in HA's sidebar: they are created hidden,
and the integration hides the dashboard of every linked TV at startup and when the tab assigns one (only
`show_in_sidebar` changes). They open from the tab: **Design dashboard** (edit mode) and **Open dashboard**. If one with that name already exists, the tab asks whether to use
it untouched. When unlinking, the tab deletes the dashboards Zen Board created for the TV (a "Keep the dashboard" box skips it); see
[dashboard-calls.md](dashboard-calls.md#removing-a-call-and-its-dashboard).

- **Lost TV view type.** The TV view must keep `type: custom:zenboard-tv-view`: without it the editor shows no TV
  frame, no safe border and no warnings (the TV still draws the first sections view). It gets lost when the view's
  YAML is replaced, or when its type is changed in HA's view settings dialog, which lists no custom types: leave that
  field alone. The tab flags a sections view that carries `zenboard.tv` but another type (or, with no TV view left,
  the first sections view) and offers **Restore TV frame**, which sets the type back and keeps every section, card,
  badge and header.
- **Copy from a dashboard…** picks one of HA's dashboards (Overview included) and one of its views, and replaces the
  TV view's sections, badges, header and `max_columns` with that view's, keeping the type, `path` and `zenboard` key.
  Only sections views can be copied (masonry, panel and sidebar views do not map to the TV grid), and dashboards
  generated automatically (strategy) have no stored cards. The tab asks before replacing, then lists the warnings.

## Tested on the production HA (2026-12-13, HA 2026.12.2)

With the simulator (`python integration/tools/tv_sim.py http://<ha>:8123`) and the tab in the browser, as admin:

| Step | Result |
|---|---|
| Invalid profile on `/pair` (zoom 99) | `400`, with `Access-Control-Allow-Origin: *` |
| Wrong code in the tab | "Wrong or expired code" |
| Right code, typed in lowercase with a hyphen | TV linked; the tab shows model, Tizen, Chromium, resolution, memory |
| The TV gets the token and connects to the WebSocket | `auth_ok`; `zenboard/profile` without `tv` returns its profile |
| Code unused for 10 min | the simulator gets `expired` |
| Zoom 1.25 and 8% border in the tab, then "Create dashboard" | a test dashboard is created; the TV view draws the 1536×864 screen with an 8% border (real profile, not the fake one) |
| Linking the same TV again | HA closes the old token's connection; the new one gets the `dashboard` and the overrides |
| Unlink (and delete the dashboard) | HA closes the TV's connection right away; no "Zen Board" user, TV or dashboard is left |

A real TV app was tested later (`docs/tv-mvp.md`): CORS is not a problem on Tizen.

Wave 4 (session G, 2026-12-13, HA 2026.12.2), with the simulator speaking protocol 1 and the live subscription:

| Step | Result |
|---|---|
| `/pair` with `protocol: 2` | `409` with `protocol: 1` |
| Simulator linked | the tab shows "connected" by itself; it turns "not connected" when the simulator drops |
| Rename + fill width off in the tab | the simulator gets an event with the new name and `fill_width: false`; the HA user is renamed |
| Relinking the same TV (with a dashboard) | "linked again. It keeps its dashboard /…", the old connection closes |
| Zoom 1.25 + fill width off from the tab, editor open | the frame re-lays out without a reload; on again, the sections fill the safe area |
| Card and section ⋮ menus in the frame | open at normal size, next to the button |
| Unlink + delete the test dashboard | only the author's TV, user and dashboard are left |

Removing the integration (deletes the TVs' users and tokens and the storage) is covered by
`integration/tests/test_init.py` in CI, not run on production.

## How to install on HA OS without Samba/SSH

HA's MCP tools do not write to `custom_components`. What worked: the **File editor** add-on's API
(`core_configurator`) through ingress: `POST /api/newfolder` (`path`, `name`) and `POST /api/save` (`filename`, `text`,
`x-www-form-urlencoded` form; escape `%`, `&` and `+`), checking with `GET /api/file?filename=...`.
Then: restart HA once (new integration) and create the entry (Settings → Integrations → Zen Board,
or the config flow through MCP). Changes only in `www/` need no restart (reload the page; the version goes in `?v=`).

## Later

- Confirm the TV's model/IP in the tab before linking (today the code is enough).
- Per-IP request rate limit over time (today it is by pending entries).
- Refresh token instead of a long-lived token, if the TV app can talk to `/auth/token`.
