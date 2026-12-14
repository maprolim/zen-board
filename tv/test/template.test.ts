// node test/template.test.ts — makeHass().template: the header's render_template subscription.
import assert from "node:assert/strict";
import { makeHass } from "../src/ha.ts";

const sent: any[] = [];
const off: number[] = [];
let push: (ev: any) => void = () => {};
let fail: any;
const conn: any = {
  subscribeMessage(cb: any, msg: any) {
    sent.push(msg);
    if (msg.type === "render_template") push = cb;
    return fail ? Promise.reject(fail) : Promise.resolve(() => off.push(sent.length));
  },
};
const hass: any = makeHass(conn, "http://ha", () => {}, () => Promise.resolve(true));

const got: string[] = [];
const errs: string[] = [];
hass.template("# Olá {{ user }}", { user: "Zen Board · TV Sala", config: {} }, (s: string) => got.push(s), (e: string) => errs.push(e)); // lang-ok
assert.equal(sent[0].type, "render_template");
assert.equal(sent[0].template, "# Olá {{ user }}"); // lang-ok: HA renders it, the TV sends it as written
assert.equal(sent[0].variables.user, "Zen Board · TV Sala");
assert.equal(sent[0].report_errors, true);
push({ result: "# Olá Zen Board · TV Sala" }); // lang-ok
push({ result: 5 });
push({ error: "UndefinedError: x" });
assert.deepEqual(got, ["# Olá Zen Board · TV Sala", "5"]); // lang-ok
assert.deepEqual(errs, ["UndefinedError: x"]);

// A new drawing (watch) ends the subscriptions of the previous one.
hass.watch([]);
await Promise.resolve();
await Promise.resolve();
assert.equal(off.length, 1);

// HA refusing the subscription (e.g. an old HA, or not allowed) reaches onError instead of staying blank.
fail = { code: "unauthorized", message: "Unauthorized" };
hass.template("{{ 1 }}", {}, () => {}, (e: string) => errs.push(e));
await new Promise((ok) => setTimeout(ok, 0));
assert.equal(errs[errs.length - 1], "Unauthorized");
console.log("template ok");
