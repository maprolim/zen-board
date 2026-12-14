// Paints a HA `sections` view with plain DOM. Each card keeps an update() that re-reads hass.states.
import { cardSize, columnCount, gridMaxWidth, rowsHeight, SECTION } from "./layout";
import { defaultIcon, isActive } from "./icons";
import { canAct, defaultAction, domainOf, Entity, entityName, Hass, opensCamera, runAction, stateLabel, stateText } from "./hass";
import { ChipRow, climateRows } from "./climate.ts";
import { t } from "./i18n.ts";
import { buckets, Point, segments } from "./chart";
import { badgeAction, badgeText, normalizeBadge, SUPPORTED_BADGES, SUPPORTED_HEADER, visible } from "./badges.ts";
import { Block, Inline, parseMarkdown } from "./markdown.ts";

export { SUPPORTED_BADGES, SUPPORTED_HEADER };

export const SUPPORTED = [
  "heading", "tile", "entities", "button", "glance", "vertical-stack", "horizontal-stack", "grid",
  "thermostat", "history-graph", "picture-elements",
  // custom: cards do not run on the TV (they need HA's frontend): these are drawn by our own equivalents.
  "custom:advanced-camera-card", "custom:frigate-card", "custom:mini-graph-card",
];

interface Painted {
  el: HTMLElement;
  update(): void;
}

function h(tag: string, cls: string, text?: string): HTMLElement {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

const SVG = "http://www.w3.org/2000/svg";
function iconEl(): { el: Element; set(path: string): void } {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "zb-icon");
  const p = document.createElementNS(SVG, "path");
  svg.appendChild(p);
  return { el: svg, set: (d) => p.getAttribute("d") !== d && p.setAttribute("d", d) };
}

function iconFor(hass: Hass, entityId: string, icon?: string): string {
  const name = icon || hass.states[entityId]?.attributes.icon;
  return (name && hass.icon(name)) || defaultIcon(hass.states[entityId], entityId);
}

const NAMED: Record<string, string> = {
  primary: "#03a9f4", accent: "#ff9800", red: "#f44336", pink: "#e91e63", purple: "#926bc7", "deep-purple": "#6e41ab",
  indigo: "#3f51b5", blue: "#2196f3", "light-blue": "#03a9f4", cyan: "#00bcd4", teal: "#009688", green: "#4caf50",
  "light-green": "#8bc34a", lime: "#cddc39", yellow: "#ffeb3b", amber: "#ffc107", orange: "#ff9800",
  "deep-orange": "#ff6f22", brown: "#795548", grey: "#9e9e9e", "blue-grey": "#607d8b", white: "#ffffff",
};
const ACTIVE: Record<string, string> = { fan: "#00bcd4", cover: "#926bc7", media_player: "#03a9f4", lock: "#4caf50", person: "#4caf50", climate: "#ff9800" };
const NEUTRAL = "#44739e"; // --state-icon-color

/** Icon color for the entity's state, as the tile card picks it. */
function stateColor(hass: Hass, entityId: string, color?: string): string {
  const e = hass.states[entityId];
  const d = domainOf(entityId);
  const stateful = defaultAction(entityId) !== "" || ["binary_sensor", "person", "lock", "cover", "valve", "siren"].indexOf(d) >= 0;
  if (!e || !stateful || !isActive(e)) return stateful ? "#9e9e9e" : NAMED[color || ""] || color || NEUTRAL;
  if (color && color !== "state") return NAMED[color] || color;
  return ACTIVE[d] || "#ffc107";
}

function focusable(el: HTMLElement, onOk: () => void) {
  el.tabIndex = 0;
  el.setAttribute("data-focus", "");
  el.addEventListener("click", onOk);
}

function tile(c: any, hass: Hass): Painted {
  const el = h("div", "zb-card zb-tile" + (c.vertical ? " zb-vertical" : ""));
  const icon = iconEl();
  const badge = h("div", "zb-tile-icon");
  badge.appendChild(icon.el);
  const info = h("div", "zb-tile-info");
  const name = h("div", "zb-name");
  const state = h("div", "zb-state");
  info.appendChild(name);
  if (!c.hide_state) info.appendChild(state);
  el.appendChild(badge);
  el.appendChild(info);
  if (c.tap_action?.action !== "none" && (defaultAction(c.entity) || c.tap_action)) focusable(el, () => runAction(hass, c.entity, c.tap_action));
  return {
    el,
    update() {
      const col = stateColor(hass, c.entity, c.color);
      icon.set(iconFor(hass, c.entity, c.icon));
      badge.style.color = col;
      badge.style.backgroundColor = col + "33";
      name.textContent = entityName(hass, c.entity, c.name);
      state.textContent = stateText(hass, c.entity);
      el.classList.toggle("zb-off", hass.states[c.entity]?.state === "unavailable");
    },
  };
}

function button(c: any, hass: Hass): Painted {
  const el = h("div", "zb-card zb-button");
  const icon = iconEl();
  const name = h("div", "zb-name");
  const state = h("div", "zb-state");
  if (c.show_icon !== false) el.appendChild(icon.el);
  if (c.show_name !== false) el.appendChild(name);
  if (c.show_state) el.appendChild(state);
  if (c.tap_action?.action !== "none" && (c.entity || c.tap_action)) focusable(el, () => runAction(hass, c.entity, c.tap_action));
  return {
    el,
    update() {
      if (c.entity) {
        icon.set(iconFor(hass, c.entity, c.icon));
        (icon.el as SVGElement).style.color = stateColor(hass, c.entity, c.color);
        name.textContent = entityName(hass, c.entity, c.name);
        state.textContent = stateText(hass, c.entity);
      } else {
        icon.set((c.icon && hass.icon(c.icon)) || defaultIcon(undefined, ""));
        name.textContent = c.name || "";
      }
    },
  };
}

function heading(c: any): Painted {
  const el = h("div", "zb-heading" + (c.heading_style === "subtitle" ? " zb-subtitle" : ""), c.heading || "");
  return { el, update() {} };
}

