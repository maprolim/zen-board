// Zen Board TV: link screens, then the TV's dashboard drawn by the core painter.
import { Connection, ERR_INVALID_AUTH } from "home-assistant-js-websocket";
import { CSS, renderView, viewEntities } from "../../core/src/render";
import { setLiveVideo } from "../../core/src/render";
import { mseVideo } from "./video";
import { authOk, connect, keepAlive, makeHass } from "./ha";
import { normalizeUrl, Pairing, probe, PROTOCOL, relocate, scan, showCode, startPairing } from "./link";
import { focusEl, focusFirst, listen } from "./nav";
import { getToken, setToken } from "./token";
import { deviceId, exitApp, hideApp, tvIp, tvNet, tvProfile } from "./tv";
import { setLanguage, t } from "../../core/src/i18n.ts";

setLanguage(navigator.language);

const store = {
  get ha() { return localStorage.getItem("zb_ha_url") || ""; },
  set ha(v: string) { v ? localStorage.setItem("zb_ha_url", v) : localStorage.removeItem("zb_ha_url"); },
  get token() { return getToken(); },
  set token(v: string) { setToken(v); },
};

/** Starts over from the saved address and token, with an optional note for the next screen. */
function restart(note?: string) {
  if (note) localStorage.setItem("zb_note", note);
  location.reload();
}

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
    return store.token ? dashboard() : pairScreen(); // HA moved: the token may still be good there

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
    if ((e as any).protocol) return updateScreen((e as any).protocol, back);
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
  const note = localStorage.getItem("zb_note");
  localStorage.removeItem("zb_note");
  if (note) el("div", "zb-small", note, box);
  try {
    const r = await pairing.token;
    store.token = r.access_token;
    dashboard();
  } catch (e) {
    if (onBack === back) pairScreen(); // code expired: ask for a new one
  }
}

/** The TV app and the integration speak different protocol versions: say which side to update. */
function updateScreen(ha: number, back = exitApp) {
  const box = message(
    t("Update needed"),
    ha > PROTOCOL
      ? t("The Zen Board integration in Home Assistant is newer than this TV app. Update the app on this TV.")
      : t("This TV app is newer than the Zen Board integration in Home Assistant. Update the integration."),
    t("Link protocol: TV {tv}, Home Assistant {ha}.", { tv: PROTOCOL, ha }),
  );
  onBack = back;
  if (back !== exitApp) btn(box, t("Another address"), back);
  focusFirst();
}

