// Zen Board TV: link screens, then the TV's dashboard drawn by the core painter.
import { Connection, ERR_INVALID_AUTH } from "home-assistant-js-websocket";
import { CSS, renderView, viewEntities } from "../../core/src/render";
import { setLiveVideo } from "../../core/src/render";
import { mseVideo } from "./video";
import { connect, makeHass } from "./ha";
import { normalizeUrl, Pairing, probe, scan, showCode, startPairing } from "./link";
import { focusEl, focusFirst, listen } from "./nav";
import { deviceId, exitApp, tvIp } from "./tv";
import { setLanguage, t } from "../../core/src/i18n.ts";

setLanguage(navigator.language);

const store = {
  get ha() { return localStorage.getItem("zb_ha_url") || ""; },
  set ha(v: string) { v ? localStorage.setItem("zb_ha_url", v) : localStorage.removeItem("zb_ha_url"); },
  get token() { return localStorage.getItem("zb_token") || ""; },
  set token(v: string) { v ? localStorage.setItem("zb_token", v) : localStorage.removeItem("zb_token"); },
};

const style = document.createElement("style");
style.textContent = CSS + `
html, body { margin: 0; height: 100%; overflow: hidden; background: #111; color: #e1e1e1; font-family: Roboto, "SamsungOne", sans-serif; }
#app { position: absolute; left: 0; top: 0; right: 0; bottom: 0; }
.zb-screen { position: absolute; overflow: hidden; background: #111; }
.zb-safe { position: relative; height: 100%; box-sizing: border-box; overflow-y: auto; }
.zb-safe::-webkit-scrollbar { display: none; }
.zb-msg { position: absolute; left: 160px; right: 160px; top: 140px; font-size: 36px; line-height: 1.4; }
.zb-msg h1 { font-size: 64px; font-weight: 400; margin: 0 0 32px; }
.zb-msg .zb-small { font-size: 26px; color: #9b9b9b; margin-top: 24px; }
.zb-code { font-size: 180px; letter-spacing: 16px; font-weight: 500; color: #fff; margin: 24px 0; font-family: monospace; }
.zb-btn { display: inline-block; font-size: 32px; padding: 16px 32px; margin: 12px 16px 12px 0; border-radius: 12px; background: #2a2a2a; }
.zb-btn:focus, .zb-input:focus { outline: none; box-shadow: 0 0 0 5px #fff; }
.zb-input { font-size: 36px; padding: 14px 20px; width: 640px; border-radius: 12px; border: 0; background: #2a2a2a; color: #fff; margin: 12px 16px 12px 0; }
.zb-modal { position: absolute; left: 0; top: 0; right: 0; bottom: 0; background: rgba(0,0,0,.7); z-index: 10; }
.zb-modal > div { position: absolute; left: 50%; top: 50%; transform: translate(-50%,-50%); background: #1c1c1c; border-radius: 16px; padding: 40px 48px; font-size: 36px; max-width: 1100px; }
.zb-banner { position: absolute; left: 50%; top: 24px; transform: translateX(-50%); background: #b71c1c; color: #fff; font-size: 28px; padding: 12px 28px; border-radius: 12px; z-index: 9; }
`;
document.head.appendChild(style);
const app = document.getElementById("app")!;

let onBack = exitApp;
listen(() => onBack());

function el(tag: string, cls: string, text?: string, parent?: HTMLElement): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

/** A full-screen message (1920×1080 layout), returns the box to add buttons to. */
function message(title: string, text: string, small?: string): HTMLElement {
  app.innerHTML = "";
  const box = el("div", "zb-msg", undefined, app);
  el("h1", "", title, box);
  el("div", "", text, box);
  if (small) el("div", "zb-small", small, box);
  return box;
}

function btn(parent: HTMLElement, text: string, onOk: () => void): HTMLElement {
  const b = el("div", "zb-btn", text, parent);
  b.tabIndex = 0;
  b.setAttribute("data-focus", "");
  b.addEventListener("click", onOk);
  return b;
}

