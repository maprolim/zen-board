// What the card painter needs from Home Assistant. The TV app (or anything else) provides it.
import { t } from "./i18n.ts";

export interface Entity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
}

export interface Hass {
  states: Record<string, Entity>;
  callService(domain: string, service: string, data: Record<string, unknown>, target?: unknown): void;
  /** Icon from the config (`mdi:…`): SVG path, or "" while it loads (the app redraws when it arrives). */
  icon(name: string): string;
  /** Asks the user before an action with `confirmation` (HA's "Are you sure?"). */
  confirm(text: string): Promise<boolean>;
  /** A `navigate` tap_action. The TV has one place to go: from the doorbell dashboard back to its own. */
  navigate?(path: string): void;
  /** Absolute URL of an HA path ("/local/…", "/api/…"). */
  url(path: string): string;
  /** History of these entities over the last `hours` (`history/history_during_period`), oldest point first. */
  history(entityIds: string[], hours: number): Promise<Record<string, Array<{ s: string; lu: number }>>>;
  /** Live video players the TV can hold at once (`max_live_video` of the profile). */
  maxLive: number;
  /** Name of the TV's HA user: the `{{ user }}` of header templates. */
  user?: string;
  /** Asks HA to render a template (`render_template`) and calls `onResult` now and on each change, `onError` if
   *  it fails. Subscriptions end with the next `watch`. Absent: the template text is shown as it is. */
  template?(template: string, variables: Record<string, unknown>, onResult: (text: string) => void, onError: (message: string) => void): void;
}

export function domainOf(entityId: string): string {
  return entityId.split(".")[0];
}

export function entityName(hass: Hass, entityId: string, name?: unknown): string {
  // `name` can also be an object ({type: "entity"|"device"…}, HA 2025.10+): shortcut: those fall back to friendly_name
  return (typeof name === "string" && name) || hass.states[entityId]?.attributes.friendly_name || entityId;
}

const STATES: Record<string, string> = {
  on: "On",
  off: "Off",
  unavailable: "Unavailable",
  unknown: "Unknown",
  open: "Open",
  closed: "Closed",
  opening: "Opening",
  closing: "Closing",
  locked: "Locked",
  unlocked: "Unlocked",
  home: "Home",
  not_home: "Away",
  playing: "Playing",
  paused: "Paused",
  idle: "Idle",
  standby: "Standby",
  heat: "Heat",
  cool: "Cool",
  auto: "Auto",
  heat_cool: "Heat/Cool",
  dry: "Dry",
  fan_only: "Fan only",
  above_horizon: "Above horizon",
  below_horizon: "Below horizon",
  cleaning: "Cleaning",
  docked: "Docked",
  returning: "Returning",
};

/** A state value as HA labels it, in the UI language (raw when unknown). */
export function stateLabel(state: string): string {
  return STATES[state] ? t(STATES[state]) : state;
}

/** State text as HA shows it (common states translated to the UI language). */
export function stateText(hass: Hass, entityId: string): string {
  const e = hass.states[entityId];
  if (!e) return t("Entity not found");
  const d = domainOf(entityId);
  if (d === "light" && e.state === "on" && e.attributes.brightness != null)
    return Math.round((e.attributes.brightness / 255) * 100) + "%";
  if (d === "climate" && e.attributes.current_temperature != null)
    return stateLabel(e.state) + " · " + e.attributes.current_temperature + " °C";
  if (d === "cover" && e.state === "open" && e.attributes.current_position != null)
    return stateLabel("open") + " · " + e.attributes.current_position + "%";
  if (d === "scene" || d === "script" || d === "button" || d === "input_button") return "";
  const unit = e.attributes.unit_of_measurement;
  if (unit && !isNaN(Number(e.state))) return e.state + " " + unit;
  return stateLabel(e.state);
}

// OK with no tap_action toggles these. Locks, covers (garage gates), valves, sirens and alarms never act by
// default: in HA a tap on them only opens "more info", so they need an explicit tap_action on the TV.
const TOGGLE = ["light", "switch", "fan", "input_boolean", "automation", "media_player", "humidifier", "group", "remote"];

/** What pressing OK on this entity does by default ("" = nothing). */
export function defaultAction(entityId: string): "toggle" | "press" | "turn_on" | "" {
  const d = domainOf(entityId);
  if (TOGGLE.indexOf(d) >= 0) return "toggle";
  if (d === "button" || d === "input_button") return "press";
  if (d === "scene" || d === "script") return "turn_on";
  return "";
}

/** Whether OK on this entity does anything, given the card's tap_action (no tap_action: the safe default). */
export function canAct(entityId: string | undefined, action: any): boolean {
  const a = action?.action;
  if (a === "none" || a === "navigate" || a === "url" || a === "assist") return false;
  if (a === "perform-action" || a === "call-service") return true;
  if (a === "toggle") return !!entityId;
  return !!entityId && defaultAction(entityId) !== ""; // none written, more-info: the default
}

/** Whether OK on this icon opens the camera full screen: a camera entity with no tap_action, or HA's default (more-info). */
export function opensCamera(entityId: string | undefined, action: any): boolean {
  const a = action?.action;
  return !!entityId && domainOf(entityId) === "camera" && (a == null || a === "more-info");
}

/** Runs a card's tap_action. The TV has no "more info" dialog: it falls back to the default action. */
export function runAction(hass: Hass, entityId: string | undefined, action: any): void {
  const c = action?.confirmation;
  if (c && !c._ok) {
    const text = (typeof c === "object" && c.text) || t("Are you sure?");
    hass.confirm(text).then((yes) => yes && runAction(hass, entityId, { ...action, confirmation: { _ok: true } }));
    return;
  }
  const a = action?.action;
  if (a === "navigate") return hass.navigate?.(action.navigation_path || "");
  if (a === "none" || a === "url" || a === "assist") return; // shortcut: url/assist do nothing on the TV yet
  if (a === "perform-action" || a === "call-service") {
    const svc: string = action.perform_action || action.service || "";
    const [domain, service] = svc.split(".");
    if (domain && service) hass.callService(domain, service, action.data || action.service_data || {}, action.target);
    return;
  }
  if (!entityId) return;
  const kind = a === "toggle" ? "toggle" : defaultAction(entityId);
  const d = domainOf(entityId);
  const target = { entity_id: entityId };
  if (kind === "toggle" && d === "lock") hass.callService("lock", hass.states[entityId]?.state === "locked" ? "unlock" : "lock", {}, target);
  else if (kind === "toggle") hass.callService("homeassistant", "toggle", {}, target);
  else if (kind === "press") hass.callService(d, "press", {}, target);
  else if (kind === "turn_on") hass.callService(d, "turn_on", {}, target);
}
