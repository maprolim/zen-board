// node core/test/climate.test.ts
import assert from "node:assert/strict";
import { climateRows } from "../src/climate.ts";
import { opensCamera } from "../src/hass.ts";

const ac = {
  entity_id: "climate.ac",
  state: "cool",
  attributes: { hvac_modes: ["off", "cool"], fan_modes: ["auto", "low", "high"], fan_mode: "low", swing_modes: ["off", "vertical"], swing_mode: "off" },
};
const rows = climateRows([{ type: "climate-hvac-modes" }, { type: "climate-fan-modes", style: "icons" }, { type: "climate-swing-modes", style: "dropdown" }, { type: "custom:service-call" }], ac);
assert.deepEqual(rows.map((r) => [r.service, r.field, r.current]), [["set_hvac_mode", "hvac_mode", "cool"], ["set_fan_mode", "fan_mode", "low"], ["set_swing_mode", "swing_mode", "off"]]);

// An entity with no fan modes gets no fan row; a feature's own list narrows the entity's.
assert.equal(climateRows([{ type: "climate-fan-modes" }], { ...ac, attributes: {} }).length, 0);
assert.deepEqual(climateRows([{ type: "climate-fan-modes", fan_modes: ["auto", "high", "turbo"] }], ac)[0].modes, ["auto", "high"]);
assert.equal(climateRows(undefined, ac).length, 0);
assert.equal(climateRows([{ type: "climate-fan-modes" }], undefined).length, 0);

// A camera icon on the floor plan opens the camera, unless a tap_action says otherwise.
assert.equal(opensCamera("camera.porta", undefined), true);
assert.equal(opensCamera("camera.porta", { action: "more-info" }), true);
assert.equal(opensCamera("camera.porta", { action: "none" }), false);
assert.equal(opensCamera("camera.porta", { action: "perform-action", perform_action: "light.turn_on" }), false);
assert.equal(opensCamera("lock.porta", undefined), false);
assert.equal(opensCamera(undefined, undefined), false);
console.log("climate ok");
