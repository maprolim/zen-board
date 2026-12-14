# TV spike (Zen Board TV): report

> Background document (history or research), not user instructions. Current docs: [README](../README.md), [docs index](README.md).

Date: 2026-12-13. TV: Samsung QN55Q80R (2019), always reached over the network. Throwaway code in `spikes/tv/`.
State: **done**. Both install paths worked with the same certificate. Video works through MJPEG; AVPlay only with HLS-TS (see Video).

## Steps that worked (path 1: Tizen Studio, command line only)

1. Download `web-cli_Tizen_Studio_6.1_windows-64.exe` from `download.tizen.org/sdk/Installer/tizen-studio_6.1/` (295 MB, signed by Samsung).
   Install with `--accept-license C:\tizen-studio`. **Asks for elevation (UAC).**
2. Packages: `package-manager-cli.exe install --accept-license --no-java-check Certificate-Manager,cert-add-on,TV-SAMSUNG-Public-WebAppDevelopment,TV-SAMSUNG-Extension-Tools`.
   - Also asks for elevation. **Stop `sdb` first** (`sdb kill-server`), because it locks files and the update fails with "Cannot install updates".
   - The TV extension brings the `WebIDE` (Eclipse) along. It stays installed, but it does not need to be opened.
3. Developer mode on the TV: Apps → 1 2 3 4 5 → Host PC IP = the PC's IP → restart by unplugging it.
   - The TV already had the mode on, pointing to `.23`.
   - The digits typed on the on-screen keyboard and through HA's `remote.send_command` **did not open** the menu. The user changed the IP themselves.
   - To check without going to the TV: `https://<tv>:8002/api/v2/` shows `developerMode` and `developerIP`.
4. `sdb connect 192.168.1.51` → `sdb shell 0 getduid` → DUID `<DUID>`.
   That is the format the certificate needs. The `uuid:…` HA shows is a different format.
5. Certificate Manager: **did not open** with the bundled JDK 8, because `eclipse.ini` has `--add-modules=ALL-SYSTEM`, which Java 8 rejects. I removed the line (the original is in `eclipse.ini.orig`).
   Opening it directly also works: `jdk\bin\javaw -jar plugins/org.eclipse.equinox.launcher_*.jar` (folder `tools\certificate-manager`).
   The user created the Samsung/TV profile `zenboard`, logging in to the Samsung account in the browser. Takes ~300 MB of RAM.
6. `node build.mjs` → `tizen package -t wgt -s zenboard -- <app>` (18 s) → `tizen install -n HATSpike.wgt -t QN55Q80RAGXZD` (32 s) → `tizen run -p HATspike01.HATSpike`.
7. Remote DevTools: `sdb shell 0 debug HATspike01.HATSpike` → port → `sdb forward tcp:P tcp:P` → `node cdp.mjs P`.

## Certificate

- Author and distributor are valid for **1 year** (issued 2026-12-13, valid until 2027-12-13).
- The distributor has SAN `URN:tizen:deviceid=<DUID>`, that is, **this TV only**. New TV = new distributor.
- The distributor carries the Samsung account's e-mail.
- Files in `%USERPROFILE%\SamsungCertificate\zenboard\` (`author.p12`, `distributor.p12`, `device-profile.xml`). Passwords in `profiles.xml` of `tizen-studio-data`.
- Needs a human Samsung login once. After that, packaging and installing is 100% CLI.

## Measured TV profile

| Item | Value |
|---|---|
| Logical resolution | `innerWidth/Height` 1920×1080, `screen` 1920×1080, `devicePixelRatio` 1 (the panel is 3840×2160) |
| systeminfo DISPLAY | 1920×1080, 316 dpi |
| Tizen | 5.0 (build `TIZEN-5.0-TRUNK2019-MuseM-HOTFIX-RELEASE_20260727.2`) |
| Chromium | 63.0.3239 (V8 6.3). **The user agent does not show `Chrome/`**: the version only shows in DevTools' `/json/version` |
| Memory | 2.0 GB in total, ~185 MB free with the app open |
| Storage | 4.4 GB, ~1 GB free |
| CPU | armv7 |
| Network | Wi-Fi (Ethernet disconnected) |
| AVPlay | version 4.1 |
| MSE | H.264 yes, HEVC yes, VP9 yes, AV1 no |
| `webapis.productinfo` | **every call fails** with `NotSupportedError … pepper plugin`. Use `tizen.systeminfo` (BUILD gives the model) |

## Keys (`tvinputdevice`)

- `getSupportedKeys` returns 46 keys.
- `registerKey` succeeded for every key we asked for: 0 to 9, the four color keys, all media keys, Channel ±, Info, Guide, Caption, Tools, Search, Exit.
- Received with the real remote: Red 403, Green 404, Yellow 405, Blue 406, MediaPlayPause 10252, arrows 37 to 40, Enter 13, Back 10009.
- **Keys sent by HA (`remote.living_room_tv`, samsungtv) did not reach the app.**

## WebSocket with HA

- Worked with `home-assistant-js-websocket` and a long-lived token, over HTTP on the LAN.
- Connection in 42 to 76 ms, 147 ms ping, 2303 entities in `subscribeEntities`, HA 2026.12.2.

## Video

| Path | Result |
|---|---|
| AVPlay + HA's HLS (`camera/stream`: LL-HLS fMP4, H.264 High 2560×1920 at 20 fps + AAC) | **Fails**: `PLAYER_ERROR_NOT_SUPPORTED_FILE` |
| AVPlay + reference HLS fMP4 (Apple) | **Fails** the same way: Tizen 5's AVPlay does not take HLS fMP4 |
| AVPlay + HLS with TS segments (Apple bipbop) | **Plays** in 2.4 s |
| hls.js 1.7.5 + `<video>` (MSE) with HA's HLS | **Does not play**: reads the manifest and downloads no segments. Without low-latency mode, HA answers 400 to `_HLS_msn` |
| HA's MJPEG (`/api/camera_proxy_stream/<camera>?token=<the entity's access_token>`) in an `<img>` | **Works**: first frame in 45 ms (intercom 640×480, summer garden 896×512). The user saw the picture move, but at **few frames per second** (Frigate's detection rate) |

