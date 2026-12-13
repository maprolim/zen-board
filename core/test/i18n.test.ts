// node core/test/i18n.test.ts
import assert from "node:assert/strict";
import { setLanguage, t } from "../src/i18n.ts";
import PT_BR from "../src/i18n/pt-BR.ts";

setLanguage("en-US");
assert.equal(t("Yes"), "Yes");
assert.equal(t("Connecting to {url}…", { url: "x" }), "Connecting to x…");
setLanguage("pt-BR");
assert.equal(t("Yes"), "Sim");
assert.equal(t("Connecting to {url}…", { url: "x" }), "Conectando a x…");
assert.equal(t("not in the dictionary"), "not in the dictionary");
// Every placeholder of a key survives in its translation.
for (const [en, pt] of Object.entries(PT_BR)) {
  for (const v of en.match(/\{\w+\}/g) || []) assert.ok(pt.includes(v), `${v} missing in "${pt}"`);
}
