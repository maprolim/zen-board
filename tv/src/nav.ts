// Remote control: arrows move the focus to the nearest element in that direction, OK clicks it.
export const KEY = { left: 37, up: 38, right: 39, down: 40, ok: 13, back: 10009, esc: 27 };

function items(): HTMLElement[] {
  const modal = document.querySelector(".zb-modal, .zb-overlay"); // an open dialog or full-screen camera keeps the focus inside it
  const all: HTMLElement[] = Array.prototype.slice.call((modal || document).querySelectorAll("[data-focus]"));
  return all.filter((el) => el.getClientRects().length > 0); // hidden ones (badges with a visibility condition) have no box
}

/** Score of `b` seen from `a` going in `dir` (lower is better), or -1 if it is not that way. */
export function score(a: ClientRect, b: ClientRect, dir: number): number {
  const vertical = dir === KEY.up || dir === KEY.down;
  const ahead = dir === KEY.down ? b.top - a.bottom : dir === KEY.up ? a.top - b.bottom : dir === KEY.right ? b.left - a.right : a.left - b.right;
  if (ahead < -2) return -1; // behind or overlapping on the main axis
  // Gap on the cross axis (0 if they overlap): stay in the same column/row when possible.
  const side = vertical ? Math.max(0, b.left - a.right, a.left - b.right) : Math.max(0, b.top - a.bottom, a.top - b.bottom);
  const center = vertical ? Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2) : Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2);
  return Math.max(0, ahead) + side * 4 + center / 100;
}

/** Focus, and scroll so the element sits inside the safe area (plain focus() only scrolls it into the screen). */
export function focusEl(el: HTMLElement) {
  el.focus();
  const area = document.querySelector(".zb-safe") as HTMLElement | null;
  if (!area || !area.contains(el)) return;
  const pad = parseFloat(area.getAttribute("data-pad") || "0");
  // Rects, not offsetTop: elements inside a positioned box (floor plan icons) have another offsetParent.
  const r = el.getBoundingClientRect();
  const top = r.top - area.getBoundingClientRect().top + area.scrollTop;
  const bottom = top + r.height;
  if (bottom > area.scrollTop + area.clientHeight - pad) area.scrollTop = bottom - area.clientHeight + pad;
  if (top < area.scrollTop + pad) area.scrollTop = top - pad;
}

export function focusFirst() {
  const first = items()[0];
  if (first) focusEl(first);
}

export function move(dir: number): boolean {
  const cur = document.activeElement as HTMLElement | null;
  const all = items();
  if (!cur || all.indexOf(cur) < 0) {
    focusFirst();
    return true;
  }
  const a = cur.getBoundingClientRect();
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of all) {
    if (el === cur) continue;
    const s = score(a, el.getBoundingClientRect(), dir);
    if (s >= 0 && s < bestScore) {
      bestScore = s;
      best = el;
    }
  }
  if (!best) return false;
  focusEl(best);
  return true;
}

/** Arrows and OK. `onBack` gets the Back key (and Esc, on a PC). */
export function listen(onBack: () => void) {
  document.addEventListener("keydown", (e) => {
    const k = e.keyCode;
    const typing = (document.activeElement as HTMLElement | null)?.tagName === "INPUT";
    if (k === KEY.back || (k === KEY.esc && !typing)) {
      e.preventDefault();
      const overlay = document.querySelector(".zb-overlay");
      if (overlay && !document.querySelector(".zb-modal")) overlay.dispatchEvent(new Event("zb-close")); // Back closes a full-screen camera first
      else onBack();
    } else if (k >= 37 && k <= 40 && !(typing && (k === KEY.left || k === KEY.right))) {
      e.preventDefault();
      // Nothing that way (or read-only cards only): up/down scroll the dashboard instead.
      const area = document.querySelector(".zb-safe");
      if (!move(k) && area && (k === KEY.up || k === KEY.down)) area.scrollTop += (k === KEY.down ? 1 : -1) * area.clientHeight * 0.4;
    } else if (k === KEY.ok && !typing) {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.click();
    }
  });
}