// 3. The dashboard.
async function dashboard() {
  onBack = exitApp;
  const ha = store.ha;
  const address = ha.replace(/^https?:\/\//, "");
  const unlinked = () => {
    store.token = "";
    restart(t("This TV is not linked to the Home Assistant at {address}. Link it again:", { address }));
  };
  const otherAddress = () => {
    store.ha = ""; // the token stays: the next address may be the same HA
    restart();
  };

  // While HA is out of reach: a banner over the dashboard first (HA restarting, a short drop), then a full screen
  // that says why, offers another address and looks for HA on the network (it may have a new IP).
  let painted: { el: HTMLElement; update(): void } | undefined;
  let lostSince = Date.now(); // 0 = connected
  let searched = 0;
  let searching = false;
  let shown = "";
  const banner = el("div", "zb-banner", "");
  const hideBanner = () => banner.parentNode && banner.parentNode.removeChild(banner);
  const showLost = () => {
    if (!lostSince) return;
    const secs = (Date.now() - lostSince) / 1000;
    if (secs < 30 && navigator.onLine) {
      if (!painted) message("Zen Board", t("Connecting to Home Assistant…"));
      else if (!banner.parentNode) document.body.appendChild((banner.textContent = t("Reconnecting to Home Assistant…"), banner));
      return;
    }
    if (secs >= 60 && !searching && Date.now() - searched > 120000) {
      searching = true;
      tvIp()
        .then((ip) => relocate(ip, ha, (u) => authOk(u, store.token)))
        .then((url) => {
          searching = false;
          searched = Date.now();
          if (!url || !lostSince) return;
          lostSince = 0; // this screen stays until the restart
          store.ha = url;
          message("Zen Board", t("Home Assistant moved to {address}.", { address: url.replace(/^https?:\/\//, "") }));
          setTimeout(restart, 2000);
        });
    }
    const [title, small] = !navigator.onLine
      ? [t("No network connection."), t("Check the TV's cable or Wi-Fi.")]
      : [t("Home Assistant is not answering at {address}.", { address }), searching ? t("Looking for it on the network…") : t("Trying again…")];
    if (shown === title + small) return; // keep the focus on the button
    shown = title + small;
    hideBanner();
    if (painted) {
      painted = undefined; // the states on screen are stale by now (and a camera stops streaming)
      hass.watch([]);
    }
    const box = message("Zen Board", title, small);
    btn(box, t("Another address"), otherAddress);
    focusFirst();
    onBack = exitApp;
  };
  setInterval(showLost, 5000);
  window.addEventListener("offline", showLost);

  message("Zen Board", t("Connecting to Home Assistant…"));
  let conn: Connection;
  try {
    conn = await connect(ha, store.token);
  } catch (e) {
    if (e === ERR_INVALID_AUTH) return unlinked(); // setupRetry -1: nothing else should get here
    message("Zen Board", t("Could not connect: {error}", { error: String(e) }));
    return;
  }
  setLiveVideo(mseVideo(conn, ha)); // smooth camera video (MJPEG when a camera has no such path)
  conn.addEventListener("reconnect-error", (_c, err) => err === ERR_INVALID_AUTH && unlinked());
  conn.addEventListener("disconnected", () => ((lostSince = Date.now()), (shown = ""), showLost()));
  conn.addEventListener("ready", () => ((lostSince = 0), hideBanner(), load()));
  lostSince = 0;
  keepAlive(conn);

  let queued = false;
  const hass = makeHass(conn, ha, () => {
    if (queued || !painted) return;
    queued = true;
    requestAnimationFrame(() => ((queued = false), painted && painted.update()));
  }, confirmBox);

  // Doorbell: a key press while the doorbell woke the TV tells HA someone is watching (no auto-off). Back leaves
  // the dashboard: hide the app to return to what was on screen before (Tizen), else show the TV's own dashboard.
  let ringing = false;
  let autoOff = false;
  document.addEventListener("keydown", () => {
    if (!autoOff) return;
    autoOff = false;
    conn.sendMessagePromise({ type: "zenboard/doorbell/keep" }).catch(() => {});
  });
  hass.navigate = () => {
    if (!ringing) return;
    ringing = false;
    conn.sendMessagePromise({ type: "zenboard/doorbell/dismiss" }).catch(() => {}); // the profile changes: the TV's own dashboard is drawn
  };
  function dismissRing() {
    ringing = false;
    conn.sendMessagePromise({ type: "zenboard/doorbell/dismiss" }).catch(() => {});
    if (!hideApp()) load();
  }

  // One draw at a time; a change that arrives meanwhile draws again after it.
  let loading = false;
  let again = false;
  let retry: number | undefined;
  let lastProfile = "";
  async function load() {
    if (loading) return void (again = true);
    loading = true;
    clearTimeout(retry);
    try {
      await draw();
    } catch (e) {
      if (conn.connected) failed(e);
      // else: "ready" draws again once HA is back
    }
    loading = false;
    if (again) (again = false), load();
  }

  function failed(e: any) {
    if (e && e.code === "not_found") return unlinked(); // HA lost this TV's entry
    painted = undefined;
    hass.watch([]);
    lastProfile = "";
    if (e && e.code === "unknown_command") message("Zen Board", t("The Zen Board integration is not running in Home Assistant."), t("Check it in Settings → Devices & services. Trying again in 30 seconds."));
    else message("Zen Board", t("Could not read the dashboard: {error}", { error: JSON.stringify(e) }), t("Trying again in 30 seconds."));
    retry = setTimeout(load, 30000) as any;
  }

  async function draw() {
    const p: any = await conn.sendMessagePromise({ type: "zenboard/profile" });
    lastProfile = JSON.stringify(p);
    if (p.protocol != null && p.protocol !== PROTOCOL) {
      painted = undefined;
      hass.watch([]);
      return updateScreen(p.protocol); // redrawn on "ready" after HA restarts with the updated integration
    }
    if (!p.dashboard) {
      painted = undefined;
      hass.watch([]);
      message(p.name || "Zen Board", t("TV linked!"), t("Now create this TV's dashboard in the Zen Board tab, on the computer."));
      return;
    }
    // The doorbell rang: its dashboard replaces the TV's own until Back (or until HA turns the TV off).
    const dash: string = p.doorbell || p.dashboard;
    ringing = !!p.doorbell;
    autoOff = !!p.auto_off;
    const cfg: any = await conn.sendMessagePromise({ type: "lovelace/config", url_path: dash });
    hass.maxLive = p.max_live_video != null ? p.max_live_video : 1;
    const views: any[] = cfg.views || [];
    const view = views.filter((v) => v.type === "custom:zenboard-tv-view")[0] || views.filter((v) => v.sections)[0];
    if (!view) {
      painted = undefined;
      hass.watch([]);
      message(p.name || "Zen Board", t("The dashboard {dashboard} has no sections view.", { dashboard: dash }), t("Edit the dashboard in Home Assistant."));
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
    // `{{ user }}` in the header is the name given when linking ("Living room"), not the HA user ("Zen Board · Living room").
    hass.user = p.name || "";
    hass.watch(viewEntities(view)); // before the drawing: it ends the previous drawing's template subscriptions
    painted = renderView(view, hass, tvW - 2 * safe * tvW, p.fill_width !== false);
    area.appendChild(painted.el);

    const items = document.querySelectorAll("[data-focus]");
    const again = items[Math.min(focusedIndex, items.length - 1)] as HTMLElement | undefined;
    if (focusedIndex >= 0 && again) focusEl(again);
    else focusFirst();
    onBack = () => {
      if (ringing) return dismissRing(); // the doorbell dashboard: Back leaves it
      // Back: first to the top of the dashboard, then out of the app.
      if (area.scrollTop > 0 || document.activeElement !== items[0]) {
        area.scrollTop = 0;
        focusFirst();
      } else exitApp();
    };
  }

  // Report what this app can draw now: the profile HA stored at link time goes stale after an app update.
  // Integrations before this command answer unknown_command: ignored, the linked profile stays.
  tvProfile().then((profile) => conn.sendMessagePromise({ type: "zenboard/report", profile })).catch(() => {});
  // Integrations before 0.4.0 answer unknown_command: nothing to do then.
  tvNet().then((n) => n.ip && conn.sendMessagePromise({ type: "zenboard/net", ...n })).catch(() => {});

  // A dashboard edit (or one created for this TV) shows up without touching the TV. Any dashboard's save
  // fires it; re-reading the profile also picks up zoom/safe-area changes. Rare enough to not filter.
  conn.subscribeEvents(() => load(), "lovelace_updated");
  // Profile changed in the tab; also how the integration knows this TV is connected (docs/link-protocol.md).
  // Integrations before wave 4 answer unknown_command: then the profile is re-read on lovelace_updated only.
  // It fails while HA is still starting after a restart (unknown_command): try again until it holds.
  // Once it holds, the library resubscribes by itself on every reconnect.
  const subscribeProfile = () =>
    conn
      .subscribeMessage((p) => JSON.stringify(p) !== lastProfile && load(), { type: "zenboard/profile/subscribe" })
      .catch(() => void setTimeout(subscribeProfile, 15000));
  subscribeProfile();
  await load();
}

if (store.ha && store.token) dashboard();
else if (store.ha) pairScreen();
else findScreen();
