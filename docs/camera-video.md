# Camera video on the TV

**Short version.** Smooth camera video on the TV comes only from Frigate (add-on + Home Assistant integration).
Without it, cameras show Home Assistant's MJPEG, a few frames per second. Nothing breaks without Frigate; the picture
is just slower.

## You have X, you get Y

| You have in Home Assistant | The card plays | Frame rate | Behind live | Notes |
|---|---|---|---|---|
| **Frigate add-on + Frigate integration**, camera stream up to 1080p (or a `<camera>_sub` stream) | **go2rtc MSE** through the integration's proxy | the camera's own: 10 to 15 fps measured | about 0.5 s | The only smooth path. No port exposed, no change to Frigate |
| Frigate, camera stream above 1080p and no `_sub` stream | MJPEG | about 2 fps measured | not measured | The TV's decoder does 0 to 2 fps above 1080p, so the card gives up on that stream. Fix: a `<camera>_sub` stream (see below) |
| Frigate integration, but go2rtc stream missing or Frigate down | MJPEG | about 2 fps | not measured | After a failed start the card falls back by itself |
| **No Frigate**: generic, ONVIF or cloud cameras | **MJPEG** (`/api/camera_proxy_stream`) | depends on the camera (2 fps measured on a Frigate camera) | not measured | Works everywhere. WebRTC from Home Assistant does not play on this TV (see the table below) |
| More cameras than `max_live_video`, or a camera scrolled off screen | Snapshots | a new picture about twice a second | | Needs no decoder |

Fallback order: Frigate MSE, then MJPEG, then snapshots. After three smooth-video failures in a row the card stays on
MJPEG until you switch camera.

### How to tell which path a camera uses

- Smooth motion with almost no delay: Frigate (go2rtc MSE).
- A slideshow of a few pictures per second: MJPEG.
- Still pictures that change about twice a second, on a camera that is not the selected one: snapshots.
- Developer view: the TV's console prints `camera video failed, MJPEG instead: <camera> <reason>` when a camera leaves
  the smooth path. The camera's entity has `camera_name` and `client_id` attributes only when it comes from Frigate.

### Smooth video without Frigate: not available yet

There is none today. Ideas that might give a middle path (steadier than MJPEG, probably several seconds behind live):
Home Assistant's own HLS stream played through Media Source Extensions, or AVPlay with a stream the TV can reach.
Neither is built or tested; this is not a promise.

Wave 4, session V. Goal: smooth camera video in the camera card (`custom:advanced-camera-card` drawn by
`core/src/render.ts`), with HA's MJPEG as the fallback and `max_live_video` from the profile respected.

## Result

**go2rtc's MSE stream through the Frigate integration's proxy in HA.** The TV opens
`ws://<ha>/api/frigate/<client_id>/mse/api/ws?src=<stream>&authSig=…` and plays the fragmented MP4 in a `<video>`
through Media Source Extensions. It needs **no exposed port and no change to Frigate**: the WebSocket goes to HA,
HA's Frigate integration forwards it to Frigate's nginx, and nginx to go2rtc. The URL is signed by HA
(`auth/sign_path`, valid for 30 s) because a browser WebSocket cannot send the token header. The TV's own HA user
(not an admin) is enough.

Code: `tv/src/video.ts` (the player) and the camera card in `core/src/render.ts` (live slots, fallback, visibility).

## Measurements

QN55Q80R, Tizen 5.0, Chromium 63, Ethernet. HA OS with the Frigate 0.18.4 add-on and the Frigate integration.
Measured from inside the Zen Board app (DevTools), with the TV's own token and the app's own MJPEG stopped.
CPU is `tizen.systeminfo` CPU load averaged over 10 to 20 s; idle with the dashboard open: **8 %**, 183 MB free.

| Path | Start (first picture) | Frame rate | Lag behind live | CPU | Memory | Verdict |
|---|---|---|---|---|---|---|
| HA MJPEG (`camera_proxy_stream`), Camera A | 0.1 s | **2.1 fps** (1280×720, 3.9 Mbit/s) | not measured | 9.6 % | ~-50 MB free while two streams were open | Works, few frames: Frigate re-encodes at its detection rate |
| MSE, Camera A **sub** stream (1280×720 H.264 Main) | 0.9 to 1.5 s | **~10 fps** (203 frames in 20 s, none dropped), 1 Mbit/s | 0.53 s (one run 1.4 s) | 11 to 12 % | -10 to -30 MB, back after stop | **Smooth. Chosen** |
| MSE, Doorbell sub (640×480 H.264 High) | 2.3 s | ~10 fps (153 in 15 s), 0.28 Mbit/s | 0.50 s | 11.5 % | -13 MB, back after stop | Smooth |
| MSE, Camera B (Tapo, H.264 High) | 0.65 s | ~14.7 fps (147 in 10 s) | 0.56 s | 12 % | small | Smooth |
| MSE, main streams above 1080p (Camera A 2560×1440, Doorbell 2560×1920, Camera D 2688×1520) | 0.9 to 1.9 s | **0 to 2 fps** | grows, 1.5 to 2.9 s | 11 to 19 % | | **Fails**: the TV's MSE decoder does not keep up above 1080p |
| WebRTC through HA (`camera/webrtc/offer`) | | | | | | **Fails**: the TV's WebRTC offers only VP8/VP9; every camera sends H.264 (`codecs not matched`). Frigate's entities answer 500 |
| AVPlay with go2rtc HLS-TS or RTSP | | | | | | **Not tried**: needs a go2rtc port exposed on the HA host; MSE made it unnecessary |

