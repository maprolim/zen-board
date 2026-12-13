// node tv/test/token.test.ts: token storage with a fake Key Manager (its contract as measured on the Q80R).
import assert from "node:assert/strict";
import { _reset, getToken, setToken } from "../src/token.ts";

// The app reads `window` (Chromium 63 has no globalThis); in node they are the same object.
(globalThis as any).window = globalThis;
const ls: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => (k in ls ? ls[k] : null),
  setItem: (k: string, v: string) => (ls[k] = v),
  removeItem: (k: string) => delete ls[k],
};

// Off the TV: localStorage.
setToken("abc");
assert.equal(ls.zb_token, "abc");
_reset();
assert.equal(getToken(), "abc");

// On the TV: the MVP's plain token moves to the Key Manager.
const vault: Record<string, string> = {};
let failSave = false;
(globalThis as any).tizen = {
  keymanager: {
    saveData(name: string, v: string, _pw: null, ok: () => void, fail: (e: any) => void) {
      if (failSave) return fail({ name: "UnknownError" });
      if (name in vault) return fail({ name: "InvalidValuesError" });
      vault[name] = v;
      ok();
    },
    getData(a: { name: string }) {
      if (!(a.name in vault)) throw { name: "NotFoundError" };
      return vault[a.name];
    },
    removeData(a: { name: string }) {
      if (!(a.name in vault)) throw { name: "NotFoundError" };
      delete vault[a.name];
    },
  },
};
_reset();
assert.equal(getToken(), "abc");
assert.equal(vault.zb_token, "abc");
assert.equal(ls.zb_token, undefined, "plain copy removed");
_reset();
assert.equal(getToken(), "abc", "read back from the Key Manager");

setToken("new"); // replaces an existing name
assert.equal(vault.zb_token, "new");
setToken(""); // unlinked
_reset();
assert.equal(getToken(), "");

failSave = true; // Key Manager broken: keep it plain rather than lose the link
setToken("xyz");
assert.equal(ls.zb_token, "xyz");
// Chromium 63 (Tizen 5) has no globalThis: tsc does not catch it, so check the sources.
import { readdirSync, readFileSync } from "node:fs";
for (const dir of ["../src/", "../../core/src/"])
  for (const f of readdirSync(new URL(dir, import.meta.url)).filter((n) => n.endsWith(".ts")))
    assert.ok(!/\bglobalThis\b/.test(readFileSync(new URL(dir + f, import.meta.url), "utf8")), `globalThis in ${f}`);
console.log("token ok");