function entities(c: any, hass: Hass): Painted {
  const el = h("div", "zb-card zb-entities");
  if (c.title) el.appendChild(h("div", "zb-card-title", c.title));
  const rows: Array<() => void> = [];
  /** Draws one row into `parent`; returns the row's element. Special rows: section, divider, button, conditional. */
  function addRow(raw: any, parent: HTMLElement): HTMLElement | undefined {
    const r = typeof raw === "string" ? { entity: raw } : raw;
    if (r.type === "section") return parent.appendChild(h("div", "zb-row-section", r.label || ""));
    if (r.type === "divider") return parent.appendChild(h("div", "zb-row-divider"));
    if (r.type === "conditional") {
      // The inner row hides with its conditions; a hidden row has no box, so the focus skips it.
      const box = h("div", "zb-row-cond");
      const inner = r.row && addRow(r.row, box);
      if (inner) {
        parent.appendChild(box);
        rows.push(() => (box.style.display = visible(r.conditions, hass) ? "" : "none"));
      }
      return box;
    }
    const row = h("div", "zb-row");
    const icon = iconEl();
    const name = h("div", "zb-name");
    const value = h("div", "zb-state");
    row.appendChild(icon.el);
    row.appendChild(name);
    row.appendChild(value);
    parent.appendChild(row);
    if (r.type === "button") {
      // HA's button row: its own name, icon and action label; OK runs the tap_action as written (`action: toggle` needs an entity).
      if (canAct(r.entity, r.tap_action)) focusable(row, () => runAction(hass, r.entity, r.tap_action));
      rows.push(() => {
        icon.set((r.icon && hass.icon(r.icon)) || defaultIcon(undefined, ""));
        name.textContent = r.name || "";
        value.textContent = r.action_name || t("Run");
      });
      return row;
    }
    if (!r.entity) return parent.removeChild(row), undefined; // shortcut: other special rows (weblink, attribute, call-service…) are skipped
    const kind = defaultAction(r.entity);
    if (r.tap_action?.action !== "none" && (kind || r.tap_action)) focusable(row, () => runAction(hass, r.entity, r.tap_action));
    rows.push(() => {
      icon.set(iconFor(hass, r.entity, r.icon));
      (icon.el as SVGElement).style.color = stateColor(hass, r.entity, r.color);
      name.textContent = entityName(hass, r.entity, r.name);
      const e = hass.states[r.entity];
      if (kind === "toggle" && e && e.state !== "unavailable") {
        value.textContent = "";
        value.className = "zb-switch" + (isActive(e) ? " zb-on" : "");
      } else {
        value.className = "zb-state";
        value.textContent = kind === "turn_on" ? t("Run") : kind === "press" ? t("Press") : stateText(hass, r.entity);
      }
    });
    return row;
  }
  for (const raw of c.entities || []) addRow(raw, el);
  return { el, update: () => rows.forEach((f) => f()) };
}

function glance(c: any, hass: Hass): Painted {
  const el = h("div", "zb-card zb-glance");
  if (c.title) el.appendChild(h("div", "zb-card-title", c.title));
  const grid = h("div", "zb-glance-grid");
  const list = (c.entities || []).map((r: any) => (typeof r === "string" ? { entity: r } : r)).filter((r: any) => r.entity);
  grid.style.gridTemplateColumns = `repeat(${c.columns || Math.min(list.length, 5) || 1}, minmax(0, 1fr))`;
  el.appendChild(grid);
  const items: Array<() => void> = [];
  for (const r of list) {
    const item = h("div", "zb-glance-item");
    const name = h("div", "zb-state");
    const icon = iconEl();
    const state = h("div", "zb-name");
    if (c.show_name !== false && r.show_name !== false) item.appendChild(name);
    if (c.show_icon !== false && r.show_icon !== false) item.appendChild(icon.el);
    if (c.show_state !== false && r.show_state !== false) item.appendChild(state);
    grid.appendChild(item);
    const action = r.tap_action || c.tap_action;
    if (action?.action !== "none" && (defaultAction(r.entity) || action)) focusable(item, () => runAction(hass, r.entity, action));
    items.push(() => {
      name.textContent = entityName(hass, r.entity, r.name);
      icon.set(iconFor(hass, r.entity, r.icon));
      (icon.el as SVGElement).style.color = c.state_color === false ? NEUTRAL : stateColor(hass, r.entity);
      state.textContent = stateText(hass, r.entity);
    });
  }
  return { el, update: () => items.forEach((f) => f()) };
}

/** vertical-stack, horizontal-stack and the grid card: boxes around other cards (title outside the box). */
function stack(c: any, hass: Hass): Painted {
  const el = h("div", "zb-stack");
  if (c.title) el.appendChild(h("div", "zb-card-title", c.title));
  const box = h("div", "zb-box zb-box-" + c.type);
  el.appendChild(box);
  if (c.type === "grid") box.style.gridTemplateColumns = `repeat(${c.columns || 3}, minmax(0, 1fr))`; // shortcut: `square` is ignored (no aspect-ratio in Chromium 63)
  const kids = (c.cards || []).map((k: any) => card(k, hass));
  for (const k of kids) box.appendChild(k.el);
  return { el, update: () => kids.forEach((k: Painted) => k.update()) };
}

