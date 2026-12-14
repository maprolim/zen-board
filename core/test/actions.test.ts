// node core/test/actions.test.ts
import assert from "node:assert/strict";
import { canAct, defaultAction, runAction } from "../src/hass.ts";

// Safety: OK on a lock, gate, valve or siren with no tap_action does nothing (in HA it only opens "more info").
for (const id of ["lock.porta_sala", "cover.gate_garagem", "valve.agua", "siren.alarme", "alarm_control_panel.casa"])
  assert.equal(defaultAction(id), "", id);
assert.equal(defaultAction("light.living_room"), "toggle");

// Which items get the focus (picture-elements icons, glance…): a gate with no tap_action (or more-info) is not one.
assert.equal(canAct("cover.cortina", undefined), false);
assert.equal(canAct("cover.cortina", { action: "more-info" }), false);
assert.equal(canAct("cover.gate", { action: "toggle", confirmation: { text: "?" } }), true);
assert.equal(canAct("light.living_room", undefined), true);
assert.equal(canAct("light.living_room", { action: "none" }), false);
assert.equal(canAct("binary_sensor.porta", undefined), false);
assert.equal(canAct(undefined, { action: "perform-action", perform_action: "switch.turn_on" }), true);

const calls: string[] = [];
let answer = false;
const hass: any = {
  states: { "lock.porta_sala": { entity_id: "lock.porta_sala", state: "locked", attributes: {} } },
  callService: (d: string, s: string) => calls.push(d + "." + s),
  icon: () => "",
  confirm: () => Promise.resolve(answer),
};
runAction(hass, "lock.porta_sala", undefined); // no tap_action: nothing
runAction(hass, "lock.porta_sala", { action: "more-info" }); // nothing
runAction(hass, "lock.porta_sala", { action: "toggle" }); // explicit: unlocks
runAction(hass, "light.living_room", undefined); // default toggle
runAction(hass, "cover.gate", { action: "toggle", confirmation: { text: "?" } }); // user says no
await Promise.resolve();
answer = true;
runAction(hass, "cover.gate", { action: "toggle", confirmation: { text: "?" } }); // user says yes
await new Promise((ok) => setTimeout(ok, 0));
assert.deepEqual(calls, ["lock.unlock", "homeassistant.toggle", "homeassistant.toggle"]);
hass.navigate = (path: string) => calls.push("go " + path);
runAction(hass, undefined, { action: "navigate", navigation_path: "/main" });
assert.equal(calls.pop(), "go /main");
console.log("actions ok");
