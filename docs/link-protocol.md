# Link protocol: TV ↔ Zen Board integration

Session F of wave 2. Code: `custom_components/zenboard/` (`logic.py` has the rules, `__init__.py` the routes).
TV simulator: `integration/tools/tv_sim.py`.

## Idea

The TV has no account or password. It asks HA for a code, shows the code on screen, and the user types that code
in the Zen Board tab, on the PC. The integration then creates a credential for that TV alone and hands it over.

## How the TV finds HA

The TV needs HA's address (e.g. `http://192.168.68.250:8123`) before anything else.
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

### 1. `POST /api/zenboard/pair` (no authentication)

Body (JSON; the TV should send `Content-Type: text/plain` so the request needs no CORS *preflight*):

```json
{
  "device_id": "DUID or another stable TV id",
  "name": "Living room",
  "profile": {
    "model": "QN55Q80R", "tizen": "5.0", "firmware": "...", "chromium": 63,
    "resolution": [1920, 1080], "memory_mb": 2560,
    "zoom": 1.0, "safe_area": 0.05, "max_live_video": 1,
    "cards": ["heading", "tile", "..."], "codecs": ["h264", "hevc"]
  }
}
```

Every profile field is optional. HA keeps only the known ones, with limits (text up to 64 characters,
resolution between 320×240 and 7680×4320, zoom 0.5 to 4, border 0 to 20%, short lists). What is missing comes from
the default (`logic.DEFAULTS`: 1920×1080, zoom 1, 5% border, 1 live video, the MVP cards).

Response `200`:

```json
{"pair_id": "...", "secret": "...", "code": "K7MP3Q", "expires_in": 600, "poll_interval": 2}
```

The TV shows the code as `K7M-P3Q`. The alphabet has no `0 O 1 I L` (read from across the room).
`400` if the body is invalid; `429` if there are too many pending.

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
| Unauthenticated endpoint on the internet (Nabu Casa) | It only creates pending entries; nothing happens unless the admin types the code. See "Later" |

The token travels over HTTP on the LAN, like all of HA without TLS. Whoever uses local HTTPS has HTTPS here too.

## Profile and overrides

- Kept in HA's `Store` (`.storage/zenboard.tvs`, part of the backup): `name`, `device_id`, `user_id`, `profile`
  (what the TV said), `overrides` (what the user changed), `dashboard`, `linked_at`.
- Effective profile = default < what the TV said < what the user set in the tab (`logic.effective_profile`).
- Overrides in the tab: **aspect** (`16:9`, `16:10`, `21:9`, `4:3`; keeps the width and recomputes the height),
  **zoom** and **safe border**. An empty field goes back to the TV's value.
- The TV view (`custom:zenboard-tv-view`) asks `zenboard/profile` with the view's `tv` and draws the frame with the
  effective profile. If the view has `zenboard.zoom`/`safe_area` in its own YAML, those win (from the spike).

## Dashboard per TV

"Create dashboard" button in the tab: creates `zenboard-<id>` (e.g. `zenboard-living_room`) through HA's public WebSocket
(`lovelace/dashboards/create` + `lovelace/config/save`), without `require_admin` (the TV's user is not an admin),
with a `custom:zenboard-tv-view` view and a title. If one with that name already exists, the tab asks whether to use
it untouched. When unlinking, the tab asks whether to delete the dashboard too.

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

Not tested: removing the integration (deletes the TVs' users). A real TV app was tested later (`docs/tv-mvp.md`):
CORS is not a problem on Tizen.

## How to install on HA OS without Samba/SSH

HA's MCP tools do not write to `custom_components`. What worked: the **File editor** add-on's API
(`core_configurator`) through ingress: `POST /api/newfolder` (`path`, `name`) and `POST /api/save` (`filename`, `text`,
`x-www-form-urlencoded` form; escape `%`, `&` and `+`), checking with `GET /api/file?filename=...`.
Then: restart HA once (new integration) and create the entry (Settings → Integrations → Zen Board,
or the config flow through MCP). Changes only in `www/` need no restart (reload the page; the version goes in `?v=`).

## Later

- After relinking a TV that already has a dashboard, the tab still says "create its dashboard" (text).
- Confirm the TV's model/IP in the tab before linking (today the code is enough).
- Per-IP request rate limit over time (today it is by pending entries) and block the endpoint from outside the LAN.
- Rename the TV in the tab (the `zenboard/update` WS accepts `name`, the field is missing) and keep the HA user's name in step.
- The view updating by itself when the profile changes (today: reload the page).
- Show in the tab whether the TV is connected right now.
- Refresh token instead of a long-lived token, if the TV app can talk to `/auth/token`.
