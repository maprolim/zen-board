// node core/test/badges.test.ts
import assert from "node:assert/strict";
import { badgeAction, badgeText, normalizeBadge, visible } from "../src/badges.ts";
import { parseMarkdown } from "../src/markdown.ts";

const st = (state: string, attributes: any = {}) => ({ entity_id: "", state, attributes });
const hass: any = {
  states: {
    "person.ana": st("home", { friendly_name: "Ana" }),
    "sensor.t": st("21.5", { unit_of_measurement: "°C", friendly_name: "Temp", battery: 80 }),
    "alarm_control_panel.a": st("disarmed"),
  },
};

// Old format (entity id) and object without type are entity badges.
assert.deepEqual(normalizeBadge("person.ana"), { type: "entity", entity: "person.ana" });
assert.equal(normalizeBadge({ entity: "a.b" }).type, "entity");

// Text: state only by default (HA hides the name unless show_name); state_content picks attributes.
assert.deepEqual(badgeText(hass, { entity: "person.ana" }), { name: "", state: "Home" });
assert.deepEqual(badgeText(hass, { entity: "sensor.t", show_name: true }), { name: "Temp", state: "21.5 °C" });
assert.equal(badgeText(hass, { entity: "sensor.t", state_content: ["state", "battery"] }).state, "21.5 °C · 80");
assert.equal(badgeText(hass, { entity: "sensor.t", show_state: false }).state, "");
assert.equal(badgeText(hass, { entity: "sensor.t", show_name: true, name: "Sala" }).name, "Sala");

// OK: more-info and no tap_action do nothing (a siren/alarm must never fire by accident); explicit actions act.
assert.equal(badgeAction({ entity: "alarm_control_panel.a", tap_action: { action: "more-info" } }), undefined);
assert.equal(badgeAction({ entity: "light.x" }), undefined);
assert.equal(badgeAction({ entity: "light.x", tap_action: { action: "none" } }), undefined);
const pa = { action: "perform-action", perform_action: "script.x", confirmation: { text: "?" } };
assert.equal(badgeAction({ entity: "binary_sensor.c", tap_action: pa }), pa); // keeps the confirmation for runAction
assert.ok(badgeAction({ entity: "light.x", tap_action: { action: "toggle" } }));
assert.equal(badgeAction({ entity: "cover.gate", tap_action: { action: "toggle" } })?.action, "toggle");

// Visibility conditions.
assert.equal(visible(undefined, hass), true);
assert.equal(visible([{ condition: "state", entity: "person.ana", state: "home" }], hass), true);
assert.equal(visible([{ condition: "state", entity: "person.ana", state_not: ["home", "x"] }], hass), false);
assert.equal(visible([{ condition: "state", entity: "gone.x", state: "unavailable" }], hass), true);
assert.equal(visible([{ condition: "numeric_state", entity: "sensor.t", above: 20, below: 22 }], hass), true);
assert.equal(visible([{ condition: "numeric_state", entity: "sensor.t", above: 22 }], hass), false);
assert.equal(visible([{ condition: "not", conditions: [{ condition: "state", entity: "person.ana", state: "home" }] }], hass), false);
assert.equal(visible([{ condition: "screen", media_query: "x" }], hass), true); // unknown: shown

// Markdown: the production header ("# Hello …" then a line with emoji).
const md = parseMarkdown("# Olá Zen Board · TV Sala\n ✨🏠 Visão geral da sua casa. 🏠✨"); // lang-ok
assert.deepEqual(md, [
  { t: "h", n: 1, s: [{ t: "text", s: "Olá Zen Board · TV Sala" }] }, // lang-ok
  { t: "p", s: [{ t: "text", s: "✨🏠 Visão geral da sua casa. 🏠✨" }] }, // lang-ok
]);
assert.deepEqual(parseMarkdown("a **b** _c_ `d` [e](http://x)\nf"), [{ t: "p", s: [
  { t: "text", s: "a " }, { t: "b", s: "b" }, { t: "text", s: " " }, { t: "i", s: "c" }, { t: "text", s: " " },
  { t: "code", s: "d" }, { t: "text", s: " " }, { t: "text", s: "e" }, { t: "br" }, { t: "text", s: "f" }] }]);
const lists: any = parseMarkdown("- a\n- b\n\n1. c\n---");
assert.deepEqual(lists.map((b: any) => b.t), ["ul", "ol", "hr"]);
assert.equal(lists[0].items.length, 2);
assert.deepEqual(parseMarkdown(""), []);
console.log("badges ok");
