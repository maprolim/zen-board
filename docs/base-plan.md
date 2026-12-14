# Zen Board: base plan

> Background document (history or research), not user instructions. Current docs: [README](../README.md), [docs index](README.md).

The project's reference document. Every work session starts by reading this file.
Decisions change here first, then in the code.

## 1. Goal

Home Assistant on Samsung (Tizen) TVs, in a distributable form: anyone with HA and a Samsung TV can use it.
The user designs the TV's dashboard in their own HA, from the PC, and the TV shows it and obeys.

Reference TV (the author's): Samsung QN55Q80R (2019), Tizen 5.0, Chromium 63. It is not on the bench: everything is done over the network.

## 2. Components

| Name | What it is |
|---|---|
| **Zen Board TV** | Packaged Tizen web app (`.wgt`). Modern TS compiled with esbuild for `chrome63`. Uses the TV APIs: `tvinputdevice` (every remote key), `AVPlay` (hardware video), lifecycle (open with parameters), `systeminfo`. |
| **Zen Board HA** | What the user installs in HA. Inside, two pieces: |
| ↳ integration (HACS) | **Zen Board** tab in the sidebar (like Z2M/ESPHome). Lists and links TVs, keeps each TV's profile, creates each TV's dashboard, offers actions and entities for automations. Keeps data in HA's storage (part of the backup). |
| ↳ installer add-on | Installs and updates Zen Board TV on the TV over the network. Stays installed (stopped) to update or reinstall if the certificate expires or the TV is reset. |
| **core** | Shared library that draws the cards. The same one the TV uses, so what shows up is predictable. |

Out of scope: plain Docker or Core HA (no add-ons). For those, the app is installed by hand.

## 3. Product rules (set by the author)

1. **Everything from the PC.** The TV only shows a code; the link is made in the Zen Board tab.
2. **It only draws after linking.** When linking, the TV reports what it is (Tizen/Chromium version, real resolution, memory, codecs). That is the **TV profile**.
3. **Zen Board knows how much the TV can take.** Each card type declares what it needs; the profile says what the TV has. E.g. the limit of simultaneous videos.
4. **Aspect ratio, zoom and safe border** per TV: detected when linking, the user can override them.
5. **Visual design with HA's native tools.** Each TV gets a real HA dashboard (e.g. `zenboard-living-room`), edited in the native editor. Zen Board adds a *TV view* that shows that TV's screen frame.
   - Decided: **native editor**. HA's card picker cannot be filtered, so incompatibility becomes a **warning** (on the card, in the Zen Board tab) and the TV refuses the card. No real blocking.
6. The doorbell (HA turns the TV on and shows the camera) is the **high point**, not the focus. It comes last.

## 4. User flow (target)

1. Installs Zen Board HA and opens the Zen Board tab.
2. The tab finds the Samsung TVs on the network; they pick one; the add-on installs Zen Board TV.
3. Zen Board TV opens with a code; they type the code on the PC. TV linked, profile saved.
4. "Design dashboard" opens the native editor on that TV's dashboard, with the TV's frame.
5. The TV shows the dashboard and updates live when it changes.

## 5. Current state (2026-12-13)

**The MVP works on a real TV, end to end**, and went beyond its scope. The three wave 2 branches
(`claude/integracao-mvp-fcec18`, `claude/tv-mvp-4f4224` and `claude/xenodochial-northcutt-20477d`) were joined
into a monorepo with CI in wave 3 ([PR #1](https://github.com/maprolim/zen-board/pull/1)):

| Folder | What it has | Report |
|---|---|---|
| `custom_components/zenboard/` | Integration: Zen Board tab, link by code, one HA user per TV (no admin, local network only), profile with overrides (aspect, zoom, border), `zenboard-<id>` dashboard, `zenboard/profile` WS, unlink. At the repository root because HACS and hassfest only look for it there | `docs/link-protocol.md` |
| `integration/` | Integration tests (pure and with HA) and `tv_sim.py` | |
| `core/` and `tv/` | Card renderer and Tizen app: finds HA on the network, link by code, same layout as `sections`, live, directional, OK safety, `thermostat`, `history-graph`, `picture-elements`, camera (MJPEG) and `mini-graph` cards | `docs/tv-mvp.md` |

Already proven: TV view in the native editor (`docs/spike-editor.md`), install through the Samstream path in ~2 s
(`docs/spike-tv.md`), 1920×1080 logical screen, fast WebSocket, camera MJPEG. Cards on the TV today: `tile`, `entities`,
`button`, `heading`, `glance`, stacks, `grid`, `thermostat`, `history-graph`, `picture-elements`, camera and `mini-graph`.

## 6. Delivery levels

### MVP: **done**

### v1 (must-have to distribute)
Done: TV view, compatibility warnings, main cards, unlink.
Missing:
- Editor: the card's ⋮ menu is out of place inside the frame; the view and the TV should update by themselves when the profile changes.
- Tab: rename the TV, show whether it is connected, wrong text after relinking, login-free endpoint for the local network only.
- TV: token stored safely, robust reconnection, app icon, off-screen camera should stop playing.
- **Installer add-on** (Samstream path) and TV discovery, including issuing the certificate.
- Fill the TV width, smooth camera video, protocol version, removal cleanup, versioned releases, supported TVs (see wave 4).
- Distribution: public repository, license, integration installable through HACS, documentation, non-affiliation notice,
  e-mail to the Open Home Foundation, review screenshots that show the author's HA.

### Nice-to-have
- **Doorbell** (HA turns the TV on and shows the intercom) and actions for automations (`zenboard.show_camera`, switch dashboard).
- Configurable remote keys (e.g. red opens cameras).
- Several dashboards per TV, switched with the remote; details screen (`more-info`) on the TV.
- More card details: special `entities` rows, `visibility`, badges, tile `features`.
- Samsung store.
- Wider app icon on the TV: the Q80R apps bar shows the 512x423 icon squarer than the store apps (~11:6). A 660x360 icon was ignored (default icon shown), so find what the bar does with the image and design within 512x423. See `assets/icon/render.py`.

## 7. Open questions to verify

| Question | Status |
|---|---|
| Does the TV turn on over the network? | From HA over Wi-Fi it **did not**. Research (`docs/pesquisa-rede-tv.md`, being written): provisional recommendation **cable + fixed IP + "Power on with mobile"**; the hands-on test on the TV decides. Blocks the doorbell |
| Keys sent by HA (`remote.send_command`) do not reach the app | Before configurable keys |
| What happens to the app when the certificate expires (2027-12-13) | Watch; the add-on should reinstall with a new certificate |
| DUID limit per certificate (reports of 10 or 50) | Before the add-on installs on several TVs |
| Issue the Samsung certificate without Tizen Studio (Samstream's flow) | In the add-on |
| `homeassistant.local` (mDNS) on the TV | Not tested; the IP scan works |
| Trademark: e-mail to the Open Home Foundation | Before publishing |

Resolved (details in the reports): logical resolution, video, Samstream path, view in the editor, store (postponed),
install tools, link CORS.

## 8. Next waves

This session only takes care of the base planning. Each piece of work below runs in its own session. Sessions ask
their questions in their own conversation.

### Wave 3: consolidate: **done** ([PR #1](https://github.com/maprolim/zen-board/pull/1))
- **K. Join and organize.** Merge the three branches into `main` (the author's decision), monorepo (`core/`, `tv/`,
  `integration/`, `addon/`, `docs/`) and **CI on GitHub Actions** running `tsc`, the core tests and the integration
  pytest against current HA. CI takes the heavy tests off the author's PC. Needs the repository on GitHub.
  Everything in the repository is in English, and CI fails on Portuguese left in docs or comments.

### Wave 4: v1 (in parallel, after K)

New must-haves added by the author (2026-12-13):
- **Fill the TV width.** On the real TV the dashboard leaves about 1/6 of the screen empty on each side: the layout
  copies the `sections` view's maximum column width. A per-TV profile option, "fill width", on by default, splits the
  whole usable width (screen minus safe area) among the columns, and cards grow with it. The editor frame must use
  the same calculation, so the preview stays what the TV shows.
- **Camera video optimization** (moved up from nice-to-have). Today the TV plays the HA MJPEG stream at a few
  frames per second. Goal: smooth video, for example AVPlay with go2rtc/Frigate streams (RTSP or HLS-TS), with the
  MJPEG path as the fallback and the `max_live_video` limit from the profile.

Must-haves found in the planning review:
- **Protocol version.** The TV sends `protocol: 1` when pairing; `zenboard/profile` returns `protocol: 1`. On a
  mismatch the TV shows "update needed" instead of breaking silently. Documented in `docs/link-protocol.md`.
- **Removing the integration** deletes the TV users and tokens: test it.
- **Versioned releases** on GitHub (integration zip for HACS and the unsigned `.wgt` for the add-on).
- **Supported TVs** stated in the docs (only the Q80R, Tizen 5.0, is tested).

| Session | Does | Owns |
|---|---|---|
| **G. Editor, tab and layout** | ⋮ menu, live profile (integration event + view and TV updating by themselves), rename, connected status, LAN-only endpoint, wrong text after relinking, **fill width** (profile option, editor frame and `core/src/layout.ts`), protocol version on the integration side, removal test | `custom_components/`, `integration/`, `core/src/layout.ts` |
| **T. Robust TV** | Safe token, reconnection, protocol version on the TV side, connected signal for the tab, uses G's fill-width layout once merged | `tv/` (except video), `core/` (except layout and camera) |
| **V. Camera video** | Smooth camera video on the TV, fallback to MJPEG, live-video limit, off-screen camera stops playing | camera code in `core/src/render.ts`, a new `tv/src/video.ts` |
| **I. Installer add-on and releases** | HA OS add-on with the Samstream path: issue the certificate (Samsung login once in the browser), sign, install and update the app; API for the tab to list TVs; release workflow | `addon/`, `.github/workflows/release.yml` |

Sessions touch only the files they own. A change needed in another session's files is described in the session's
PR instead of being made. After G and I: the tab gets "Install on TV" using the add-on's API.

### Wave 5: distribute
- **J.** Public repository, license, HACS, documentation, non-affiliation notice, e-mail to the OHF.

### Wave 6: nice-to-have
Doorbell (after the network test), configurable keys, several dashboards, store.

## 9. What depends on the author

- **Now:** finish the long TV network test (network research session); approve each wave 4 PR.
- Fixed IP for the PC and the TV (DHCP reservation on the MikroTik).
- Certificate passwords, always typed by the author in a terminal; login to the Samsung account.
- Delete the TV spike's test token in HA.
- Look at the TV when a test asks for it.

Everything else (code, tests, production HA with authorization, research) the sessions do on their own.
