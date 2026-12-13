// Spike: measures the TV and tests keys, HA's WebSocket and AVPlay. Not product code.
import {
  createConnection,
  createLongLivedTokenAuth,
  subscribeEntities,
} from "home-assistant-js-websocket";
import Hls from "hls.js";

declare const __CONFIG__: { haUrl: string; token: string; streamUrl: string; camera: string };
declare const tizen: any;
declare const webapis: any;

const cfg = __CONFIG__;
const report: Record<string, unknown> = {};
(window as any).__report = report; // read by the remote DevTools (cdp.mjs)

const logEl = document.getElementById("log")!;
const statusEl = document.getElementById("status")!;
function log(msg: string) {
  console.log(msg);
  logEl.textContent = (msg + "\n" + logEl.textContent).slice(0, 6000);
}
function status(msg: string) {
  statusEl.textContent = msg;
}
function safe<T>(fn: () => T): T | string {
  try {
    return fn();
  } catch (e) {
    return "ERROR: " + ((e as any)?.name ? (e as any).name + " " + (e as any).message : String(e));
  }
}
function prop(name: string): Promise<unknown> {
  return new Promise((ok) => {
    try {
      tizen.systeminfo.getPropertyValue(name, ok, (e: any) => ok("ERROR: " + e.message));
    } catch (e) {
      ok("ERROR: " + String(e));
    }
  });
}

async function profile() {
  report.screen = {
    inner: [window.innerWidth, window.innerHeight],
    screen: [screen.width, screen.height],
    dpr: window.devicePixelRatio,
  };
  report.ua = navigator.userAgent;
  report.chromium = (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1];
  report.tizen = safe(() => tizen.systeminfo.getCapability("http://tizen.org/feature/platform.version"));
  report.capScreen = safe(() => [
    tizen.systeminfo.getCapability("http://tizen.org/feature/screen.width"),
    tizen.systeminfo.getCapability("http://tizen.org/feature/screen.height"),
  ]);
  report.memory = safe(() => ({ total: tizen.systeminfo.getTotalMemory(), free: tizen.systeminfo.getAvailableMemory() }));
  for (const p of ["DISPLAY", "MEMORY", "NETWORK", "WIFI_NETWORK", "ETHERNET_NETWORK", "BUILD", "CPU", "STORAGE", "LOCALE"]) {
    report["si_" + p] = await prop(p);
  }
  const pi: Record<string, unknown> = {};
  for (const f of ["getModel", "getRealModel", "getModelCode", "getFirmware", "getDuid", "isUdPanelSupported", "is8KPanelSupported", "getVersion"])
    pi[f] = safe(() => webapis.productinfo[f]()); // one by one: one error does not hide the others
  report.product = pi;
  report.avplayVersion = safe(() => webapis.avplay.getVersion());
  const ms = (window as any).MediaSource;
  report.mse = (
    [
      'video/mp4; codecs="avc1.640028"',
      'video/mp4; codecs="hev1.1.6.L120.90"',
      'video/webm; codecs="vp9"',
      'video/mp4; codecs="av01.0.05M.08"',
    ].reduce((o: any, t) => ((o[t] = ms ? ms.isTypeSupported(t) : "no MSE"), o), {})
  );
  log("PROFILE " + JSON.stringify(report, null, 1));
}

const WANT_KEYS = [
  "ColorF0Red", "ColorF1Green", "ColorF2Yellow", "ColorF3Blue",
  "MediaPlay", "MediaPause", "MediaPlayPause", "MediaStop", "MediaFastForward", "MediaRewind",
  "MediaTrackPrevious", "MediaTrackNext", "MediaRecord", "ChannelUp", "ChannelDown", "Info", "Guide",
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "Caption", "Tools", "Search", "Exit",
];
const keyNames: Record<number, string> = {};

function keys() {
  const supported = safe(() => tizen.tvinputdevice.getSupportedKeys()) as any;
  if (Array.isArray(supported)) {
    for (const k of supported) keyNames[k.code] = k.name;
    report.supportedKeys = supported.map((k: any) => k.name + ":" + k.code);
  } else report.supportedKeys = supported;
  const reg: Record<string, string> = {};
  for (const k of WANT_KEYS) reg[k] = String(safe(() => (tizen.tvinputdevice.registerKey(k), "ok")));
  report.registered = reg;
  report.keysPressed = [];
  log("KEYS registered " + JSON.stringify(reg));
  document.addEventListener("keydown", (e) => {
    const name = keyNames[e.keyCode] || e.key;
    (report.keysPressed as string[]).push(name + ":" + e.keyCode);
    log("key " + name + " (" + e.keyCode + ")");
    if (name === "ColorF0Red") playHaCamera();
    if (name === "ColorF1Green") cfg.streamUrl ? play(cfg.streamUrl) : playHls();
    if (name === "ColorF2Yellow") stop();
    if (name === "ColorF3Blue") profile();
  });
}

