// UI text: English in the code, translated by lookup. Keys are the English strings; `{name}` marks a value.
import PT_BR from "./i18n/pt-BR.ts";

let dict: Record<string, string> = {};

/** Picks the translation for a BCP 47 language tag (e.g. navigator.language). Unknown languages stay English. */
export function setLanguage(lang: string | undefined): void {
  dict = /^pt/i.test(lang || "") ? PT_BR : {};
}

export function t(text: string, vars?: Record<string, string | number>): string {
  let out = dict[text] || text;
  if (vars) for (const k in vars) out = out.split("{" + k + "}").join(String(vars[k]));
  return out;
}
