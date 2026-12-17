// Zen Board sidebar panel: link TVs by code, edit their profile, create their dashboard, unlink.
import { cannotCopy, checkView, copyIntoTv, describe, lostViews, restoreViews, TV_VIEW } from "./zenboard-check.js?v=0.3.0";
import { setLanguage, t } from "./zenboard-i18n.js?v=0.3.0";
import { APPS, BUTTONS, copyText, MEDIA, sendCommandYaml, TABS } from "./zenboard-remote.js?v=0.3.0";
// The integration loads this file as zenboard-panel.js?v=<manifest version>.
const VERSION = new URL(import.meta.url).searchParams.get("v");

const ERRORS = {
  bad_code: "Wrong or expired code. Check the code on the TV.",
  locked: "Too many wrong codes in a row. Wait 1 minute and try again.",
};
const AUTO = "This dashboard is generated automatically: it has no stored cards to copy.";
// mdi ethernet / wifi / help-network paths (24x24). The profile's `link` is what the TV last reported.
const LINK = {
  wired: { path: "M7,15H9V18H11V15H13V18H15V15H17V18H19V9H5V18H7V15M4.38,3H19.63C20.21,3 20.7,3.19 21.09,3.58C21.5,3.97 21.69,4.44 21.69,5V18.5C21.69,19.1 21.5,19.6 21.09,20C20.7,20.4 20.21,20.6 19.63,20.6H4.38C3.8,20.6 3.3,20.4 2.9,20C2.5,19.6 2.31,19.1 2.31,18.5V5C2.31,4.44 2.5,3.97 2.9,3.58C3.3,3.19 3.8,3 4.38,3Z", text: "Connected by cable" },
  wireless: { path: "M12,21L15.6,16.2C14.6,15.45 13.35,15 12,15C10.65,15 9.4,15.45 8.4,16.2L12,21M12,3C7.95,3 4.21,4.34 1.2,6.6L3,9C5.5,7.12 8.62,6 12,6C15.38,6 18.5,7.12 21,9L22.8,6.6C19.79,4.34 16.05,3 12,3M12,9C9.3,9 6.81,9.89 4.8,11.4L6.6,13.8C8.1,12.67 9.97,12 12,12C14.03,12 15.9,12.67 17.4,13.8L19.2,11.4C17.19,9.89 14.7,9 12,9Z", text: "Connected by Wi-Fi" },
  unknown: { path: "M10,19H13V22H10V19M12,2C17.35,2.22 19.68,7.62 16.5,11.67C15.67,12.67 14.33,13.33 13.67,14.17C13,15 13,16 13,17H10C10,15.33 10,13.92 10.67,12.92C11.33,11.92 12.67,11.33 13.5,10.67C15.92,8.43 15.32,5.26 12,5A3,3 0 0,0 9,8H6A6,6 0 0,1 12,2Z", text: "Connection unknown (TV never reported it)" },
};
const ASPECTS = ["", "16:9", "16:10", "21:9", "4:3"];
// TV names come from an unauthenticated request: always escape them.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const btn = (id) => {
  const b = BUTTONS.find((x) => x.id === id);
  return `<button type="button" class="ghost" data-btn="${id}" data-key="${b.key}" title="${t(b.label)}" aria-label="${t(b.label)}">${b.glyph}</button>`;
};
const appBtn = (tv, a) => `<button type="button" class="ghost" data-btn="app_${a.id}" data-key="${esc(tv.apps?.[a.id] || "")}" title="${t(a.label)}" aria-label="${t(a.label)}">${a.short}</button>`;
const grid = (ids, cls = "") => `<div class="dpad ${cls}">${ids.map((id) => (id ? btn(id) : "<span></span>")).join("")}</div>`;
const rocker = (up, down, name) => `<div class="rocker">${btn(up)}<span>${name}</span>${btn(down)}</div>`;
// A Dashboard Call's path ends in its name: the "Doorbell" of 0.5.0 keeps its zenboard-<tv>-doorbell.
const slug = (name) => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
const dashPath = (tv, call) => `zenboard-${tv.id.replace(/_/g, "-")}${call ? `-${slug(call.name) || "call"}` : ""}`;
// Entity domains a Dashboard Call can watch (logic.CALL_DOMAINS).
const CALL_DOMAINS = ["alarm_control_panel", "binary_sensor", "event", "input_boolean", "input_button"];

// A called dashboard starts with a button back to the TV's own dashboard: it is the first thing the remote selects.
const newDashboard = (tv, door) => ({
  views: [{
    title: tv.name, path: "tv", type: TV_VIEW, zenboard: { tv: tv.id },
    sections: door
      ? [{ type: "grid", column_span: 2, cards: [{ type: "button", name: t("Main dashboard"), icon: "mdi:view-dashboard", grid_options: { columns: 4, rows: 1 },
          tap_action: { action: "navigate", navigation_path: `/${tv.dashboard || dashPath(tv)}/tv` } }] }]
      : [{ type: "grid", cards: [{ type: "heading", heading: tv.name }] }],
  }],
});

