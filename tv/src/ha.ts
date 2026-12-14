// Connection to Home Assistant: states of the shown entities only, services and `mdi:` icons.
import { callService, Connection, createConnection, createLongLivedTokenAuth } from "home-assistant-js-websocket";
import type { Entity, Hass } from "../../core/src/hass";

export function connect(haUrl: string, token: string): Promise<Connection> {
  // setupRetry -1: keeps trying while HA is down; an invalid token still fails right away.
  return createConnection({ auth: createLongLivedTokenAuth(haUrl, token), setupRetry: -1 });
}

/** True if HA at `haUrl` accepts the token (one try). */
export function authOk(haUrl: string, token: string): Promise<boolean> {
  return createConnection({ auth: createLongLivedTokenAuth(haUrl, token), setupRetry: 0 }).then(
    (c) => (c.close(), true),
    () => false,
  );
}

/** A socket can look open long after the cable was pulled or the TV slept: ping HA, and drop a socket that
 *  stops answering so the library reconnects. Every 30 s, and right away when the TV wakes or the network returns. */
export function keepAlive(conn: Connection): void {
  const check = (ms: number) => {
    const s = conn.socket;
    if (!s || !conn.connected) return;
    let answered = false;
    conn.ping().then(() => (answered = true), () => {});
    setTimeout(() => !answered && conn.socket === s && conn.reconnect(true), ms);
  };
  setInterval(() => check(10000), 30000);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && check(5000));
  window.addEventListener("online", () => check(5000));
}

/** Hass for the card painter. `onChange` runs after each state batch and when an icon arrives. */
export function makeHass(conn: Connection, haUrl: string, onChange: () => void, confirm: Hass["confirm"]): Hass & { watch(ids: string[]): void } {
  const states: Record<string, Entity> = {};
  let unsub: (() => void) | undefined;
  let templates: Array<Promise<() => void>> = [];
  return {
    states,
    user: "",
    template(template, variables, onResult, onError) {
      // The TV's user may use render_template (the frontend's own markdown card does, for every user).
      const sub = conn.subscribeMessage<any>(
        (ev) => (ev.error ? onError(String(ev.error)) : onResult(String(ev.result == null ? "" : ev.result))),
        { type: "render_template", template, variables, report_errors: true },
      );
      sub.catch((e) => onError(String((e && e.message) || JSON.stringify(e))));
      templates.push(sub);
    },
    callService: (d, s, data, target) => {
      callService(conn, d, s, data, target as any).catch((e) => console.log("service failed", d, s, JSON.stringify(e)));
    },
    icon: (name) => icon(haUrl, name, onChange),
    confirm,
    url: (path) => haUrl + path,
    history: (ids, hours) =>
      conn.sendMessagePromise({
        type: "history/history_during_period",
        start_time: new Date(Date.now() - hours * 3600000).toISOString(),
        entity_ids: ids,
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
      }),
    maxLive: 1,
    watch(ids) {
      for (const s of templates) s.then((off) => off(), () => {}); // a new drawing subscribes again
      templates = [];
      if (unsub) unsub();
      unsub = undefined;
      for (const k of Object.keys(states)) delete states[k];
      if (!ids.length) return onChange();
      // The TV has ~200 MB free: subscribe only to the entities on screen, not to all of them.
      conn
        .subscribeMessage<any>(
          (ev) => {
            for (const id in ev.a || {}) states[id] = { entity_id: id, state: ev.a[id].s, attributes: ev.a[id].a || {} };
            for (const id of ev.r || []) delete states[id];
            for (const id in ev.c || {}) {
              const old = states[id];
              if (!old) continue;
              const add = ev.c[id]["+"] || {};
              const attrs = { ...old.attributes, ...(add.a || {}) };
              for (const k of (ev.c[id]["-"] || {}).a || []) delete attrs[k];
              states[id] = { entity_id: id, state: add.s !== undefined ? add.s : old.state, attributes: attrs };
            }
            onChange();
          },
          { type: "subscribe_entities", entity_ids: ids },
        )
        .then((u) => (unsub = u))
        .catch((e) => console.log("subscribe_entities falhou", JSON.stringify(e)));
    },
  };
}

// HA serves the MDI icons in chunks (`/static/mdi/<file>.json`), as its own frontend loads them.
let meta: Promise<Array<{ start?: string; file: string }>> | undefined;
const chunks: Record<string, Promise<Record<string, string>>> = {};
const icons: Record<string, string> = {};

function getJson(url: string): Promise<any> {
  return fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
}

function icon(haUrl: string, name: string, onLoad: () => void): string {
  if (name.indexOf("mdi:") !== 0) return ""; // shortcut: only the mdi: set; hass:/custom icon sets fall back to the domain icon
  const n = name.slice(4);
  if (n in icons) return icons[n];
  icons[n] = ""; // loading (or failed): the domain icon shows meanwhile
  meta = meta || getJson(haUrl + "/static/mdi/iconMetadata.json").then((m) => m.parts);
  meta
    .then((parts) => {
      let file = parts[0].file;
      for (const p of parts) if (p.start && p.start <= n) file = p.file;
      return (chunks[file] = chunks[file] || getJson(haUrl + "/static/mdi/" + file + ".json"));
    })
    .then((chunk) => {
      if (chunk[n]) {
        icons[n] = chunk[n];
        onLoad();
      }
    })
    .catch((e) => console.log("icon", name, "failed", e));
  return "";
}
