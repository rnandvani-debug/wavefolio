/* Detectors. prepare() works out causal series once; detect(ctx, n) sees bars 0..n-1 only and returns candidate shapes whose
   geometry is frozen at bar n-1. Bar n is the event bar and is never read here.
   Rules follow the owner's skill (references/rules.md); comments name the rule. Every shape is a candidate for study, not a forecast. */
import { CONFIG, atr, pivots, fit, at, mean, geometry, toScale, zones as clusterZones } from './core.mjs';
const { min, max, abs, floor, ceil } = Math;
const D = (i, x) => ({ i, p: x });

// alternating swings with a minimum excursion in ATR at the time each pivot became known; stores what was visible after every pivot
function swingBook(ps, A, k, mult) {
  const snaps = []; let cur = [];
  for (const p of ps) {
    const t = cur[cur.length - 1], a = A[p.ki];
    if (a == null) { snaps.push(cur); continue; }
    if (!t) cur = [p];
    else if (t.kind === p.kind) { if ((p.p - t.p) * (p.kind === 'H' ? 1 : -1) > 0) cur = [...cur.slice(0, -1), p]; }
    else if (p.i - t.i >= k && abs(p.p - t.p) >= mult * a) cur = [...cur.slice(-13), p];
    snaps.push(cur);
  }
  return snaps;
}
const upto = (arr, last) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].ki <= last) lo = m + 1; else hi = m; } return lo; };

export function prepare(bars, tf, opts = {}) {
  const cfg = opts.cfg || CONFIG, A = atr(bars, cfg.atr), N = bars.length, get = (k) => bars.map((b) => b[k]);
  const ctx = { bars, tf, cfg, N, A, tick: opts.tick || cfg.tick, scale: opts.scale || cfg.scale[tf], listing: opts.listing || null, o: get('o'), h: get('h'), l: get('l'), c: get('c'), v: get('v'), piv: {}, sw: {} };
  for (const k of new Set([cfg.swing.internal.k, cfg.swing.external.k, cfg.swing.flagK])) ctx.piv[k] = pivots(bars, k);
  for (const [name, { k, a }] of Object.entries({ internal: cfg.swing.internal, external: cfg.swing.external })) ctx.sw[name] = { k, snaps: swingBook(ctx.piv[k], A, k, a) };
  const s = toScale(ctx.scale); ctx.op = s.op; ctx.inv = s.inv; ctx.H = ctx.h.map(s.op); ctx.L = ctx.l.map(s.op); ctx.C = ctx.c.map(s.op);
  ctx.sma = (n) => { const key = 'sma' + n; if (!ctx[key]) { let q = 0; ctx[key] = ctx.c.map((x, i) => { q += x; if (i >= n) q -= ctx.c[i - n]; return i >= n - 1 ? q / n : null; }); } return ctx[key]; };
  return ctx;
}
export const pivotsAt = (ctx, k, n, back) => { const a = ctx.piv[k], e = upto(a, n - 1); let s = e; while (s > 0 && a[s - 1].i >= n - back) s--; return a.slice(s, e); };
export const swingsAt = (ctx, name, n) => { const { k, snaps } = ctx.sw[name], e = upto(ctx.piv[k], n - 1); return e ? snaps[e - 1] : []; };
const hiLo = (ctx, i, j) => { let h = -Infinity, l = Infinity; for (let x = i; x < j; x++) { if (ctx.h[x] > h) h = ctx.h[x]; if (ctx.l[x] < l) l = ctx.l[x]; } return { high: h, low: l, depth: 1 - l / h }; };
const avgVol = (ctx, i, j) => { let s = 0; if (j <= i) return null; for (let x = i; x < j; x++) { if (!Number.isFinite(ctx.v[x])) return null; s += ctx.v[x]; } return s > 0 ? s / (j - i) : null; };

