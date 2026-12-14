# TV-native notification for the doorbell: research

Goal: while the author watches Netflix on the Q80R, show the TV's own notification ("Someone is at the door.
Show camera? Yes / No") without cutting the movie. Yes opens Zen Board on the doorbell camera; No does nothing.

**Result (first pass): there is no way to get a native choice dialog on this TV (QN55Q80R, 2019, Tizen 5.0).**
Every documented path is unsupported on 2019 models or interrupts the movie. The best realistic UX is an
actionable notification on the **phone** (HA Companion app, already set up), whose "Show on TV" button launches
Zen Board.

**Deeper pass: a native banner (text only, no custom buttons) over a running app is probably possible.** Three
community projects (2026) show a banner over other apps with a developer certificate, no partner key
(section 5). It is **not yet proven on Tizen 5.0**: a probe is ready in `spikes/notify-probe/` and waits for the
author to upload it in the installer UI (the add-on's guard blocked scripted upload).

Evidence below is marked **tested** (done on the real TV, 2026-12-13), **docs** (read, not tested) or
**not tried**. No account tokens were used and nothing was installed on the TV or created in HA.

## Ranking

| # | Path | Verdict on this TV | Basis |
|---|---|---|---|
| 1 | SmartThings notification on the TV | **Ruled out** | docs, community |
| 2 | `tizen.notification` from the app or a service app | **Ruled out** | docs |
| 3a | TV WebSocket API: toast / message command | **Ruled out** (none exists) | docs, community |
| 3b | TV WebSocket API: launch Zen Board (`ms.application.start`) | **Works, but interrupts and cannot go back** | tested |
| 4 | Alternatives (phone actionable notification) | **Recommended** | docs, HA features already in use |

### 1. SmartThings -> TV notification

- Samsung's doorbell pop-up (shows while the TV is on, with the camera picture) is documented only for TVs and
  monitors **from 2022**, and the doorbell integrations (Ring and similar) are **not supported on 2018-2021
  models** (Samsung support pages: "How to use the SmartThings app on your Samsung Smart TV"). The Q80R is 2019.
- The general TV notification setting (Home > Settings > Notifications) only chooses which SmartThings
  devices may notify the TV; it is not an API and has no custom text or buttons.
- Sending text from the SmartThings API (`deviceNotification` through the CLI `execute` command) is reported
  not to work: on a Q80 there is no "notification" capability, `execute` returns HTTP 500/422
  ([ollo69/ha-samsungtv-smart#106](https://github.com/ollo69/ha-samsungtv-smart/issues/106), Sep 2023; nobody in the
  thread got it working, no Samsung reply).
- HA has no SmartThings integration configured here. A real test would need the author's SmartThings token (not
  taken in chat), and the docs and reports above already say it is not supported on 2019. **Not tried.**
- No evidence of buttons or of launching an app/deep link from a SmartThings notification.

### 2. Tizen `tizen.notification` (web app or service app)

- The Tizen guide says the Notification API is **supported in mobile and wearable only**; the TV API reference has
  no notification API and the TV privilege tables list no notification privilege (docs.tizen.org, Notification API
  and guide).
- Service apps (background) are a native/partner feature on TV; a developer author + distributor certificate
  (public level) does not grant partner privileges.
- Even if it existed, nothing shows it would draw over another app or carry actions. **Not tried** (no code to
  probe: the API is not in the TV profile; a `typeof tizen.notification` check in the app would only confirm).

### 3. TV local API (ports 8001/8002, what HA `samsungtv` uses)

- **tested**: `GET http://192.168.68.13:8001/api/v2/` answers (model `19_MUSEM_QTV`, developer mode on,
  developerIP `192.168.68.250`). Per-app status calls return `401` without the pairing token.
- No notification, toast or message command exists in the `ms.remote.control` / `ms.channel` protocol.
  Requests for it go back to 2016 and 2017 (samsungctl "Support for notifications", HA forum "Notifications on
  Samsung TV"); the maintainers of `samsungtvws` and `ha-samsungtv-smart` say they do not know a way
  ([#106](https://github.com/ollo69/ha-samsungtv-smart/issues/106)). The old UPnP "SMS/calendar message" popups were
  for pre-2016 TVs; not re-tested here.
- **tested** (launch fallback): with HA's `samsungtv` entity (`media_player.sala_4`, paired), I called
  `media_player.select_source` "Netflix", then 8 s later "Zen Board".
  - Zen Board came to the front, **replacing Netflix** (the movie is cut).
  - Pressing **Back/Return** in Zen Board goes to the **TV home / live TV, not back to Netflix** (reported by the
    author, who watched the screen).
  - The entity exposes `source_list` but **no current `source`** while an app runs, so HA cannot learn which app was
    in the foreground in order to put it back. Relaunching Netflix would land on its home screen, not on the
    paused title.
  - Deep link: `ms.application.start` with `meta_tag` data can pass launch data to the app; **not tried**, and not
    needed (see architecture: the app can ask HA what is ringing when it starts or becomes visible).

### 4. Other ideas

- **HA phone notification with actions** (Companion app; the author already has one registered): works today,
  shows on the phone, can have "Show on TV" / "Dismiss" buttons and a snapshot image. Docs only, standard HA feature.
- HDMI-CEC, Bixby, Ambient mode, SmartThings Find, DLNA/AirPlay casting: none draws a native choice dialog; casting a
  picture or video takes over the screen like an app launch. **Not tried.**
- Browser/TTS: an announcement over TV audio is possible but not a choice dialog.

### 5. Community finding: `webapis.postPlainNotification` from a web service app (docs: not official)

Samsung does not document it; it is a Samsung Product API call (`webapis`, loaded from `$WEBAPIS/webapis/webapis.js`).
Samsung's FAQ says overlay apps are unsupported on TVs, and `tizen.notification` is an empty stub on TV
(per the projects below). Projects that work around it (README claims, none verified by me):

| Project | Mechanism | Over another app? | Tested on | Buttons |
|---|---|---|---|---|
| [LarsNorgaard/samsung-tv-notify](https://github.com/LarsNorgaard/samsung-tv-notify) | web app + background service on port 8099, `webapis.postPlainNotification`, HA `notify` entity | not stated; banner is the TV's own small pop-up | S95C 2023, Tizen 9 | none (text) |
| [mclaudiopt/tv-notification-center](https://github.com/mclaudiopt/tv-notification-center) | web service `NotifCtr01.Svc` (Node), same call, privilege `notification`; unsigned `.wgt` you sign yourself | **yes**: "the running app stays" (Q70C, Tizen 9); no banner on a monitor | Q70C 2023 | system "OK / View history" only |
| [als7294/overscreen#1](https://github.com/als7294/overscreen/pull/1) | native .NET NUI `WindowType.Notification` window, UDP 18110 | yes, over Hulu and YouTube | a 2025 Tizen 9 TV | none (no focus) |

What this means for us: developer author + distributor certificates (what we have) are enough on 2023+ TVs; a web
service app is the carrier; HA triggers it over HTTP. All evidence is Tizen 9. For Tizen 5.0 the open questions
are: (a) does the TV accept a web service from a developer-signed package (Tizen docs say TV web services needed
partner certification in Tizen 3.0), (b) is `postPlainNotification` present in 5.0, (c) does the banner draw over
Netflix. The banner has **no Yes/No**: the UX would be banner + (phone or remote) to open the camera.
.NET/NUI overlays need Tizen .NET TV (6.0 and later): not an option on Tizen 5.0.

### Probe status

`spikes/notify-probe/` (config with a `<tizen:service>`, a page that prints what exists and calls the API, and a
service with an HTTP endpoint `:8099/notify?t=..&m=..`). Not yet run: scripted upload to the installer add-on was
denied, so the author must upload `notify-probe.wgt` in the installer UI. Then: result on screen, and
`curl` the banner while Netflix plays. Restore Zen Board afterwards.

## Recommended UX and architecture

1. Doorbell rings (`camera.interfone_fluent` event / binary sensor). An HA automation sends
   `notify.mobile_app_<phone>` with title "Someone is at the door", the camera snapshot, and actions
   `ZB_SHOW` ("Show on TV") and `ZB_DISMISS`.
2. `ZB_SHOW`: an automation sets `input_text`/event `zenboard_doorbell` (camera id, timestamp) and calls
   `media_player.select_source` "Zen Board" on `media_player.sala_4`.
3. Zen Board, on start, asks HA for a doorbell event younger than ~60 s (its existing WebSocket to HA). If found it
   opens the camera view (MSE or MJPEG, as built in wave 4) with **Dismiss**. No new TV permissions.
4. Dismiss: exit the app. The TV then goes to home/live TV (tested). Netflix does not come back by itself, so the
   movie must be resumed manually: **this is the cost of the TV path**, and the reason the phone is asked first.

Optional extra, only if wanted: an automatic variant (no phone prompt) that launches Zen Board directly. It is the
same as step 2 without step 1, and it cuts the movie.

## Effort

- Phone notification + automation + `zenboard_doorbell` helper: about half a day, YAML only.
- Zen Board "doorbell event on start" + Dismiss button: about one day (reads one HA entity/event, reuses the camera
  card).
- Everything else (SmartThings token tests, deep link via `meta_tag`): optional, half a day each.

## Risks

- The phone is not always at hand; the TV never asks. If that matters, the only TV-side option is the automatic
  launch (interrupts, no way back).
- Launching Zen Board while Netflix plays may leave Netflix without its position; not measured (the author only
  checked the Back button).
- A SmartThings path would depend on a token and a cloud round trip and is unsupported on 2019 models; do not plan
  on it.
- The Samsung developer forum thread "Are notifications possible on TV?" could not be read (JavaScript-rendered);
  it was not used as evidence. The samsungctl issue #37 was cited by others but not read.
