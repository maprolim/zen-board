// node integration/tests/www.test.mjs — pure parts of the tab and TV view (custom_components/zenboard/www).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { cannotCopy, checkView, copyIntoTv, lostViews, restoreViews, TV_VIEW } from "../../custom_components/zenboard/www/zenboard-check.js";
import PT_BR from "../../custom_components/zenboard/www/i18n/pt-BR.js";

const sections = [{ type: "grid", cards: [{ type: "tile", entity: "light.x" }] }];
const tvView = { title: "TV", path: "tv", type: TV_VIEW, zenboard: { tv: "sala" }, sections: [], badges: ["a"] };

// Lost type: a view with zenboard.tv typed "sections" again; or no TV view left at all (the TV's fallback).
assert.deepEqual(lostViews({ views: [tvView] }), []);
assert.deepEqual(lostViews({ views: [{ type: "masonry", cards: [] }, { ...tvView, type: "sections" }] }), [1]);
assert.deepEqual(lostViews({ views: [{ type: "masonry", cards: [] }, { type: "sections", sections }] }), [1]);
assert.deepEqual(lostViews({ views: [{ type: "masonry", cards: [] }] }), []);
assert.deepEqual(lostViews({ strategy: { type: "original-states" } }), []);

const lost = { title: "Dash", views: [{ path: "tv", type: "sections", sections, badges: ["b"], header: { card: {} }, max_columns: 3 }] };
const fixed = restoreViews(lost, "sala");
assert.deepEqual(fixed, { title: "Dash", views: [{ ...lost.views[0], type: TV_VIEW, zenboard: { tv: "sala" } }] });
assert.deepEqual(lostViews(fixed), []);

// Copy: the TV view keeps its type, path, title and zenboard; content comes from the source only.
assert.equal(cannotCopy({ type: "sections", sections }), "");
assert.match(cannotCopy({ cards: [] }), /masonry/);
assert.match(cannotCopy({ type: "panel", cards: [] }), /panel/);
assert.notEqual(cannotCopy({ strategy: { type: "x" } }), "");
const copied = copyIntoTv({ views: [{ type: "masonry", cards: [] }, tvView] }, { type: "sections", sections, max_columns: 2 }, "sala");
assert.deepEqual(copied.views[1], { title: "TV", path: "tv", type: TV_VIEW, zenboard: { tv: "sala" }, sections, max_columns: 2 });
assert.notEqual(copied.views[1].sections, sections); // a copy, not shared with the source
assert.deepEqual(copied.views[0], { type: "masonry", cards: [] });
assert.equal(copyIntoTv({ views: [] }, { sections }, "sala").views[0].type, TV_VIEW);

// Every tab and view text has its pt-BR translation, with the same placeholders.
const dir = new URL("../../custom_components/zenboard/www/", import.meta.url);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".js"))) {
  for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/\bt\((?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/g)) {
    const key = m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : m[2];
    assert.ok(key in PT_BR, `no pt-BR for "${key}" (${f})`);
  }
}
for (const [en, pt] of Object.entries(PT_BR)) {
  for (const v of en.match(/\{\w+\}/g) || []) assert.ok(pt.includes(v), `${v} missing in "${pt}"`);
}
console.log("www ok");

// checkView: a card type is drawn when the TV lists it, custom or not.
const cv = (types, cards) => checkView({ sections: [{ cards: types.map((type) => ({ type })) }] }, { cards, max_live_video: 1 });
assert.deepEqual(cv(["glance", "custom:mini-graph-card"], ["glance", "custom:mini-graph-card"]), []);
assert.equal(cv(["custom:other-card", "gauge"], ["glance"]).length, 2);