// R line fit + P three independent touches with a departure between them, wick penetration, no crossed zero
function lines(ctx, ps, kind, n, e, o = {}) {
  const L = ctx.cfg.line, pts = ps.filter((x) => x.kind === kind).slice(-L.pivots).map((x) => ({ ...x, y: ctx.op(x.p) })), sg = kind === 'H' ? 1 : -1, out = [], ext = kind === 'H' ? ctx.H : ctx.L;
  for (let b = 1; b < pts.length; b++) for (let a = 0; a < b; a++) {
    const u = pts[a], v = pts[b], span = v.i - u.i; if (span < (o.minSpan ?? L.minSpan)) continue;
    const m = (v.y - u.y) / span, ln = { m, q: u.y - m * u.i }, raw = pts.slice(a).filter((x) => abs(at(ln, x.i) - x.y) <= e); if (raw.length < 2 || n - 1 - raw[raw.length - 1].i > L.recent) continue;
    if (ctx.scale !== 'log' && at(ln, n) <= 0) continue;
    let bad = false, wick = 0; for (let r = u.i; r < n; r++) { const y = at(ln, r); if (sg * (ctx.C[r] - y) > e) { bad = true; break; } if (sg * (ext[r] - y) > e) wick++; } if (bad) continue;
    const share = wick / (n - u.i); if (share > L.wickReject) continue;
    const ind = [raw[0]]; for (const x of raw.slice(1)) { const p = ind[ind.length - 1]; let gone = false; for (let r = p.i + 1; r < x.i && !gone; r++) if (sg * (at(ln, r) - ext[r]) >= 2 * e) gone = true; if (gone) ind.push(x); }
    if (ind.length < 2) continue;
    out.push({ ...ln, kind, from: u.i, to: n - 1, hits: ind, wick: share, quality: ind.length * 10 + min(span, 60) / 60 - (n - ind[ind.length - 1].i) / 20 - share * 20 });
  }
  out.sort((x, y) => y.quality - x.quality || x.from - y.from); const keep = [];
  for (const x of out) { if (keep.length >= (o.keep || L.keep)) break; if (!keep.some((k) => abs(at(k, n) - at(x, n)) <= e && abs(at(k, x.from) - at(x, x.from)) <= e)) keep.push(x); }
  return keep;
}
const contactsOf = (U, L, start) => { const a = [...U.hits.map((x) => ({ i: x.i, s: 1, x })), ...L.hits.map((x) => ({ i: x.i, s: -1, x }))].filter((z) => z.i >= start).sort((p, q) => p.i - q.i); const alt = a.reduce((m, z) => (m.length && m[m.length - 1] === z.s ? m : [...m, z.s]), []).length;
  return { n: a.length, alt, up: a.filter((z) => z.s === 1).length, lo: a.filter((z) => z.s === -1).length, same: a.some((z, i) => i && z.i === a[i - 1].i), pts: a.map((z) => z.x) }; };
const PATTERN = { rectangle: 'Trading range (rectangle)', 'ascending triangle': 'Ascending triangle', 'descending triangle': 'Descending triangle', 'symmetrical triangle': 'Symmetrical triangle', 'rising wedge': 'Rising wedge', 'falling wedge': 'Falling wedge', broadening: 'Megaphone (broadening)', 'rising broadening wedge': 'Rising broadening wedge', 'falling broadening wedge': 'Falling broadening wedge', 'rising channel': 'Rising channel', 'falling channel': 'Falling channel' };

