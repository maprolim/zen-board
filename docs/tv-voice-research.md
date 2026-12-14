# Voice control from the TV remote: research

> Background document (history or research), not user instructions. Current docs: [README](../README.md), [docs index](README.md).

Date: 2026-12-13. TV: Samsung QN55Q80RAGXZD (2019, Brazil), Tizen 5.0, firmware T-MSMUABC-1510.0.
State: **research done; the on-TV probe was prepared but not run** (the author skipped it). Everything marked
*unverified* needs that probe.

## Answer in one paragraph

The remote's microphone button on this TV talks to **Bixby only**, and nothing found lets that audio, or the text of
it, reach Home Assistant. No supported route exists on a 2019 TV: Alexa built-in and Google Assistant are not on this
model, the Samsung voice APIs that deliver app-level voice are Tizen 6.0+ (2021+), and the one older API
(`tizen.voicecontrol`, Tizen 4.0+) only matches a fixed word list and was never tested here. The path that works
**today** is to talk to Assist from the phone (HA Companion app) or from a small voice satellite near the TV; both
already have a working pt-BR pipeline on this HA. Zen Board can show the result on the TV with its existing websocket.

## What the author saw on the TV (2026-12-13)

- Holding the remote's mic button shows only a **"Vamos começar"** (Bixby first-run) screen, no assistant name, and <!-- lang-ok -->
  the TV did not hear anything. So Bixby is not even set up (needs a Samsung account sign-in, the author's step).
- Settings → General → Voice has two items: the voice assistant entry (**Bixby**) and **Voice language**. There is
  no assistant picker, so no Alexa or Google Assistant choice on this TV.

## Ranking: what really works on THIS TV

| # | Option | Verdict | Effort |
|---|---|---|---|
| 1 | Phone: HA Companion app Assist (pt-BR pipeline exists) | **Works today** | none; optional Zen Board "response" view |
| 2 | Voice satellite near the TV (HA Voice PE, ESP32-S3 box, or an old Android tablet with the Companion app) | **Works**, hands-free with a wake word | hardware + 30 min; optional Zen Board view |
| 3 | `tizen.voicecontrol` in the Zen Board app (fixed phrases → HA) | *Unverified*, plausible only for a handful of phrases, depends on Bixby being set up | probe 1 day, feature 2–3 days |
| 4 | Bixby → HA | **No supported bridge** | n/a |
| 5 | Alexa or Google Assistant built into the TV | **Not available on this model** | n/a |
| 6 | App reads the remote's mic (`getUserMedia`, Web Speech) | **Very unlikely** (TV has no capture device exposed to apps) | probe only |
| 7 | `webapis.voiceinteraction` | **Not on Tizen 5.0** (API since 6.0) | n/a |

## Evidence

### 1. Built-in assistants on a 2019 QLED in Brazil

- 2019 QLED launch coverage says the TVs were "compatible with" Google Assistant and Alexa, but control needed a
  separate smart speaker, and **Bixby stayed the only assistant built in** ([Tecnoblog 2019 line-up](https://tecnoblog.net/278402/samsung-tv-4k-8k-qled-led-2019/),
  [Android Police](https://www.androidpolice.com/2019/01/07/samsungs-2019-qled-tvs-will-be-compatible-with-both-google-assistant-and-alexa/)).
- Brazil: Bixby in Portuguese was announced for the **2020** TVs ([Samsung Brasil](https://news.samsung.com/br/samsung-disponibiliza-bixby-em-portugues-para-smarttvs-2020), <!-- lang-ok -->
  [Tecnoblog](https://tecnoblog.net/noticias/samsung-lanca-bixby-em-portugues-para-tvs-de-2020/)); a Samsung community thread by a 2019 <!-- lang-ok -->
  owner complains of no pt-BR Bixby, Alexa or Google ([thread](https://r1.community.samsung.com/t5/tv/ru7450-50-2019-sem-bixby-em-portugues-br-sem-alexa-e-google/td-p/10545348); <!-- lang-ok -->
  the page returned 403 to the fetcher, so only the title and search snippet were read).
- Alexa built-in: Amazon's list covers 2021–2026 model years, and guides say pre-2020 TVs have no built-in Alexa
  ([Amazon](https://www.amazon.com/b?ie=UTF8&node=20956836011)).
- Google Assistant on Samsung TVs (2020–2022 models) was removed in March ([Tecnoblog](https://tecnoblog.net/noticias/tvs-da-samsung-perdem-suporte-ao-google-assistente/)). <!-- lang-ok -->
  It was never built into the 2019 line in Brazil.
- The firmware on this TV (1510) is newer than anything those pages describe; the author's own on-TV check above is
  the stronger evidence.

### 2. Bixby → Home Assistant

- No official Bixby-to-HA integration. A forum thread has a hard-coded Bixby capsule and an old SmartThings SmartApp
  that let SmartThings call HA ([HA community](https://community.home-assistant.io/t/can-bixby-be-used-with-home-assistant/424172),
  [thread](https://community.home-assistant.io/t/hass-smartthings/64221)); both are unmaintained.
- HA's SmartThings integration goes **SmartThings → HA** (SmartThings devices appear in HA), not HA → Bixby. It also
  changed: the old integration stops working on **2026-12-15**, the new one needs the paid SmartThings API Developer
  Plan (US$4.99/month, sold in only nine countries) ([SmartThings announcement](https://community.smartthings.com/t/changes-to-the-smartthings-integration-for-home-assistant-what-s-happening-and-what-you-need-to-do/311942),
  [HA community](https://community.home-assistant.io/t/smartthings-charging-for-api-access-as-of-december-15th-2026/1032782)).
  Not a voice route and worth knowing if the author uses SmartThings for the TV today.
- Matter: Samsung TVs are not Matter voice endpoints; nothing found.

### 3. What a Tizen web app can do with voice

| API | Since | Use | Fit |
|---|---|---|---|
| `webapis.voiceinteraction` | **Tizen 6.0** (2021 TVs); privilege `…/privilege/voicecontrol` | App answers Bixby utterances (play, pause, navigation …); 28 callbacks, `listen()` | Not on Tizen 5.0. It also gives app **commands, not audio or free text** ([doc](https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/voiceinteraction-api.html)) |
| `tizen.voicecontrol` | **Tizen 4.0**, TV/HTV/signage; privilege `http://tizen.org/privilege/recorder`; features `speech.control` and `microphone` | App registers a list of command strings; result listener returns the spoken text when it matches | Exists in 2019 on paper. Fixed phrases only, no free speech ([doc](https://developer.samsung.com/smarttv/develop/api-references/tizen-web-device-api-references/voicecontrol-api.html)) |
| `webkitGetUserMedia` (audio) | Tizen docs | "Microphone only" on TV | Works only if the TV exposes a capture device; the remote's mic is not documented as one ([Tizen guide](https://docs.tizen.org/application/web/guides/w3c/multimedia/getusermedia)) |
| Web Speech API | not in Chromium 63 on Tizen | no recognition engine | No |

- Samsung's own FAQ says TV voice control is for TV features and "not supported within applications".
- A developer asking how to use the smart remote's mic from a React speech-recognition app got no answer.
- No public example of `tizen.voicecontrol` on a 2019 TV was found; none of these needs partner status, but the doc
  does not say whether a non-partner certificate is accepted, so this stays *unverified*.
- The mic key itself: none of the keys we registered or received in the TV spike (colors, media, numbers, Back …) was
  a voice key; the spike's full 46-key list was not searched for one. Treat the mic key as consumed by the system.

### 4. HA side (already in place)

`ha_manage_pipeline list` on the production HA shows two Assist pipelines, both **pt-BR with Nabu Casa cloud STT**:
"Home Assistant Link" (default engine, BrendaNeural TTS) and "HA Home Mind" (preferred; custom conversation agent).
Any client that can send audio or text can use them.

Assist over the websocket Zen Board already has (documented in [the HA developer docs](https://developers.home-assistant.io/docs/voice/pipelines/)):

- Text: `{type: "assist_pipeline/run", start_stage: "intent", end_stage: "intent", input: {text}, pipeline?, conversation_id?}`.
  This is the 20-line path if any text ever reaches the app.
- Audio: start at `stt`, wait for `run-start` → `stt_binary_handler_id`, then send 16 kHz 16-bit mono PCM chunks as binary
  frames prefixed with that id byte, and an empty frame to finish. Needs a mic stream in the app, which this TV does not
  give (see above).

## Recommended path

### A. Today: talk to Assist from the phone (no TV code)

1. Install the HA Companion app (Android or iOS) and log in (author's account).
2. Settings → Companion app → Assist: pick pipeline **HA Home Mind** or **Home Assistant Link**. On Android, set the
   Companion app as the default digital assistant (long-press home) or add the Assist widget.
3. Expose the entities to Assist (Settings → Voice assistants → Expose) and give them pt-BR names.
4. Say e.g. "ligar a luz da sala". To control the TV, expose the `media_player`/`remote` entity. <!-- lang-ok -->

### B. Hands-free: voice satellite next to the TV

HA Voice PE (or an ESP32-S3-BOX / Atom Echo with ESPHome) + wake word "okay nabu" or a custom one, pipeline above.
It is the closest thing to "voice on the TV" that really works. Cost: hardware; the author's step.

### C. Zen Board changes (optional, small)

- **Response card** on the TV: show the last Assist answer (subscribe to the satellite's state, render the text in the
  dashboard layer). About 1 day. Not started.
- **"Talk" key**: a Zen Board key or card that calls `assist_satellite.start_conversation` on the satellite near the TV.
  About half a day, no TV API risk. The TV cannot open the phone, so this needs option B.

### D. Only if the author wants to push the remote's mic button

1. Author signs in to Bixby on the TV (Samsung account) so the mic button works at all.
2. Run the probe in `spikes/voice/` (below). If `tizen.voicecontrol` returns results, build a "voice shortcuts" feature:
   a short phrase list from HA (scenes, scripts), results → `assist_pipeline/run` with the text. Effort 2–3 days, and
   it may only fire when Zen Board is in the foreground and Bixby is the active assistant. If the probe shows
   `getUserMedia` silence or `NotSupportedError`, stop; do not spend more here.

## Probe (not run)

`spikes/voice/` is one HTML file plus a `config.xml` (no build step). On the TV: Red = register `tizen.voicecontrol`
commands and listen for results, Green = `getUserMedia` for 6 s with a peak level, plus it logs API presence,
the key list and every key pressed. To run it:

- Zip `config.xml` and `index.html` as a `.wgt` (the probe keeps the app id `ZenBoardTV.ZenBoard` because the installer add-on
  only accepts that id), upload it in the Zen Board Installer add-on with *Use a local package*, install, open it on the TV.
- Afterwards press **Reinstall** in the add-on to put the release app back (the TV must be linked again if it asks).
- It is untested: if the install fails with a privilege error, remove the `voicecontrol` privilege line (it is the
  only one not already used) and retry; `recorder` may also need the `speech.control`/`microphone` features.
- Clean-up: nothing was created in HA for this research.

## Risks

- Bixby setup needs a Samsung sign-in and sends voice to Samsung; it is not private and cannot be pointed at HA.
- `tizen.voicecontrol` behaviour on a 2019 non-partner app is unknown; Samsung may also change Bixby on old TVs.
- The probe replaces the production app on the TV until it is reinstalled; another session may be using the TV.
- SmartThings costs and the 2026-12-15 cutoff are unrelated to voice but hit anyone bridging Bixby through SmartThings.
- pt-BR quality depends on the Nabu Casa STT and on the conversation agent, not on the TV.
