// node core/test/chart.test.ts
import assert from "node:assert/strict";
import { buckets, segments } from "../src/chart.ts";

// 10 at t=0 s, 20 at t=5 s, over 0..10 s in 2 slots: 10 then 20; in 1 slot: the time-weighted mean 15.
const pts = [{ s: "10", lu: 0 }, { s: "20", lu: 5 }];
assert.deepEqual(buckets(pts, 0, 10000, 2), [10, 20]);
assert.deepEqual(buckets(pts, 0, 10000, 1), [15]);
// A point before the period carries into it; nothing known yet → NaN; "unavailable" → gap.
assert.deepEqual(buckets([{ s: "7", lu: -100 }], 0, 10000, 2), [7, 7]);
assert.ok(isNaN(buckets([{ s: "7", lu: 5 }], 0, 10000, 2)[0]));
assert.ok(isNaN(buckets([{ s: "7", lu: 0 }, { s: "unavailable", lu: 5 }], 0, 10000, 2)[1]));

assert.deepEqual(segments([{ s: "on", lu: -5 }, { s: "on", lu: 2 }, { s: "off", lu: 5 }], 0, 10000), [
  { s: "on", from: 0, to: 0.5 },
  { s: "off", from: 0.5, to: 1 },
]);
console.log("chart ok");
