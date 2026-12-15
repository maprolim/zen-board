// What the TV tells about itself (Tizen APIs). Outside a TV (PC browser) everything degrades to defaults.
import { SUPPORTED, SUPPORTED_BADGES, SUPPORTED_HEADER } from "../../core/src/render";

declare const tizen: any;
const onTv = typeof tizen !== "undefined";

function prop(name: string): Promise<any> {
  return new Promise((ok) => {
    try {
      tizen.systeminfo.getPropertyValue(name, ok, () => ok(null));
    } catch (e) {
      ok(null);
    }
  });
}

function cap(key: string): any {
  try {
    return tizen.systeminfo.getCapability(key);
  } catch (e) {
    return null;
  }
}

// The user agent has no "Chrome/" on Tizen: the engine comes from the platform version.
const CHROMIUM: Record<string, number> = { "3.0": 47, "4.0": 56, "5.0": 63, "5.5": 69, "6.0": 76, "6.5": 85, "7.0": 94, "8.0": 108 };

export async function tvProfile(): Promise<Record<string, unknown>> {
  const p: Record<string, unknown> = {
    resolution: [window.innerWidth || 1920, window.innerHeight || 1080],
    cards: SUPPORTED,
    badges: SUPPORTED_BADGES, // view badges by type
    header: SUPPORTED_HEADER, // header card types
  };
  const ms = (window as any).MediaSource;
  if (ms) {
    const codecs: string[] = [];
    if (ms.isTypeSupported('video/mp4; codecs="avc1.640028"')) codecs.push("h264");
    if (ms.isTypeSupported('video/mp4; codecs="hev1.1.6.L120.90"')) codecs.push("hevc");
    if (ms.isTypeSupported('video/webm; codecs="vp9"')) codecs.push("vp9");
    if (ms.isTypeSupported('video/mp4; codecs="av01.0.05M.08"')) codecs.push("av1");
    p.codecs = codecs;
  }
  if (!onTv) return p;
  const build = await prop("BUILD");
  if (build) {
    p.model = String(build.model || "").slice(0, 64);
    p.firmware = String(build.buildVersion || "").slice(0, 64);
  }
  const tz = cap("http://tizen.org/feature/platform.version");
  if (tz) {
    p.tizen = String(tz);
    const c = CHROMIUM[String(tz).slice(0, 3)];
    if (c) p.chromium = c;
  }
  // Cable wins when both have an address; the sidebar tab shows it as an icon.
  for (const [k, link] of [["ETHERNET_NETWORK", "wired"], ["WIFI_NETWORK", "wireless"]]) {
    const n = await prop(k);
    if (n && n.ipAddress && n.ipAddress !== "0.0.0.0") {
      p.link = link;
      break;
    }
  }
  try {
    p.memory_mb = Math.round(tizen.systeminfo.getTotalMemory() / 1048576);
  } catch (e) {}
  return p;
}

export async function tvIp(): Promise<string> {
  if (!onTv) return "";
  for (const k of ["WIFI_NETWORK", "ETHERNET_NETWORK"]) {
    const n = await prop(k);
    if (n && n.ipAddress && n.ipAddress !== "0.0.0.0") return n.ipAddress;
  }
  return "";
}

/** Where this TV is and both of its MACs: the integration turns the TV on with Wake-on-LAN, on cable or Wi-Fi. */
export async function tvNet(): Promise<{ ip: string; macs: string[] }> {
  const macs: string[] = [];
  for (const k of ["ETHERNET_NETWORK", "WIFI_NETWORK"]) {
    const n = onTv ? await prop(k) : null;
    if (n && n.macAddress) macs.push(String(n.macAddress));
  }
  return { ip: await tvIp(), macs };
}

/** Stable id of this TV (kept across app reinstalls when Tizen gives one). */
export function deviceId(): string {
  const tid = onTv && cap("http://tizen.org/system/tizenid");
  if (tid) return String(tid);
  let id = localStorage.getItem("zb_device_id");
  if (!id) {
    id = "zb-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem("zb_device_id", id);
  }
  return id;
}

export function exitApp() {
  try {
    tizen.application.getCurrentApplication().exit();
  } catch (e) {
    window.close();
  }
}

/** Sends the app to the background (back to the previous app); false outside a TV or when Tizen refuses. */
export function hideApp(): boolean {
  try {
    tizen.application.getCurrentApplication().hide();
    return true;
  } catch (e) {
    return false;
  }
}