Timing of the MSE start, for the record: signing the path 60 to 240 ms, WebSocket open +10 ms, first video data
+15 to 50 ms, first frame after that (the decoder waits for a key frame). Lag is "newest received frame minus
frame on screen"; glass-to-glass latency was not measured (DevTools screenshots do not work on this TV).

### What limits the frame rate now: the cameras

The TV shows every frame it receives (no dropped frames in any run). What go2rtc sends, counted on the PC
(fragments per second over 8 s): Camera A main ~12 fps, Camera A sub ~10 fps, Camera C sub ~14 fps, Doorbell sub ~6 fps.
So the picture is as smooth as the camera's stream. The author found it "slightly better than before" on Camera A at
~10 fps. To make it smoother, raise the **sub stream's frame rate in the camera** (its own web page, e.g. 15 to 20
fps). Frigate's detection keeps its own `detect.fps`, so this costs little on the HA host.

### Check inside the app (dev build, 2026-12-13)

The branch running in Zen Board on the TV, with the author's dashboard:
- Camera A (main 2560×1440) switched by itself to `Frigate_Camera_A_sub`: 1280×720, ~11 fps, snapshot hidden
  under the video.
- Doorbell (`camera.doorbell`, not from Frigate): MJPEG, as expected.
- Camera B (Frigate): MSE.
- Scrolling the camera off screen removed the `<video>` (player freed); scrolling back started it again.
- Not checked on the TV: the app going to the background (`visibilitychange`) and `max_live_video` above 1.

## How the card plays

1. The camera entity must come from the Frigate integration: it has the `camera_name` and `client_id` attributes.
   The stream is `camera_name` (Frigate names its go2rtc restream after the camera), or the camera's
   `go2rtc.stream` in the card configuration, when given.
2. If that stream is larger than 1920×1080, the player switches to `<camera_name>_sub` (stopping the big one as
   soon as its size is known, about 1 s). With `go2rtc.stream` set, it does not guess.
3. MJPEG takes over when: the camera is not from Frigate, the TV has no MSE with H.264, the stream does not exist,
   there is no picture in 10 s, or the stream stops (HA restart). After three smooth failures in a row the card stays
   on MJPEG until the user switches camera.
4. At most `max_live_video` cameras play at once (profile; 1 today). The newest choice wins; the others show a
   snapshot every 0.5 s (the next one is requested when the last has loaded).
5. A camera scrolled off screen (IntersectionObserver), on a dashboard that was redrawn, or with the app in the
   background stops: the WebSocket closes and the `<video>` is detached and reset, which frees the hardware
   decoder. It plays again when it comes back on screen.
6. The player keeps 5 to 10 s of buffer and jumps to the live edge when it falls 1.5 s behind.

## What the user must configure

**Frigate cameras: nothing**, if:
- The **Frigate integration** (HACS) is installed and its cameras are on the dashboard (`camera.frigate_*`).
- Frigate restreams each camera through go2rtc under the camera's name (Frigate's default setup since 0.12).
- Cameras whose main stream is above 1080p have a go2rtc stream named `<camera>_sub` with a smaller resolution.
  In Frigate's configuration, `go2rtc:` → `streams:`:
  ```yaml
  go2rtc:
    streams:
      Front_Door: rtsp://user:pass@192.168.1.10:554/main
      Front_Door_sub: rtsp://user:pass@192.168.1.10:554/sub   # 1280x720 or smaller
  ```
  Or name the stream in the dashboard's camera card: `cameras: [{camera_entity: camera.front_door, go2rtc: {stream: front_sub}}]`.

If not: the card shows HA's MJPEG, as before (it works, at a few frames per second). Nothing breaks.

**Other cameras** (generic, ONVIF, cloud integrations): MJPEG only. Their smooth paths in HA (WebRTC, HLS fMP4)
do not play on Tizen 5 (see the table and `docs/spike-tv.md`).

Nothing needs a port exposed on the HA host.

## Not done

- AVPlay (the TV's own player) with go2rtc's HLS-TS would likely play the 4K main streams, but it needs go2rtc's port
  1984 exposed on the HA host and `webapis.js` in the app. Left out: the card is ~1280 px wide, so the sub stream is
  enough.
- **Adaptive quality (nice-to-have, asked by the author).** Pick the stream by the card's size on screen, so a big
  camera card never shows a small stream: e.g. card up to ~1280 px wide → `<camera>_sub`; wider → a 1080p stream
  (`<camera>_tv`) when go2rtc has one, else the sub stream. The choice is made when the camera starts (a layout
  change redraws the dashboard, which restarts it). Blocker: none of the author's cameras has a 1080p stream today
  (sub is 720p or less; main is above what the TV's MSE decodes). That stream needs either the camera's sub stream
  raised to 1080p, or a go2rtc transcode in Frigate's config
  (`<camera>_tv: ffmpeg:<camera>#video=h264#width=1920`, CPU on the HA host while the TV watches). Above 1080p
  (full screen on the 4K panel) only AVPlay would do, with go2rtc's port exposed.
- Audio: the dashboard is muted; the player asks go2rtc for video only.
- Tizen 6+ TVs (newer Chromium) were not tested; they should decode at least the same.
