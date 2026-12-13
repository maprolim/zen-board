// History math for the graph cards: HA history points → evenly spaced values, or state segments.

/** A history point as `history/history_during_period` sends it (minimal_response): state and time in seconds. */
export interface Point {
  s: string;
  lu: number;
}

/** `n` values from `start` to `end` (ms): the time-weighted mean of each slot, NaN before the first number. */
export function buckets(points: Point[], start: number, end: number, n: number): number[] {
  const out: number[] = [];
  const step = (end - start) / n;
  let i = 0;
  let cur = NaN; // value in force at the start of the slot
  for (let b = 0; b < n; b++) {
    const from = start + b * step;
    const to = from + step;
    let sum = 0;
    let len = 0;
    let t = from;
    while (i < points.length && points[i].lu * 1000 <= to) {
      const at = Math.max(from, points[i].lu * 1000);
      if (!isNaN(cur)) (sum += cur * (at - t)), (len += at - t);
      t = at;
      cur = parseFloat(points[i].s); // "unavailable" → NaN: a gap
      i++;
    }
    if (!isNaN(cur)) (sum += cur * (to - t)), (len += to - t);
    out.push(len > 0 ? sum / len : NaN);
  }
  return out;
}

export interface Segment {
  s: string;
  from: number; // 0..1 of the period
  to: number;
}

/** State changes as segments of the period (a timeline row). Repeated states merge. */
export function segments(points: Point[], start: number, end: number): Segment[] {
  const out: Segment[] = [];
  const span = end - start;
  for (const p of points) {
    const at = Math.min(1, Math.max(0, (p.lu * 1000 - start) / span));
    const last = out[out.length - 1];
    if (last && last.s === p.s) continue;
    if (last) last.to = at;
    out.push({ s: p.s, from: at, to: 1 });
  }
  return out.filter((g) => g.to > g.from);
}
