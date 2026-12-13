// node spikes/editor/test-check.mjs
import assert from "node:assert/strict";
import { checkView } from "./zenboard/www/zenboard-check.js";

const profile = { cards: ["tile", "picture-entity"], max_live_video: 1 };
const cam = { type: "picture-entity", entity: "camera.x", camera_view: "live" };
const view = {
  sections: [
    { cards: [{ type: "tile" }, { type: "map" }, cam] },
    { cards: [cam, { type: "custom:foo" }] },
  ],
};
assert.deepEqual(
  checkView(view, profile).map((w) => [w.section, w.card]),
  [[0, 1], [1, 0], [1, 1]]
);
assert.deepEqual(checkView({}, profile), []);
console.log("ok");
