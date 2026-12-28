/* Shared arithmetic of the technical-structure module.
   Ported from the owner's `wavefolio-chart-analyst` skill, scripts/core.mjs (wf-chart-0.1.0). The unmodified original is kept in
   tests/structure-ref/ and tests/structure-port.test.mjs checks that both give the same answers.
   Nothing here reads or changes a wave count, score, rank, target, exit or alert. */
export const RULES = 'wf-structure-1.0.0';
export const REFERENCE = 'wf-chart-0.1.0';
const { min, max, abs, log, exp, sqrt } = Math;

/* Every number below is a versioned research hypothesis, not a proven constant. Changing one changes the config hash, and with it every setup ID. */
export const CONFIG = {
  atr: 14, tolA: 0.30, tolTicks: 2, bufA: 0.15, bufTicks: 1, tick: 0.05,
  scale: { D: 'linear', W: 'linear', M: 'log' }, minBars: 31, lookback: 160,
  swing: { internal: { k: 3, a: 1 }, external: { k: 6, a: 1.5 }, flagK: 2 },
  zone: { sep: 3, minVisits: 2, nearest: 6, idle: 160 },
  line: { pivots: 10, minSpan: 6, recent: 40, touches: 3, wickReject: 0.25, keep: 3 },
  shape: { minSpan: 10, minWidth: 1, flat: 0.5, converge: 0.75, widen: 1.25, contacts: 5 },
  flag: { poleBars: 10, poleA: 4, maxBars: 30, minBars: 5, retrace: 0.5 },
  reversal: { sameA: 0.75, reliefA: 1, headA: 1, priorA: 3, priorBars: 20, ratio: 3, minSpan: 8 },
  curve: { windows: [40, 60, 90], depthA: 2, r2: 0.78, edgeA: 1, lowShare: 0.15, saucerShare: 0.6, priorA: 2 },
  flat: { D: [25, 40, 60], W: [5, 8, 12], M: [3, 6], depth: 0.15, advance: 0.15, drift: 0.5 },
  cup: { span: { D: 35, W: 7, M: 5 }, handle: { D: 5, W: 2, M: 2 }, depthMax: 0.40, rimGap: 0.25, lowShare: 0.15, advance: 0.15 },
  htf: { D: [40, [15, 20, 25]], W: [8, [3, 4, 5]], gain: 0.9, depth: 0.25, hold: 0.75, jump: 0.35 },
  contraction: { min: 2, max: 6, nearTop: 0.95, finalDepth: 0.10, dry: 0.75 },
  ipo: { minWeeks: 3, maxWeeks: 12, depth: 0.30 },
  sd: { min: 2, max: 6, baseA: 1.5, leaveA: 2, closes: 3 },
  event: { window: 10, reclaim: 3, relVol: 1.5, volBars: 20 },
  life: { min: 20, max: 60 }, div: { rsi: 3, macdA: 0.1 },
};
/* How often the same rules draw a shape on charts of random prices. Recomputed by tests/structure-tools.test.mjs, which fails when it no longer holds. */
export const NOISE = { charts: 240, withShape: 220 };
export const noiseText = () => `On ${NOISE.charts} charts of random prices these same rules also drew a shape on ${NOISE.withShape}. A shape by itself is not evidence that a move will follow.`;
export function hash(s) { let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b); b = (b << 13) | (b >>> 19); } return ((a >>> 0).toString(36) + (b >>> 0).toString(36)); }
export const SHARDS = 64, shardOf = (s) => String(parseInt(hash(s).slice(0, 5), 36) % SHARDS).padStart(2, '0'); // which stored file holds a stock
export const configHash = (cfg = CONFIG) => hash(RULES + JSON.stringify(cfg));

