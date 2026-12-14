// The thermostat card's mode features, with no DOM so they can be tested.
import type { Entity } from "./hass.ts";

export interface ChipRow {
  /** Feature type, also the row's identity. */
  type: string;
  modes: string[];
  /** The mode now active (undefined when the entity does not say). */
  current?: string;
  service: string;
  /** Service data key holding the chosen mode. */
  field: string;
}

const FEATURES: Record<string, { list: string; cur: string | null; service: string; field: string }> = {
  "climate-hvac-modes": { list: "hvac_modes", cur: null, service: "set_hvac_mode", field: "hvac_mode" }, // current mode is the state
  "climate-fan-modes": { list: "fan_modes", cur: "fan_mode", service: "set_fan_mode", field: "fan_mode" },
  "climate-swing-modes": { list: "swing_modes", cur: "swing_mode", service: "set_swing_mode", field: "swing_mode" },
};

/** One chip row per supported feature of the card, in the card's order. A feature the entity cannot do has no modes
 *  and is dropped; `fan_modes`/`swing_modes`/`hvac_modes` written in the feature narrow the list, as in HA.
 *  shortcut: the `style` (icons or dropdown) is ignored, every row is chips. */
export function climateRows(features: any, e: Entity | undefined): ChipRow[] {
  const out: ChipRow[] = [];
  for (const f of Array.isArray(features) ? features : []) {
    const k = f && FEATURES[f.type];
    if (!k || !e) continue;
    let modes: string[] = e.attributes[k.list] || [];
    const only: string[] | undefined = f[k.list];
    if (Array.isArray(only)) modes = modes.filter((m) => only.indexOf(m) >= 0);
    if (!modes.length) continue;
    out.push({ type: f.type, modes, current: k.cur ? e.attributes[k.cur] : e.state, service: k.service, field: k.field });
  }
  return out;
}
