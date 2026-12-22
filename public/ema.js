/* WaveFolio EMA radar: where price stands against its 21 / 50 / 100 / 200-period exponential moving averages
   on daily, weekly and monthly candles. Being near an average is a place to look, not a signal: nothing here
   says an average "will" hold. Settled closing candles only. Used by the build script and by the browser. */
(function (root) {
  'use strict';
  const VERSION = 'WaveFolio EMA radar v1.0';
  const PERIODS = [21, 50, 100, 200], TFS = ['1d', '1wk', '1mo'], TFN = { '1d': 'Daily', '1wk': 'Weekly', '1mo': 'Monthly' }, TFU = { '1d': 'day', '1wk': 'week', '1mo': 'month' };
  const DEF = { pct: 1.5, atr: 0.75 }; // default "near" zone: within 1.5% of the average, or within 0.75 ATR of it
  // look-back for counting earlier touches, and how long an earlier touch is given to show its result
  const LOOK = { '1d': 250, '1wk': 104, '1mo': 60 }, LOOKN = { '1d': '12 months', '1wk': '2 years', '1mo': '5 years' }, AFTER = 20;

  // EMA seeded with the simple average of the first n closes; k = 2 / (n + 1)
  function ema(b, n) {
    const out = new Array(b.length).fill(null); if (b.length < n) return out;
    let s = 0; for (let i = 0; i < n; i++) s += b[i].c; let e = s / n; out[n - 1] = e; const k = 2 / (n + 1);
    for (let i = n; i < b.length; i++) { e = b[i].c * k + e * (1 - k); out[i] = e; }
    return out;
  }
  // Average true range, Wilder smoothing, 14 candles
  function atr(b, n = 14) {
    const out = new Array(b.length).fill(null); if (b.length < n + 1) return out;
    let s = 0; for (let i = 1; i < b.length; i++) {
      const tr = Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
      if (i <= n) { s += tr; if (i === n) out[i] = s / n; } else out[i] = (out[i - 1] * (n - 1) + tr) / n;
    }
    return out;
  }

  const STATES = {
    AA: ['Approaching EMA from above', 'watch'], TA: ['Testing EMA from above', 'watch'], BO: ['Bounced from EMA', 'bull'], RB: ['Reclaimed EMA after breakdown', 'bull'],
    BR: ['Below EMA and rejecting', 'bear'], BK: ['Breaking below EMA', 'bear'], AB: ['Approaching EMA from below', 'watch'], TB: ['Testing EMA from below', 'watch'],
    RU: ['Reclaimed EMA from below', 'bull'], CO: ['Consolidating around EMA', 'neutral'], SC: ['EMA slope conflict', 'neutral'],
    FA: ['Above EMA, not near it', 'neutral'], FB: ['Below EMA, not near it', 'neutral'], INS: ['Insufficient data', 'neutral'],
  };
  const CODES = Object.keys(STATES);
  const EVENTS = { BO: 1, RB: 1, RU: 1, BK: -1, BR: -1 }; // states that are logged as EMA setups, with their direction

  /* One EMA on one chart. Returns the latest values, the touches of the look-back window with what followed each, and the state.
     A "touch" is a candle whose high-low range reaches the average (within a quarter of an ATR). Touches less than 4 candles apart are one touch.
     What followed: "held" if the close then moved 1.5 ATR away on the side it came from before closing 1 ATR beyond the other side
     within 20 candles; "gave way" if the opposite happened first; "unclear" otherwise. */
  function analyze(b, n, tf, o) {
    o = Object.assign({}, DEF, o || {});
    const L = b.length - 1;
    if (b.length < n + 20) return { ok: false, st: 'INS', need: n + 20, have: b.length };
    const E = ema(b, n), A = atr(b), e = E[L], a = A[L], c = b[L].c;
    if (!(e > 0) || !(a > 0)) return { ok: false, st: 'INS', need: n + 20, have: b.length };
    const dist = (c - e) / e * 100, atrd = Math.abs(c - e) / a;
    const k = Math.min(10, L - (n - 1)), slopeA = (e - E[L - k]) / a, slopePct = (e / E[L - k] - 1) * 100, sl = slopeA > 0.3 ? 1 : slopeA < -0.3 ? -1 : 0;
    const near = Math.abs(dist) <= o.pct || atrd <= o.atr;
    const touch = (i) => E[i] != null && A[i] != null && b[i].l <= E[i] + 0.25 * A[i] && b[i].h >= E[i] - 0.25 * A[i];
    // earlier touches
    const from = Math.max(n + 5, L - (LOOK[tf] || 250)), ev = [];
    for (let i = from; i <= L; i++) if (touch(i)) { const last = ev[ev.length - 1]; if (last && i - last.e <= 3) last.e = i; else ev.push({ s: i, e: i }); }
    let held = 0, gave = 0, unclear = 0;
    for (const t of ev) {
      let sum = 0, m = 0; for (let j = Math.max(0, t.s - 5); j < t.s; j++) if (E[j] != null) { sum += b[j].c - E[j]; m++; }
      t.side = m && sum >= 0 ? 1 : -1; const at = A[t.e];
      if (L - t.e < 3) { t.r = 'open'; continue; }
      t.r = 'unclear';
      for (let j = t.e + 1; j <= Math.min(L, t.e + AFTER); j++) { const d = (b[j].c - E[j]) * t.side; if (d >= 1.5 * at) { t.r = 'held'; break; } if (d <= -1 * at) { t.r = 'gave'; break; } }
      if (t.r === 'held') held++; else if (t.r === 'gave') gave++; else if (L - t.e >= AFTER) unclear++; else t.r = 'open';
    }
    const prevT = ev.filter((t) => t.r !== 'open'), lastT = ev[ev.length - 1], since = lastT ? L - lastT.e : null;
    let vs = 0, vn = 0; for (let i = Math.max(0, L - 20); i < L; i++) if (b[i].v > 0) { vs += b[i].v; vn++; }
    const vr = vn >= 5 && b[L].v > 0 ? b[L].v / (vs / vn) : null;
    // state
    const sg = (i) => (b[i].c > E[i] ? 1 : -1), side = sg(L);
    let crosses = 0; for (let i = Math.max(n, L - 14); i <= L; i++) if (sg(i) !== sg(i - 1)) crosses++;
    let xi = -1; for (let i = L; i > L - 5 && i > n; i--) if (sg(i) !== sg(i - 1)) { xi = i; break; }
    let tRecent = -1; for (let i = L; i > L - 6 && i >= n; i--) if (touch(i)) { tRecent = i; break; }
    const shrinking = L >= n + 3 && Math.abs(c - e) < Math.abs(b[L - 3].c - E[L - 3]);
    let st;
    if (crosses >= 3) st = 'CO';
    else if (xi >= 0 && side === 1) { let run = 0; for (let i = xi - 1; i >= n && sg(i) === -1; i--) run++; st = run <= 20 ? 'RB' : 'RU'; }
    else if (xi >= 0 && side === -1) st = 'BK';
    else if (side === 1) st = tRecent >= 0 && tRecent < L && c - e >= 0.5 * a && atrd <= 3 && c > b[tRecent].c ? 'BO' : touch(L) ? 'TA' : near ? (shrinking ? 'AA' : since != null && since <= 10 ? 'BO' : 'AA') : 'FA';
    else st = tRecent >= 0 && tRecent < L && e - c >= 0.5 * a && atrd <= 3 && c < b[tRecent].c ? 'BR' : touch(L) ? 'TB' : near ? (shrinking ? 'AB' : since != null && since <= 10 ? 'BR' : 'AB') : 'FB';
    const conflict = ((st === 'TA' || st === 'AA' || st === 'BO') && sl === -1) || ((st === 'TB' || st === 'AB' || st === 'BR') && sl === 1);
    if (conflict && (st === 'TA' || st === 'AA' || st === 'TB' || st === 'AB')) st = 'SC';
    return { ok: true, n, tf, ema: e, atr: a, close: c, dist, atrd, slopeA, slopePct, sl, near, st, conflict, since, touches: prevT.length, held, gave, unclear, vr, side, t: b[L].t };
  }

  // All twelve averages of a stock. charts = { '1d': bars, '1wk': bars, '1mo': bars }
  function all(charts, o) {
    const out = {}; for (const tf of TFS) out[tf] = PERIODS.map((n) => (charts[tf] && charts[tf].length ? analyze(charts[tf], n, tf, o) : { ok: false, st: 'INS', need: n + 20, have: 0 }));
    return out;
  }

  // Compact row for the data file: [ema, dist %, ATR distance, slope in ATR per 10 candles, state index, candles since last touch, earlier touches, held, gave way, volume ratio]
  const r = (v, d) => (v == null || !isFinite(v) ? null : +v.toFixed(d));
  const pack = (x) => (!x || !x.ok ? 0 : [r(x.ema, 2), r(x.dist, 2), r(x.atrd, 2), r(x.slopeA, 2), CODES.indexOf(x.st), x.since, x.touches, x.held, x.gave, r(x.vr, 2)]);
  const unpack = (a, n, tf) => (!a ? { ok: false, st: 'INS', n, tf } : { ok: true, n, tf, ema: a[0], dist: a[1], atrd: a[2], slopeA: a[3], sl: a[3] > 0.3 ? 1 : a[3] < -0.3 ? -1 : 0, st: CODES[a[4]], since: a[5], touches: a[6], held: a[7], gave: a[8], vr: a[9], side: a[1] >= 0 ? 1 : -1 });

  // How many of the twelve averages price is near, and across how many timeframes
  function confluence(byTf, o) {
    o = Object.assign({}, DEF, o || {}); const near = [];
    for (const tf of TFS) for (const x of byTf[tf] || []) if (x && x.ok && (Math.abs(x.dist) <= o.pct || x.atrd <= o.atr)) near.push(x);
    const tfs = new Set(near.map((x) => x.tf)).size;
    // labels describe proximity only: being near several averages says nothing about whether they will hold
    const label = !near.length ? null : tfs >= 3 ? 'Near an EMA on all 3 timeframes' : tfs === 2 ? 'Near an EMA on 2 timeframes' : near.length >= 2 ? 'Near several EMAs, one timeframe' : 'Near one EMA';
    return { n: near.length, tfs, label, score: !near.length ? 0 : tfs >= 3 ? 100 : tfs === 2 ? 75 : near.length >= 2 ? 50 : 25, near };
  }

  // One plain sentence about one average. Never says an average will hold.
  function sentence(x) {
    if (!x || !x.ok) return 'Not enough price history for this average.';
    const sl = x.sl === 1 ? 'rising' : x.sl === -1 ? 'falling' : 'flat', nm = `${x.n}-${TFU[x.tf]} EMA`;
    const hist = x.touches ? ` It has touched this average ${x.touches} time${x.touches > 1 ? 's' : ''} in the last ${LOOKN[x.tf]}: held ${x.held}, gave way ${x.gave}${x.touches - x.held - x.gave ? `, unclear ${x.touches - x.held - x.gave}` : ''}.` : ` No earlier touch in the last ${LOOKN[x.tf]}.`;
    return `Price is ${x.atrd.toFixed(2)} ATR (${Math.abs(x.dist).toFixed(1)}%) ${x.dist >= 0 ? 'above' : 'below'} the ${sl} ${nm}.${hist}`;
  }

  // Market-cap cohorts (Rs crore) and liquidity tiers (average daily traded value, Rs crore, 20 sessions)
  const COHORTS = [[0, 100, '₹0–100 Cr'], [100, 500, '₹100–500 Cr'], [500, 1000, '₹500–1,000 Cr'], [1000, 5000, '₹1,000–5,000 Cr'], [5000, 10000, '₹5,000–10,000 Cr'], [10000, 50000, '₹10,000–50,000 Cr'], [50000, Infinity, 'Above ₹50,000 Cr']];
  const cohort = (mc) => (mc == null || !isFinite(mc) ? -1 : COHORTS.findIndex(([a, z]) => mc >= a && mc < z));
  const LIQ = [[50, 'High', 100], [5, 'Medium', 80], [1, 'Low', 40], [0, 'Very low', 10]]; // same grades as the stock page's risk card
  const liq = (adv) => (adv == null || !isFinite(adv) ? { i: -1, label: 'Unknown', score: null } : (() => { const i = LIQ.findIndex(([a]) => adv >= a); return { i, label: LIQ[i][1], score: LIQ[i][2] }; })());
  // Groups used in the performance tables. Core-investable needs both size and trading volume.
  const group = (mc, adv) => ({ core: mc >= 1000 && adv >= 1, micro: mc != null && mc < 500, multi: mc >= 100 && mc < 5000 });
  const sample = (n) => (n < 20 ? 'Insufficient sample' : n < 50 ? 'Preliminary' : n < 100 ? 'Moderate evidence' : 'Stronger evidence');

  const api = { VERSION, PERIODS, TFS, TFN, TFU, DEF, LOOKN, STATES, CODES, EVENTS, COHORTS, LIQ, ema, atr, analyze, all, pack, unpack, confluence, sentence, cohort, liq, group, sample };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EMAR = api;
})(typeof window !== 'undefined' ? window : globalThis);