export const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
export const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
export const at = (l, i) => l.m * i + l.q;
export function fit(x, y) {
  const a = mean(x), b = mean(y), den = mean(x.map((v) => (v - a) ** 2)); if (!den) return null;
  const m = mean(x.map((v, i) => (v - a) * (y[i] - b))) / den; return { m, q: b - m * a };
}
export function validate(bars) {
  if (!Array.isArray(bars)) throw Error('bars required');
  bars.forEach(({ date, o, h, l, c, v, complete }, i) => {
    if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date || (i && date <= bars[i - 1].date)) throw Error('date/order ' + i);
    if (complete !== true || ![o, h, l, c].every(Number.isFinite) || l <= 0 || l > min(o, c) || h < max(o, c) || (v != null && (!Number.isFinite(v) || v < 0))) throw Error('incomplete or bad OHLCV ' + i);
  });
}
// Wilder ATR on completed bars; the first 14 true ranges are averaged, the first range is high minus low
export function atr(b, n = 14) {
  let v = null, s = 0; return b.map((x, i) => { const pc = i ? b[i - 1].c : null, r = pc == null ? x.h - x.l : max(x.h, pc) - min(x.l, pc);
    if (i < n) { s += r; return i === n - 1 ? (v = s / n) : null; } return (v = (v * (n - 1) + r) / n); });
}
// A high dominates the k bars before it and strictly exceeds the k after it (last equal wins). It is observable at the close of bar i+k.
export function pivots(b, k = 3) {
  const out = [];
  for (let i = k; i + k < b.length; i++) {
    let hi = true, lo = true;
    for (let j = i - k; j <= i + k && (hi || lo); j++) { if (j === i) continue; if (j < i ? b[j].h > b[i].h : b[j].h >= b[i].h) hi = false; if (j < i ? b[j].l < b[i].l : b[j].l <= b[i].l) lo = false; }
    if (hi !== lo) out.push({ kind: hi ? 'H' : 'L', i, p: hi ? b[i].h : b[i].l, date: b[i].date, ki: i + k, known: b[i + k].date });
  }
  return out;
}
export const ordered = (p) => p.reduce((a, v) => { const t = a[a.length - 1]; if (!t || t.kind !== v.kind) a.push(v); else if ((v.p - t.p) * (v.kind === 'H' ? 1 : -1) > 0) a[a.length - 1] = v; return a; }, []);
export function label(ps, kind, e) { const [x, y] = ps.filter((z) => z.kind === kind).slice(-2); return !y ? null : abs(y.p - x.p) <= e ? 'equal ' + kind : (y.p > x.p ? 'H' : 'L') + kind; }
export function zones(ps, e, last, limit = 6) {
  const groups = [];
  for (const x of [...ps].sort((a, b) => a.p - b.p)) { const g = groups[groups.length - 1]; if (!g || x.p - g[0].p > 2 * e) groups.push([x]); else g.push(x); }
  return groups.map((g) => {
    const lo = g[0].p, hi = g[g.length - 1].p, hits = [...g].sort((a, b) => a.i - b.i).reduce((a, v) => { if (!a.length || v.i - a[a.length - 1].i >= 3) a.push(v); return a; }, []);
    const center = (lo + hi) / 2; return { center, low: max(0, center - e), high: center + e, hits, role: last > center + e ? 'support' : last < center - e ? 'resistance' : 'inside' };
  }).filter((x) => x.hits.length >= 2).sort((a, b) => abs(a.center - last) - abs(b.center - last)).slice(0, limit);
}
// Two lines over a common span. u and l are the total change of each line in ATR units.
export function geometry(upper, lower, start, end, unit, o = {}) {
  const w0 = at(upper, start) - at(lower, start), w1 = at(upper, end) - at(lower, end);
  if (min(w0, w1) < unit * (o.minWidth ?? 1) || end - start < (o.minSpan ?? 10)) return null;
  const ratio = w1 / w0, u = upper.m * (end - start) / unit, l = lower.m * (end - start) / unit, flat = (x) => abs(x) <= 0.5; let kind = null;
  if (flat(u) && flat(l) && abs(ratio - 1) <= 0.2) kind = 'rectangle';
  else if (ratio <= 0.75) {
    if (flat(u) && l > 0.5) kind = 'ascending triangle'; else if (flat(l) && u < -0.5) kind = 'descending triangle';
    else if (u < -0.5 && l > 0.5) kind = 'symmetrical triangle'; else if (u > 0.5 && l > u) kind = 'rising wedge'; else if (l < -0.5 && u < l) kind = 'falling wedge';
  } else if (ratio >= 1.25 && u > 0.5 && l < -0.5) kind = 'broadening';
  else if (abs(ratio - 1) <= 0.2 && u * l > 0) kind = u > 0 ? 'rising channel' : 'falling channel';
  // production addition: both rails lean the same way while the width grows
  if (!kind && o.extended && ratio >= 1.25 && u * l > 0 && min(abs(u), abs(l)) > 0.5) kind = u > 0 ? 'rising broadening wedge' : 'falling broadening wedge';
  if (!kind) return null;
  return { kind, start, end, ratio, apex: u < l ? (lower.q - upper.q) / (upper.m - lower.m) : null, upper, lower, mid: { m: (upper.m + lower.m) / 2, q: (upper.q + lower.q) / 2 } };
}
export function regression(c, n, end, op = (x) => x) {
  const start = max(0, end - n + 1), x = [], y = []; for (let i = start; i <= end; i++) { x.push(i); y.push(op(c[i])); }
  const line = fit(x, y), s = sqrt(mean(y.map((v, i) => (v - at(line, x[i])) ** 2)));
  return { start, end, mid: line, upper: { m: line.m, q: line.q + 2 * s }, lower: { m: line.m, q: line.q - 2 * s }, sigma: s };
}
// event-bar volume against the median of the 20 bars before it; missing or zero baseline is unknown, never "weak"
export function relVolume(bars, i, n = 20) {
  if (i < n || !Number.isFinite(bars[i].v)) return null; const w = []; for (let j = i - n; j < i; j++) { if (!Number.isFinite(bars[j].v)) return null; w.push(bars[j].v); }
  const m = median(w); return m > 0 ? bars[i].v / m : null;
}
// assumed NSE cash tick by price band, the same table the wave engine uses (docs/METRIC-REGISTER.md)
export const tickOf = (p) => { for (const [lim, t] of [[250, 0.01], [1000, 0.05], [5000, 0.1], [10000, 0.5], [20000, 1]]) if (p < lim) return t; return 5; };
export const tickUp = (p, t) => Math.round(Math.ceil(p / t - 1e-9) * t * 1e4) / 1e4, tickDown = (p, t) => Math.round(Math.floor(p / t + 1e-9) * t * 1e4) / 1e4;
export const toScale = (scale) => (scale === 'log' ? { op: log, inv: exp } : { op: (x) => x, inv: (x) => x });
