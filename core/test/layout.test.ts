// node core/test/layout.test.ts (Node 24 runs TS directly)
import assert from "node:assert/strict";
import { cardSize, columnCount, gridMaxWidth, rowsHeight } from "../src/layout.ts";

// TV 1920 wide, 5% safe area each side → 1728 px: 4 columns; zoom 1.5 → 1152 px: 3 (as the editor spike saw)
assert.equal(columnCount(1728), 4);
assert.equal(columnCount(1152), 3);
assert.equal(columnCount(1728, 2), 2);
assert.equal(columnCount(200), 1);

assert.deepEqual(cardSize({ type: "tile" }, 12), { columns: 6, rows: 1 });
assert.deepEqual(cardSize({ type: "tile", vertical: true }, 12), { columns: 6, rows: 2 });
assert.deepEqual(cardSize({ type: "tile", grid_options: { columns: "full" } }, 24), { columns: 24, rows: 1 });
assert.deepEqual(cardSize({ type: "button", grid_options: { columns: 3, rows: 1 } }, 12), { columns: 3, rows: 1 });
assert.deepEqual(cardSize({ type: "button", layout_options: { grid_columns: 2 } }, 12), { columns: 6, rows: 2 });
assert.deepEqual(cardSize({ type: "entities" }, 24), { columns: 12, rows: "auto" });
assert.deepEqual(cardSize({ type: "heading" }, 24), { columns: 24, rows: "auto" });
assert.deepEqual(cardSize({ type: "map", grid_options: { columns: 48 } }, 12), { columns: 12, rows: "auto" });
assert.equal(rowsHeight(2), 120);

// Fill width: 3 columns on a 1728 px usable width take all of it; HA's cap would leave 164 px empty.
assert.equal(gridMaxWidth(1728, 3), 1728);
assert.equal(gridMaxWidth(1728, 3, false), 3 * 500 + 2 * 32);
assert.equal(gridMaxWidth(800, 3, false), 800); // never wider than the box
console.log("layout ok");
