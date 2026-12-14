// UI text: English in the code, translated by lookup. Keys are the English strings; `{name}` marks a value.
import PT_BR from "./i18n/pt-BR.js?v=0.3.0";

let dict = {};

/** Follows HA's language (hass.language). Unknown languages stay English. */
export function setLanguage(lang) {
  dict = /^pt/i.test(lang || "") ? PT_BR : {};
}

export function t(text, vars) {
  let out = dict[text] || text;
  for (const k in vars || {}) out = out.split(`{${k}}`).join(String(vars[k]));
  return out;
}