export function detect(ctx, n) {
  const { cfg, tf } = ctx, A = ctx.A[n - 1]; const young = n < cfg.minBars - 1; if (!A || (young && !(tf === 'D' && ctx.listing))) return []; // under 31 bars only the listing-date base is looked for
  const last = ctx.c[n - 1], E = max(cfg.tolTicks * ctx.tick, cfg.tolA * A), B = max(cfg.bufTicks * ctx.tick, cfg.bufA * A), log = ctx.scale === 'log', u = log ? A / last : A, e = log ? E / last : E;
  const out = [], T = (d, ln, role, sc) => ({ d, m: ln.m, q: ln.q, role, sc: sc || ctx.scale }), flatLine = (p) => ({ m: 0, q: p });
  const add = (x) => { if (x.A.length) out.push({ scale: ctx.scale, dir: 0, con: [], ev: {}, fail: null, up: null, lo: null, mid: null, E, B, atr: A, ...x, to: n - 1 }); };
  function ipoBase() {
  if (tf === 'D' && ctx.listing && ctx.bars[0].date >= ctx.listing && n <= cfg.ipo.maxWeeks * 5 + 5) { const s0 = ctx.h.indexOf(max(...ctx.h.slice(0, min(n, 15)))), wk = (Date.parse(ctx.bars[n - 1].date) - Date.parse(ctx.listing)) / 6048e5, z = hiLo(ctx, s0, n), v = []; for (let x = s0; x < n; x++) if (ctx.h[x] >= z.high - E && (!v.length || x - v[v.length - 1] > 3)) v.push(x);
    if (wk >= cfg.ipo.minWeeks && wk <= cfg.ipo.maxWeeks && z.depth <= cfg.ipo.depth && v.length >= 2 && n - s0 >= 10) add({ fam: 'ipo base', name: 'IPO base', dir: 1, scale: 'linear', from: s0, up: flatLine(z.high), lo: flatLine(z.low), box: 1, A: v.slice(0, 4).map((x) => ({ kind: 'H', i: x, p: ctx.h[x], date: ctx.bars[x].date, ki: x, known: ctx.bars[x].date })), trig: [T(1, flatLine(z.high), 'base high', 'linear')], fail: T(-1, flatLine(z.low), 'base low', 'linear'), touches: v.length, ev: { depth: z.depth, weeksListed: wk }, con: ['Short history: no long averages exist for this stock'] }); }
  }
  if (young) { ipoBase(); return out; }
  const ps = pivotsAt(ctx, cfg.swing.internal.k, n, cfg.lookback), sI = swingsAt(ctx, 'internal', n), sX = swingsAt(ctx, 'external', n);

  // ---- lines, parallel channels
  const U = lines(ctx, ps, 'H', n, e), Lo = lines(ctx, ps, 'L', n, e);
  for (const [set, kind] of [[U, 'H'], [Lo, 'L']]) {
    const d = kind === 'H' ? 1 : -1, ok = set.filter((x) => x.hits.length >= cfg.line.touches).slice(0, 2);
    ok.forEach((x, r) => { const rise = x.m * (n - 1 - x.from) / u; add({ fam: 'line', name: (kind === 'H' ? (rise < -0.5 ? 'Falling resistance line' : rise > 0.5 ? 'Rising resistance line' : 'Flat resistance line') : rise > 0.5 ? 'Rising support line' : rise < -0.5 ? 'Falling support line' : 'Flat support line'), A: x.hits, from: x.from, [kind === 'H' ? 'up' : 'lo']: x, trig: [T(d, x, kind === 'H' ? 'resistance line' : 'support line')], touches: x.hits.length, rank: r + 1, ev: { wickShare: x.wick }, con: x.wick > 0.1 ? ['Wicks passed through this line on ' + Math.round(x.wick * 100) + '% of its bars'] : [] }); });
    const base = ok[0]; if (base) { // channel: same slope through the opposite extreme, two separated contacts
      let off = 0; const oth = kind === 'L' ? ctx.H : ctx.L; for (let i = base.from; i < n; i++) { const g = oth[i] - at(base, i); off = kind === 'L' ? max(off, g) : min(off, g); }
      if (abs(off) >= u) { const par = { m: base.m, q: base.q + off }, hs = []; for (let i = base.from; i < n; i++) if (abs(oth[i] - at(par, i)) <= 0.3 * u && (!hs.length || i - hs[hs.length - 1] >= 3)) hs.push(i);
        if (hs.length >= 2 && (log || min(at(par, base.from), at(par, n)) > 0)) { const up = kind === 'L' ? par : base, lo = kind === 'L' ? base : par, sl = base.m * (n - 1 - base.from) / u, opp = hs.map((i) => ({ kind: kind === 'L' ? 'H' : 'L', i, p: kind === 'L' ? ctx.h[i] : ctx.l[i], date: ctx.bars[i].date, ki: i, known: ctx.bars[n - 1].date, contact: true }));
          add({ fam: 'channel', name: (sl > 0.5 ? 'Rising' : sl < -0.5 ? 'Falling' : 'Sideways') + ' parallel channel', A: base.hits, extra: opp, from: base.from, up, lo, mid: { m: base.m, q: base.q + off / 2 }, trig: [T(1, up, 'upper rail'), T(-1, lo, 'lower rail')], touches: base.hits.length + hs.length, ev: { width: abs(off) / u, oppositeContacts: hs.length } }); } } }
  }
  // ---- two-boundary shapes
  const seen = new Set();
  for (const a of U) for (const b of Lo) {
    const st = max(a.from, b.from), c = contactsOf(a, b, st); if (c.up < 2 || c.lo < 2 || c.n < cfg.shape.contacts || c.alt < 4 || c.same) continue;
    const g = geometry(a, b, st, n - 1, u, { extended: true }); if (!g || (g.apex != null && g.apex <= n) || seen.has(g.kind)) continue;
    if (g.kind === 'broadening') { const hs = c.pts.filter((x) => x.kind === 'H'), ls = c.pts.filter((x) => x.kind === 'L'); if (!hs.every((x, i) => !i || x.p > hs[i - 1].p) || !ls.every((x, i) => !i || x.p < ls[i - 1].p)) continue; }
    let past = 0; for (let r = st; r < n; r++) if (ctx.H[r] - at(a, r) > e || at(b, r) - ctx.L[r] > e) past++; // candles that reached past a side but did not close beyond the tolerance
    seen.add(g.kind); add({ fam: g.kind, name: PATTERN[g.kind], A: c.pts, from: st, up: a, lo: b, mid: g.mid, trig: [T(1, a, 'upper boundary'), T(-1, b, 'lower boundary')], touches: c.n, apex: g.apex, ev: { ratio: g.ratio, alternations: c.alt, past } });
  }
  // ---- flags and pennants: a pole of 10 bars, then a short pause that keeps at least half of it
  { const F = cfg.flag, fp = pivotsAt(ctx, cfg.swing.flagK, n, F.maxBars + 1); let best = null;
    for (const s of fp) { const len = n - 1 - s.i; if (len < F.minBars || len > F.maxBars || s.i < F.poleBars) continue; const As = ctx.A[s.i]; if (!As) continue;
      const d = s.kind === 'H' ? 1 : -1, p0 = ctx.c[s.i - F.poleBars], pole = d * (ctx.c[s.i] - p0); if (pole < F.poleA * As) continue;
      const hl = hiLo(ctx, s.i + 1, n); if ((d === 1 ? s.p - hl.low : hl.high - s.p) > F.retrace * abs(s.p - p0) || d * ((d === 1 ? hl.high : hl.low) - s.p) > E) continue;
      const mid = floor((s.i + n) / 2), r1 = hiLo(ctx, s.i, mid + 1), r2 = hiLo(ctx, mid, n); if (r2.high - r2.low >= r1.high - r1.low) continue;
      const sub = fp.filter((x) => x.i >= s.i), w = lines(ctx, sub, 'H', n, e, { minSpan: 3, keep: 1 })[0], y = lines(ctx, sub, 'L', n, e, { minSpan: 3, keep: 1 })[0]; if (!w || !y) continue;
      const g = geometry(w, y, max(w.from, y.from), n - 1, u, { minSpan: F.minBars - 1, minWidth: 0.5 }); if (!g || (g.apex != null && g.apex <= n)) continue;
      const pen = g.kind === 'symmetrical triangle', flag = g.kind === 'rectangle' || (g.kind.endsWith('channel') && d * g.mid.m < 0); if (!pen && !flag) continue;
      const cs = contactsOf(w, y, s.i), pv = avgVol(ctx, s.i - F.poleBars + 1, s.i + 1), cv = avgVol(ctx, s.i + 1, n); if (!best || s.i < best.from) best = { fam: (d === 1 ? 'bull ' : 'bear ') + (pen ? 'pennant' : 'flag'), name: (d === 1 ? 'Bull ' : 'Bear ') + (pen ? 'pennant' : 'flag'), dir: d, A: [s, ...cs.pts.filter((x) => x.i !== s.i)], from: s.i, up: w, lo: y, mid: g.mid, trig: [T(d, d === 1 ? w : y, 'pause boundary')], fail: T(-d, d === 1 ? y : w, 'opposite boundary'), touches: cs.n, apex: g.apex, pole: [D(s.i - F.poleBars, p0), D(s.i, s.p)], ev: { poleAtr: pole / As, volumeRatio: pv && cv ? cv / pv : null }, con: pv && cv && cv >= pv ? ['Volume did not ease during the pause'] : [] }; }
    if (best) add(best); }
  // ---- reversals from alternating swings
  { const R = cfg.reversal, found = [];
    for (const sw of [sX, sI]) for (const k of [5, 3]) { const w = sw.slice(-k); if (w.length < k || w[k - 1].i - w[0].i < R.minSpan || n - 1 - w[k - 1].i > 40) continue;
      const top = w[0].kind === 'H', s = top ? 1 : -1, outer = w.filter((_, i) => !(i % 2)), inner = w.filter((_, i) => i % 2); if (abs(w[0].p - w[k - 1].p) > R.sameA * A) continue;
      if (min(...outer.map((x) => s * x.p)) - max(...inner.map((x) => s * x.p)) < R.reliefA * A) continue;
      let nm, fam; if (k === 3) { fam = top ? 'double top' : 'double bottom'; nm = top ? 'Double top' : 'Double bottom'; }
      else if (s * (w[2].p - (w[0].p + w[4].p) / 2) >= R.headA * A && s * (w[2].p - w[0].p) > 0 && s * (w[2].p - w[4].p) > 0) { const l = w[2].i - w[0].i, r = w[4].i - w[2].i; if (max(l, r) / min(l, r) > R.ratio) continue; fam = top ? 'head and shoulders' : 'inverse head and shoulders'; nm = top ? 'Head and shoulders' : 'Inverse head and shoulders'; }
      else if (max(...outer.map((x) => x.p)) - min(...outer.map((x) => x.p)) <= R.sameA * A) { fam = top ? 'triple top' : 'triple bottom'; nm = top ? 'Triple top' : 'Triple bottom'; } else continue;
      const i0 = w[0].i; if (i0 < R.priorBars) continue; const pr = hiLo(ctx, i0 - R.priorBars, i0), move = top ? w[0].p - pr.low : pr.high - w[0].p; if (move < R.priorA * A) continue;
      const neck = inner.length === 1 ? flatLine(inner[0].p) : fit(inner.map((x) => x.i), inner.map((x) => x.p)), z = inner[inner.length - 1].i; let broken = false; for (let i = z + 1; i < n && !broken; i++) if (-s * (ctx.c[i] - at(neck, i)) > B) broken = true; if (broken || at(neck, n) <= 0) continue;
      const ext = s * max(...outer.map((x) => s * x.p)); if (found.some((f) => f.A.length > k && w.filter((x) => f.A.some((y) => y.i === x.i)).length >= 2)) { add({ fam, name: nm, dir: -s, scale: 'linear', A: w, from: i0, trig: [T(-s, neck, 'neckline', 'linear')], fail: T(s, flatLine(ext), 'outer extreme', 'linear'), touches: outer.length, ev: { priorAtr: move / A }, hiddenBy: 'larger reversal on the same swings' }); continue; }
      const f = { fam, name: nm, dir: -s, scale: 'linear', A: w, from: i0, [top ? 'lo' : 'up']: neck, trig: [T(-s, neck, 'neckline', 'linear')], fail: T(s, flatLine(ext), 'outer extreme', 'linear'), touches: outer.length, path: w.map((x) => D(x.i, x.p)), ev: { priorAtr: move / A } }; found.push(f); add(f); }
    // W base: second low modestly below the first after an advance; triggers above the central high
    for (const sw of [sX, sI]) { const w = sw.slice(-4); if (w.length < 4 || w[0].kind !== 'H') continue; const [a, x, m, y] = w, drop = a.p - x.p; if (n - 1 - y.i > 40 || y.p > x.p || x.p - y.p > A || m.p - x.p < drop / 2 || m.p >= a.p || a.i < 20) continue;
      const pr = hiLo(ctx, max(0, a.i - 60), a.i); if (a.p / pr.low - 1 < cfg.flat.advance) continue; let br = false; for (let i = m.i + 1; i < n && !br; i++) if (ctx.c[i] - m.p > B) br = true; if (br) continue;
      add({ fam: 'w base', name: 'W base', dir: 1, scale: 'linear', A: w, from: a.i, up: flatLine(m.p), trig: [T(1, flatLine(m.p), 'central high', 'linear')], fail: T(-1, flatLine(y.p), 'second low', 'linear'), touches: 2, path: w.map((z) => D(z.i, z.p)), ev: { depth: 1 - y.p / a.p, advance: a.p / pr.low - 1, overhead: a.p } }); break; } }
  // ---- diamond: widens, then narrows, over eight alternating swings
  for (const sw of [sX, sI]) { const w = sw.slice(-8); if (w.length < 8 || w[7].i - w[0].i < 16 || n - 1 - w[7].i > 40) continue; const hs = w.filter((x) => x.kind === 'H'), ls = w.filter((x) => x.kind === 'L');
    if (!(hs[1].p - hs[0].p > E && hs[1].p - hs[2].p > E && hs[2].p - hs[3].p > E && ls[0].p - ls[1].p > E && ls[2].p - ls[1].p > E && ls[3].p - ls[2].p > E)) continue;
    const up = fit(hs.slice(2).map((x) => x.i), hs.slice(2).map((x) => x.p)), lo = fit(ls.slice(2).map((x) => x.i), ls.slice(2).map((x) => x.p)), wid = (i) => hs[i].p - ls[i].p; if (at(up, n) - at(lo, n) <= B || wid(1) <= max(wid(0), wid(3))) continue; if (w[0].i < 20) continue;
    let br = false; for (let i = max(hs[2].i, ls[2].i); i < n && !br; i++) if (ctx.c[i] - at(up, i) > B || at(lo, i) - ctx.c[i] > B) br = true; if (br) continue; const mv = ctx.c[w[0].i] - ctx.c[w[0].i - 20]; if (abs(mv) < 2 * A) continue;
    const ap = up.m < lo.m ? (lo.q - up.q) / (up.m - lo.m) : null; add({ fam: 'diamond', name: mv > 0 ? 'Diamond after a rise' : 'Diamond after a fall', scale: 'linear', A: w, from: w[0].i, up, lo, railFrom: min(hs[2].i, ls[2].i), apex: ap, outline: [...hs, ...[...ls].reverse()].map((x) => D(x.i, x.p)), trig: [T(1, up, 'upper right side', 'linear'), T(-1, lo, 'lower right side', 'linear')], touches: 8, ev: { priorAtr: mv / A } }); break; }
  // ---- rounded turns: quadratic close fit against a straight line and a V
  { const R = cfg.curve; for (const N of R.windows) { const s = n - N; if (s < 20) continue; const x2 = [], ys = []; for (let i = 0; i < N; i++) { x2.push((2 * i / (N - 1) - 1) ** 2); ys.push(ctx.c[s + i]); }
    const f = fit(x2, ys); if (!f || abs(f.m) < R.depthA * A || min(f.q, f.q + f.m) <= 0) continue; if (abs(mean(ys.slice(0, 4)) - mean(ys.slice(-4))) > R.edgeA * A) continue; const my = mean(ys); let q = 0, tot = 0; for (let i = 0; i < N; i++) { q += (ys[i] - at(f, x2[i])) ** 2; tot += (ys[i] - my) ** 2; } const r2 = 1 - q / tot; if (!(r2 >= R.r2)) continue;
    const xs = ys.map((_, i) => i), ln = fit(xs, ys), av = xs.map((i) => abs(2 * i / (N - 1) - 1)), vf = fit(av, ys), sse = (g, z) => ys.reduce((a, y, i) => a + (y - at(g, z[i])) ** 2, 0); if (q >= sse(ln, xs) || q >= sse(vf, av)) continue; // a V explains it better: not rounded
    const up = f.m > 0, hi = max(...ys), lo = min(...ys), dep = hi - lo, share = ys.filter((y) => (up ? y <= lo + dep / 4 : y >= hi - dep / 4)).length / N; if (share < R.lowShare) continue; const s1 = up ? 1 : -1, prior = s1 * (ctx.c[s - 20] - ctx.c[s]); if (prior < R.priorA * A) continue;
    const edge = [...ctx.bars.slice(s, s + 8), ...ctx.bars.slice(n - 8, n)], rim = up ? max(...edge.map((b) => b.h)) : min(...edge.map((b) => b.l)), vi = s + ys.indexOf(up ? lo : hi), sauc = up && share >= R.saucerShare, mk = (i, k) => ({ kind: k, i, p: ctx.c[i], date: ctx.bars[i].date, ki: n - 1, known: ctx.bars[n - 1].date });
    add({ fam: sauc ? 'saucer' : up ? 'rounded bottom' : 'rounded top', name: sauc ? 'Saucer (long flat low)' : up ? 'Rounded bottom' : 'Rounded top', dir: s1, scale: 'linear', A: [mk(s, up ? 'H' : 'L'), mk(vi, up ? 'L' : 'H'), mk(n - 1, up ? 'H' : 'L')], from: s, curve: { n: N, a: f.q, b: f.m }, trig: [T(s1, flatLine(rim), up ? 'rim' : 'support', 'linear')], fail: T(-s1, flatLine(up ? min(...ctx.l.slice(s, n)) : max(...ctx.h.slice(s, n))), up ? 'base low' : 'top high', 'linear'), touches: 2, ev: { r2, lowShare: share, windowBars: N, priorAtr: prior / A } }); break; } }
  // ---- cups, with and without a handle; internal swings allowed
  { const K = cfg.cup, hs = [...pivotsAt(ctx, cfg.swing.external.k, n, cfg.lookback), ...ps].filter((x) => x.kind === 'H').sort((a, b) => a.i - b.i).filter((x, i, a) => !i || a[i - 1].i !== x.i); let got = null;
    for (const y of hs.slice(-4).reverse()) { if (got) break; for (const a of hs) { const span = y.i - a.i; if (span < K.span[tf]) break; if (a.i < 10) continue; const rim = max(a.p, y.p), w = hiLo(ctx, a.i, y.i + 1), dep = rim - w.low; if (dep < 2 * A || dep / rim > K.depthMax || abs(a.p - y.p) > dep * K.rimGap) continue;
      let ok = true, li = a.i, low = 0; for (let i = a.i; i <= y.i; i++) { if (ctx.l[i] === w.low) li = i; if (ctx.l[i] <= w.low + dep / 4) low++; if (i > a.i && i < y.i && ctx.c[i] > min(a.p, y.p) + E) { ok = false; break; } } if (!ok || low < span * K.lowShare) continue; const pos = (li - a.i) / span; if (pos < 0.2 || pos > 0.8) continue;
      const pr = hiLo(ctx, max(0, a.i - span), a.i); if (a.p / pr.low - 1 < K.advance) continue; const xs = [], ys = []; for (let i = a.i; i <= y.i; i++) { xs.push((2 * (i - a.i) / span - 1) ** 2); ys.push(ctx.c[i]); } const f = fit(xs, ys), my = mean(ys), tot = ys.reduce((s, v) => s + (v - my) ** 2, 0), q = ys.reduce((s, v, i) => s + (v - at(f, xs[i])) ** 2, 0); if (f.m <= 0 || 1 - q / tot < 0.5) continue;
      let br = false; for (let i = y.i + 1; i < n && !br; i++) if (ctx.c[i] > y.p + B) br = true; if (br) continue; const hb = n - 1 - y.i, hl = hb > 0 ? hiLo(ctx, y.i + 1, n) : null; if (hl && hl.low < w.low + dep / 2) continue; const handle = hb >= K.handle[tf] && hb <= span / 2 && y.p - hl.low >= E; if (!handle && hb > span / 2) continue;
      const cv = avgVol(ctx, a.i, y.i + 1), hv = handle ? avgVol(ctx, y.i + 1, n) : null, L = { kind: 'L', i: li, p: w.low, date: ctx.bars[li].date, ki: min(n - 1, li + 3), known: ctx.bars[min(n - 1, li + 3)].date }, trig = handle ? y.p : rim;
      got = { fam: handle ? 'cup with handle' : 'cup', name: handle ? 'Cup with handle' : 'Cup (no handle)', dir: 1, scale: 'linear', A: [a, L, y], from: a.i, curve: { from: a.i, n: span + 1, a: f.q, b: f.m }, trig: [T(1, flatLine(trig), handle ? 'handle high' : 'higher rim', 'linear')], fail: T(-1, flatLine(handle ? hl.low : w.low + dep / 2), handle ? 'handle low' : 'middle of the cup', 'linear'), touches: 2, ev: { depth: dep / rim, rim, handleBars: handle ? hb : 0, handleVolume: cv && hv ? hv / cv : null, overhead: a.p > trig ? a.p : null, r2: 1 - q / tot }, con: [...(handle && cv && hv && hv >= cv ? ['Volume did not ease in the handle'] : []), ...(a.p > trig + E ? ['The older left rim is still overhead'] : [])] }; break; } }
    if (got) add(got); }
  // ---- flat base, base on base, stacked ranges, high tight flag
  { const F = cfg.flat, wide = tf === 'D' ? 2 : 1, slow = ctx.sma(tf === 'D' ? 50 : tf === 'W' ? 10 : 5); let flatDone = false, stackDone = false;
    const mk = (i, k, p) => ({ kind: k, i, p, date: ctx.bars[i].date, ki: i, known: ctx.bars[i].date });
    const ends = (i, j, z) => { const v = []; for (let x = i; x < j; x++) if (ctx.h[x] >= z.high - E && (!v.length || x - v[v.length - 1] > wide)) v.push(x); return v; };
    for (const k of F[tf]) { const i = n - k; if (i < k) continue; const z = hiLo(ctx, i, n); if (z.depth > F.depth) continue; const pr = hiLo(ctx, i - k, i), adv = ctx.c[i - 1] / ctx.c[i - k] - 1, v = ends(i, n, z), li = ctx.l.indexOf(z.low, i);
      const base = { dir: 1, scale: 'linear', from: i, up: flatLine(z.high), lo: flatLine(z.low), box: 1, trig: [T(1, flatLine(z.high), 'base high', 'linear')], fail: T(-1, flatLine(z.low), 'base low', 'linear') };
      if (!flatDone && adv >= F.advance && abs(ctx.c[i] - ctx.c[n - 1]) <= (z.high - z.low) * F.drift && v.length >= 2 && slow[i] != null && slow[i] > (slow[max(0, i - k)] ?? Infinity) * 0.999 && ctx.c[n - 1] > slow[i]) { flatDone = true; add({ ...base, fam: 'flat base', name: 'Flat base', A: [mk(i, 'S', ctx.c[i]), ...v.slice(0, 5).map((x) => mk(x, 'H', ctx.h[x])), mk(li, 'L', z.low)], touches: v.length, ev: { depth: z.depth, advance: adv, bars: k }, con: tf === 'M' ? ['Monthly flat bases are exploratory only'] : [] }); }
      if (!stackDone && pr.depth <= F.depth && z.low > pr.high && z.high / pr.high <= 1.2) { stackDone = true; add({ ...base, fam: 'stacked ranges', name: 'Stacked ranges', from: i - k, boxes: [[i - k, i - 1, pr.low, pr.high], [i, n - 1, z.low, z.high]], A: [mk(i - k, 'S', ctx.c[i - k]), mk(i, 'S', ctx.c[i]), mk(li, 'L', z.low)], touches: v.length, ev: { depth: z.depth, firstDepth: pr.depth, bars: k } }); }
      if (!stackDone && v.length >= 2) for (let g = i; g >= max(k + 1, i - (tf === 'D' ? 15 : 3)); g--) { const f = hiLo(ctx, g - k, g); if (f.depth > F.depth || ctx.c[g] <= f.high + B || ctx.c[g - 1] > f.high + B) continue; if (z.low < f.high * 0.97 || z.high / f.high > 1.2) continue; stackDone = true; add({ ...base, fam: 'base on base', name: 'Base on base', from: g - k, boxes: [[g - k, g - 1, f.low, f.high], [i, n - 1, z.low, z.high]], A: [mk(g - k, 'S', ctx.c[g - k]), mk(g, 'H', ctx.h[g]), mk(li, 'L', z.low)], touches: v.length, ev: { depth: z.depth, firstDepth: f.depth, firstBreak: ctx.bars[g].date, bars: k } }); break; } }
    if (cfg.htf[tf]) for (const k of cfg.htf[tf][1]) { const H = cfg.htf, span = H[tf][0], i = n - k; if (i < span) continue; const p1 = ctx.c[i - 1], gain = p1 / ctx.c[i - span] - 1; if (gain < H.gain) continue; const z = hiLo(ctx, i, n); if (z.depth > H.depth || z.low < p1 * H.hold) continue; let bad = 0, lock = 0; for (let x = i - span + 1; x < n; x++) { if (ctx.c[x] / ctx.c[x - 1] - 1 > H.jump * (tf === 'W' ? 2 : 1)) bad++; if (ctx.h[x] === ctx.l[x]) lock++; } if (bad || lock > 2) continue; const cap = max(z.high, ctx.h[i - 1]);
      add({ fam: 'high tight flag', name: 'High tight flag', dir: 1, scale: 'linear', from: i - 1, up: flatLine(cap), lo: flatLine(z.low), box: 1, pole: [D(i - span, ctx.c[i - span]), D(i - 1, p1)], A: [mk(i - span, 'S', ctx.c[i - span]), mk(i - 1, 'H', ctx.h[i - 1]), mk(ctx.l.indexOf(z.low, i), 'L', z.low)], trig: [T(1, flatLine(cap), 'flag high', 'linear')], fail: T(-1, flatLine(z.low), 'flag low', 'linear'), touches: 2, ev: { gain, depth: z.depth, bars: k } }); break; } }
  // ---- contraction structure: 2 to 6 shrinking pullbacks. Descriptive only; the VCP page keeps its own decision.
  { const C = cfg.contraction, sw = sI.length && sI[sI.length - 1].kind === 'H' ? sI.slice(0, -1) : sI, legs = []; for (let j = sw.length - 1; j >= 1 && legs.length < C.max; j -= 2) { const h = sw[j - 1], l = sw[j]; if (l.kind !== 'L' || h.kind !== 'H') break; const d = 1 - l.p / h.p; if (legs.length && !(d > legs[0].d && l.p < legs[0].l.p)) break; legs.unshift({ h, l, d }); }
    if (legs.length >= C.min) { const z = legs[legs.length - 1], hiP = max(...legs.map((x) => x.h.p)), i0 = legs[0].h.i, s150 = ctx.sma(tf === 'D' ? 150 : tf === 'W' ? 30 : 7), ref = s150[n - 1], old = s150[max(0, n - 21)];
      let br = false; for (let i = z.h.i + 1; i < n && !br; i++) if (ctx.c[i] - z.h.p > B) br = true;
      if (!br && z.h.p >= C.nearTop * hiP && z.d <= C.finalDepth && ref != null && old != null && last > ref && ref > old && n - 1 - z.l.i <= 30) { const all = avgVol(ctx, i0, n), end = avgVol(ctx, max(i0, n - 5), n), dry = all && end ? end / all : null; add({ fam: 'contraction', name: `Contracting base, ${legs.length} pullbacks`, dir: 1, scale: 'linear', from: i0, up: flatLine(z.h.p), A: legs.flatMap((x) => [x.h, x.l]), path: legs.flatMap((x) => [D(x.h.i, x.h.p), D(x.l.i, x.l.p)]), trig: [T(1, flatLine(z.h.p), 'last local high', 'linear')], fail: T(-1, flatLine(z.l.p), 'last pullback low', 'linear'), touches: legs.length, ev: { depths: legs.map((x) => x.d), dryUp: dry, overhead: hiP > z.h.p + E ? hiP : null }, con: [...(dry == null ? [] : dry >= C.dry ? ['Volume has not dried up (' + dry.toFixed(2) + ' of the base average)'] : []), ...(hiP > z.h.p + E ? ['A higher peak in this base is still overhead'] : [])], note: 'Structural evidence only. The VCP page keeps its own rules and decision.' }); } } }
  // ---- IPO base: needs a verified listing date
  ipoBase();
  // ---- horizontal zones
  clusterZones(ps, E, last, cfg.zone.nearest).forEach((z) => add({ fam: 'zone', name: 'Price zone', scale: 'linear', A: z.hits, from: z.hits[0].i, zone: [z.low, z.high], role: z.role, trig: [], touches: z.hits.length }));
  return out;
}
export const PATTERN_NAMES = PATTERN;