class ZenboardPanel extends HTMLElement {
  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    setLanguage(hass.language);
    if (first) this._load();
    else this._power();
  }

  _ws(msg) { return this._hass.callWS(msg); }

  async _load(note = "") {
    let tvs = [];
    try {
      tvs = await this._ws({ type: "zenboard/tvs" });
    } catch (e) {
      note = t("Could not read the TVs: {error}", { error: e.message });
    }
    try {
      this._dashes = await this._ws({ type: "lovelace/dashboards/list" });
    } catch {
      this._dashes = [];
    }
    this._render(tvs, note);
    for (const tv of tvs) this._warnings(tv);
    // Connected state, live: the integration sends the profile again when the TV connects or drops.
    this._unwatch();
    this._subs = tvs.map((tv) => this._hass.connection.subscribeMessage((p) => this._status(tv.id, p.connected),
      { type: "zenboard/profile/subscribe", tv: tv.id }));
  }

  _unwatch() {
    for (const s of this._subs || []) s.then((off) => off()).catch(() => {});
    this._subs = [];
  }

  disconnectedCallback() {
    this._unwatch();
    this._hass = null; // the next hass loads again
  }

  _status(id, on) {
    const el = this.querySelector(`[data-tv="${id}"] .status`);
    if (!el) return;
    el.textContent = on ? t("connected") : t("not connected");
    el.className = `status ${on ? "on" : ""}`;
  }

  _render(tvs, note) {
    this.innerHTML = `
      <style>
        .zb { padding: 16px 24px; max-width: 960px; color: var(--primary-text-color);
              font-family: var(--ha-font-family-body, Roboto, sans-serif); }
        .card { background: var(--card-background-color); border-radius: 12px; padding: 16px; margin: 12px 0;
                box-shadow: var(--ha-card-box-shadow, 0 1px 3px rgba(0,0,0,.2)); }
        .row { display: flex; gap: 12px; flex-wrap: wrap; align-items: end; }
        label { display: flex; flex-direction: column; font-size: 13px; gap: 4px; color: var(--secondary-text-color); }
        input, select { font: inherit; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--divider-color);
                        background: var(--primary-background-color); color: var(--primary-text-color); }
        input.code { font-size: 22px; letter-spacing: 4px; width: 9em; text-transform: uppercase; }
        button { font: inherit; padding: 8px 14px; border-radius: 8px; border: 0; cursor: pointer;
                 background: var(--primary-color); color: var(--text-primary-color, #fff); }
        button.ghost { background: transparent; color: var(--primary-color); border: 1px solid var(--primary-color); }
        button.danger { background: var(--error-color, #c00); }
        .muted { color: var(--secondary-text-color); font-size: 13px; }
        /* Sticky: a save far down a long form still shows its result without scrolling up. */
        .note { position: sticky; top: 8px; z-index: 5; padding: 10px 14px; border-radius: 8px; background: var(--secondary-background-color);
          border-left: 4px solid var(--primary-color); box-shadow: 0 2px 8px rgba(0,0,0,.35); }
        .note:empty { display: none; }
        .warn { color: var(--warning-color, #b70); font-size: 13px; white-space: pre-line; }
        h1 { font-size: 24px; margin: 8px 0; } h2 { font-size: 18px; margin: 0 0 4px; }
        .status { font-size: 13px; font-weight: normal; padding: 2px 8px; border-radius: 10px; vertical-align: middle;
                  background: var(--secondary-background-color); color: var(--secondary-text-color); }
        .status.on { background: var(--success-color, #2e7d32); color: #fff; }
        .step { border: 1px solid var(--divider-color); border-radius: 8px; padding: 4px 12px 10px; margin: 10px 0; }
        .step h3 { font-size: 14px; margin: 8px 0; }
        .step p { margin: 6px 0 0; }
        details { margin: 10px 0; }
        summary { cursor: pointer; font-size: 13px; }
        /* TV block: header (name, state, power), tabs, tab panels. Power: yellow on, blue off; the remote is dimmed while off. */
        .head { display: flex; gap: 12px; align-items: center; justify-content: space-between; }
        .head h2 { margin: 0; }
        .pwr { padding: 0; display: flex; align-items: center; justify-content: center; border-radius: 50%; width: 48px; height: 48px; flex: none; color: #fff; background: #1e88e5; }
        .pwr.on { background: #f5b800; color: #000; }
        .tabs { display: flex; gap: 4px; margin: 12px 0; border-bottom: 1px solid var(--divider-color); }
        .tabs button { background: transparent; color: var(--secondary-text-color); border-radius: 8px 8px 0 0; border-bottom: 2px solid transparent; }
        .tabs button[aria-selected=true] { color: var(--primary-color); border-bottom-color: var(--primary-color); }
        [role=tabpanel][hidden] { display: none; }
        .media { display: flex; flex-direction: column; align-items: center; gap: 14px; width: 280px; margin: 0 auto; }
        .media .art { width: 100%; aspect-ratio: 1; display: flex; align-items: center; justify-content: center; border-radius: 8px;
                      background: var(--secondary-background-color); color: var(--secondary-text-color); --mdc-icon-size: 40px; }
        .media .mrow { display: flex; gap: 28px; align-items: center; justify-content: center; }
        .media .mrow button { width: 48px; height: 48px; padding: 0; border-radius: 50%; display: flex; align-items: center; justify-content: center; }
        .media .mrow .big { width: 58px; height: 58px; background: var(--primary-color); color: #fff; }
        .media .menu { width: 100%; display: flex; flex-direction: column; }
        .media[data-off] button:not([data-btn=power]) { opacity: .4; pointer-events: none; }
        .pad { margin: 0 auto; display: flex; gap: 14px; align-items: flex-start; width: fit-content; padding: 10px 14px; border-radius: 20px;
               background: var(--secondary-background-color); }
        .pad.off { opacity: .35; }
        .pad button { padding: 0; min-width: 0; height: 40px; font-size: 18px; line-height: 1; }
        .pad button:disabled { cursor: not-allowed; }
        .dpad { display: grid; grid-template-columns: repeat(3, 44px); gap: 6px; }
        .dpad button[data-btn=ok] { border-radius: 50%; width: 44px; height: 44px; justify-self: center;
                                    background: var(--primary-color); color: var(--text-primary-color, #fff); font-size: 15px; }
        .side { display: flex; flex-direction: column; align-items: center; gap: 12px; }
        .side > button { width: 44px; height: 28px; font-size: 11px; }
        .side > button[data-btn=mute] { font-size: 14px; }
        .mid { display: flex; flex-direction: column; align-items: center; }
        .dpad.keys, .dpad.apps { margin-top: 14px; }
        .dpad.apps { grid-template-columns: repeat(4, 56px); }
        .dpad.apps button { font-size: 11px; line-height: 1.1; padding: 0 2px; }
        .rocker { display: flex; flex-direction: column; align-items: center; width: 44px; border-radius: 22px;
                  background: var(--card-background-color); border: 1px solid var(--divider-color); }
        .rocker button { width: 44px; height: 44px; background: transparent; color: var(--primary-text-color); font-size: 22px; }
        .rocker span { font-size: 11px; color: var(--secondary-text-color); }
        /* "Show commands": each key's name under its button (roomier only while shown). */
        .pad.cmds button { position: relative; margin-bottom: 14px; }
        .pad.cmds button::after { content: attr(data-key); position: absolute; top: 100%; left: 50%; transform: translateX(-50%);
                                  margin-top: 2px; font-size: 9px; line-height: 12px; white-space: nowrap; color: var(--secondary-text-color); }
        .pad.cmds .rocker span { margin: 4px 0 2px; }
        .pad.cmds .dpad { grid-template-columns: repeat(3, 76px); }
        .pad.cmds .dpad.apps { grid-template-columns: repeat(4, 76px); }
        .pad.cmds .dpad.apps button { margin-bottom: 38px; }
        .pad.cmds .dpad.apps button::after { width: 76px; white-space: normal; word-break: break-all; text-align: center; }
        .pad.cmds .side > button, .pad.cmds .rocker, .pad.cmds .rocker button { width: 76px; }
        .pad.cmds .dpad button[data-btn=ok] { width: 44px; }
        .auto pre { margin: 6px 0; padding: 8px 12px; border-radius: 8px; background: var(--secondary-background-color); overflow-x: auto; font-size: 12px; }
        .auto button.ghost { padding: 4px 10px; font-size: 13px; }
        label.check { flex-direction: row; align-items: center; padding-bottom: 8px; }
      </style>
      <div class="zb">
        <h1>Zen Board ${VERSION ? `<span class="muted">v${esc(VERSION)}</span>` : ""}</h1>
        <div class="note" id="note">${esc(note)}</div>
        <div class="card">
          <h2>${t("Link a TV")}</h2>
          <p class="muted">${t("Open Zen Board on the TV: it shows a code. Type the code here.")}</p>
          <form class="row" id="link">
            <label>${t("TV code")}<input class="code" name="code" required autocomplete="off" maxlength="8"></label>
            <label>${t("Name (optional)")}<input name="name" maxlength="40" placeholder="${t("e.g. Living room")}"></label>
            <button>${t("Link")}</button>
          </form>
        </div>
        ${tvs.length ? "" : `<p class="muted">${t("No TV linked yet.")}</p>`}
        ${tvs.map((tv) => this._tvCard(tv)).join("")}
      </div>`;
    this.querySelector("#link").onsubmit = (ev) => this._link(ev);
    for (const tv of tvs) {
      const el = this.querySelector(`[data-tv="${tv.id}"]`);
      el.querySelector("form").onsubmit = (ev) => this._saveOverrides(ev, tv);
      el.querySelector(".create")?.addEventListener("click", () => this._createDashboard(tv));
      el.querySelector(".copy")?.addEventListener("click", () => this._copyForm(tv));
      el.querySelector(".tabs").onclick = (ev) => {
        const tab = ev.target.closest("[data-tab]")?.dataset.tab;
        if (tab) this._tab(el, tv, tab);
      };
      el.querySelectorAll("form.call").forEach((f) => {
        const i = Number(f.dataset.i);
        f.onsubmit = (ev) => this._saveCall(ev, tv, i);
        f.querySelector(".call-now").onclick = () => this._callNow(tv, tv.calls[i]);
        f.querySelector(".remove-call").onclick = () => this._removeCall(tv, i);
        f.querySelector(".create-call")?.addEventListener("click", () => this._createDashboard(tv, i, f.from?.value));
      });
      el.querySelector(".add-call").onsubmit = (ev) => this._addCall(ev, tv);
      el.querySelector(".unlink").onclick = () => this._unlink(tv);
      el.querySelector(".show-cmds").onchange = (ev) => el.querySelector(".pad").classList.toggle("cmds", ev.target.checked);
      el.onclick = (ev) => {
        const cp = ev.target.closest("[data-copy]");
        if (cp) {
          const label = cp.textContent;
          cp.textContent = copyText(cp.dataset.copy) ? t("Copied") : t("Copy failed: select the text and copy it");
          setTimeout(() => (cp.textContent = label), 2000);
        }
        const mp = ev.target.closest("[data-mp]")?.dataset.mp;
        if (mp) {
          const m = MEDIA.find((x) => x.id === mp);
          this._media(tv, m.service, m.data);
        }
        const src = ev.target.closest("[data-src]")?.dataset.src;
        if (src) {
          this._media(tv, "select_source", { source: src });
          el.querySelector(".menu").hidden = true;
        }
        if (ev.target.closest("[data-sources]")) el.querySelector(".menu").hidden = !el.querySelector(".menu").hidden;
        const id = ev.target.closest("[data-btn]")?.dataset.btn;
        if (id) this._press(tv, id);
      };
    }
    this._tvs = tvs;
    this._power();
  }

  _tab(el, tv, tab) {
    (this._tabs ||= {})[tv.id] = tab;
    el.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === tab));
    el.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== tab));
  }

  // Power button (header) and remote (tab) of each TV block: yellow when the TV is on, blue when off; the remote stays dimmed and disabled while off.
  // The state is Zen Board's own power switch of the TV (`tv.power`).
  _power() {
    for (const tv of this._tvs || []) {
      const box = this.querySelector(`[data-tv="${tv.id}"]`);
      if (!box) continue;
      const pwr = box.querySelector(".pwr"), pad = box.querySelector(".pad"), hint = box.querySelector(".remote-hint");
      const on = this._hass?.states[tv.power]?.state === "on";
      pwr.hidden = !tv.power;
      hint.textContent = on ? "" : t("Turn the TV on to use the remote.");
      this._mediaPlayer(box, tv, on);
      pad.classList.toggle("off", !on);
      pad.querySelectorAll("button").forEach((b) => (b.disabled = !on));
      pwr.classList.toggle("on", on);
      const label = on ? t("Turn the TV off") : t("Turn the TV on");
      pwr.title = label;
      pwr.setAttribute("aria-label", label);
    }
  }

  // The Media Control tab: the entity's state and its source list (the TV's current app is not readable).
  _mediaPlayer(box, tv, on) {
    const st = this._hass?.states[tv.media_player];
    box.querySelector(".mp-state").textContent = st ? t(st.state === "off" ? "off" : "playing") : "";
    box.querySelector(".media").toggleAttribute("data-off", !on);
    const menu = box.querySelector(".menu"), list = st?.attributes.source_list || [];
    if (menu.children.length !== list.length) menu.innerHTML = list.map((s) => `<button type="button" class="ghost" data-src="${esc(s)}">${esc(s)}</button>`).join("");
  }

  async _media(tv, service, data = {}) {
    try {
      await this._hass.callService("media_player", service, { entity_id: tv.media_player, ...data });
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
    }
  }

  async _press(tv, id) {
    const key = BUTTONS.find((b) => b.id === id)?.key;
    try {
      if (id.startsWith("app_")) {
        const entity = tv.apps?.[id.slice(4)];
        if (!entity) throw new Error(t("The app buttons appear after Home Assistant restarts."));
        await this._hass.callService("button", "press", { entity_id: entity });
      } else if (id === "power") {
        const on = this._hass.states[tv.power]?.state === "on";
        await this._hass.callService("switch", on ? "turn_off" : "turn_on", { entity_id: tv.power });
      } else if (key) await this._hass.callService("remote", "send_command", { entity_id: tv.remote, command: key });
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
    }
  }

  _tvCard(tv) {
    const tab = this._tabs?.[tv.id] || "settings";
    const p = tv.profile, e = tv.effective, o = tv.overrides;
    const facts = [p.model, p.tizen && `Tizen ${p.tizen}`, p.chromium && `Chromium ${p.chromium}`,
      p.resolution && `${p.resolution[0]}×${p.resolution[1]}`, p.memory_mb && `${p.memory_mb} MB`]
      .filter(Boolean).join(" · ") || t("the TV gave no details");
    return `
      <div data-tv="${esc(tv.id)}"><div class="card">
        <div class="head"><h2>${esc(tv.name)} <span class="muted">(${esc(tv.id)})</span>
          <span class="status ${tv.connected ? "on" : ""}">${tv.connected ? t("connected") : t("not connected")}</span>
          <ha-svg-icon class="link" path="${LINK[tv.profile.link]?.path || LINK.unknown.path}" title="${esc(t(LINK[tv.profile.link]?.text || LINK.unknown.text))}"></ha-svg-icon></h2>
          <button type="button" class="pwr" data-btn="power" hidden><svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M16.56,5.44L15.11,6.89C16.84,7.94 18,9.83 18,12A6,6 0 0,1 12,18A6,6 0 0,1 6,12C6,9.83 7.16,7.94 8.88,6.88L7.44,5.44C5.36,6.88 4,9.28 4,12A8,8 0 0,0 12,20A8,8 0 0,0 20,12C20,9.28 18.64,6.88 16.56,5.44M13,3H11V13H13"/></svg></button></div>
        <div class="tabs" role="tablist">${TABS.map(({ id, label }) =>
          `<button type="button" role="tab" data-tab="${id}" aria-selected="${id === tab}">${t(label)}</button>`).join("")}</div>
        <div role="tabpanel" data-panel="settings" ${tab === "settings" ? "" : "hidden"}>
        <div class="muted">${esc(facts)}. ${esc(t("Linked on {date}.", { date: new Date(tv.linked_at).toLocaleString() }))}</div>
        <div class="muted">${t("On the TV: logical screen {w}×{h}, zoom {zoom}, safe border {safe}%.", { w: e.resolution[0], h: e.resolution[1], zoom: e.zoom, safe: Math.round(e.safe_area * 100) })}</div>
        <form class="row" style="margin:12px 0">
          <label>${t("Name")}<input name="name" maxlength="40" required value="${esc(tv.name)}" style="width:10em"></label>
          <label>${t("Aspect ratio")}<select name="aspect">${ASPECTS.map((a) =>
            `<option value="${a}" ${(o.aspect || "") === a ? "selected" : ""}>${a || t("the TV's")}</option>`).join("")}
          </select></label>
          <label>Zoom<input name="zoom" type="number" step="0.05" min="0.5" max="4" value="${o.zoom ?? ""}"
            placeholder="${p.zoom ?? 1} (TV)" style="width:7em"></label>
          <label>${t("Safe border (%)")}<input name="safe" type="number" step="0.5" min="0" max="20"
            value="${o.safe_area != null ? o.safe_area * 100 : ""}"
            placeholder="${Math.round((p.safe_area ?? 0.05) * 100)} (TV)" style="width:7em"></label>
          <label class="check" title="${t("Off: sections stop at Home Assistant's maximum column width, leaving empty sides.")}">
            <input type="checkbox" name="fill" ${e.fill_width !== false ? "checked" : ""}>${t("Fill the TV width")}</label>
          <button class="ghost">${t("Save profile")}</button>
        </form>
        <div class="row">
          ${tv.dashboard
            ? `<a href="/${esc(tv.dashboard)}/tv?edit=1"><button type="button">${t("Design dashboard")}</button></a>
               <a href="/${esc(tv.dashboard)}/tv"><button type="button" class="ghost">${t("Open dashboard")}</button></a>
               <button type="button" class="ghost copy">${t("Copy from a dashboard…")}</button>
               <span class="muted">/${esc(tv.dashboard)}</span>`
            : `<button type="button" class="create">${t("Create dashboard {path}", { path: esc(dashPath(tv)) })}</button>`}
          <span style="flex:1"></span>
          <button type="button" class="danger unlink">${t("Unlink")}</button>
        </div>
        <form class="row copyform" style="margin-top:12px" hidden></form>
        <div class="warn"></div>
        </div>
        <div role="tabpanel" data-panel="remote" ${tab === "remote" ? "" : "hidden"}>
          <div class="pad off">
            <div class="side">${rocker("vol_up", "vol_down", "VOL")}${btn("mute")}</div>
            <div class="mid">
              ${grid(["", "up", "", "left", "ok", "right", "", "down", "", "back", "home", "play_pause"])}
              ${grid(["num_1", "num_2", "num_3", "num_4", "num_5", "num_6", "num_7", "num_8", "num_9", "", "num_0"], "keys")}
              <div class="dpad apps">${APPS.map((a) => appBtn(tv, a)).join("")}</div>
            </div>
            <div class="side">${rocker("ch_up", "ch_down", "CH")}${btn("guide")}</div>
          </div>
          <p class="muted remote-hint"></p>
          <details class="auto">
            <summary>${t("Use in automations")}</summary>
            <p class="muted">${t("Any automation or script can press these keys with remote.send_command.")}</p>
            <p>${t("Remote entity")}: <code>${esc(tv.remote)}</code> <button type="button" class="ghost" data-copy="${esc(tv.remote)}">${t("Copy")}</button></p>
            <pre>${esc(sendCommandYaml(tv.remote))}</pre>
            <p><button type="button" class="ghost" data-copy="${esc(sendCommandYaml(tv.remote))}">${t("Copy")}</button>
              <a href="https://github.com/maprolim/zen-board/blob/main/docs/remote.md" target="_blank" rel="noopener">${t("All keys and options")}</a></p>
            <p class="muted">${t("Each key and app is also a button entity (button.press), and the TV has a media player entity.")}
              <a href="https://github.com/maprolim/zen-board/blob/main/docs/remote.md#buttons" target="_blank" rel="noopener">${t("Buttons and media player")}</a></p>
            <label class="check"><input type="checkbox" class="show-cmds"> ${t("Show commands")}</label>
          </details>
        </div>
        <div role="tabpanel" data-panel="media" ${tab === "media" ? "" : "hidden"}>${this._mediaTab(tv)}</div>
        <div role="tabpanel" data-panel="calls" ${tab === "calls" ? "" : "hidden"}>${this._callsTab(tv)}</div>
      </div></div>`;
  }

  _mediaTab(tv) {
    if (!tv.media_player) return `<p class="muted">${t("The media player appears after Home Assistant restarts.")}</p>`;
    const b = (m, cls = "") => `<button type="button" class="ghost ${cls}" data-mp="${m.id}" title="${t(m.label)}" aria-label="${t(m.label)}"><ha-icon icon="mdi:${m.icon}"></ha-icon></button>`;
    const [prev, play, next, mute, down, up, stop] = MEDIA;
    return `<div class="media">
      <div class="art"><ha-icon icon="mdi:music-note"></ha-icon></div>
      <div class="muted mp-state"></div>
      <div class="mrow">${b(prev)}${b(play, "big")}${b(next)}</div>
      <div class="mrow">${b(mute)}${b(down)}${b(up)}</div>
      <div class="mrow">${b(stop)}
        <button type="button" class="ghost" data-sources title="${t("Source")}" aria-label="${t("Source")}"><ha-icon icon="mdi:import"></ha-icon></button>
        <button type="button" class="ghost" data-btn="power" title="${t("Turn the TV on")} / ${t("Turn the TV off")}"><ha-icon icon="mdi:power"></ha-icon></button></div>
      <div class="menu" hidden></div>
    </div>`;
  }

  _callsTab(tv) {
    const ids = Object.keys(this._hass.states).filter((id) => CALL_DOMAINS.includes(id.split(".")[0])).sort();
    return `
        <p class="muted">${t("A Dashboard Call shows a dashboard on this TV when something happens: the doorbell rings, the mailbox opens, the alarm goes off, or an automation or a voice command calls it.")}</p>
        <p><b>${t("If another one is called while one is on screen, the newest one takes over: its dashboard and its countdown.")}</b></p>
        <datalist id="call-entities-${esc(tv.id)}">${ids.map((i) => `<option value="${esc(i)}">`).join("")}</datalist>
        ${tv.calls.map((c, i) => this._callForm(tv, c, i)).join("")}
        <form class="row add-call" style="margin-top:12px">
          <label>${t("Name")}<input name="name" required maxlength="40" placeholder="${t("e.g. Mailbox")}" style="width:12em"></label>
          <button class="ghost">${t("Add dashboard call")}</button>
        </form>`;
  }

  _callForm(tv, c, i) {
    const mine = this._dashes.some((x) => x.url_path === c.dashboard);
    // Other calls whose dashboard exists: a new one can start as a copy of it.
    const from = tv.calls.filter((x, j) => j !== i && x.dashboard && this._dashes.some((d) => d.url_path === x.dashboard));
    return `
        <form class="call step" data-i="${i}">
          <h3>${esc(c.name)}${tv.showing === c.name ? ` <span class="status on">${t("on screen now")}</span>` : ""}</h3>
          <div class="row">
            <label title="${t("Change it and press Save to rename")}">${t("Name")}<input name="name" required maxlength="40" value="${esc(c.name)}" style="width:10em"></label>
            <label>${t("Entity (optional)")}<input name="entity" list="call-entities-${esc(tv.id)}" value="${esc(c.entity)}"
              placeholder="binary_sensor.mailbox" style="width:16em"></label>
            <label>${t("Dashboard")}<select name="dashboard"><option value="">—</option>${
              mine || !c.dashboard ? "" : `<option value="${esc(c.dashboard)}" selected>${esc(c.dashboard)}</option>`}${
              this._dashes.map((x) => `<option value="${esc(x.url_path)}" ${x.url_path === c.dashboard ? "selected" : ""}>${esc(x.title || x.url_path)}</option>`).join("")}
            </select></label>
            ${c.dashboard && mine ? `<a href="/${esc(c.dashboard)}/tv?edit=1"><button type="button" class="ghost">${t("Design this dashboard")}</button></a>`
              : `${from.length ? `<label>${t("Start from")}<select name="from"><option value="">${t("An empty dashboard")}</option>${
                from.map((x) => `<option value="${esc(x.dashboard)}">${t("A copy of {name}", { name: esc(x.name) })}</option>`).join("")}</select></label>` : ""}
              <button type="button" class="ghost create-call">${t("Create dashboard {path}", { path: esc(dashPath(tv, c)) })}</button>`}
          </div>
          ${c.dashboard && !mine ? `<p class="warn">${t("The dashboard /{path} does not exist: the TV would show an empty page. Create it, or pick another one.", { path: esc(c.dashboard) })}</p>` : ""}
          <p class="muted">${t("Called when the entity turns on (an alarm: triggered; an event or button: on every press), or by the action {action}.", { action: `<code>zenboard.call_dashboard</code> name: "${esc(c.name)}"` })}</p>
          <label class="check"><input type="checkbox" name="when_off" ${c.when_off ? "checked" : ""}>${t("If the TV is off: turn it on and show the dashboard")}</label>
          <div class="row">
            <label>${t("Turn it off again after (minutes)")}<input name="minutes" type="number" min="1" max="120" value="${c.minutes}" style="width:6em"></label>
          </div>
          <p class="muted">${t("Pressing any key on the remote keeps the TV on. On Wi-Fi the TV only wakes up with \"Power On with Mobile\" on in its network settings.")}</p>
          <label class="check"><input type="checkbox" name="when_on" ${c.when_on ? "checked" : ""}>${t("If the TV is on: switch to the dashboard, over whatever is playing")}</label>
          <p class="muted">${t("The Back key returns to the app that was open.")}</p>
          <div class="row" style="margin-top:12px">
            <button>${t("Save")}</button>
            <button type="button" class="ghost call-now">${t("Call now")}</button>
            <span class="muted">${t("\"Call now\" uses the saved settings.")}</span>
            <span style="flex:1"></span>
            <button type="button" class="danger remove-call">${t("Remove")}</button>
          </div>
        </form>`;
  }

  async _saveCalls(tv, calls, note) {
    try {
      await this._ws({ type: "zenboard/update", tv: tv.id, calls });
      this._load(note);
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
    }
  }

  _saveCall(ev, tv, i) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const c = { name: f.get("name").trim(), entity: f.get("entity").trim(), dashboard: f.get("dashboard"),
      minutes: Number(f.get("minutes")), when_off: !!f.get("when_off"), when_on: !!f.get("when_on") };
    const old = tv.calls[i].name;
    this._saveCalls(tv, tv.calls.map((x, j) => (j === i ? c : x)), old === c.name ? t('"{name}" saved.', { name: c.name })
      : t('"{old}" renamed to "{name}". Automations and voice commands that call it by name need the new name.', { old, name: c.name }));
  }

  _addCall(ev, tv) {
    ev.preventDefault();
    const name = new FormData(ev.target).get("name").trim();
    this._saveCalls(tv, [...tv.calls, { name, entity: "", dashboard: "", minutes: 5, when_off: true, when_on: true }],
      t('"{name}" added. Choose what calls it and its dashboard.', { name }));
  }

  // Dashboards Zen Board created (`tv.created`) that nothing else uses once `gone` (paths) stop using them.
  _deletable(tv, gone) {
    const left = [];
    for (const o of this._tvs) {
      const calls = o.id === tv.id ? tv.calls.filter((c) => !gone.calls.includes(c)) : o.calls;
      left.push(...calls.map((c) => c.dashboard), ...(o.id === tv.id && gone.own ? [] : [o.dashboard]));
    }
    return [...new Set(gone.paths)].filter((p) => p && tv.created.includes(p) && !left.includes(p) && this._dashes.some((d) => d.url_path === p));
  }

  // Confirm with a "keep the dashboard" box (unchecked) when `canKeep`. Resolves { ok, keep }.
  _confirmRemove(message, note, canKeep) {
    return new Promise((resolve) => {
      const d = document.createElement("dialog");
      d.innerHTML = `<form method="dialog"><p>${esc(message)}</p>${note ? `<p class="muted">${esc(note)}</p>` : ""}
        ${canKeep ? `<label class="check"><input type="checkbox" name="keep"> ${t("Keep the dashboard")}</label>` : ""}
        <p class="row"><button value="ok" class="danger">${t("Remove")}</button> <button value="" class="ghost">${t("Cancel")}</button></p></form>`;
      d.onclose = () => { resolve({ ok: d.returnValue === "ok", keep: !!d.querySelector("[name=keep]")?.checked }); d.remove(); };
      this.appendChild(d);
      d.showModal();
    });
  }

  async _dropDashboards(paths) {
    const list = await this._ws({ type: "lovelace/dashboards/list" });
    for (const p of paths) {
      const d = list.find((x) => x.url_path === p);
      if (d) await this._ws({ type: "lovelace/dashboards/delete", dashboard_id: d.id });
    }
  }

  async _removeCall(tv, i) {
    const call = tv.calls[i];
    const del = this._deletable(tv, { calls: [call], paths: [call.dashboard] });
    const shared = call.dashboard && tv.created.includes(call.dashboard) && !del.length && this._dashes.some((d) => d.url_path === call.dashboard);
    const { ok, keep } = await this._confirmRemove(
      del.length ? t('Remove "{name}" and its dashboard?', { name: call.name }) : t('Remove "{name}"? Its dashboard stays.', { name: call.name }),
      shared ? t("Another call or TV uses the dashboard /{path}, so it stays.", { path: call.dashboard })
        : call.dashboard && !del.length ? t("The dashboard /{path} was not created by Zen Board, so it stays.", { path: call.dashboard }) : "", del.length > 0);
    if (!ok) return;
    const drop = keep ? [] : del;
    try {
      await this._ws({ type: "zenboard/update", tv: tv.id, calls: tv.calls.filter((_, j) => j !== i),
        created: tv.created.filter((p) => !drop.includes(p)) });
      await this._dropDashboards(drop);
      this._load(t('"{name}" removed.', { name: call.name }));
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
    }
  }

  async _callNow(tv, c) {
    try {
      await this._ws({ type: "zenboard/call/test", tv: tv.id, name: c.name });
      this.querySelector("#note").textContent = t('"{call}" called on "{name}" (with the saved settings).', { call: c.name, name: tv.name });
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
    }
  }

  async _link(ev) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const msg = { type: "zenboard/link", code: f.get("code") };
    if (f.get("name").trim()) msg.name = f.get("name").trim();
    try {
      const tv = await this._ws(msg);
      this._load(tv.dashboard
        ? t('TV "{name}" linked again. It keeps its dashboard /{path}.', { name: tv.name, path: tv.dashboard })
        : t('TV "{name}" linked. Now create its dashboard.', { name: tv.name }));
    } catch (e) {
      this.querySelector("#note").textContent = ERRORS[e.code] ? t(ERRORS[e.code]) : t("Error: {error}", { error: e.message });
    }
  }

  async _saveOverrides(ev, tv) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const num = (v, k = 1) => (v === "" ? null : Number(v) / k);
    const name = f.get("name").trim();
    const renamed = name && name !== tv.name;
    // Entity IDs built from the old name can be renamed too; automations that use them would break, so ask.
    const rename_ids = renamed && confirm(t("Also rename the entity IDs that still use the old name (for example {old} to {new})?\n\nAutomations, scripts and dashboards that use the old IDs stop working.\n\nOK: rename them.\nCancel: only the device name changes.", { old: `button.${slug(tv.name).replace(/-/g, "_")}_netflix`, new: `button.${slug(name).replace(/-/g, "_")}_netflix` }));
    try {
      // fill_width is on by default: store only "off", so clearing it follows the default again.
      await this._ws({ type: "zenboard/update", tv: tv.id, ...(renamed ? { name, rename_ids } : {}), overrides: {
        aspect: f.get("aspect") || null, zoom: num(f.get("zoom")), safe_area: num(f.get("safe"), 100),
        fill_width: f.get("fill") ? null : false,
      } });
      this._load(t('Profile of "{name}" saved. The dashboard and the TV update by themselves.', { name: name || tv.name }));
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
    }
  }

  // `i`: the Dashboard Call to create a dashboard for; none for the TV's own. `from`: a dashboard to copy.
  async _createDashboard(tv, i = null, from = "") {
    const call = i == null ? null : tv.calls[i];
    const url_path = dashPath(tv, call);
    try {
      const existing = (await this._ws({ type: "lovelace/dashboards/list" })).find((d) => d.url_path === url_path);
      if (existing) {
        const mine = tv.created.includes(url_path);
        // A name Zen Board generates but nothing remembers: left over from a call or TV that was removed.
        if (!confirm(mine ? t("The dashboard /{path} already exists and Zen Board created it for this TV. Use it again, without changing anything in it?\n\nOK: use it.\nCancel: do nothing.", { path: url_path })
          : t("The dashboard /{path} already exists, probably left over from a call that was removed. Use it for this TV, without changing anything in it?\n\nOK: use it (Zen Board will own it and delete it with the call).\nCancel: do nothing; delete it in Settings, Dashboards if you want a new one.", { path: url_path }))) return;
      } else {
        // The TV's own user is not admin, so the dashboard cannot be admin-only.
        await this._ws({ type: "lovelace/dashboards/create", url_path, title: `${/^tv\b/i.test(tv.name) ? "" : "TV "}${tv.name}${call ? ` · ${call.name}` : ""}`,
          icon: "mdi:television", show_in_sidebar: false, require_admin: false, mode: "storage" });
        const config = from ? await this._ws({ type: "lovelace/config", url_path: from }) : newDashboard(tv, !!call);
        await this._ws({ type: "lovelace/config/save", url_path, config });
      }
      await this._ws({ type: "zenboard/update", tv: tv.id, created: [...new Set([...tv.created, url_path])],
        ...(call ? { calls: tv.calls.map((x, j) => (j === i ? { ...x, dashboard: url_path } : x)) } : { dashboard: url_path }) });
      this._load(call ? t('Dashboard /{path} ready. Click "Design this dashboard".', { path: url_path })
        : t('Dashboard /{path} ready. Click "Design dashboard".', { path: url_path }));
    } catch (e) {
      this.querySelector("#note").textContent = t("Could not create the dashboard: {error}", { error: e.message });
    }
  }

  async _unlink(tv) {
    const del = this._deletable(tv, { calls: tv.calls, paths: [tv.dashboard, ...tv.calls.map((c) => c.dashboard)], own: true });
    const { ok, keep } = await this._confirmRemove(t('Unlink "{name}"? The TV loses access to Home Assistant right away.', { name: tv.name }),
      del.length ? t("Its dashboards created by Zen Board are deleted too: {paths}.", { paths: del.map((p) => `/${p}`).join(", ") }) : "", del.length > 0);
    if (!ok) return;
    try {
      await this._ws({ type: "zenboard/unlink", tv: tv.id });
      if (!keep) await this._dropDashboards(del);
      this._load(del.length && !keep ? t('"{name}" unlinked and its dashboards deleted.', { name: tv.name }) : t('"{name}" unlinked.', { name: tv.name }));
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
    }
  }

  async _warnings(tv) {
    if (!tv.dashboard) return;
    const box = this.querySelector(`[data-tv="${tv.id}"] div.warn`);
    try {
      const cfg = await this._ws({ type: "lovelace/config", url_path: tv.dashboard });
      const lost = lostViews(cfg);
      const warns = cfg.views.flatMap((v, i) => (v.type === TV_VIEW || lost.includes(i) ? checkView(v, tv.effective) : []));
      box.textContent = [
        warns.length ? t("⚠ {count} item(s) do not show on the TV:", { count: warns.length }) : "",
        ...warns.map(describe),
      ].filter(Boolean).join("\n");
      if (lost.length) {
        const b = Object.assign(document.createElement("button"), { type: "button", textContent: t("Restore TV frame") });
        b.onclick = () => this._restore(tv);
        box.prepend(t("⚠ The TV view lost its Zen Board type: no TV frame or warnings in the editor.") + " ", b, "\n");
      }
    } catch {
      box.textContent = t("Dashboard has no configuration yet.");
    }
  }

  async _restore(tv) {
    try {
      const cfg = await this._ws({ type: "lovelace/config", url_path: tv.dashboard });
      await this._ws({ type: "lovelace/config/save", url_path: tv.dashboard, config: restoreViews(cfg, tv.id) });
      this._load(t("TV frame restored on /{path}.", { path: tv.dashboard }));
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
    }
  }

  // "Copy from a dashboard…": pick a dashboard and one of its sections views, then replace the TV view's content.
  async _copyForm(tv) {
    const form = this.querySelector(`[data-tv="${tv.id}"] .copyform`);
    try {
      const dashes = (await this._ws({ type: "lovelace/dashboards/list" })).filter((d) => d.url_path !== tv.dashboard);
      form.innerHTML = `
        <label>${t("Dashboard")}<select name="dash"><option value="">${t("Overview")}</option>${dashes.map((d) =>
          `<option value="${esc(d.url_path)}">${esc(d.title || d.url_path)}</option>`).join("")}</select></label>
        <label>${t("View")}<select name="view"></select></label>
        <button>${t("Copy")}</button>
        <span class="muted why"></span>`;
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
      return;
    }
    form.hidden = false;
    let cfg;
    const pick = () => {
      const v = cfg?.views?.[form.view.value];
      const why = !cfg ? "" : cfg.strategy ? t(AUTO)
        : v ? cannotCopy(v) && t("Cannot copy this view: {reason}.", { reason: cannotCopy(v) }) : "";
      form.querySelector(".why").textContent = why;
      form.querySelector("button").disabled = !v || !!why;
    };
    form.dash.onchange = async () => {
      cfg = undefined;
      form.view.innerHTML = "";
      try {
        cfg = await this._ws({ type: "lovelace/config", url_path: form.dash.value || null });
      } catch (e) {
        form.querySelector(".why").textContent = e.code === "config_not_found" ? t(AUTO)
          : t("Could not read the dashboard: {error}", { error: e.message });
        form.querySelector("button").disabled = true;
        return;
      }
      form.view.innerHTML = (cfg.views || []).map((v, i) =>
        `<option value="${i}">${esc(v.title || v.path || t("View {n}", { n: i + 1 }))}</option>`).join("");
      pick();
    };
    form.view.onchange = pick;
    form.onsubmit = (ev) => { ev.preventDefault(); this._copy(tv, cfg.views[form.view.value]); };
    form.dash.onchange();
  }

  async _copy(tv, source) {
    if (!confirm(t("Replace everything on the TV view of /{path} with this view? Its current sections, badges and header are lost.", { path: tv.dashboard }))) return;
    try {
      const cfg = await this._ws({ type: "lovelace/config", url_path: tv.dashboard });
      await this._ws({ type: "lovelace/config/save", url_path: tv.dashboard, config: copyIntoTv(cfg, source, tv.id) });
      this._load(t("View copied to /{path}. The warnings below say what the TV cannot draw.", { path: tv.dashboard }));
    } catch (e) {
      this.querySelector("#note").textContent = t("Error: {error}", { error: e.message });
    }
  }
}

customElements.define("zenboard-panel", ZenboardPanel);
