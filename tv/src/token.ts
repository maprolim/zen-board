// The TV's HA token at rest. On the TV it goes to Tizen's Key Manager: stored encrypted by the platform, and only
// this app's package can read it back. localStorage, used by the MVP and outside a TV, is a plain SQLite file.
// No Key Manager password: anything the app could pass would ship inside the .wgt, so it would add nothing.
const NAME = "zb_token";
let cached: string | undefined;

function km(): any {
  const g = globalThis as any;
  return g.tizen && g.tizen.keymanager;
}

export function getToken(): string {
  if (cached !== undefined) return cached;
  const k = km();
  const plain = localStorage.getItem(NAME) || "";
  if (!k || plain) {
    cached = plain;
    if (k) setToken(plain); // the MVP kept it in localStorage: move it
    return plain;
  }
  try {
    cached = String(k.getData({ name: NAME }));
  } catch (e) {
    cached = ""; // NotFoundError: not linked yet
  }
  return cached;
}

export function setToken(v: string): void {
  cached = v;
  const k = km();
  if (!k) return v ? localStorage.setItem(NAME, v) : localStorage.removeItem(NAME);
  try {
    k.removeData({ name: NAME }); // saveData refuses a name that exists
  } catch (e) {}
  if (!v) return localStorage.removeItem(NAME);
  k.saveData(
    NAME,
    v,
    null,
    () => localStorage.removeItem(NAME),
    (e: any) => {
      console.log("keymanager save failed", e && e.name);
      localStorage.setItem(NAME, v); // better plain than unlinked after a restart
    },
  );
}

/** Tests only: forget the in-memory copy. */
export function _reset(): void {
  cached = undefined;
}