/** HA's "Are you sure?" on the TV. Focus starts on "No"; Back also says no. */
function confirmBox(text: string): Promise<boolean> {
  return new Promise((ok) => {
    const prevBack = onBack;
    const prevFocus = document.activeElement as HTMLElement | null;
    const modal = el("div", "zb-modal", undefined, document.body);
    const box = el("div", "", undefined, modal);
    el("div", "", text, box);
    const done = (yes: boolean) => {
      document.body.removeChild(modal);
      onBack = prevBack;
      if (prevFocus) prevFocus.focus();
      ok(yes);
    };
    btn(box, t("Yes"), () => done(true));
    btn(box, t("No"), () => done(false)).focus();
    onBack = () => done(false);
  });
}

// 1. Find HA: scan the network, or the user types the address once.
async function findScreen() {
  onBack = exitApp;
  const box = message("Zen Board", t("Looking for Home Assistant on the network…"));
  const progress = el("div", "zb-small", "", box);
  const list = el("div", "", undefined, box);
  el("div", "zb-small", t("Or type the Home Assistant address (e.g. 192.168.0.10):"), box);
  const input = el("input", "zb-input", undefined, box) as HTMLInputElement;
  input.setAttribute("data-focus", "");
  input.placeholder = "192.168.0.10";
  const go = () => {
    const url = normalizeUrl(input.value);
    if (url) tryAddress(url);
  };
  input.addEventListener("keydown", (e) => (e.keyCode === 13 || e.keyCode === 65376) && go()); // 65376: Done on the TV keyboard
  btn(box, t("Connect"), go);
  const found = await scan(await tvIp(), (d, n) => (progress.textContent = t("{done} of {total} addresses", { done: d, total: n })));
  if (!document.body.contains(box)) return; // user moved on
  progress.textContent = found.length ? t("Found:") : t("Could not find a Home Assistant with Zen Board installed.");
  if (found.length === 1 && !input.value) return tryAddress(found[0]);
  for (const u of found) btn(list, u.replace(/^https?:\/\//, ""), () => tryAddress(u));
  focusFirst();
}

async function tryAddress(url: string) {
  message("Zen Board", t("Connecting to {url}…", { url }));
  if (await probe(url, 5000)) {
    store.ha = url;
    return pairScreen();
  }
  const box = message("Zen Board", t("Could not find the Zen Board integration at {url}.", { url }), t("Check the address and that the Zen Board integration is installed in Home Assistant."));
  btn(box, t("Try again"), () => tryAddress(url));
  btn(box, t("Another address"), findScreen);
  focusFirst();
  onBack = findScreen;
}

// 2. Show the code and wait for the user to type it in the Zen Board tab.
let pairing: Pairing | undefined;
async function pairScreen() {
  const ha = store.ha;
  const back = () => {
    if (pairing) pairing.cancel();
    store.ha = "";
    findScreen();
  };
  onBack = back;
  message("Zen Board", t("Asking Home Assistant for a code…"));
  try {
    pairing = await startPairing(ha, deviceId());
  } catch (e) {
    const box = message("Zen Board", t("Could not get a code: {error}", { error: (e as Error).message }), t("Trying again in 10 seconds."));
    btn(box, t("Another address"), back);
    focusFirst();
    const retry = setTimeout(() => onBack === back && pairScreen(), 10000);
    onBack = () => (clearTimeout(retry), back());
    return;
  }
  const box = message(t("Link this TV"), t("On the computer, open Home Assistant → Zen Board tab → Link a TV, and type:"));
  el("div", "zb-code", showCode(pairing.code), box);
  el("div", "zb-small", t("Home Assistant at {address}. Back: change the address.", { address: ha.replace(/^https?:\/\//, "") }), box);
  try {
    const r = await pairing.token;
    store.token = r.access_token;
    dashboard();
  } catch (e) {
    if (onBack === back) pairScreen(); // code expired: ask for a new one
  }
}

// 3. The dashboard.
async function dashboard() {
  onBack = exitApp;
  message("Zen Board", t("Connecting to Home Assistant…"));
  let conn: Connection;
  try {
    conn = await connect(store.ha, store.token);
  } catch (e) {
    if (e === ERR_INVALID_AUTH) {
      store.token = ""; // link undone in the Zen Board tab
      return pairScreen();
    }
    message("Zen Board", t("Could not connect: {error}", { error: String(e) }));
    return;
  }
  setLiveVideo(mseVideo(conn, store.ha)); // smooth camera video (MJPEG when a camera has no such path)
  conn.addEventListener("reconnect-error", (_c, err) => {
    if (err === ERR_INVALID_AUTH) {
      store.token = "";
      location.reload();
    }
  });
  const banner = el("div", "zb-banner", t("No connection to Home Assistant"));
  conn.addEventListener("disconnected", () => document.body.appendChild(banner));
  conn.addEventListener("ready", () => {
    if (banner.parentNode) banner.parentNode.removeChild(banner);
    load();
  });

  let painted: { el: HTMLElement; update(): void } | undefined;
  let queued = false;
  const hass = makeHass(conn, store.ha, () => {
    if (queued || !painted) return;
    queued = true;
    requestAnimationFrame(() => ((queued = false), painted && painted.update()));
  }, confirmBox);

  let loading = false;
  async function load() {
    if (loading) return;
    loading = true;
    try {
      await draw();
    } catch (e) {
      message("Zen Board", t("Could not read the dashboard: {error}", { error: JSON.stringify(e) }));
    }
    loading = false;
  }

  async function draw() {
    const p: any = await conn.sendMessagePromise({ type: "zenboard/profile" });
    if (!p.dashboard) {
      painted = undefined;
      hass.watch([]);
      message(p.name || "Zen Board", t("TV linked!"), t("Now create this TV's dashboard in the Zen Board tab, on the computer."));
      return;
    }
    const cfg: any = await conn.sendMessagePromise({ type: "lovelace/config", url_path: p.dashboard });
    hass.maxLive = p.max_live_video != null ? p.max_live_video : 1;
    const views: any[] = cfg.views || [];
    const view = views.filter((v) => v.type === "custom:zenboard-tv-view")[0] || views.filter((v) => v.sections)[0];
    if (!view) {
      painted = undefined;
      hass.watch([]);
      message(p.name || "Zen Board", t("The dashboard {dashboard} has no sections view.", { dashboard: p.dashboard }), t("Edit the dashboard in Home Assistant."));
      return;
    }
    // Same math as the TV view in the editor: TV size in CSS px = resolution / zoom, safe area inside it.
    const zb = view.zenboard || {};
    const zoom: number = zb.zoom || p.zoom || 1;
    const safe: number = zb.safe_area != null ? zb.safe_area : p.safe_area != null ? p.safe_area : 0.05;
    const [rw, rh]: number[] = p.resolution || [1920, 1080];
    const fit = Math.min(window.innerWidth / rw, window.innerHeight / rh); // aspect override: letterbox
    const tvW = rw / zoom;
    const tvH = rh / zoom;

    const focusedIndex = Array.prototype.indexOf.call(document.querySelectorAll("[data-focus]"), document.activeElement);
    app.innerHTML = "";
    const screen = el("div", "zb-screen", undefined, app);
    screen.style.width = tvW + "px";
    screen.style.height = tvH + "px";
    (screen.style as any).zoom = String(zoom * fit);
    screen.style.left = (window.innerWidth - rw * fit) / 2 / (zoom * fit) + "px"; // zoom scales left/top too
    screen.style.top = (window.innerHeight - rh * fit) / 2 / (zoom * fit) + "px";
    const area = el("div", "zb-safe", undefined, screen);
    area.style.padding = safe * tvH + "px " + safe * tvW + "px";
    area.setAttribute("data-pad", String(safe * tvH)); // read back by nav (Tizen serializes CSS numbers as "1,25" in pt-BR)
    painted = renderView(view, hass, tvW - 2 * safe * tvW);
    area.appendChild(painted.el);
    hass.watch(viewEntities(view));

    const items = document.querySelectorAll("[data-focus]");
    const again = items[Math.min(focusedIndex, items.length - 1)] as HTMLElement | undefined;
    if (focusedIndex >= 0 && again) focusEl(again);
    else focusFirst();
    onBack = () => {
      // Back: first to the top of the dashboard, then out of the app.
      if (area.scrollTop > 0 || document.activeElement !== items[0]) {
        area.scrollTop = 0;
        focusFirst();
      } else exitApp();
    };
  }

  // A dashboard edit (or one created for this TV) shows up without touching the TV. Any dashboard's save
  // fires it; re-reading the profile also picks up zoom/safe-area changes. Rare enough to not filter.
  conn.subscribeEvents(() => load(), "lovelace_updated");
  await load();
}

if (store.ha && store.token) dashboard();
else if (store.ha) pairScreen();
else findScreen();
