/* Settled daily candles behind every logged signal (data/paths/). Written once per session by scripts/price-paths.mjs and only added to:
   a candle that is on file is never replaced. A later correction by the source, a candle that arrives late, and a split are kept beside it, with the date they were seen.
     index.json    { v, rules, started, asOf, days: [sessions], months: [...], splits: [[symbol, last old session, factor, seen]], late: n, revised: n }
     YYYY-MM.json  { days: [sessions of that month], s: { SYMBOL: [[o,h,l,c] | 0, ...] } }     0 = the source had no candle
   factor: old price x factor = price on the new share count (a 1-for-5 split is 0.2). */
export const STORE = 'wf-paths-1.0.0';
const ok = (v) => typeof v === 'number' && isFinite(v) && v > 0;
/* to = look at the record as it stood after that session: later candles and later splits do not exist for it */
export function openStore(index, months, to) {
  const days = (index.days || []).filter((d) => !to || d <= to), at = new Map(days.map((d, i) => [d, i])), M = months || {}, cache = new Map(), cuts = new Map(); for (const [s, d, f] of index.splits || []) { if (to && d >= to) continue; if (!cuts.has(s)) cuts.set(s, []); cuts.get(s).push([d, f]); }
  const where = days.map((d) => { const m = M[d.slice(0, 7)]; return m ? [m, m.days.indexOf(d)] : null; });
  const path = (s) => { if (cache.has(s)) return cache.get(s); const C = cuts.get(s) || [], raw = where.map((w) => (w && w[1] >= 0 && w[0].s[s] ? w[0].s[s][w[1]] || null : null)), any = raw.some(Boolean);
    const bars = raw.map((b, i) => { if (!b || !C.length) return b; let f = 1; for (const [d, x] of C) if (days[i] <= d) f *= x; return f === 1 ? b : b.map((v) => v * f); });
    const p = any ? { n: days.length, at: (d) => (at.has(d) ? at.get(d) : -1), day: (i) => days[i], bar: (i) => bars[i] || null, raw: (i) => raw[i] || null, factor: (d) => C.reduce((f, [x, k]) => (d <= x ? f * k : f), 1) } : null; cache.set(s, p); return p; };
  return { days, asOf: days[days.length - 1] || null, path, index }; }
/* a published price put on the share count of the latest candle */
export const rebased = (p, path, d) => (ok(p) && path ? p * path.factor(d) : p);
/* which month files a selection needs: from the first signal day to H sessions after the last one */
export function monthsFor(index, from, lastSignal, h) { const D = index.days || [], i = D.findIndex((d) => d >= lastSignal), end = D[Math.min(D.length - 1, (i < 0 ? D.length - 1 : i) + h)] || ''; return (index.months || []).filter((m) => m >= from.slice(0, 7) && m <= end.slice(0, 7)); }