function thermostat(c: any, hass: Hass): Painted {
  const id: string = c.entity;
  const el = h("div", "zb-card zb-thermo");
  const top = h("div", "zb-thermo-top");
  const name = h("div", "zb-name");
  const mode = h("div", "zb-state");
  top.appendChild(name);
  top.appendChild(mode);
  const big = h("div", "zb-thermo-big");
  const small = h("div", "zb-state");
  const buttons = h("div", "zb-thermo-buttons");
  let want: number | undefined; // target sent but not confirmed yet: quick presses add up
  const step = (d: number) => () => {
    const a = hass.states[id]?.attributes || {};
    const t = Math.min(a.max_temp ?? 35, Math.max(a.min_temp ?? 7, (want ?? a.temperature) + d * (a.target_temp_step || 0.5)));
    want = t;
    hass.callService("climate", "set_temperature", { temperature: t }, { entity_id: id });
    paint();
  };
  const minus = h("div", "zb-chip", "−");
  const plus = h("div", "zb-chip", "+");
  focusable(minus, step(-1));
  focusable(plus, step(1));
  buttons.appendChild(minus);
  buttons.appendChild(plus);
  el.appendChild(top);
  el.appendChild(big);
  el.appendChild(small);
  el.appendChild(buttons);
  // hvac, fan and swing mode features, one row of chips each; custom features are not drawn.
  const modeBox = h("div", "zb-thermo-modes");
  el.appendChild(modeBox);
  let shownModes = "";
  let chipRows: Array<{ row: ChipRow; chips: Record<string, HTMLElement> }> = [];
  const temp = (v: any) => (v == null ? "—" : String(v).replace(".", ",") + " °C");
  function paint() {
    const e = hass.states[id];
    const a = e?.attributes || {};
    name.textContent = entityName(hass, id, c.name);
    mode.textContent = e ? stateLabel(e.state) : "";
    const target = want ?? a.temperature;
    if (c.show_current_as_primary) {
      big.textContent = temp(a.current_temperature);
      small.textContent = target != null ? t("Target {value}", { value: temp(target) }) : "";
    } else {
      big.textContent = target != null ? temp(target) : temp(a.current_temperature);
      small.textContent = t("Current {value}", { value: temp(a.current_temperature) });
    }
    buttons.style.display = target == null ? "none" : ""; // off, or a low/high range: shortcut: ranges are not adjustable
    el.classList.toggle("zb-off", !e || e.state === "off" || e.state === "unavailable");
    const rows = climateRows(c.features, e);
    const sig = JSON.stringify(rows.map((r) => [r.type, r.modes]));
    if (sig !== shownModes) {
      shownModes = sig;
      modeBox.innerHTML = "";
      chipRows = rows.map((row) => {
        const line = h("div", "zb-chips");
        const chips: Record<string, HTMLElement> = {};
        for (const m of row.modes) {
          const chip = h("div", "zb-chip", m === "off" && row.field === "hvac_mode" ? t("Turn off") : stateLabel(m));
          focusable(chip, () => hass.callService("climate", row.service, { [row.field]: m }, { entity_id: id }));
          line.appendChild(chip);
          chips[m] = chip;
        }
        modeBox.appendChild(line);
        return { row, chips };
      });
    }
    rows.forEach((r, i) => {
      for (const m in chipRows[i].chips) chipRows[i].chips[m].classList.toggle("zb-chip-on", r.current === m);
    });
  }
  return {
    el,
    update() {
      if (want != null && hass.states[id]?.attributes.temperature === want) want = undefined;
      paint();
    },
  };
}

// --- graphs (history from HA, only for the entities on screen) ---

const LINES = ["#03a9f4", "#ff9800", "#4caf50", "#e91e63", "#9c27b0", "#00bcd4"];

/** Fetches the history of `ids` when first shown and again every `every` ms (driven by update(), no timers). */
function historyOf(hass: Hass, ids: string[], hours: number, every: number, done: (h: Record<string, Point[]>) => void) {
  let at = 0;
  return () => {
    if (Date.now() - at < every) return;
    at = Date.now();
    hass.history(ids, hours).then(done, (e) => console.log("history failed", JSON.stringify(e)));
  };
}

