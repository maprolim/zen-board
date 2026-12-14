// node integration/tests/www.test.mjs — pure parts of the tab and TV view (custom_components/zenboard/www).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { cannotCopy, checkView, copyIntoTv, describe, lostViews, restoreViews, TV_VIEW } from "../../custom_components/zenboard/www/zenboard-check.js";
import { BUTTONS, TABS, commandFor, findTv, isOn, wakeMessage } from "../../custom_components/zenboard/www/zenboard-remote.js";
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

// View-level parts: badges, header card and footer. A profile with no badges/header (older app) draws none.
const now = { cards: [], max_live_video: 1, badges: ["entity"], header: ["markdown"] };
const prodView = { sections: [], badges: ["group.family", { type: "entity", entity: "person.a" }, { entity: "x.y" }],
  header: { card: { type: "markdown" }, layout: "center" } };
assert.deepEqual(checkView(prodView, now), []); // what the TV draws warns nothing
assert.equal(checkView({ sections: [] }, now).length, 0);
const bad = checkView({ sections: [], badges: [{ type: "weather-forecast" }, "a.b"], header: { card: { type: "tile" } },
  footer: { card: { type: "markdown" } }, background: { image: "x" } }, now);
assert.deepEqual(bad.map((w) => w.where), ["badge 1", "header", "footer", "background"]);
assert.match(describe(bad[0]), /^view badge 1: the TV does not draw the "weather-forecast" badge$/);
assert.equal(describe({ section: 0, card: 1, reason: "r" }), "section 1, card 2: r");
assert.equal(checkView(prodView, { cards: [], max_live_video: 1 }).length, 4); // old app: 3 badges + header

// Every module the browser loads from www/ is versioned with the integration, so an update never meets a cached copy
// (HA serves them without Cache-Control and Chrome reuses them heuristically).
const version = JSON.parse(readFileSync(new URL("../../custom_components/zenboard/manifest.json", import.meta.url), "utf8")).version;
const wwwDir = new URL("../../custom_components/zenboard/www/", import.meta.url);
for (const f of ["zenboard-check.js", "zenboard-i18n.js", "zenboard-panel.js", "zenboard-tv-view.js"]) {
  for (const [, spec] of readFileSync(new URL(f, wwwDir), "utf8").matchAll(/^import\b[^;]*?from "(\.[^"]+)"/gms)) {
    assert.ok(spec.endsWith(`?v=${version}`), `${f} imports ${spec} without ?v=${version}`);
  }
}

// TV block: power button and remote.
const ent = (entity_id, platform, device_id, name) => ({ entity_id, platform, device_id, name });
const ents = {
  "media_player.sala": ent("media_player.sala", "samsungtv", "d1"), "remote.sala": ent("remote.sala", "samsungtv", "d1"),
  "media_player.sound": ent("media_player.sound", "cast", "d2"),
};
assert.deepEqual(findTv("Anything", ents, {}), { player: "media_player.sala", remote: "remote.sala" }); // one samsungtv: it is the TV
const two = { ...ents, "media_player.quarto": ent("media_player.quarto", "samsungtv", "d3", "Quarto") };
assert.equal(findTv("Sala", two, {}), null); // several: the name must match
assert.equal(findTv("quarto ", two, {}).player, "media_player.quarto");
assert.equal(findTv("x", {}, {}), null);
assert.equal(findTv("x", undefined, undefined), null);
assert.deepEqual([isOn("on"), isOn("playing"), isOn("off"), isOn("unavailable"), isOn(undefined)], [true, true, false, false, false]);
const tv = { player: "media_player.sala", remote: "remote.sala" };
assert.deepEqual(commandFor("power", tv, true), ["media_player", "turn_off", { entity_id: "media_player.sala" }]);
assert.equal(commandFor("power", tv, false), null); // off: the integration wakes it
assert.deepEqual(wakeMessage(tv), { type: "zenboard/wake", player: "media_player.sala" });
assert.deepEqual(commandFor("vol_up", tv, true)[1], "volume_up");
assert.deepEqual(commandFor("vol_down", tv, true)[1], "volume_down");
assert.deepEqual(commandFor("mute", tv, true, false)[2], { entity_id: "media_player.sala", is_volume_muted: true });
assert.deepEqual(commandFor("mute", tv, true, true)[2].is_volume_muted, false);
assert.deepEqual(commandFor("back", tv, true), ["remote", "send_command", { entity_id: "remote.sala", command: "KEY_RETURN" }]);
assert.equal(commandFor("ok", { player: "p", remote: null }, true), null);
assert.equal(commandFor("nope", tv, true), null);
for (const b of BUTTONS) assert.ok(b.label in PT_BR, `no pt-BR for button "${b.label}"`);
for (const tab of TABS) assert.ok(tab.label in PT_BR, `no pt-BR for tab "${tab.label}"`);
assert.deepEqual(TABS.map((x) => x.id), ["settings", "remote", "doorbell"]);
for (const k of ["Turn the TV on to use the remote.", "No Home Assistant media player found for this TV."]) assert.ok(k in PT_BR, k);
