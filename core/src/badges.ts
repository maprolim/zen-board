// View badges (the pills above the sections): what to show and what OK does, with no DOM so it can be tested.
import { canAct, entityName, stateText } from "./hass.ts";
import type { Hass } from "./hass.ts";

/** Badge types the TV draws; reported in the profile so the tab can warn about the rest. */
export const SUPPORTED_BADGES = ["entity"];
/** Header card types the TV draws (`header.card.type`). */
export const SUPPORTED_HEADER = ["markdown"];

/** A badge as written: an entity id (old format) or an object (type defaults to "entity"). */
export function normalizeBadge(raw: any): any {
  return typeof raw === "string" ? { type: "entity", entity: raw } : { type: "entity", ...raw };
}

/** HA's `visibility` conditions of a badge (all must hold). Unknown condition types count as true. */
export function visible(conds: any, hass: Hass): boolean {
  if (!Array.isArray(conds)) return true;
  return conds.every((c: any) => {
    const st = hass.states[c.entity];
    switch (c.condition) {
      case "state": {
        const now = st ? st.state : "unavailable";
        const list = (v: any) => (Array.isArray(v) ? v : [v]).map(String);
        if (c.state != null && list(c.state).indexOf(now) < 0) return false;
        return c.state_not == null || list(c.state_not).indexOf(now) < 0;
      }
      case "numeric_state": {
        const n = Number(st && st.state);
        if (isNaN(n)) return false;
        return (c.above == null || n > Number(c.above)) && (c.below == null || n < Number(c.below));
      }
      case "and": return visible(c.conditions, hass);
      case "or": return (c.conditions || []).some((x: any) => visible([x], hass));
      case "not": return !visible(c.conditions, hass);
      default: return true;
    }
  });
}

/** The name line (only with `show_name`, as in HA) and the state line of an entity badge. */
export function badgeText(hass: Hass, b: any): { name: string; state: string } {
  const e = hass.states[b.entity];
  const parts = ([] as any[]).concat(b.state_content == null ? "state" : b.state_content).map((k) => {
    if (k === "state") return stateText(hass, b.entity);
    const v = e && e.attributes[k]; // shortcut: attributes only; last_changed, last_updated and the like show nothing
    return v == null ? "" : String(v);
  });
  return {
    name: b.show_name ? entityName(hass, b.entity, b.name) : "",
    state: b.show_state === false ? "" : parts.filter((p) => p !== "").join(" · "),
  };
}

/** The tap action OK runs, or undefined when OK does nothing. HA's default is "more info", which the TV has not:
 *  like picture-elements icons, a badge acts only on an explicit toggle or perform-action. */
export function badgeAction(b: any): any {
  const a = b.tap_action;
  const kind = a && a.action;
  return (kind === "toggle" || kind === "perform-action" || kind === "call-service") && canAct(b.entity, a) ? a : undefined;
}
