// What the card painter needs from Home Assistant. The TV app (or anything else) provides it.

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
  /** Asks the user before an action with `confirmation` (HA's "Tem certeza?"). */
  confirm(text: string): Promise<boolean>;
  /** Absolute URL of an HA path ("/local/…", "/api/…"). */
  url(path: string): string;
  /** History of these entities over the last `hours` (`history/history_during_period`), oldest point first. */
  history(entityIds: string[], hours: number): Promise<Record<string, Array<{ s: string; lu: number }>>>;
  /** Live video players the TV can hold at once (`max_live_video` of the profile). */
  maxLive: number;
}

export function domainOf(entityId: string): string {
  return entityId.split(".")[0];
}

export function entityName(hass: Hass, entityId: string, name?: unknown): string {
  // `name` can also be an object ({type: "entity"|"device"…}, HA 2025.10+): shortcut: those fall back to friendly_name
  return (typeof name === "string" && name) || hass.states[entityId]?.attributes.friendly_name || entityId;
}

export const STATES: Record<string, string> = {
  on: "Ligado", off: "Desligado", unavailable: "Indisponível", unknown: "Desconhecido",
  open: "Aberto", closed: "Fechado", opening: "Abrindo", closing: "Fechando",
  locked: "Trancado", unlocked: "Destrancado", home: "Em casa", not_home: "Fora",
  playing: "Tocando", paused: "Pausado", idle: "Ocioso", standby: "Em espera",
  heat: "Aquecer", cool: "Resfriar", auto: "Automático", heat_cool: "Aquecer/Resfriar", dry: "Secar", fan_only: "Ventilar",
  above_horizon: "Acima do horizonte", below_horizon: "Abaixo do horizonte",
  cleaning: "Limpando", docked: "Na base", returning: "Voltando",
};

/** State text as HA shows it (in Portuguese for the common states). */
export function stateText(hass: Hass, entityId: string): string {
  const e = hass.states[entityId];
  if (!e) return "Entidade não encontrada";
  const d = domainOf(entityId);
  if (d === "light" && e.state === "on" && e.attributes.brightness != null)
    return Math.round((e.attributes.brightness / 255) * 100) + "%";
  if (d === "climate" && e.attributes.current_temperature != null)
    return (STATES[e.state] || e.state) + " · " + e.attributes.current_temperature + " °C";
  if (d === "cover" && e.state === "open" && e.attributes.current_position != null)
    return "Aberto · " + e.attributes.current_position + "%";
  if (d === "scene" || d === "script" || d === "button" || d === "input_button") return "";
  const unit = e.attributes.unit_of_measurement;
  if (unit && !isNaN(Number(e.state))) return e.state + " " + unit;
  return STATES[e.state] || e.state;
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

/** Runs a card's tap_action. The TV has no "more info" dialog: it falls back to the default action. */
export function runAction(hass: Hass, entityId: string | undefined, action: any): void {
  const c = action?.confirmation;
  if (c && !c._ok) {
    const text = (typeof c === "object" && c.text) || "Tem certeza?";
    hass.confirm(text).then((yes) => yes && runAction(hass, entityId, { ...action, confirmation: { _ok: true } }));
    return;
  }
  const a = action?.action;
  if (a === "none" || a === "navigate" || a === "url" || a === "assist") return; // shortcut: navigate/url/assist do nothing on the TV yet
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