let conn: any;
async function ws() {
  if (!cfg.token) return log("WS: no token in config.local.json");
  try {
    const t0 = Date.now();
    conn = await createConnection({ auth: createLongLivedTokenAuth(cfg.haUrl, cfg.token) });
    report.wsConnectMs = Date.now() - t0;
    report.haVersion = conn.haVersion;
    log("WS connected in " + report.wsConnectMs + " ms, HA " + conn.haVersion);
    let first = true;
    subscribeEntities(conn, (ents) => {
      if (first) {
        report.entities = Object.keys(ents).length;
        log("WS entities: " + report.entities);
        first = false;
      }
    });
    const p0 = Date.now();
    await conn.ping();
    report.wsPingMs = Date.now() - p0;
    conn.addEventListener("disconnected", () => log("WS disconnected"));
    conn.addEventListener("ready", () => log("WS reconnected"));
  } catch (e) {
    report.wsError = String(e);
    log("WS ERROR " + e);
  }
}

async function playHaCamera() {
  if (!conn) return log("AVPlay: no WS connection");
  try {
    const r = await conn.sendMessagePromise({ type: "camera/stream", entity_id: cfg.camera, format: "hls" });
    play(cfg.haUrl + r.url);
  } catch (e) {
    log("camera/stream ERROR " + JSON.stringify(e));
  }
}

function play(url: string) {
  if (!url) return log("AVPlay: no URL");
  stop();
  const t0 = Date.now();
  report.avplayUrl = url.replace(/token=[^&]+/, "token=…");
  log("AVPlay opening " + report.avplayUrl);
  try {
    const av = webapis.avplay;
    av.open(url);
    av.setDisplayRect(960, 0, 960, 540); // coordinates always in 1920x1080
    av.setListener({
      onbufferingcomplete: () => log("AVPlay buffer ok in " + (Date.now() - t0) + " ms"),
      onstreamcompleted: () => log("AVPlay end of stream"),
      onerror: (e: unknown) => ((report.avplayError = String(e)), log("AVPlay ERROR " + e)),
      onevent: (t: unknown, d: unknown) => log("AVPlay event " + t + " " + d),
    });
    av.prepareAsync(
      () => {
        av.play();
        report.avplayStartMs = Date.now() - t0;
        report.avplayTracks = safe(() => JSON.stringify(av.getTotalTrackInfo()));
        log("AVPlay playing in " + report.avplayStartMs + " ms");
        status("tocando " + report.avplayUrl);
      },
      (e: unknown) => ((report.avplayError = String(e)), log("AVPlay prepare ERROR " + e))
    );
  } catch (e) {
    report.avplayError = String(e);
    log("AVPlay ERROR " + e);
  }
}

function stop() {
  safe(() => (window as any).__hlsObj?.destroy());
  safe(() => webapis.avplay.stop());
  safe(() => webapis.avplay.close());
}

// Video test 2: HA's HLS fMP4 through hls.js + MSE (Tizen 5's AVPlay refuses fMP4).
async function playHls(url?: string) {
  stop();
  const t0 = Date.now();
  const ev: string[] = [];
  report.hls = { supported: Hls.isSupported(), ev };
  if (!url) {
    if (!conn) return log("hls: no WS");
    const r = await conn.sendMessagePromise({ type: "camera/stream", entity_id: cfg.camera, format: "hls" });
    url = cfg.haUrl + r.url;
  }
  const v = document.getElementById("v") as HTMLVideoElement;
  const hls = new Hls({ lowLatencyMode: true });
  hls.on(Hls.Events.MANIFEST_PARSED, () => ev.push("manifest " + (Date.now() - t0)));
  hls.on(Hls.Events.ERROR, (_e, d) => ev.push("error " + d.type + " " + d.details + (d.fatal ? " FATAL" : "")));
  v.addEventListener("playing", () => ev.push("playing " + (Date.now() - t0) + " " + v.videoWidth + "x" + v.videoHeight), { once: true });
  hls.loadSource(url);
  hls.attachMedia(v);
  v.play().catch((e) => ev.push("play() " + e));
  (window as any).__hlsObj = hls;
  log("hls.js opening " + url);
}
(window as any).__playHls = playHls; // triggered from DevTools or by the Green key without streamUrl

window.addEventListener("unload", stop);
keys();
profile().then(ws);
