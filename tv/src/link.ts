// TV side of the link (docs/link-protocol.md): find HA, ask for a code, wait for the token.
import { tvProfile } from "./tv";

/** Link protocol version this app speaks (docs/link-protocol.md). */
export const PROTOCOL = 1;

/** POST with a text/plain body, so the request needs no CORS preflight. Resolves with [status, json]. */
function post(url: string, body: unknown, timeout = 8000): Promise<[number, any]> {
  return new Promise((ok, fail) => {
    const x = new XMLHttpRequest(); // fetch has no timeout/abort in Chromium 63
    x.open("POST", url);
    x.timeout = timeout;
    x.setRequestHeader("Content-Type", "text/plain");
    x.onload = () => {
      let json: any = null;
      try {
        json = JSON.parse(x.responseText);
      } catch (e) {}
      ok([x.status, json]);
    };
    x.onerror = x.ontimeout = () => fail(new Error("no answer from " + url));
    x.send(JSON.stringify(body));
  });
}

/** True if a HA with the Zen Board integration answers at `url` (an empty pair request gets 400). */
export function probe(url: string, timeout = 1500): Promise<boolean> {
  return post(url + "/api/zenboard/pair", {}, timeout).then(
    ([status]) => status === 400,
    () => false,
  );
}

/** Looks for HA on port 8123 across the TV's /24 network, plus homeassistant.local. */
export async function scan(tvIp: string, onProgress: (done: number, total: number) => void): Promise<string[]> {
  const urls = ["http://homeassistant.local:8123"];
  const m = /^(\d+\.\d+\.\d+)\.\d+$/.exec(tvIp);
  if (m) for (let i = 1; i < 255; i++) if (m[1] + "." + i !== tvIp) urls.push("http://" + m[1] + "." + i + ":8123");
  const found: string[] = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < urls.length) {
      const u = urls[next++];
      if (await probe(u)) found.push(u);
      onProgress(++done, urls.length);
    }
  };
  const workers: Promise<void>[] = [];
  for (let i = 0; i < 24; i++) workers.push(worker());
  await Promise.all(workers);
  // homeassistant.local and its IP are the same HA: keep the IP (mDNS may not resolve later).
  return found.length > 1 ? found.filter((u) => u.indexOf("homeassistant.local") < 0) : found;
}

/** HA got a new address (e.g. a new DHCP lease): find a HA on the network that accepts our token. "" if none. */
export async function relocate(tvIp: string, current: string, accepts: (url: string) => Promise<boolean>): Promise<string> {
  for (const u of await scan(tvIp, () => {})) if (u !== current && (await accepts(u))) return u;
  return "";
}

/** What the user typed → http://host:8123 */
export function normalizeUrl(text: string): string {
  let u = text.trim().replace(/\/+$/, "");
  if (!u) return "";
  if (!/^https?:\/\//.test(u)) u = "http://" + u;
  if (!/:\d+$/.test(u.replace(/^https?:\/\//, ""))) u += ":8123";
  return u;
}

export interface Pairing {
  code: string;
  /** Resolves with the token once the user typed the code; rejects with "expired" when a new code is needed. */
  token: Promise<{ tv_id: string; access_token: string }>;
  cancel(): void;
}

export async function startPairing(haUrl: string, deviceId: string): Promise<Pairing> {
  const profile = await tvProfile();
  const [status, r] = await post(haUrl + "/api/zenboard/pair", { protocol: PROTOCOL, device_id: deviceId, name: "TV " + (profile.model || "Samsung"), profile });
  if (r && r.protocol != null && r.protocol !== PROTOCOL) throw Object.assign(new Error("protocol"), { protocol: r.protocol });
  if (status !== 200 || !r || !r.code) throw new Error((r && r.message) || "HA answered " + status);
  let stop = false;
  const token = new Promise<{ tv_id: string; access_token: string }>((ok, fail) => {
    const poll = () => {
      if (stop) return;
      post(haUrl + "/api/zenboard/pair/status", { pair_id: r.pair_id, secret: r.secret }).then(
        ([, s]) => {
          if (s && s.status === "linked") ok(s);
          else if (s && s.status === "expired") fail(new Error("expired"));
          else setTimeout(poll, (r.poll_interval || 2) * 1000);
        },
        () => setTimeout(poll, 5000), // HA restarting or Wi-Fi hiccup: keep asking
      );
    };
    poll();
  });
  return { code: r.code, token, cancel: () => (stop = true) };
}

/** K7MP3Q → K7M-P3Q */
export function showCode(code: string): string {
  return code.length === 6 ? code.slice(0, 3) + "-" + code.slice(3) : code;
}
