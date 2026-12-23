/* WaveFolio: adapter between a SELECTED count on real settled candles and the WaveAudit diagnostics.
   Diagnostic layer only. It never changes a count, a verdict, a rank or a signal, and it never searches for a new count.
   Everything here is measured from the candles that were on the page at the as-of bar; nothing later is read.
   Prices go to WaveAudit as whole paise (price x 100, rounded) so ratios are compared on integers.
   Course-derived checks are labelled as a separate layer; no course wording is reproduced. */
(function (root) {
  'use strict';
  const WA = () => root.WaveAudit;
  const U = (x) => Math.round(x * 100); // rupees -> paise
  const iso = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
  const KINDS = { '0,A,B,C': 'ABC', '0,1,2,3,4,5': 'Impulse', '0,W,X,Y': 'WXY', '0,W,X,Y,X,Z': 'WXYXZ' };
  const UNSUPPORTED = /triangle|terminal|diametric|symmetrical|diagonal/i;

  // Vertical coverage of a leg: highest high minus lowest low over its candles, both end candles included.
  function coverage(bars, i0, i1) {
    let h = -Infinity, l = Infinity;
    for (let i = i0; i <= i1; i++) { const b = bars[i]; if (!b || !(b.h > 0) || !(b.l > 0)) return null; h = Math.max(h, b.h); l = Math.min(l, b.l); }
    const c = U(h) - U(l); return c > 0 ? c : null;
  }
  // First bar after `from` (up to the as-of bar) on which price had fully returned to `level`.
  function firstReturn(bars, from, level, up, asOf) {
    for (let j = from + 1; j <= asOf; j++) { const b = bars[j]; if (up ? b.h >= level : b.l <= level) return j; }
    return null;
  }
  // The move that ENDED at pivot k of a pivot list: how long it took to form and how long price took to retrace all of it.
  function segmentTiming(bars, piv, k, asOf) {
    const a = piv[k - 1], z = piv[k]; if (!a || !z || z.i <= a.i) return null;
    const formed = z.i - a.i, up = z.p < a.p; // a move DOWN into z is retraced by a rise back to a.p
    const ret = firstReturn(bars, z.i, a.p, up, asOf), elapsed = asOf - z.i;
    const returned = ret == null ? null : ret - z.i;
    let state;
    if (returned != null) state = returned < formed ? 'Faster' : returned === formed ? 'Equal time' : 'Slower';
    else state = elapsed < formed ? 'Pending' : 'Expired';
    return { from: a, to: z, formed, returned, returnBar: ret, elapsed, state, strict: state === 'Faster', inclusive: state === 'Faster' || state === 'Equal time' };
  }
  // Point zero over historically knowable same-size swings: the last move that was fully retraced sooner than it formed.
  // Reported twice: strictly sooner, and with equal time allowed (the looser reading), so the difference is visible.
  function pointZero(bars, pivots, p0, asOf) {
    if (!Array.isArray(pivots) || pivots.length < 2) return { state: 'Unknown', why: 'No confirmed swing list at this size.' };
    const piv = pivots.filter((x) => x.i <= asOf);
    const at = piv.findIndex((x) => x.i === p0.i);
    const own = at > 0 ? segmentTiming(bars, piv, at, asOf) : null;
    let strict = null, incl = null;
    for (let k = 1; k < piv.length; k++) { const s = segmentTiming(bars, piv, k, asOf); if (!s) continue; if (s.strict) strict = s; if (s.inclusive) incl = s; }
    return { state: own ? own.state : 'Unknown', own, strict, incl, why: own ? '' : at === 0 ? 'The count starts at the first swing on the chart, so the preceding move is not on it.' : 'The start of this count is not a pivot of the base swing list (the count was found on a finer swing size), so the preceding same-degree move is not measured.',
      sameOrigin: !!(strict && incl && strict.to.i === incl.to.i), strictIsCount: !!(strict && strict.to.i === p0.i), inclIsCount: !!(incl && incl.to.i === p0.i) };
  }
  // Line through two pivots; value at bar x in paise, and slope per bar.
  function lineAt(a, b, x) { return U(a.p) + (U(b.p) - U(a.p)) * (x - a.i) / (b.i - a.i); }
  function channel(bars, P, kind) {
    if (kind === 'ABC') {
      const [o, a, b, c] = P, slope = (b.p - o.p) / (b.i - o.i), off = U(a.p) - lineAt(o, b, a.i);
      let wick = 0, body = 0, out = 0; const tol = 0.0025;
      for (let i = o.i; i <= c.i; i++) { const x = bars[i], base = lineAt(o, b, i) / 100, par = base + off / 100;
        const lo = Math.min(base, par), hi = Math.max(base, par);
        if (Math.abs(x.l / lo - 1) <= tol || Math.abs(x.h / hi - 1) <= tol) wick++;
        if (Math.abs(Math.min(x.o, x.c) / lo - 1) <= tol || Math.abs(Math.max(x.o, x.c) / hi - 1) <= tol) body++;
        if (x.c > hi * (1 + tol) || x.c < lo * (1 - tol)) out++; }
      return { name: '0–B line with a parallel through A', slope, slopePct: slope / o.p, width: Math.abs(off) / 100, wick, body, out, tol, n: c.i - o.i + 1 };
    }
    if (kind === 'Impulse') { const p2 = P[2], p4 = P[4], slope = (p4.p - p2.p) / (p4.i - p2.i); return { name: '2–4 line', slope, slopePct: slope / p2.p }; }
    return null;
  }
  // Impulse: 2–4 line broken within wave 5's own duration. A separate rule from the ABC monitor; never the ABC helper.
  function impulseLine(bars, P, asOf, mode) {
    const p2 = P[2], p4 = P[4], p5 = P[5], n = p5.i - p4.i, up = p5.p > p4.p; let at = null, seen = 0;
    for (let i = p5.i + 1; i <= Math.min(asOf, p5.i + n); i++) { seen++; const x = bars[i], mark = mode === 'close' ? x.c : up ? x.l : x.h, ln = lineAt(p2, p4, i) / 100;
      if (at == null && (up ? mark < ln : mark > ln)) at = i; }
    return { at, state: at != null ? 'Met' : seen < n ? 'Pending' : 'Expired', deadline: p5.i + n, remaining: n - seen };
  }
  // Ichimoku 9/26/52 as context only. The cloud compared is the one VISIBLE at the as-of bar, i.e. built from data 26 bars earlier.
  function ichimoku(bars, asOf) {
    const mid = (i, n) => { if (i - n + 1 < 0) return null; let h = -Infinity, l = Infinity; for (let j = i - n + 1; j <= i; j++) { h = Math.max(h, bars[j].h); l = Math.min(l, bars[j].l); } return (h + l) / 2; };
    const cloud = (i) => { const s = i - 26; if (s < 0) return null; const t = mid(s, 9), k = mid(s, 26), b = mid(s, 52); if (t == null || k == null || b == null) return null; const a = (t + k) / 2; return { top: Math.max(a, b), bot: Math.min(a, b) }; };
    const now = cloud(asOf), was = cloud(asOf - 5);
    if (!now) return { state: 'Unknown', why: 'Needs at least 78 candles before the as-of bar (52 for the slow span, shown 26 bars forward).' };
    const c = bars[asOf].c, pos = c > now.top ? 'above' : c < now.bot ? 'below' : 'inside';
    const dist = (cl, x) => (cl > x.top ? cl / x.top - 1 : cl < x.bot ? 1 - cl / x.bot : 0);
    let move = 'not measured';
    if (was && bars[asOf - 5]) { const d0 = dist(bars[asOf - 5].c, was), d1 = dist(c, now); move = pos === 'inside' ? 'inside the cloud' : d1 > d0 + 0.002 ? 'moving away from the cloud' : d1 < d0 - 0.002 ? 'moving toward the cloud' : 'holding its distance from the cloud'; }
    return { state: pos, top: now.top, bot: now.bot, move };
  }

  // Main entry. `minimum` is elapsed intervals (0 = shipped baseline, no minimum).
  function build({ bars, pattern: p, pivots, tf = '1d', minimum = 0, quality }) {
    const out = { ok: false, tf, minimum, notes: [] };
    if (!WA()) { out.reason = 'Diagnostics module not loaded.'; return out; }
    if (!p || !Array.isArray(p.P) || !Array.isArray(bars) || !bars.length) { out.reason = 'No selected count.'; return out; }
    const asOf = bars.length - 1, P = p.P, labels = p.labels || [];
    out.pin = { method: p.method === 'NEO' ? 'NEoWave' : p.method === 'EW' ? 'Elliott Wave' : String(p.method || ''), degree: p.degree || '', pattern: p.name || '', timeframe: tf,
      pivots: P.map((x, k) => ({ label: labels[k] || String(k), bar: x.i, date: bars[x.i] ? iso(bars[x.i].t) : null, price: x.p, side: x.t })),
      asOfBar: asOf, asOfDate: iso(bars[asOf].t), swing: p.sw, rebuilt: ((quality || {}).repaired || []).map((x) => x.d), missing: (quality || {}).missing || [] };
    const key = labels.join(','), full = Object.keys(KINDS).find((k) => k === key) || null;
    const part = full ? null : Object.keys(KINDS).find((k) => k.startsWith(key + ',')) || null; // a count whose last swing is still forming
    const kind = full ? KINDS[full] : null;
    out.kind = kind; out.family = kind || (part ? KINDS[part] : null); out.unsupported = UNSUPPORTED.test(p.name || '') || !(kind || part);
    out.elliott = p.method === 'EW';
    // completed legs, measured directly (works for every pattern, finished or not)
    const done = P.filter((x) => x.i <= asOf);
    out.legs = done.slice(1).map((z, k) => { const a = done[k], d = z.i - a.i, name = (labels[k] || k) + '→' + (labels[k + 1] || k + 1), isX = labels[k + 1] === 'X';
      return { name, i0: a.i, i1: z.i, d0: iso(bars[a.i].t), d1: iso(bars[z.i].t), duration: d, inclusive: d + 1, move: U(z.p) - U(a.p), coverage: d > 0 ? coverage(bars, a.i, z.i) : null, sameBar: d <= 0, connector: isX,
        below: minimum > 0 && d < minimum && !isX, sparse: d > 0 && d <= 2 }; });
    out.unfinished = !!part && !UNSUPPORTED.test(p.name || '');
    if (out.unfinished) out.notes.push('The last swing of this count is not finished. It is left out of every test below and is not drawn.');
    out.screen = !out.legs.some((l) => l.below);
    if (out.legs.some((l) => l.sameBar)) { out.notes.push('Two pivots fall on the same candle. Their order cannot be told from this timeframe, so ratio and pattern tests are Unknown until finer data is checked.'); out.reason = 'Same-candle pivots.'; }
    // WaveAudit on the completed, supported shape
    if (kind && !out.unsupported && !out.legs.some((l) => l.sameBar)) {
      try {
        const cov = out.legs.map((l) => (l.coverage != null && l.coverage >= Math.abs(l.move) ? l.coverage : null));
        out.audit = WA().inspect({ kind, points: P.map((x) => ({ bar: x.i, price: U(x.p) })), minimum, coverage: cov });
        out.ok = true;
      } catch (e) { out.reason = String(e.message || e); }
    } else if (!out.reason) out.reason = out.unsupported ? 'This module has no dedicated checks for this pattern family (triangles, terminals, diametrics and symmetricals are not implemented here).' : 'The count is not complete, so the completed-pattern checks are not run.';
    // adjacent pairs on real coverage (computed here too, so unfinished and unsupported counts still get them)
    out.pairs = out.legs.slice(1).map((b, k) => { const a = out.legs[k]; if (a.sameBar || b.sameBar) return { pair: a.name + ' / ' + b.name, time: null, price: null, either: null, both: null };
      const time = WA().similarity(a.duration, b.duration), price = WA().similarity(a.coverage, b.coverage);
      return { pair: a.name + ' / ' + b.name, time, price, either: time && time.pass || price && price.pass ? true : price == null || time == null ? null : false, both: time && !time.pass ? false : price ? price.pass && !!time.pass : null }; });
    // B/A boundary zone: both hypotheses shown, none picked
    if (kind === 'ABC' && out.legs.length === 3 && !out.legs.some((l) => l.sameBar)) { const A = Math.abs(out.legs[0].move), B = Math.abs(out.legs[1].move), r = B / A;
      out.bOverA = { ratio: r, zone: r >= 0.618 * 0.96 && r <= 0.618 * 1.04, read: r < 0.618 * 0.96 ? 'zigzag range' : r > 0.618 * 1.04 ? 'flat range' : 'boundary zone: zigzag and flat are both open', bTime: out.legs[1].duration, aTime: out.legs[0].duration }; }
    out.pointZero = pointZero(bars, pivots, P[0], asOf);
    try { out.channel = kind && P.length === labels.length && !out.legs.some((l) => l.sameBar) ? channel(bars, P, kind) : null; } catch { out.channel = null; }
    // two-stage evidence
    const gap = out.pin.missing.length > 0;
    if (kind === 'ABC' && out.ok) {
      const c = P[3], post = bars.slice(c.i + 1).map((b, k) => ({ bar: c.i + 1 + k, high: U(b.h), low: U(b.l), close: U(b.c) }));
      const pts = P.map((x) => ({ bar: x.i, price: U(x.p) }));
      const run = (mode) => { if (gap) return { unknown: 'A session in the provider data has no candle, so the window cannot be counted without compressing it.' }; try { return WA().confirmABC(pts, post, mode); } catch (e) { return { unknown: String(e.message || e) }; } };
      out.confirm = { kind: 'ABC', close: run('close'), extreme: run('extreme'), window: out.legs[2].duration };
    } else if (kind === 'Impulse' && out.ok) {
      out.confirm = { kind: 'Impulse', close: gap ? { unknown: 'A session has no candle.' } : impulseLine(bars, P, asOf, 'close'), extreme: gap ? { unknown: 'A session has no candle.' } : impulseLine(bars, P, asOf, 'extreme'), window: P[5].i - P[4].i };
    }
    out.ichimoku = ichimoku(bars, asOf);
    out.dateOf = (i) => (bars[i] ? iso(bars[i].t) : null);
    return out;
  }
  // The swing list the count was found on: base swing size (ATR based, as the engine sets it) times the count's own multiple.
  function swings(NW, bars, tf, sw) {
    try { const cfg = NW.TF[tf] || NW.TF['1d'], atr = NW.atrPct(bars), thr = atr.map((a) => Math.max(cfg.min, (a || cfg.min / cfg.k) * cfg.k) * (sw || 1)); return NW.zigzag(bars, thr).piv; } catch { return null; }
  }
  const api = { build, swings, coverage, segmentTiming, pointZero, channel, impulseLine, ichimoku, KINDS };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.WFCourse = api;
})(typeof window !== 'undefined' ? window : globalThis);