function svg(tag: string, attrs: Record<string, string>): Element {
  const e = document.createElementNS(SVG, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}

/** Lines (or bars) of evenly spaced values, scaled together. */
function chartSvg(series: number[][], colors: string[], bars: boolean): { el: Element; min: number; max: number } {
  const all = ([] as number[]).concat(...series).filter((v) => !isNaN(v));
  let min = Math.min(...all);
  let max = Math.max(...all);
  if (!all.length) (min = 0), (max = 1);
  if (bars) min = Math.min(0, min);
  if (max === min) (max += 1), (min -= bars ? 0 : 1);
  const root = svg("svg", { viewBox: "0 0 100 40", preserveAspectRatio: "none", class: "zb-chart" });
  const y = (v: number) => (40 - ((v - min) / (max - min)) * 38 - 1).toFixed(2);
  series.forEach((vals, k) => {
    const w = 100 / vals.length;
    if (bars) {
      vals.forEach((v, i) => {
        if (!isNaN(v)) root.appendChild(svg("rect", { x: (i * w + w * 0.1).toFixed(2), width: (w * 0.8).toFixed(2), y: y(v), height: (40 - Number(y(v)) - 1).toFixed(2) + "", fill: colors[k] }));
      });
      return;
    }
    let d = "";
    vals.forEach((v, i) => {
      if (isNaN(v)) return void (d += " ");
      d += (d && d[d.length - 1] !== " " ? " L" : " M") + ((i + 0.5) * w).toFixed(2) + " " + y(v);
    });
    root.appendChild(svg("path", { d, fill: "none", stroke: colors[k], "stroke-width": "2", "vector-effect": "non-scaling-stroke" }));
  });
  return { el: root, min, max };
}

const fmt = (v: number) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toString().replace(".", ",");

function entityList(c: any): any[] {
  return (c.entities || []).map((r: any) => (typeof r === "string" ? { entity: r } : r)).filter((r: any) => r.entity);
}

/** custom:mini-graph-card: name, current value and a graph of the first entity. */
function miniGraph(c: any, hass: Hass): Painted {
  const r = entityList(c)[0] || {};
  const id: string = r.entity || "";
  const show = c.show || {};
  const hours = c.hours_to_show || 24;
  const n = Math.max(2, Math.min(240, Math.round(hours * (c.points_per_hour || 0.5))));
  const el = h("div", "zb-card zb-mini");
  const head = h("div", "zb-mini-head");
  const icon = iconEl();
  const name = h("div", "zb-name");
  const value = h("div", "zb-mini-value");
  if (show.icon !== false) head.appendChild(icon.el);
  if (show.name !== false) head.appendChild(name);
  el.appendChild(head);
  if (show.state !== false) el.appendChild(value);
  const graph = h("div", "zb-graph");
  if (show.graph !== false) el.appendChild(graph);
  // shortcut: only the first entity is graphed; extra entities, colour thresholds and show.points are ignored.
  const fetch = historyOf(hass, [id], hours, Math.max(60000, (hours * 3600000) / n), (hist) => {
    const end = Date.now();
    const vals = buckets(hist[id] || [], end - hours * 3600000, end, n);
    const ch = chartSvg([vals], [c.line_color || (c.color_thresholds ? LINES[1] : LINES[0])], show.graph === "bar");
    graph.innerHTML = "";
    graph.appendChild(ch.el);
    graph.appendChild(h("div", "zb-graph-max", fmt(ch.max)));
    graph.appendChild(h("div", "zb-graph-min", fmt(ch.min)));
  });
  return {
    el,
    update() {
      icon.set(iconFor(hass, id, r.icon || c.icon));
      (icon.el as SVGElement).style.color = NEUTRAL;
      name.textContent = c.name || entityName(hass, id, r.name);
      value.textContent = stateText(hass, id);
      if (id) fetch();
    },
  };
}

const TIMELINE: Record<string, string> = { on: "#ffc107", off: "#555", home: "#4caf50", not_home: "#555", unavailable: "#333", unknown: "#333", open: "#ff9800", closed: "#555" };
function stateColorOf(s: string): string {
  if (TIMELINE[s]) return TIMELINE[s];
  let n = 0;
  for (let i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) % 997;
  return LINES[n % LINES.length];
}

/** history-graph: numeric entities as lines in one chart, the rest as timelines. */
function historyGraph(c: any, hass: Hass): Painted {
  const list = entityList(c);
  const hours = c.hours_to_show || 24;
  const el = h("div", "zb-card zb-history");
  if (c.title) el.appendChild(h("div", "zb-card-title", c.title));
  const body = h("div", "");
  el.appendChild(body);
  const ids = list.map((r) => r.entity);
  const fetch = historyOf(hass, ids, hours, Math.max(60000, (hours * 3600000) / 60), (hist) => {
    const end = Date.now();
    const start = end - hours * 3600000;
    body.innerHTML = "";
    const numeric = list.filter((r) => hass.states[r.entity]?.attributes.unit_of_measurement != null && !isNaN(Number(hass.states[r.entity].state)));
    if (numeric.length) {
      const graph = h("div", "zb-graph");
      const ch = chartSvg(numeric.map((r) => buckets(hist[r.entity] || [], start, end, 120)), LINES, false);
      graph.appendChild(ch.el);
      graph.appendChild(h("div", "zb-graph-max", fmt(ch.max)));
      graph.appendChild(h("div", "zb-graph-min", fmt(ch.min)));
      body.appendChild(graph);
      const legend = h("div", "zb-legend");
      numeric.forEach((r, k) => {
        const item = h("span", "", entityName(hass, r.entity, r.name) + " " + stateText(hass, r.entity));
        item.style.borderColor = LINES[k % LINES.length];
        legend.appendChild(item);
      });
      body.appendChild(legend);
    }
    for (const r of list) {
      if (numeric.indexOf(r) >= 0) continue;
      const row = h("div", "zb-timeline");
      row.appendChild(h("div", "zb-state", entityName(hass, r.entity, r.name)));
      const bar = h("div", "zb-timeline-bar");
      for (const g of segments(hist[r.entity] || [], start, end)) {
        const seg = h("div", "", g.to - g.from > 0.12 ? stateLabel(g.s) : "");
        seg.style.left = g.from * 100 + "%";
        seg.style.width = (g.to - g.from) * 100 + "%";
        seg.style.backgroundColor = stateColorOf(g.s);
        bar.appendChild(seg);
      }
      row.appendChild(bar);
      body.appendChild(row);
    }
  });
  return { el, update: () => ids.length && fetch() };
}

// --- picture-elements (floor plans) ---

function haImage(hass: Hass, path: string): string {
  return /^(https?:|data:)/.test(path) ? path : hass.url(path.charAt(0) === "/" ? path : "/" + path);
}

/** picture-elements: the image with state-icon, state-label and icon elements placed by style.left/top. */
function pictureElements(c: any, hass: Hass): Painted {
  const el = h("div", "zb-card zb-pe");
  const img = document.createElement("img");
  img.src = haImage(hass, c.dark_mode_image || c.image || ""); // the TV is always dark
  el.appendChild(img);
  const caption = h("div", "zb-pe-caption");
  let label: (() => string) | undefined; // of the focused element, re-read on each state change
  const parts: Array<() => void> = [() => label && (caption.textContent = label())];
  for (const e of c.elements || []) {
    const id: string | undefined = e.entity;
    let box: HTMLElement;
    let paint: () => void;
    if (e.type === "state-icon" || e.type === "icon") {
      box = h("div", "zb-pe-el zb-pe-icon");
      const icon = iconEl();
      box.appendChild(icon.el);
      paint =
        e.type === "icon"
          ? () => icon.set(hass.icon(e.icon || "") || defaultIcon(undefined, ""))
          : () => {
              icon.set(iconFor(hass, id || "", e.icon));
              if (id) box.style.color = e.style?.color || stateColor(hass, id, e.color);
            };
    } else if (e.type === "state-label" && id) {
      box = h("div", "zb-pe-el zb-pe-label");
      paint = () => {
        const st = hass.states[id];
        const v = e.attribute ? st?.attributes[e.attribute] : stateText(hass, id);
        box.textContent = (e.prefix || "") + (v == null ? "" : v) + (e.suffix || "");
      };
    } else continue; // shortcut: other element types (service-button, image, conditional, custom:…) are skipped
    for (const k in e.style || {}) box.style.setProperty(k, String(e.style[k]));
    const action = e.tap_action;
    // icon elements open "more info" in HA: on the TV they only act with a tap_action written.
    const cam = opensCamera(id, action);
    if (cam || (e.type === "icon" ? action && canAct(id, action) : canAct(id, action))) {
      focusable(box, () => (cam ? openCamera(hass, id!, e.title) : runAction(hass, id, action)));
      const text = () => (e.title || (id ? entityName(hass, id) : "")) + (id && e.type !== "icon" && !cam ? " · " + stateText(hass, id) : "");
      box.addEventListener("focus", () => ((label = text), (caption.textContent = text()), (caption.style.display = "block")));
      box.addEventListener("blur", () => ((label = undefined), (caption.style.display = "none")));
    }
    el.appendChild(box);
    parts.push(paint);
  }
  el.appendChild(caption);
  return { el, update: () => parts.forEach((f) => f()) };
}

// --- cameras: our own card for custom:advanced-camera-card (and its old name, custom:frigate-card) ---

/** A smooth live video path (the TV app gives one: go2rtc MSE through Frigate's proxy, tv/src/video.ts). */
export interface LiveVideo {
  /** Starts playing `entity` inside `box`, or returns null when this camera has no such path (the card uses MJPEG).
   * `playing` comes with the first frame; `failed` comes once if it stops by itself. Returns the stop function. */
  play(entity: Entity, stream: string | undefined, box: HTMLElement, playing: () => void, failed: (why: string) => void): (() => void) | null;
}
let smooth: LiveVideo | undefined;
export function setLiveVideo(v: LiveVideo | undefined) {
  smooth = v;
}

interface CamCard {
  el: HTMLElement;
  /** Another card took the live slot: back to snapshots. Leaves the live list. */
  evict(): void;
  /** Off screen, hidden or app in the background: stop playing, but go live again when it comes back. */
  pause(): void;
  resume(): void;
  seen(visible: boolean): void;
}
// Cards holding a live slot, oldest first: at most `max_live_video` (profile; ~200 MB free on the TV).
// A card keeps its slot while paused (off screen, app hidden) and plays again when it comes back.
const live: CamCard[] = [];
// Every camera card painted: a redraw drops the old DOM without telling anyone, so a sweep stops what left the page.
const cams: CamCard[] = [];
let sweeper = 0;
function sweep() {
  for (const c of cams.slice()) {
    if (document.body.contains(c.el)) continue;
    c.pause();
    if (live.indexOf(c) >= 0) live.splice(live.indexOf(c), 1);
    cams.splice(cams.indexOf(c), 1);
    if (observer) observer.unobserve(c.el);
  }
  if (!cams.length) sweeper = (clearInterval(sweeper), 0);
}
const observer: IntersectionObserver | undefined =
  typeof IntersectionObserver !== "undefined"
    ? new IntersectionObserver((entries) => {
        for (const e of entries) for (const c of cams) if (c.el === e.target) c.seen(e.isIntersecting);
      })
    : undefined;
if (typeof document !== "undefined")
  document.addEventListener("visibilitychange", () => {
    for (const c of cams.slice()) document.hidden ? c.pause() : c.resume();
  });

/** A camera at a time, with its name chips below; OK on a chip switches. Live within max_live_video:
 * smooth video when the TV has a path for that camera, else MJPEG; the others show a snapshot refreshed about twice a second. */
function cameraCard(c: any, hass: Hass): Painted {
  const list = (c.cameras || []).filter((k: any) => k.camera_entity);
  const el = h("div", "zb-card zb-cam");
  const view = h("div", "zb-cam-view");
  const img = document.createElement("img");
  const title = h("div", "zb-cam-title");
  view.appendChild(img);
  view.appendChild(title);
  el.appendChild(view);
  const chips = h("div", "zb-chips");
  if (list.length > 1) el.appendChild(chips);
  let cur = 0;
  let started = false;
  let snapAt = 0;
  let visible = true;
  let mjpeg = false;
  let stopVideo: (() => void) | null = null;
  let smoothFails = 0;
  const id = () => list[cur].camera_entity;
  const token = () => hass.states[id()]?.attributes.access_token;

  function halt() {
    if (stopVideo) stopVideo();
    stopVideo = null;
    if (mjpeg) img.removeAttribute("src"); // aborts the MJPEG request
    mjpeg = false;
    img.style.visibility = "";
  }
  const holds = () => live.indexOf(me) >= 0;
  function snapshot() {
    if (!token()) return;
    snapAt = Date.now();
    img.src = hass.url("/api/camera_proxy/" + id() + "?token=" + token() + "&t=" + snapAt);
  }
  function stream() {
    mjpeg = true;
    img.style.visibility = "";
    img.src = hass.url("/api/camera_proxy_stream/" + id() + "?token=" + token());
  }
  /** Takes a live slot (the oldest holder goes back to snapshots) and plays if on screen. */
  function claim() {
    if (hass.maxLive <= 0) return;
    if (!holds()) {
      while (live.length >= hass.maxLive) live[0].evict();
      live.push(me);
    }
    play();
  }
  function play() {
    halt();
    if (!visible || document.hidden || !holds() || !token()) return;
    const e = hass.states[id()];
    const failed = (why: string) => {
      console.log("camera video failed, MJPEG instead:", id(), why);
      stopVideo = null;
      smoothFails++;
      if (holds()) stream();
    };
    // The last snapshot stays under the video until its first frame.
    stopVideo = smooth && smoothFails < 3 ? smooth.play(e, list[cur].go2rtc?.stream, view, () => (smoothFails = 0, (img.style.visibility = "hidden")), failed) : null;
    if (!stopVideo) stream();
  }
  function start(take: boolean) {
    if (!token()) return; // state not here yet: update() tries again
    started = true;
    sweep(); // the cards of the previous drawing leave the live list first
    title.textContent = list[cur].title || entityName(hass, id());
    if (!take && !holds() && live.length >= hass.maxLive) {
      halt();
      return snapshot();
    }
    if (!stopVideo) snapshot(); // poster for a new camera
    claim();
  }
  const me: CamCard = {
    el,
    evict() {
      live.splice(live.indexOf(me), 1);
      halt();
      snapshot();
    },
    pause: halt,
    resume() {
      if (holds() && !stopVideo && !mjpeg) play();
    },
    seen(v) {
      if (v === visible) return;
      visible = v;
      if (!v) return halt();
      if (holds()) me.resume();
      else if (started && Date.now() - snapAt > 10000) snapshot();
    },
  };
  cams.push(me);
  // Not live: a new snapshot as soon as the last one has loaded (~2 per second), so four cameras need no four video decoders.
  const refresh = setInterval(() => {
    if (!document.body.contains(el)) return clearInterval(refresh as any);
    if (started && !holds() && visible && !document.hidden && img.complete) snapshot();
  }, 500);
  if (observer) observer.observe(el);
  if (!sweeper) sweeper = setInterval(sweep, 2000) as any;

  // The MJPEG drops (HA restart, Frigate): try again with a fresh token while this card is still live.
  img.addEventListener("error", () => mjpeg && setTimeout(() => mjpeg && holds() && document.body.contains(img) && play(), 3000));
  list.forEach((k: any, i: number) => {
    const chip = h("div", "zb-chip", k.title || entityName(hass, k.camera_entity));
    focusable(chip, () => ((cur = i), (smoothFails = 0), halt(), start(true), paintChips()));
    chips.appendChild(chip);
  });
  const paintChips = () => Array.prototype.forEach.call(chips.children, (ch: HTMLElement, i: number) => ch.classList.toggle("zb-chip-on", i === cur));
  paintChips();
  return {
    el,
    update() {
      if (!list.length) return;
      // The first start waits for the drawing to be on the page (renderView paints before it is attached).
      if (!started) setTimeout(() => started || start(!!c.take));
    },
  };
}

/** A camera full screen over the dashboard (a camera icon on a floor plan). OK or Back closes it (nav.ts sends "zb-close"),
 * which stops the video and frees its live slot. It takes a slot like any camera card: max_live_video is respected. */
function openCamera(hass: Hass, entity: string, title?: string) {
  const prev = document.activeElement as HTMLElement | null;
  const ov = h("div", "zb-overlay");
  ov.tabIndex = 0;
  ov.setAttribute("data-focus", "");
  const cam = cameraCard({ cameras: [{ camera_entity: entity, title }], take: true }, hass);
  ov.appendChild(cam.el);
  const close = () => {
    if (!ov.parentNode) return;
    document.body.removeChild(ov);
    sweep(); // the card left the page: it stops and gives its live slot back now, not at the next sweep
    if (prev) prev.focus();
  };
  ov.addEventListener("click", close);
  ov.addEventListener("zb-close", close);
  document.body.appendChild(ov);
  cam.update();
  ov.focus();
}

function unsupported(c: any): Painted {
  return { el: h("div", "zb-card zb-unsupported", t("Card not supported: {type}", { type: c.type || "?" })), update() {} };
}

function card(c: any, hass: Hass): Painted {
  if (c.type === "tile" && c.entity) return tile(c, hass);
  if (c.type === "button") return button(c, hass);
  if (c.type === "heading") return heading(c);
  if (c.type === "entities") return entities(c, hass);
  if (c.type === "glance") return glance(c, hass);
  if (c.type === "vertical-stack" || c.type === "horizontal-stack" || c.type === "grid") return stack(c, hass);
  if (c.type === "thermostat" && c.entity) return thermostat(c, hass);
  if (c.type === "history-graph") return historyGraph(c, hass);
  if (c.type === "picture-elements") return pictureElements(c, hass);
  if (c.type === "custom:mini-graph-card") return miniGraph(c, hass);
  if (c.type === "custom:advanced-camera-card" || c.type === "custom:frigate-card") return cameraCard(c, hass);
  return unsupported(c);
}

/** Every entity the view shows, to subscribe only to those. */
export function viewEntities(view: any): string[] {
  const out: string[] = [];
  const add = (id: any) => typeof id === "string" && id.indexOf(".") > 0 && out.indexOf(id) < 0 && out.push(id);
  const walk = (c: any) => {
    add(c.entity);
    for (const r of c.entities || []) add(typeof r === "string" ? r : r.entity);
    for (const e of c.elements || []) add(e.entity); // picture-elements
    for (const k of c.cameras || []) add(k.camera_entity); // camera card
    for (const k of c.cards || []) walk(k); // stacks and grids
  };
  for (const b of view.badges || []) add(typeof b === "string" ? b : b.entity); // the header's badges
  for (const s of view.sections || []) for (const c of s.cards || []) walk(c);
  return out;
}

// --- the view's top area: badges and header ---

function badge(raw: any, hass: Hass): Painted {
  const b = normalizeBadge(raw);
  const el = h("div", "zb-badge");
  const icon = iconEl();
  const pic = document.createElement("img");
  pic.className = "zb-badge-pic";
  const info = h("div", "zb-badge-info");
  const label = h("div", "zb-badge-label");
  const content = h("div", "zb-badge-content");
  info.appendChild(label);
  info.appendChild(content);
  const action = badgeAction(b);
  if (action) focusable(el, () => runAction(hass, b.entity, action));
  return {
    el,
    update() {
      const show = visible(b.visibility, hass);
      el.style.display = show ? "" : "none";
      if (el.hasAttribute("data-focus")) el.tabIndex = show ? 0 : -1;
      if (!show) return;
      const st = hass.states[b.entity];
      const text = badgeText(hass, b);
      const picture = b.show_entity_picture && st && st.attributes.entity_picture;
      el.textContent = "";
      if (picture) {
        const src = haImage(hass, picture);
        if (pic.getAttribute("src") !== src) pic.setAttribute("src", src);
        el.appendChild(pic);
      } else if (b.show_icon !== false) {
        icon.set(iconFor(hass, b.entity, b.icon));
        (icon.el as SVGElement).style.color = stateColor(hass, b.entity, b.color);
        el.appendChild(icon.el);
      }
      label.textContent = text.name;
      content.textContent = text.state;
      label.style.display = text.name ? "" : "none";
      if (text.name || text.state) el.appendChild(info);
      el.classList.toggle("zb-off", !!st && st.state === "unavailable");
    },
  };
}

const MD_TAG = { b: "strong", i: "i", code: "code" };

function mdInline(parent: HTMLElement, items: Inline[]) {
  for (const i of items) {
    if (i.t === "br") parent.appendChild(document.createElement("br"));
    else parent.appendChild(i.t === "text" ? document.createTextNode(i.s) : h(MD_TAG[i.t], "", i.s));
  }
}

function mdPaint(parent: HTMLElement, blocks: Block[]) {
  parent.textContent = "";
  for (const b of blocks) {
    if (b.t === "hr") parent.appendChild(document.createElement("hr"));
    else if ("items" in b) {
      const list = document.createElement(b.t);
      for (const it of b.items) mdInline(list.appendChild(document.createElement("li")), it);
      parent.appendChild(list);
    } else if (b.t === "h") mdInline(parent.appendChild(document.createElement("h" + b.n)), b.s);
    else mdInline(parent.appendChild(document.createElement("p")), b.s);
  }
}

/** The header card (markdown, its template rendered by HA) and the badges, above the sections. */
function viewHeader(view: any, hass: Hass): Painted | undefined {
  const hd = view.header || {};
  const c = hd.card && SUPPORTED_HEADER.indexOf(hd.card.type) >= 0 ? hd.card : undefined;
  const badges = (view.badges || []).map((b: any) => badge(b, hass));
  if (!c && !badges.length) return undefined;
  const el = h("div", "zb-head" + (hd.layout === "center" ? " zb-center" : "")); // responsive = start: the TV is wide
  const row = h("div", "zb-badges");
  for (const b of badges) row.appendChild(b.el);
  let text: HTMLElement | undefined;
  if (c) {
    text = h("div", "zb-md" + (c.text_only ? "" : " zb-card"));
    if (c.title) el.appendChild(h("div", "zb-card-title", c.title));
    const content: string = c.content || "";
    const show = (s: string) => text && mdPaint(text, parseMarkdown(s));
    if (hass.template && /\{[{%]/.test(content)) {
      show(""); // blank until HA answers
      hass.template(content, { config: c, user: hass.user || "" }, show, (m) => text && ((text.textContent = t("Template error: {error}", { error: m })), text.classList.add("zb-md-error")));
    } else show(content);
    el.appendChild(text);
  }
  if (badges.length) (hd.badges_position === "top" && text ? el.insertBefore(row, text) : el.appendChild(row));
  return { el, update: () => badges.forEach((b: Painted) => b.update()) };
}

/** Paints the view into a box `width` px wide (the TV screen inside the safe area, in CSS px). */
/** `fillWidth`: the TV profile's `fill_width` (on by default), see `gridMaxWidth`. */
export function renderView(view: any, hass: Hass, width: number, fillWidth = true): Painted {
  const cols = columnCount(width, view.max_columns || 4);
  const root = h("div", "zb-sections");
  root.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  root.style.maxWidth = gridMaxWidth(width, cols, fillWidth) + "px";
  root.style.gridGap = `${SECTION.rowGap}px ${SECTION.columnGap}px`;
  const painted: Painted[] = [];
  for (const s of view.sections || []) {
    const span = Math.min(cols, s.column_span || 1);
    const sectionCols = SECTION.cardColumns * span;
    const sec = h("div", "zb-section");
    sec.style.gridColumn = `span ${span}`;
    sec.style.gridTemplateColumns = `repeat(${sectionCols}, minmax(0, 1fr))`;
    sec.style.gridAutoRows = `minmax(${SECTION.rowHeight}px, auto)`;
    sec.style.gridGap = SECTION.gridGap + "px";
    // Old configs: a section `title` is shown as a heading card, as the HA frontend does.
    const cards = s.title ? [{ type: "heading", heading: s.title }].concat(s.cards || []) : s.cards || [];
    for (const c of cards) {
      if (c.visibility) continue; // shortcut: cards with visibility conditions are hidden instead of evaluated
      const p = card(c, hass);
      const size = cardSize(c, sectionCols);
      p.el.style.gridColumn = `span ${size.columns}`;
      if (size.rows !== "auto") {
        p.el.style.gridRow = `span ${size.rows}`;
        p.el.style.height = rowsHeight(size.rows) + "px";
      }
      sec.appendChild(p.el);
      painted.push(p);
    }
    root.appendChild(sec);
  }
  const top = viewHeader(view, hass);
  let wrap: HTMLElement = root;
  if (top) {
    top.el.style.maxWidth = root.style.maxWidth;
    wrap = h("div", "zb-view");
    wrap.appendChild(top.el);
    wrap.appendChild(root);
    painted.push(top);
  }
  const all = { el: wrap, update: () => painted.forEach((p) => p.update()) };
  all.update();
  return all;
}

export const CSS = `
.zb-sections { display: grid; grid-auto-flow: row dense; margin: 0 auto; padding: 8px 16px 16px; box-sizing: border-box; }
.zb-section { display: grid; grid-auto-flow: row dense; align-content: start; }
.zb-card { background: #1c1c1c; border-radius: 12px; box-sizing: border-box; color: #e1e1e1; overflow: hidden; }
.zb-head { margin: 0 auto; padding: 8px 16px 0; box-sizing: border-box; }
.zb-head.zb-center { text-align: center; }
.zb-head.zb-center .zb-badges { justify-content: center; }
.zb-md { color: #e1e1e1; padding: 0 4px; }
.zb-md.zb-card { padding: 8px 16px; }
.zb-md h1, .zb-md h2, .zb-md h3 { font-weight: 400; margin: 8px 0; }
.zb-md h1 { font-size: 32px; } .zb-md h2 { font-size: 24px; } .zb-md h3 { font-size: 20px; }
.zb-md p, .zb-md ul, .zb-md ol { margin: 8px 0; }
.zb-md code { background: #2a2a2a; padding: 0 4px; border-radius: 4px; }
.zb-md-error { color: #9b9b9b; font-size: 13px; }
.zb-badges { display: flex; flex-wrap: wrap; margin: 0 -4px; padding: 4px 0 8px; }
.zb-badge { display: flex; align-items: center; height: 36px; margin: 4px; padding: 0 12px 0 8px; border-radius: 18px; box-sizing: border-box; background: #1c1c1c; border: 1px solid #333; color: #e1e1e1; }
.zb-badge.zb-off { opacity: .5; }
.zb-badge .zb-icon { width: 20px; height: 20px; }
.zb-badge-pic { width: 28px; height: 28px; border-radius: 14px; object-fit: cover; margin-left: -4px; }
.zb-badge-info { margin-left: 6px; min-width: 0; line-height: 1.1; }
.zb-badge-label { font-size: 10px; color: #9b9b9b; }
.zb-badge-content { font-size: 12px; font-weight: 500; white-space: nowrap; }
.zb-badge[data-focus]:focus { outline: none; box-shadow: 0 0 0 3px #fff; }
.zb-card[data-focus]:focus, .zb-row[data-focus]:focus { outline: none; box-shadow: 0 0 0 4px #fff; }
.zb-icon { width: 24px; height: 24px; fill: currentColor; flex: none; }
.zb-name { font-weight: 500; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.zb-state { font-size: 12px; color: #9b9b9b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.zb-tile { display: flex; align-items: center; padding: 0 10px; }
.zb-tile.zb-vertical { flex-direction: column; justify-content: center; text-align: center; }
.zb-tile.zb-vertical .zb-tile-info { margin: 8px 0 0; }
.zb-tile.zb-off { opacity: .5; }
.zb-tile-icon { width: 36px; height: 36px; border-radius: 18px; display: flex; align-items: center; justify-content: center; flex: none; }
.zb-tile-info { margin-left: 10px; min-width: 0; }
.zb-button { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 4% 0; }
.zb-button .zb-icon { width: 40%; height: auto; max-height: 60%; }
.zb-button .zb-name { margin-top: 6px; }
.zb-heading { color: #e1e1e1; font-size: 16px; font-weight: 500; padding: 16px 4px 4px; grid-column: 1 / -1; }
.zb-heading.zb-subtitle { font-size: 14px; color: #9b9b9b; }
.zb-entities { padding: 8px 16px; }
.zb-card-title { font-size: 20px; padding: 8px 0 12px; }
.zb-row { display: flex; align-items: center; height: 40px; border-radius: 8px; padding: 0 4px; }
.zb-row .zb-name { flex: 1; margin-left: 16px; }
.zb-row-divider { border-top: 1px solid #3a3a3a; margin: 8px 4px; }
.zb-row-section { color: #9b9b9b; font-size: 13px; padding: 12px 4px 4px; }
.zb-switch { width: 36px; height: 14px; border-radius: 7px; background: #555; position: relative; margin-right: 6px; }
.zb-switch:after { content: ""; position: absolute; left: -2px; top: -3px; width: 20px; height: 20px; border-radius: 10px; background: #bbb; }
.zb-switch.zb-on { background: #03a9f466; }
.zb-switch.zb-on:after { left: 18px; background: #03a9f4; }
.zb-glance { padding: 8px 12px 12px; }
.zb-glance-grid { display: grid; }
.zb-glance-item { display: flex; flex-direction: column; align-items: center; padding: 8px 4px; border-radius: 8px; text-align: center; min-width: 0; }
.zb-glance-item .zb-icon { margin: 6px 0; }
.zb-glance-item > div { max-width: 100%; }
.zb-stack { display: flex; flex-direction: column; }
.zb-box { display: flex; flex-direction: column; flex: 1; }
.zb-box > * + * { margin-top: 8px; }
.zb-box-horizontal-stack { flex-direction: row; }
.zb-box-horizontal-stack > * { flex: 1 1 0; min-width: 0; }
.zb-box-horizontal-stack > * + * { margin: 0 0 0 8px; }
.zb-box-grid { display: grid; grid-gap: 8px; }
.zb-box-grid > * + * { margin: 0; }
.zb-stack .zb-tile { min-height: 56px; }
.zb-stack .zb-button { min-height: 112px; }
.zb-glance-item[data-focus]:focus { outline: none; box-shadow: 0 0 0 4px #fff; }
.zb-chips { display: flex; flex-wrap: wrap; padding: 4px 8px 8px; }
.zb-chip { font-size: 13px; padding: 6px 12px; margin: 4px; border-radius: 16px; background: #2a2a2a; color: #e1e1e1; }
.zb-chip-on { background: #03a9f4; color: #fff; }
.zb-chip[data-focus]:focus { outline: none; box-shadow: 0 0 0 3px #fff; }
.zb-thermo { padding: 12px 16px; text-align: center; }
.zb-thermo.zb-off .zb-thermo-big { color: #9b9b9b; }
.zb-thermo-top { display: flex; justify-content: space-between; align-items: baseline; text-align: left; }
.zb-thermo-big { font-size: 44px; font-weight: 300; margin: 8px 0 2px; color: #ff9800; }
.zb-thermo-buttons { display: flex; justify-content: center; margin-top: 6px; }
.zb-thermo-buttons .zb-chip { font-size: 22px; width: 36px; padding: 2px 0; }
.zb-thermo .zb-chips { justify-content: center; }
.zb-mini { padding: 12px 16px; display: flex; flex-direction: column; }
.zb-mini-head { display: flex; align-items: center; }
.zb-mini-head .zb-name { margin-left: 8px; }
.zb-mini-value { font-size: 28px; text-align: center; margin: 4px 0; }
.zb-graph { position: relative; height: 100px; margin-top: 4px; }
.zb-chart { width: 100%; height: 100%; display: block; }
.zb-graph-max, .zb-graph-min { position: absolute; left: 0; font-size: 11px; color: #9b9b9b; }
.zb-graph-max { top: 0; } .zb-graph-min { bottom: 0; }
.zb-history { padding: 8px 16px 12px; }
.zb-legend { font-size: 12px; color: #9b9b9b; margin: 4px 0 8px; }
.zb-legend span { border-left: 10px solid; padding-left: 6px; margin-right: 12px; }
.zb-timeline { margin-top: 8px; }
.zb-timeline-bar { position: relative; height: 24px; border-radius: 4px; overflow: hidden; background: #333; margin-top: 2px; }
.zb-timeline-bar > div { position: absolute; top: 0; bottom: 0; font-size: 11px; line-height: 24px; color: #111; overflow: hidden; white-space: nowrap; text-indent: 4px; }
.zb-pe { position: relative; }
.zb-pe > img { display: block; width: 100%; }
.zb-pe-el { position: absolute; transform: translate(-50%, -50%); }
.zb-pe-icon { width: 32px; height: 32px; border-radius: 16px; display: flex; align-items: center; justify-content: center; }
.zb-pe-label { font-size: 14px; white-space: nowrap; padding: 2px; }
.zb-pe-el[data-focus]:focus { outline: none; box-shadow: 0 0 0 3px #fff; background: rgba(0,0,0,.5); }
.zb-pe-caption { display: none; position: absolute; left: 8px; bottom: 8px; background: rgba(0,0,0,.8); color: #fff; font-size: 14px; padding: 4px 10px; border-radius: 8px; }
.zb-overlay { position: absolute; left: 0; top: 0; right: 0; bottom: 0; background: #000; z-index: 8; display: flex; align-items: center; justify-content: center; }
.zb-overlay:focus { outline: none; }
.zb-overlay .zb-cam { width: 100%; max-height: 100%; }
.zb-overlay .zb-cam-title { font-size: 28px; padding: 6px 16px; }
.zb-cam-view { position: relative; padding-top: 56.25%; background: #000; }
.zb-cam-view img, .zb-cam-video { position: absolute; left: 0; top: 0; width: 100%; height: 100%; object-fit: contain; }
.zb-cam-title { position: absolute; left: 8px; top: 8px; background: rgba(0,0,0,.6); color: #fff; font-size: 13px; padding: 2px 8px; border-radius: 6px; }
.zb-unsupported { display: flex; align-items: center; justify-content: center; padding: 12px; color: #9b9b9b; border: 1px dashed #555; min-height: 56px; text-align: center; }
`;
