// Paints a HA `sections` view with plain DOM. Each card keeps an update() that re-reads hass.states.
import { cardSize, columnCount, rowsHeight, SECTION } from "./layout";
import { defaultIcon, isActive } from "./icons";
import { defaultAction, domainOf, entityName, Hass, runAction, stateText } from "./hass";

export const SUPPORTED = ["heading", "tile", "entities", "button", "glance", "vertical-stack", "horizontal-stack", "grid"];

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
  for (const raw of c.entities || []) {
    const r = typeof raw === "string" ? { entity: raw } : raw;
    if (!r.entity) {
      if (r.type === "section") el.appendChild(h("div", "zb-row-section", r.label || ""));
      continue; // shortcut: other special rows (buttons, dividers with attributes…) are skipped
    }
    const row = h("div", "zb-row");
    const icon = iconEl();
    const name = h("div", "zb-name");
    const value = h("div", "zb-state");
    row.appendChild(icon.el);
    row.appendChild(name);
    row.appendChild(value);
    el.appendChild(row);
    const kind = defaultAction(r.entity);
    if (r.tap_action?.action !== "none" && (kind || r.tap_action)) focusable(row, () => runAction(hass, r.entity, r.tap_action));
    rows.push(() => {
      icon.set(iconFor(hass, r.entity, r.icon));
      (icon.el as SVGElement).style.color = stateColor(hass, r.entity);
      name.textContent = entityName(hass, r.entity, r.name);
      const e = hass.states[r.entity];
      if (kind === "toggle" && e && e.state !== "unavailable") {
        value.textContent = "";
        value.className = "zb-switch" + (isActive(e) ? " zb-on" : "");
      } else {
        value.className = "zb-state";
        value.textContent = kind === "turn_on" ? "Executar" : kind === "press" ? "Apertar" : stateText(hass, r.entity);
      }
    });
  }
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

function unsupported(c: any): Painted {
  return { el: h("div", "zb-card zb-unsupported", "Card não suportado: " + (c.type || "?")), update() {} };
}

function card(c: any, hass: Hass): Painted {
  if (c.type === "tile" && c.entity) return tile(c, hass);
  if (c.type === "button") return button(c, hass);
  if (c.type === "heading") return heading(c);
  if (c.type === "entities") return entities(c, hass);
  if (c.type === "glance") return glance(c, hass);
  if (c.type === "vertical-stack" || c.type === "horizontal-stack" || c.type === "grid") return stack(c, hass);
  return unsupported(c);
}

/** Every entity the view shows, to subscribe only to those. */
export function viewEntities(view: any): string[] {
  const out: string[] = [];
  const add = (id: any) => typeof id === "string" && id.indexOf(".") > 0 && out.indexOf(id) < 0 && out.push(id);
  const walk = (c: any) => {
    add(c.entity);
    for (const r of c.entities || []) add(typeof r === "string" ? r : r.entity);
    for (const k of c.cards || []) walk(k); // stacks and grids
  };
  for (const s of view.sections || []) for (const c of s.cards || []) walk(c);
  return out;
}

/** Paints the view into a box `width` px wide (the TV screen inside the safe area, in CSS px). */
export function renderView(view: any, hass: Hass, width: number): Painted {
  const cols = columnCount(width, view.max_columns || 4);
  const root = h("div", "zb-sections");
  root.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  root.style.maxWidth = cols * SECTION.maxWidth + (cols - 1) * SECTION.columnGap + "px";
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
  const all = { el: root, update: () => painted.forEach((p) => p.update()) };
  all.update();
  return all;
}

export const CSS = `
.zb-sections { display: grid; grid-auto-flow: row dense; margin: 0 auto; padding: 8px 16px 16px; box-sizing: border-box; }
.zb-section { display: grid; grid-auto-flow: row dense; align-content: start; }
.zb-card { background: #1c1c1c; border-radius: 12px; box-sizing: border-box; color: #e1e1e1; overflow: hidden; }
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
.zb-unsupported { display: flex; align-items: center; justify-content: center; padding: 12px; color: #9b9b9b; border: 1px dashed #555; min-height: 56px; text-align: center; }
`;