- Without opening any port on HA, the video possible today is MJPEG: slow, but it works.
- For smooth video: AVPlay playing go2rtc's RTSP (port 8554 of the Frigate add-on) or its HLS-TS. **Not tested**: the user put it in the base plan's nice-to-have.
- Frigate/go2rtc ports (1984, 8554, 5000, 8971) are not exposed on the HA host.

## Screenshots through DevTools

- `Runtime.evaluate` works: the DOM, logs and report can be read without anyone looking at the TV.
- **Screenshots do not work**: `Page.captureScreenshot` does not respond and `Page.startScreencast` sends no frames.
- Visual tests still depend on the user.

## Other findings

- esbuild with `target chrome63` converts syntax, but **does not add missing APIs** (e.g. `Object.fromEntries`). Run `tsc --lib es2017,dom` to catch those.
- The TV goes into standby and HA does not wake it (`media_player.turn_on`), because it is on Wi-Fi. It is a risk for the doorbell.
- Disk (measured):
  - `C:\tizen-studio`: **3.5 GB**, 31 thousand files, because of the IDE and the profiles that come as dependencies.
  - Installer: 295 MB (can be deleted).
  - Samstream clone: 62 MB.
  - The spike's `node_modules`: 76 MB.
  - `tizen-studio-data`: 4 KB.
- To uninstall:
  1. Run `C:\tizen-studio\package-manager\uninstaller.exe` (asks for UAC).
  2. Delete `C:\tizen-studio-data` and `%USERPROFILE%\Downloads\tizen-installer`.
  3. First keep a copy of `%USERPROFILE%\SamsungCertificate\zenboard`: it is valid until 2027-12-13 and works for the Samstream path.

## Path 2: Samstream (Python, no Tizen Studio)

- Script `spikes/tv/samstream_path.py`. It loads only the `sdb`, `signing`, `apps`, `const` and `exceptions` modules from the clone (`%USERPROFILE%\Downloads\samstream-src`, commit `f151b42`).
- The whole package needs Python ≥ 3.14 (it uses `except A, B:`), but these modules run on 3.12 with just the `cryptography` dependency.
- **The same certificate works.** `SigningIdentity.from_p12` opened Tizen Studio's `author.p12` and `distributor.p12`. The passwords were typed by the user in a terminal (`getpass`).
- Result: connection in 0.19 s, `getduid` = `<DUID>`, signing in 0.14 s, install through `vd_appinstall` in **2.4 to 3.1 s**.
- Tizen 5.0 did not need `device-profile.xml`.
- The TV's `sdbd` takes **one connection at a time**: with Tizen's `sdb` server running, the Python client is refused. Stop the server (`sdb kill-server`) first.
- The client uses its own RSA key (`.sdbkey.pem`, outside git). The TV accepted it without asking anything.
- Not tested: issuing the certificate through Samstream's flow (`samsung_cert.py`: browser login + Samsung's CA). Here the certificate came from Certificate Manager.

## Comparing the two paths

| | Tizen Studio (CLI) | Samstream (Python) |
|---|---|---|
| Installing the tool | 295 MB installer + packages, Java 8, UAC twice, the IDE comes along | Clone + `cryptography` |
| Samsung login | Certificate Manager (Eclipse window, ~300 MB RAM, needed a fix in `eclipse.ini`) | Browser + callback on `localhost:4794` (not tested here) |
| Certificate | Generates the `.p12` files | Uses the same `.p12` files (tested) or issues its own |
| Package and sign | `tizen package`: 18 s | `sign_wgt`: 0.14 s |
| Install | `tizen install`: 32 s | `vd_appinstall` over sdb: 2.4 to 3.1 s |
| Debug (DevTools) | `sdb shell 0 debug` + `sdb forward` | Not implemented in the client (Tizen's `sdb` is still useful for it) |
| Fit for the add-on | Heavy (Java, hundreds of MB) | **Yes**: light, no GUI, runs on the HA host |

Conclusion: for the add-on, the Samstream path. In development, Tizen Studio only for the certificate and DevTools.

## Open items from this spike

1. Smooth video: go2rtc's RTSP or HLS-TS in AVPlay (nice-to-have in the base plan).
2. Issue the certificate through Samstream's flow, without Certificate Manager.
3. Why keys sent by HA (`remote.send_command`) do not reach the app.
4. The HA token is embedded in the installed `.wgt` (spike only). Delete the token in HA afterwards.
