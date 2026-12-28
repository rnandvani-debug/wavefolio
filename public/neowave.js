// NEoWave live analyzer — rules from the neowave-analyst skill (Neely + course method).
// Works in the browser (window.NeoWave) and in Node (module.exports).
(function (root) {
  const TF = {
    '1d': { name: 'Daily', k: 2.5, min: 4 },
    '1wk': { name: 'Weekly', k: 1.6, min: 6 },
    '1mo': { name: 'Monthly', k: 1.2, min: 10 },
  };

  // ---------- indicators ----------
  function atrPct(b, n = 14) {
    const out = new Array(b.length).fill(null), tr = [];
    for (let i = 0; i < b.length; i++) {
      const pc = i ? b[i - 1].c : b[i].c;
      tr.push(Math.max(b[i].h - b[i].l, Math.abs(b[i].h - pc), Math.abs(b[i].l - pc)) / b[i].c * 100);
      if (i >= n) { let s = 0; for (let j = i - n + 1; j <= i; j++) s += tr[j]; out[i] = s / n; }
    }
    return out;
  }
  function ichimoku(b) {
    const n = b.length, mid = (i, p) => { if (i < p - 1) return null; let h = -Infinity, l = Infinity; for (let j = i - p + 1; j <= i; j++) { h = Math.max(h, b[j].h); l = Math.min(l, b[j].l); } return (h + l) / 2; };
    const conv = [], base = [], m52 = [], sa = new Array(n + 26).fill(null), sb = new Array(n + 26).fill(null);
    for (let i = 0; i < n; i++) { conv.push(mid(i, 9)); base.push(mid(i, 26)); m52.push(mid(i, 52)); }
    for (let i = 0; i < n; i++) {
      if (conv[i] != null && base[i] != null) sa[i + 26] = (conv[i] + base[i]) / 2;
      if (m52[i] != null) sb[i + 26] = m52[i];
    }
    return { conv, base, sa, sb };
  }
  function cloudState(b, ich) {
    const i = b.length - 1, c = b[i].c, a = ich.sa[i], s = ich.sb[i], cv = ich.conv[i], bs = ich.base[i];
    if (a == null || s == null) return { pos: 'n/a', text: 'Not enough history for the cloud' };
    const top = Math.max(a, s), bot = Math.min(a, s);
    const pos = c > top ? 'above' : c < bot ? 'below' : 'inside';
    const lines = c > Math.max(cv, bs) ? 'above both lines' : c < Math.min(cv, bs) ? 'below both lines' : 'between the lines';
    return { pos, top, bot, conv: cv, base: bs, text: `${pos} cloud (${fmt(bot)}–${fmt(top)}), ${lines}` };
  }

  // ---------- monowaves (causal zigzag) ----------
  function zigzag(b, thrPct) {
    const piv = []; let dir = 0, ei = 0, ep = b[0].c, hi = b[0].h, hiI = 0, lo = b[0].l, loI = 0;
    for (let i = 1; i < b.length; i++) {
      const thr = thrPct[i] / 100;
      if (dir === 0) {
        if (b[i].h > hi) { hi = b[i].h; hiI = i; }
        if (b[i].l < lo) { lo = b[i].l; loI = i; }
        if (hi / lo - 1 >= thr) {
          if (loI < hiI) { piv.push({ i: loI, p: lo, t: 'L' }); dir = 1; ei = hiI; ep = hi; }
          else { piv.push({ i: hiI, p: hi, t: 'H' }); dir = -1; ei = loI; ep = lo; }
        }
      } else if (dir === 1 && piv.length && b[i].h >= ep && b[i].l < piv[piv.length - 1].p) {
        // outside bar that makes a new high AND breaks the last swing low: the candle colour tells which came first
        if (b[i].c >= b[i].o) { piv[piv.length - 1] = { i, p: b[i].l, t: 'L' }; ei = i; ep = b[i].h; }
        else { piv.push({ i, p: b[i].h, t: 'H' }); dir = -1; ei = i; ep = b[i].l; }
      } else if (dir === -1 && piv.length && b[i].l <= ep && b[i].h > piv[piv.length - 1].p) {
        if (b[i].c < b[i].o) { piv[piv.length - 1] = { i, p: b[i].h, t: 'H' }; ei = i; ep = b[i].l; }
        else { piv.push({ i, p: b[i].l, t: 'L' }); dir = 1; ei = i; ep = b[i].h; }
      } else if (dir === 1) {
        if (b[i].h >= ep) { ep = b[i].h; ei = i; }
        else if (b[i].l <= ep * (1 - thr)) { piv.push({ i: ei, p: ep, t: 'H' }); dir = -1; const s0 = ei; ei = i; ep = b[i].l; for (let j = s0 + 1; j < i; j++) if (b[j].l < ep) { ep = b[j].l; ei = j; } }
        else if (piv.length && b[i].l < piv[piv.length - 1].p) { piv.pop(); const h = piv[piv.length - 1]; if (h && ep > h.p) piv[piv.length - 1] = { i: ei, p: ep, t: 'H' }; dir = -1; ei = i; ep = b[i].l; } // new low under the swing low without a full reversal: that low was not the end of the fall
      } else {
        if (b[i].l <= ep) { ep = b[i].l; ei = i; }
        else if (b[i].h >= ep * (1 + thr)) { piv.push({ i: ei, p: ep, t: 'L' }); dir = 1; const s0 = ei; ei = i; ep = b[i].h; for (let j = s0 + 1; j < i; j++) if (b[j].h > ep) { ep = b[j].h; ei = j; } }
        else if (piv.length && b[i].h > piv[piv.length - 1].p) { piv.pop(); const l = piv[piv.length - 1]; if (l && ep < l.p) piv[piv.length - 1] = { i: ei, p: ep, t: 'L' }; dir = 1; ei = i; ep = b[i].h; }
      }
    }
    // repair pass: every swing point must be the true high/low of the two legs it joins. If a candle between two
    // points goes beyond one of them, that point moves to the more extreme candle (repeat until nothing moves).
    for (let pass = 0; pass < 50; pass++) {
      let moved = false;
      for (let k = 1; k < piv.length; k++) {
        const a = piv[k - 1], z = piv[k];
        for (const q of [a, z]) {
          let bi = -1, bp = q.p;
          for (let j = a.i + 1; j < z.i; j++) if (q.t === 'H' ? b[j].h > bp : b[j].l < bp) { bp = q.t === 'H' ? b[j].h : b[j].l; bi = j; }
          if (bi >= 0) { q.i = bi; q.p = bp; moved = true; }
        }
      }
      if (!moved) break;
    }
    return { piv, live: { i: ei, p: ep, t: dir === 1 ? 'H' : 'L', live: true } };
  }

  // ---------- helpers ----------
  const fmt = (v) => v == null || !isFinite(v) ? '—' : (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-IN') : (+v.toFixed(v >= 100 ? 1 : 2)).toLocaleString('en-IN'));
  const pct = (v) => (v * 100).toFixed(1) + '%';
  function legs(P) { const L = []; for (let k = 1; k < P.length; k++) L.push({ size: Math.abs(P[k].p - P[k - 1].p), bars: Math.max(1, P[k].i - P[k - 1].i), dir: P[k].p > P[k - 1].p ? 1 : -1 }); return L; }
  const sbOK = (a, b) => Math.min(a.size, b.size) / Math.max(a.size, b.size) >= 1 / 3 && Math.min(a.bars, b.bars) / Math.max(a.bars, b.bars) >= 1 / 3;
  const lineAt = (a, b, j) => a.p + (b.p - a.p) / Math.max(1, b.i - a.i) * (j - a.i);
  const R = (name, ok, detail, kind = 'rule') => ({ name, ok: ok === null ? null : !!ok, detail, kind });
  // EW = classic Elliott pass (used only when no clean NEoWave count exists). Neely-only rules become guidelines there.
  let EW = false;
  const MIN_SPAN = 0, MIN_LEG = 1; // no minimum length: the course sets none (user, 18 Dec)
  const IMPT = ['IMP', 'W3', 'W4', 'W5'];
  // Duration policy. 'baseline' is the shipped behaviour (no minimum leg length). The other values are RESEARCH settings
  // used to compare candidate policies; they are hypotheses, not wave laws, and are never the default:
  //   'similar'  adjacent completed legs must be within one third of each other in time (Neely's similarity and balance, time part, as a hard rule)
  //   'minN'     every completed leg must span at least N elapsed intervals (N = 2, 3, 5, 8, 10, 15)
  const CFG = { duration: 'baseline' };
  const SHORT_MAX = 4; // a leg of 1 to 4 elapsed intervals is flagged as short on every chart
  // ---------- one level validator, used by the engine, the build, the lists and the stock page ----------
  // Cash-equity rule: every published price is finite and above zero, and for an active scenario
  //   long:  0 < invalidation < reference < T1 (< T2)      bearish: 0 < T1 < reference < invalidation (T2 < T1)
  // Nothing is repaired here: no absolute values, no clamping, no swapping, no falling back to T2. A failed level is reported with a reason.
  const TICKS = [[250, 0.01], [1000, 0.05], [5000, 0.1], [10000, 0.5], [20000, 1], [Infinity, 5]]; // assumed NSE cash tick by price band; see docs/METRIC-REGISTER.md
  const tickOf = (px) => { for (const [lim, t] of TICKS) if (px < lim) return t; return 5; };
  const toTick = (px) => { const t = tickOf(px); return Math.round(Math.round(px / t) * t * 100) / 100; };
  const badPx = (v) => (v == null ? 'missing' : typeof v !== 'number' || Number.isNaN(v) ? 'not_a_number' : !Number.isFinite(v) ? 'infinite' : v <= 0 ? 'non_positive' : null);
  function validateLevels({ dir, ref, inv, t1, t2 = null, tick = true }) {
    const out = { ok: false, stopOk: false, targetOk: false, reasons: [], levels: null };
    const add = (r) => { if (!out.reasons.includes(r)) out.reasons.push(r); };
    if (dir !== 1 && dir !== -1) { add('direction_missing'); return out; }
    const bR = badPx(ref), bI = badPx(inv), b1 = badPx(t1), b2 = t2 == null ? null : badPx(t2);
    if (bR) add('reference_' + bR); if (bI) add('invalidation_' + bI); if (b1) add('target1_' + b1); if (b2) add('target2_' + b2);
    const L = tick && !bR && !bI ? { ref: toTick(ref), inv: toTick(inv), t1: b1 ? null : toTick(t1), t2: t2 == null || b2 ? null : toTick(t2) } : { ref, inv, t1: b1 ? null : t1, t2: t2 == null || b2 ? null : t2 };
    if (!bR && !bI) {
      if (ref === inv) add('invalidation_equals_reference'); else if (!(dir * (ref - inv) > 0)) add('invalidation_wrong_side');
      else if (L.ref === L.inv) add('tick_collision_invalidation'); else out.stopOk = true;
    }
    if (!bR && !b1) {
      if (t1 === ref) add('target1_equals_reference'); else if (!(dir * (t1 - ref) > 0)) add('target1_wrong_side');
      else if (L.t1 === L.ref) add('tick_collision_target1'); else out.targetOk = !b2;
      if (!b2 && t2 != null && !(dir * (t2 - t1) > 0)) { add(t2 === t1 ? 'target2_equals_target1' : 'target2_wrong_side'); out.targetOk = false; }
    }
    out.levels = L; out.ok = out.stopOk && out.targetOk && out.reasons.length === 0; return out;
  }
  // The same check for a published list row (one timeframe of one stock). A level that fails is withdrawn with its reason;
  // the wave label stays. Returns what was withdrawn so the caller can log it. Used by the build on every row, and again by
  // the browser on whatever data file it was served, so a stale file cannot show an impossible level either.
  function auditStage(w, price) {
    if (!w || (w.d !== 1 && w.d !== -1)) return null;
    const bad = ['tr', 'inv', 't1'].map((k) => (w[k] != null && badPx(w[k]) ? [k, badPx(w[k])] : null)).filter(Boolean);
    let reason = null; const raw = { tr: w.tr, inv: w.inv, t1: w.t1, rr: w.rr };
    if (bad.length) reason = ({ tr: 'trigger', inv: 'invalidation', t1: 'target1' })[bad[0][0]] + '_' + bad[0][1];
    else if (w.t1 != null && w.inv != null) { const v = validateLevels({ dir: w.d, ref: w.tr != null ? w.tr : price, inv: w.inv, t1: w.t1 }); if (!v.ok) reason = v.reasons[0] || 'levels_failed'; }
    else if (w.rr != null) reason = 'target1_missing';
    if (!reason) return null;
    for (const [k] of bad) w[k] = null;
    w.t1 = null; w.rr = null; w.ls = reason; if (bad.some(([k]) => k === 'inv')) w.tr = null;
    return { reason, raw };
  }
  const setConfig = (o) => { if (o && typeof o.duration === 'string' && /^(baseline|similar|min(2|3|5|8|10|15))$/.test(o.duration)) CFG.duration = o.duration; return { ...CFG }; };
  const intervalsOf = (P) => P.slice(1).map((q, k) => q.i - P[k].i); // elapsed intervals = end bar index minus start bar index
  // time balance of adjacent completed legs: the smallest (shorter / longer) ratio and where it sits
  function timeBalance(P) { const iv = intervalsOf(P); let worst = 1, at = -1; for (let k = 1; k < iv.length; k++) { const r = Math.min(iv[k], iv[k - 1]) / Math.max(iv[k], iv[k - 1], 1); if (r < worst) { worst = r; at = k; } } return { worst, at, ok: worst >= 1 / 3 - 1e-9 }; }
  const durationOK = (c) => { if (CFG.duration === 'baseline') return true; if (CFG.duration === 'similar') return timeBalance(c.P).ok; return Math.min(...intervalsOf(c.P)) >= +CFG.duration.slice(3); };
  const NR = (name, ok, detail) => R(name, ok, detail, EW ? 'guideline' : 'rule');
  const dateOf = (b, i) => b[Math.min(i, b.length - 1)].t;

  // first bar after `from` where the close crosses line a-b in direction d (within maxJ), else -1
  function lineBreak(b, a, bb, from, d, maxJ) {
    for (let j = from + 1; j <= Math.min(b.length - 1, maxJ); j++) { const lv = lineAt(a, bb, j); if (d === 1 ? b[j].c > lv : b[j].c < lv) return j; }
    return -1;
  }
  // NEoWave charting: a line joining two points must not pass through the BODY of any candle between them (wicks may touch).
  const TOL = 0.002;
  // a line may clip the top or bottom edge of a body (outer quarter); passing through its middle half is a cut
  const cutsAt = (bar, y) => { const lo = Math.min(bar.o, bar.c), hi = Math.max(bar.o, bar.c), edge = Math.max((hi - lo) * 0.25, y * TOL); return y > lo + edge && y < hi - edge; };
  function bodyCuts(b, a, z) { let n = 0; for (let j = a.i + 1; j < z.i; j++) if (b[j] && cutsAt(b[j], lineAt(a, z, j))) n++; return n; }
  // Path from point to point that follows price: where a straight segment would cut a candle body, it bends at that
  // stretch's high or low instead (the swings inside the wave), so the drawn wave never slices through a candle.
  function cleanPath(b, P) {
    const out = [P[0]];
    const seg = (a, z, depth) => {
      let best = null, bd = 0;
      for (let j = a.i + 1; j < z.i; j++) {
        const y = lineAt(a, z, j), bar = b[j]; if (!bar || !cutsAt(bar, y)) continue;
        const up = bar.h - y, dn = y - bar.l, dd = Math.max(up, dn);
        if (dd > bd) { bd = dd; best = up >= dn ? { i: j, p: bar.h } : { i: j, p: bar.l }; }
      }
      if (!best || depth > 40) { out.push(z); return; }
      seg(a, best, depth + 1); seg(best, z, depth + 1);
    };
    for (let k = 1; k < P.length; k++) seg(P[k - 1], P[k], 0);
    return out;
  }
  function firstBeyond(b, from, price, d, maxJ) {
    for (let j = from + 1; j <= Math.min(b.length - 1, maxJ); j++) if (d === 1 ? b[j].h >= price : b[j].l <= price) return j;
    return -1;
  }

  // ---------- pattern candidates ----------
  // Completed zigzag / flat ending at pivots[e]; post-pattern move = everything after it.
  function correction(b, P) {
    const [A, B, C] = legs(P), r = B.size / A.size, c = C.size / A.size;
    const passA = A.dir === 1 ? P[3].p > P[1].p : P[3].p < P[1].p;
    const rules = [
      NR('B takes at least A\'s time', B.bars >= A.bars, `${B.bars} vs ${A.bars} bars`),
      NR('C is 38.2–261.8% of A', c >= 0.342 && c <= 2.7, pct(c)),
      R('Similarity & balance (price and time ≥ ⅓)', sbOK(A, B) && sbOK(B, C), 'A-B, B-C', 'guideline'),
      NR('A, B, C not all equal in time', Math.max(A.bars, B.bars, C.bars) / Math.min(A.bars, B.bars, C.bars) >= 1.1, `${A.bars}, ${B.bars}, ${C.bars} bars`),
      (() => { const n = bodyCuts(b, P[0], P[2]); return NR('0-B line does not cut any candle body', n === 0, n ? `${n} bodies cut` : 'clean'); })(),
    ];
    let name = null;
    if (r >= 0.01 && r <= (EW ? 0.999 : 0.658) && passA) { name = c < 0.618 ? 'Zigzag (truncated C)' : c <= 1.618 ? 'Zigzag' : 'Zigzag (elongated C)'; rules.unshift(R('B retraces 1–61.8% of A', true, pct(r)), R('C passes the end of A', true, '')); }
    else if (r >= 0.578 && r <= 1.382) { name = r <= 0.8 ? 'Flat (weak B)' : r <= 1 ? 'Flat (normal B)' : 'Flat (strong B)'; rules.unshift(R('B retraces ≥ 61.8% of A', true, pct(r)), R('C passes the end of A', passA, passA ? 'yes' : 'C-failure', 'info')); }
    else return null;
    if (!rules.every((x) => x.ok || x.kind !== 'rule')) return null;
    const d = -C.dir, last = b.length - 1, close = b[last].c, cEnd = P[3];
    const invalid = firstBeyond(b, cEnd.i, cEnd.p, -d, last) >= 0;
    const s1 = lineBreak(b, P[0], P[2], cEnd.i, d, last), s2 = firstBeyond(b, cEnd.i, P[2].p, d, last);
    const win = cEnd.i + C.bars;
    rules.push(R('Stage 1: 0-B line broken within C\'s time', s1 >= 0 ? s1 <= win : (last > win ? false : null), s1 >= 0 ? `on ${day(b, s1)}${s1 <= win ? '' : ' (late)'}` : `${last > win ? 'not broken inside the window (ended ' + day(b, win) + ')' : 'pending, ' + sessionsLeft(win - last)}; line at ${fmt(lineAt(P[0], P[2], last))} now`, 'confirmation'));
    rules.push(R('Stage 2: all of C retraced within C\'s time', s2 >= 0 ? s2 <= win : null, s2 >= 0 ? `on ${day(b, s2)}` : `pending — needs ${fmt(P[2].p)}`, 'confirmation'));
    const pastT1 = d === 1 ? close >= P[2].p : close <= P[2].p;
    return {
      type: 'CORR', name, dir: d, end: cEnd.i, P, labels: ['0', 'A', 'B', 'C'], rules, invalid,
      stage1: s1 >= 0 && s1 <= win, stage2: s2 >= 0 && s2 <= win, pastT1,
      // the trigger is the 0-B line, which moves every bar; it is tested on the CLOSE. Once C's time has passed without a break the
      // confirmation window is over: the trigger is retired (kept as expiredTrigger for the record), never carried forward silently.
      expired: s1 < 0 && last > win, winI: win, winLeft: Math.max(0, win - last),
      levels: { invalidation: cEnd.p, trigger: s1 < 0 && last <= win ? lineAt(P[0], P[2], last) : null, expiredTrigger: s1 < 0 && last > win ? lineAt(P[0], P[2], last) : null, t1: P[2].p, t2: P[0].p },
      line: [P[0], P[2]],
      text: `${name} from ${fmt(P[0].p)} ended at ${fmt(cEnd.p)} (${day(b, cEnd.i)}). Expected next: a move ${d === 1 ? 'up' : 'down'} toward ${(() => { const near = d === 1 ? Math.min(P[2].p, P[0].p) : Math.max(P[2].p, P[0].p), far = d === 1 ? Math.max(P[2].p, P[0].p) : Math.min(P[2].p, P[0].p); return near === far ? fmt(near) : `${fmt(near)}, then ${fmt(far)}`; })()}.`,
    };
  }

  function impulseDone(b, P) {
    const L = legs(P), [w1, w2, w3, w4, w5] = L, up = w1.dir === 1;
    const s = [w1.size, w3.size, w5.size].slice().sort((a, b) => b - a);
    const overlap = up ? P[4].p <= P[1].p : P[4].p >= P[1].p;
    const t = L.map((x) => x.bars), three = [0, 1, 2].some((q) => { const m = t.slice(q, q + 3); return Math.max(...m) / Math.min(...m) < 1.1; });
    const rules = [
      NR('Wave 2 ≤ 61.8% of wave 1', w2.size / w1.size <= 0.658, pct(w2.size / w1.size)),
      R('Wave 2 does not go past the start of wave 1', w2.size < w1.size, pct(w2.size / w1.size)),
      R('Wave 3 not the shortest', w3.size > Math.min(w1.size, w5.size), `1=${fmt(w1.size)} 3=${fmt(w3.size)} 5=${fmt(w5.size)}`),
      R('Wave 4 stays out of wave 1\'s zone', !overlap, overlap ? 'overlap → terminal only' : 'clear'),
      NR('One extension ≥ 161.8% of next longest', s[0] / s[1] >= 1.578, (s[0] / s[1]).toFixed(2) + '×'),
      NR('Wave 5 ≥ 38.2% of wave 4', w5.size / w4.size >= 0.342, pct(w5.size / w4.size)),
      NR('5th failure allowed only after extended 3, wave 4 ≥ 61.8% of 3 and > wave 2', (up ? P[5].p > P[3].p : P[5].p < P[3].p) || (w3.size === s[0] && w4.size / w3.size >= 0.618 && w4.size > w2.size), (up ? P[5].p > P[3].p : P[5].p < P[3].p) ? 'wave 5 passed wave 3' : '5th failure'),
      NR('No three adjacent waves equal in time', !three, t.join(', ') + ' bars'),
      R('Wave 2 longer than wave 1 in time (course)', w2.bars > w1.bars, `${w2.bars} vs ${w1.bars}`, 'guideline'),
      R('Wave 4 longer than wave 3 in time (course)', w4.bars > w3.bars, `${w4.bars} vs ${w3.bars}`, 'guideline'),
      (() => { const n = bodyCuts(b, P[2], P[4]); return NR('2-4 line does not cut any candle body', n === 0, n ? `${n} bodies cut` : 'clean'); })(),
    ];
    if (!rules.filter((r) => r.kind === 'rule').every((r) => r.ok)) return null;
    const ext = s[0] === w1.size ? 1 : s[0] === w3.size ? 3 : 5, d = up ? -1 : 1, last = b.length - 1;
    const t1 = ext === 5 ? P[5].p - (P[5].p - P[4].p) * 0.618 : P[4].p, t2 = ext === 1 ? P[2].p : ext === 3 ? P[5].p - (P[5].p - P[0].p) * 0.618 : P[4].p;
    const s1 = lineBreak(b, P[2], P[4], P[5].i, d, last), win = P[5].i + w5.bars;
    rules.push(R('Stage 1: 2-4 line broken within wave-5 time', s1 >= 0 ? s1 <= win : (last > win ? false : null), s1 >= 0 ? `on ${day(b, s1)}${s1 <= win ? '' : ' (late)'}` : `${last > win ? 'not broken inside the window (ended ' + day(b, win) + ')' : 'pending, ' + sessionsLeft(win - last)}; line at ${fmt(lineAt(P[2], P[4], last))} now`, 'confirmation'));
    const invalid = firstBeyond(b, P[5].i, P[5].p, up ? 1 : -1, last) >= 0;
    return {
      type: 'IMP', name: `Impulse complete (${ext}${ext === 1 ? 'st' : ext === 3 ? 'rd' : 'th'} extended)`, dir: d, end: P[5].i, P, labels: ['0', '1', '2', '3', '4', '5'], rules, invalid,
      stage1: s1 >= 0 && s1 <= win, stage2: false, pastT1: d === 1 ? b[last].c >= t1 : b[last].c <= t1,
      expired: s1 < 0 && last > win, winI: win, winLeft: Math.max(0, win - last),
      levels: { invalidation: P[5].p, trigger: s1 < 0 && last <= win ? lineAt(P[2], P[4], last) : null, expiredTrigger: s1 < 0 && last > win ? lineAt(P[2], P[4], last) : null, t1, t2 }, line: [P[2], P[4]],
      text: `Five-wave ${up ? 'advance' : 'decline'} from ${fmt(P[0].p)} to ${fmt(P[5].p)} passes the impulse rules. Post-pattern: a correction ${up ? 'down' : 'up'} to the wave-4 zone (${fmt(P[4].p)}).`,
    };
  }

  function waveThree(b, pts, e) {
    // pivots e-2, e-1, e = 0, 1, 2 confirmed; live leg = wave 3 in progress
    if (e < 3) return null;
    const Pm = pts[e - 3], P = pts.slice(e - 2, e + 1); if (P.some((x) => x.live)) return null;
    const [w1, w2] = legs(P), prev = { bars: Math.max(1, P[0].i - Pm.i) };
    let fast = false; for (let j = P[0].i + 1; j <= Math.min(P[1].i, P[0].i + prev.bars); j++) if (w1.dir === 1 ? b[j].h >= Pm.p : b[j].l <= Pm.p) { fast = true; break; }
    const r = w2.size / w1.size;
    const rules = [
      NR('Point 0: prior swing retraced faster than it formed (course)', fast, fast ? 'yes' : 'no'),
      NR('Wave 2 ≤ 61.8% of wave 1', r <= 0.658, pct(r)),
      R('Wave 2 does not go past the start of wave 1', r < 1, pct(r)),
      NR('Wave 2 longer than wave 1 in time (course)', w2.bars >= w1.bars, `${w2.bars} vs ${w1.bars} bars`),
      R('Similarity & balance', sbOK(w1, w2), '', 'guideline'),
    ];
    if (!rules.filter((x) => x.kind === 'rule').every((x) => x.ok)) return null;
    const d = w1.dir, last = b.length - 1, inv = P[0].p;
    const invalid = firstBeyond(b, P[2].i, inv, -d, last) >= 0;
    const t1 = P[2].p + d * w1.size * 1.618, t2 = P[2].p + d * w1.size * 2.618;
    return {
      type: 'W3', name: 'Wave 3 under way', dir: d, end: P[2].i, P, labels: ['0', '1', '2'], rules, invalid, stage1: (d === 1 ? b[last].c > P[1].p : b[last].c < P[1].p), stage2: false,
      pastT1: d === 1 ? b[last].c >= t1 : b[last].c <= t1,
      levels: { invalidation: inv, wave2: P[2].p, trigger: P[1].p, t1, t2 }, line: null,
      text: `Waves 1 and 2 done (${fmt(P[0].p)} → ${fmt(P[1].p)} → ${fmt(P[2].p)}). Wave 3 targets 161.8% (${fmt(t1)}) and 261.8% (${fmt(t2)}) of wave 1.`,
    };
  }

  // Impulse still in progress. P = confirmed pivots 0,1,2,3 (wave 4 running) or 0,1,2,3,4 (wave 5 running).
  function impulseLive(b, P) {
    const L = legs(P), [w1, w2, w3, w4] = L, d = w1.dir, last = b.length - 1, n = P.length;
    const r2 = w2.size / w1.size, lastP = P[n - 1];
    const rules = [
      NR('Wave 2 ≤ 61.8% of wave 1', r2 <= 0.658, pct(r2)),
      R('Wave 2 does not go past the start of wave 1', r2 < 1, pct(r2)),
      R('Wave 3 passes the end of wave 1', d === 1 ? P[3].p > P[1].p : P[3].p < P[1].p, ''),
      R('Wave 3 longer than wave 1 (cannot be the shortest)', w3.size > w1.size, `1=${fmt(w1.size)} 3=${fmt(w3.size)}`),
      R('Wave 2 longer than wave 1 in time (course)', w2.bars >= w1.bars, `${w2.bars} vs ${w1.bars} bars`, 'guideline'),
      R('Similarity & balance', sbOK(w1, w2) && sbOK(w2, w3), '', 'guideline'),
    ];
    // extreme of the running leg
    const legDir = n === 4 ? -d : d; let lp = null;
    for (let j = lastP.i + 1; j <= last; j++) { const v = legDir === 1 ? b[j].h : b[j].l; if (!lp || (legDir === 1 ? v > lp.p : v < lp.p)) lp = { i: j, p: v }; }
    if (!lp) return null;
    if (n === 4) {
      const r4 = Math.abs(lp.p - P[3].p) / w3.size, overlap = d === 1 ? lp.p <= P[1].p : lp.p >= P[1].p;
      rules.push(R('Wave 4 stays out of wave 1\'s zone', !overlap, overlap ? 'overlap' : `clear of ${fmt(P[1].p)}`));
      rules.push(NR('Wave 4 retraces ≤ 61.8% of wave 3 so far', r4 <= 0.658, pct(r4)));
      rules.push(R('Alternation: wave 4 should differ from wave 2 in time', null, `wave 2 took ${w2.bars} bars; wave 4 so far ${last - P[3].i}`, 'guideline'));
      if (!rules.filter((x) => x.kind === 'rule').every((x) => x.ok)) return null;
      const t1 = P[3].p, t2 = lp.p + d * w1.size;
      return {
        type: 'W4', name: 'Impulse: wave 4 pullback under way', dir: d, end: P[3].i, P, labels: ['0', '1', '2', '3'], rules, invalid: false, stage1: false, stage2: false,
        pastT1: false, livePt: lp, liveLabel: '4',
        levels: { invalidation: P[1].p, t1, t2 }, line: null,
        text: `Waves 1, 2 and 3 are done (${P.map((x) => fmt(x.p)).join(' → ')}). Wave 4 is correcting; it must hold above the end of wave 1 (${fmt(P[1].p)})${d === 1 ? '' : ' (below, for a down move)'}. Wave 5 should then retest the wave-3 end (${fmt(t1)}) and can reach about ${fmt(t2)} if it equals wave 1.`,
      };
    }
    const overlap = d === 1 ? P[4].p <= P[1].p : P[4].p >= P[1].p, r4 = w4.size / w3.size;
    rules.push(R('Wave 4 stays out of wave 1\'s zone', !overlap, overlap ? 'overlap → terminal only' : 'clear'));
    rules.push(NR('Wave 4 retraces ≤ 61.8% of wave 3', r4 <= 0.658, pct(r4)));
    rules.push(R('Wave 4 longer than wave 3 in time (course)', w4.bars > w3.bars, `${w4.bars} vs ${w3.bars}`, 'guideline'));
    { const n = bodyCuts(b, P[2], P[4]); rules.push(NR('2-4 line does not cut any candle body', n === 0, n ? `${n} bodies cut` : 'clean')); }
    const r5 = Math.abs(lp.p - P[4].p) / w4.size;
    rules.push(R('Wave 5 ≥ 38.2% of wave 4', r5 >= 0.382 ? true : null, pct(r5) + ' so far', 'confirmation'));
    if (!rules.filter((x) => x.kind === 'rule').every((x) => x.ok)) return null;
    const invalid = firstBeyond(b, P[4].i, P[4].p, -d, last) >= 0;
    const t1 = P[4].p + d * w1.size, t2 = P[4].p + d * 0.618 * Math.abs(P[3].p - P[0].p);
    const a = Math.min(t1 * d, t2 * d) * d, z = Math.max(t1 * d, t2 * d) * d;
    return {
      type: 'W5', name: 'Impulse: wave 5 under way', dir: d, end: P[4].i, P, labels: ['0', '1', '2', '3', '4'], rules, invalid, stage1: false, stage2: false,
      pastT1: d === 1 ? b[last].c >= a : b[last].c <= a, livePt: lp, liveLabel: '5',
      levels: { invalidation: P[4].p, t1: a, t2: z }, line: [P[2], P[4]],
      text: `Waves 1 to 4 are done (${P.map((x) => fmt(x.p)).join(' → ')}). Wave 5 is running: usual targets are wave 5 = wave 1 (${fmt(t1)}) and 61.8% of waves 1–3 (${fmt(t2)}). This is the last leg of the trend; a larger correction follows.`,
    };
  }

  // Wave 1 done, wave 2 pulling back now. pts = confirmed pivots; the last two are 0 and 1, the live leg is wave 2.
  function waveTwo(b, pts) {
    const n = pts.length; if (n < 3) return null;
    const Pm = pts[n - 3], P = pts.slice(n - 2), last = b.length - 1;
    const [w1] = legs(P), d = w1.dir, prevBars = Math.max(1, P[0].i - Pm.i);
    let fast = false; for (let j = P[0].i + 1; j <= Math.min(P[1].i, P[0].i + prevBars); j++) if (d === 1 ? b[j].h >= Pm.p : b[j].l <= Pm.p) { fast = true; break; }
    let lp = null; for (let j = P[1].i + 1; j <= last; j++) { const v = d === 1 ? b[j].l : b[j].h; if (!lp || (d === 1 ? v < lp.p : v > lp.p)) lp = { i: j, p: v }; }
    if (!lp) return null;
    const r = Math.abs(lp.p - P[1].p) / w1.size, bars2 = last - P[1].i;
    const rules = [
      NR('Point 0: prior swing retraced faster than it formed (course)', fast, fast ? 'yes' : 'no'),
      NR('Wave 2 retraces ≤ 61.8% of wave 1', r <= 0.658, pct(r)),
      R('Wave 2 does not go past the start of wave 1', r < 1, pct(r)),
      R('Wave 2 has retraced at least 23.6%', r >= 0.236, pct(r)),
      R('Wave 2 has taken at least wave 1\'s time (course)', bars2 >= w1.bars ? true : null, `${bars2} vs ${w1.bars} bars`, 'confirmation'),
      R('Wave 3 confirmed: price passes the end of wave 1', null, `needs ${fmt(P[1].p)}`, 'confirmation'),
    ];
    if (!rules.filter((x) => x.kind === 'rule').every((x) => x.ok)) return null;
    const ripe = bars2 >= w1.bars && r >= 0.382;
    const t1 = lp.p + d * w1.size * 1.618, t2 = lp.p + d * w1.size * 2.618;
    return {
      type: 'W2', name: ripe ? 'Wave 2 pullback, mature (wave 3 next)' : 'Wave 2 pullback, early', dir: d, end: P[1].i, P, labels: ['0', '1'], rules, invalid: false,
      stage1: false, stage2: false, pastT1: false, ripe, livePt: lp, liveLabel: '2',
      levels: { invalidation: P[0].p, trigger: P[1].p, t1, t2 }, line: null,
      text: `Wave 1 ran ${fmt(P[0].p)} → ${fmt(P[1].p)}. Wave 2 has pulled back ${pct(r)} of it in ${bars2} bars (wave 1 took ${w1.bars}). ${ripe ? 'Price and time are both enough for wave 2 to end here.' : 'Wave 2 usually needs more time or depth before it ends.'} Wave 3 is confirmed above ${fmt(P[1].p)}; from the current wave-2 extreme it would target ${fmt(t1)} (161.8%) and ${fmt(t2)} (261.8%). The count fails below ${fmt(P[0].p)}.`.replace('fails below', d === 1 ? 'fails below' : 'fails above').replace('confirmed above', d === 1 ? 'confirmed above' : 'confirmed below'),
    };
  }

  function triangle(b, P) {
    const L = legs(P), [A, B, C, D, E] = L, rb = B.size / A.size;
    let n50 = 0; for (let q = 1; q < 5; q++) if (L[q].size / L[q - 1].size >= 0.5) n50++;
    let clean = true; for (let j = P[2].i + 1; j < P[5].i; j++) { if (j === P[4].i) continue; const lv = lineAt(P[2], P[4], j); if (P[2].p > P[1].p ? b[j].h > lv * 1.002 : b[j].l < lv * 0.998) { clean = false; break; } }
    const rules = [
      NR('B took less time than A', B.bars < A.bars, `${B.bars} vs ${A.bars}`),
      R('B is 38.2–261.8% of A', rb >= 0.342 && rb <= 2.618, pct(rb)),
      R('≥ 3 of 4 legs retrace ≥ 50%', n50 >= 3, `${n50} of 4`),
      R('B-D line clean', clean, ''),
      R('E not the shortest in time', E.bars > Math.min(A.bars, B.bars, C.bars, D.bars), L.map((x) => x.bars).join(', ')),
    ];
    if (!rules.every((x) => x.ok)) return null;
    const widest = Math.max(...L.map((x) => x.size)), d = -E.dir, last = b.length - 1, T = P[5].i - P[0].i;
    const s1 = lineBreak(b, P[2], P[4], P[5].i, d, last);
    rules.push(R('Stage 1: B-D line broken within E\'s time', s1 >= 0 ? s1 <= P[5].i + E.bars : null, s1 >= 0 ? `on ${day(b, s1)}` : 'pending', 'confirmation'));
    const t1 = P[5].p + d * 0.75 * widest, t2 = P[5].p + d * 1.25 * widest;
    return {
      type: 'TRI', name: 'Triangle', dir: d, end: P[5].i, P, labels: ['0', 'A', 'B', 'C', 'D', 'E'], rules,
      invalid: firstBeyond(b, P[5].i, P[5].p, -d, last) >= 0, stage1: s1 >= 0, stage2: false, pastT1: d === 1 ? b[last].c >= t1 : b[last].c <= t1,
      levels: { invalidation: P[5].p, t1, t2, timeLimit: P[5].i + Math.round(T / 2) }, line: [P[2], P[4]],
      text: `Five-leg triangle from ${fmt(P[0].p)}. Thrust ${d === 1 ? 'up' : 'down'} expected: 75–125% of the widest leg (${fmt(t1)}–${fmt(t2)}), within half the triangle's time.`,
    };
  }

  function diametric(b, pts, e) {
    if (EW) return null; // diametrics are a NEoWave pattern, not part of classic Elliott
    // 5–7 recent legs with similar times (adjacent 61.8–161.8%) → diametric forming
    for (const nl of [7, 6, 5]) {
      if (e < nl) continue;
      const P = pts.slice(e - nl, e + 1); if (P.some((x) => x.live)) continue;
      const L = legs(P), ratios = L.slice(1).map((x, k) => x.bars / L[k].bars);
      const bad = ratios.filter((x) => x < 0.582 || x > 1.658).length;
      if (bad > 0) continue; // every adjacent pair 61.8–161.8% in time (skill rule)
      if (nl === 7 && (L[6].size / L[4].size > 1.658 || L[6].bars > L[3].bars + L[4].bars + L[5].bars)) continue; // G ≤ 161.8% of E, G time ≤ D+E+F
      const hi = Math.max(...P.map((x) => x.p)), lo = Math.min(...P.map((x) => x.p));
      const names = ['0', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];
      return {
        type: 'DIA', name: nl === 7 ? 'Diametric (7 legs, complete?)' : `Diametric forming (${nl} of 7 legs)`, dir: 0, end: P[nl].i, P, labels: names.slice(0, nl + 1),
        rules: [R('Adjacent leg times within 61.8–161.8%', true, ratios.map((x) => x.toFixed(2)).join(', ')), R('No Fibonacci relationships required (Neely)', true, '', 'info')],
        invalid: b[b.length - 1].c > hi * 1.04 || b[b.length - 1].c < lo * 0.96, stage1: false, stage2: false, pastT1: false,
        levels: { invalidation: null, rangeHigh: hi, rangeLow: lo }, line: null,
        text: `Legs of similar duration (${L.map((x) => x.bars).join(', ')} bars) — a sideways diametric. Expect a range of roughly ${fmt(lo)}–${fmt(hi)} until it completes.`,
      };
    }
    return null;
  }

  const sessionsLeft = (n) => `${n} more trading session${n === 1 ? '' : 's'} in the window (bar count, not calendar days)`;
  function day(b, i) { const d = new Date(dateOf(b, i)); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Kolkata' }); }

  // ---------- per-timeframe analysis ----------
  function analyzeOnce(bars, interval) {
    const cfg = TF[interval] || TF['1d'];
    if (!bars || bars.length < 60) return { interval, name: cfg.name, error: 'Not enough history' };
    const atr = atrPct(bars), thr = atr.map((a) => Math.max(cfg.min, (a || cfg.min / cfg.k) * cfg.k));
    const ich = ichimoku(bars), cloud = cloudState(bars, ich);
    const degrees = [1, 1.8].map((m, di) => {
      const z = zigzag(bars, thr.map((x) => x * m));
      return { di, mult: m, thr: thr[thr.length - 1] * m, piv: z.piv, live: z.live };
    });
    const cands = [];
    // NEoWave charting rule: the straight line from one wave label to the next must not pass through any candle body.
    // A count that needs such a line is rejected (it is the wrong count, or the wrong timeframe for it).
    const straight = (c) => { if (EW) return true; for (let k = 1; k < c.P.length; k++) if (bodyCuts(bars, c.P[k - 1], c.P[k])) return false; return !(c.livePt && c.livePt.i > c.P[c.P.length - 1].i && bodyCuts(bars, c.P[c.P.length - 1], c.livePt)); };
    // optional length floor (currently off: the course sets no minimum number of candles)
    const longEnough = (c) => { const endI = Math.max(c.P[c.P.length - 1].i, c.livePt ? c.livePt.i : 0); if (endI - c.P[0].i < MIN_SPAN) return false; for (let k = 1; k < c.P.length; k++) if (c.P[k].i - c.P[k - 1].i < MIN_LEG) return false; return true; };
    let SW = 1; // swing-size multiple (of the base size) of the pivot set being searched
    const add = (c, tag) => { if (c && longEnough(c) && durationOK(c) && straight(c)) { c.sw = SW; c.method = EW ? 'EW' : 'NEO'; c.span = Math.abs(Math.log(Math.max(...c.P.map((x) => x.p)) / Math.min(...c.P.map((x) => x.p)))); c.tag = tag; cands.push(c); } };
    // Compaction: pick k+1 pivots from the last 16 swing points so every skipped swing stays inside its segment.
    // Done on a finer swing set too, because straight clean legs are often found only among smaller swings.
    for (const m of [0.3, 0.5, 0.75, 1]) {
    SW = m;
    const base = m === 1 ? degrees[0].piv : zigzag(bars, thr.map((x) => x * m)).piv, N = base.length;
    const W = base.slice(Math.max(0, N - 24)), off = N - W.length;
    const okSeg = (a, z) => { const lo = Math.min(W[a].p, W[z].p), hi = Math.max(W[a].p, W[z].p); for (let q = a + 1; q < z; q++) if (W[q].p < lo - 1e-9 || W[q].p > hi + 1e-9) return false; return (z - a) % 2 === 1; };
    const combos = (k) => { const out = [], cur = []; const rec = (start) => { if (cur.length === k + 1) { if (cur[k] >= W.length - 4) out.push(cur.map((q) => W[q])); return; } for (let q = start; q < W.length; q++) { if (cur.length && !okSeg(cur[cur.length - 1], q)) continue; cur.push(q); rec(q + 1); cur.pop(); } }; rec(0); return out; };
    for (const P of combos(3)) add(correction(bars, P), 'c');
    for (const P of combos(5)) { add(impulseDone(bars, P), 'c'); add(triangle(bars, P), 'c'); }
    // impulses still in progress: the pattern must end at the latest confirmed pivot
    const endsNow = (P) => P[P.length - 1] === W[W.length - 1];
    for (const P of combos(3)) if (endsNow(P)) add(impulseLive(bars, P), 'c');
    for (const P of combos(4)) if (endsNow(P)) add(impulseLive(bars, P), 'c');
    }
    for (const dg of degrees) {
      const pv = dg.piv, m = pv.length; SW = dg.mult;
      if (dg.di === 1 && m >= 5) { add(impulseLive(bars, pv.slice(m - 4)), 'd'); add(impulseLive(bars, pv.slice(m - 5)), 'd'); }
    }
    for (const dg of degrees) {
      const piv = dg.piv, n = piv.length; SW = dg.mult;
      if (n >= 4) add(waveThree(bars, piv, n - 1), 'd'); add(waveTwo(bars, piv), 'd'); add(diametric(bars, piv, n - 1), 'd');
    }
    // de-duplicate identical pivot sets found at several degrees
    const seen = new Set(), uniq = cands.filter((c) => { const k = c.type + c.P.map((x) => x.i).join(','); if (seen.has(k)) return false; seen.add(k); return true; });
    const last = bars.length - 1;
    uniq.forEach((c) => { c.done = c.levels.t2 != null && ['CORR', 'IMP', 'TRI'].includes(c.type) && firstBeyond(bars, c.end, c.levels.t2, c.dir, last) >= 0; });
    uniq.forEach((c) => { if (c.type === 'W3' && !c.livePt) { let lp = null; for (let j = c.end + 1; j <= last; j++) { const v = c.dir === 1 ? bars[j].h : bars[j].l; if (!lp || (c.dir === 1 ? v > lp.p : v < lp.p)) lp = { i: j, p: v }; } c.livePt = lp; c.liveLabel = '3'; } });
    for (let q = uniq.length - 1; q >= 0; q--) if (!straight(uniq[q])) uniq.splice(q, 1);
    let valid = uniq.filter((c) => !c.invalid && !c.done);
    if (!valid.length) valid = uniq.filter((c) => !c.invalid).sort((a, b) => b.end - a.end).slice(0, 1);
    const pri = (c) => (c.type === 'CORR' && c.dir === 1 && c.stage1 && !c.pastT1 ? 9 : c.type === 'DIA' ? 1 : c.type === 'W2' ? (c.ripe ? 5 : 2) : c.type === 'TRI' ? 4 : 5);
    valid.sort((a, b) => (pri(b) - pri(a)) || (b.end - a.end) || (b.span - a.span));
    valid.forEach((c) => {
      c.now = nowOf(c);
      if (c.type === 'W3' && !c.livePt) { let lp = null; for (let j = c.end + 1; j <= last; j++) { const v = c.dir === 1 ? bars[j].h : bars[j].l; if (!lp || (c.dir === 1 ? v > lp.p : v < lp.p)) lp = { i: j, p: v }; } c.livePt = lp; c.liveLabel = '3'; }
    });
    const primary = valid[0] || null, alternates = valid.slice(1, 3);
    const pool = valid;
    const closeNow = bars[bars.length - 1].c;
    [primary, ...alternates].filter(Boolean).forEach((c) => enrich(c, bars, interval, closeNow, c === primary ? alternates : []));
    const piv = degrees[1].piv, live = degrees[1].live;
    const close = bars[bars.length - 1].c;
    return {
      interval, name: cfg.name, threshold: thr[thr.length - 1], degrees, pivots: piv, live, cloud, ich,
      primary, alternates, close, bias: biasOf(primary, cloud, close), method: primary ? (EW ? 'EW' : 'NEO') : null, pool,
    };
  }

  // NEoWave first (all Neely rules + straight clean wave lines). If no clean NEoWave count exists on this chart,
  // fall back to classic Elliott Wave rules (wave 2 < 100% of 1, wave 3 not shortest, wave 4 no overlap, 5-3-5 / 3-3-5).
  // Elliott counts are never rated as the tested (backtested) setup.
  function analyze(bars, interval) {
    EW = false;
    const n = analyzeOnce(bars, interval);
    if (n.error) return n;
    let e = null;
    const ew = () => { if (!e) { EW = true; try { e = analyzeOnce(bars, interval); } finally { EW = false; } } return e; };
    let r = n;
    if (!n.primary && ew().primary) {
      r = e;
      if (r.bias && r.bias.tested) { r.bias.tested = false; r.bias.tone = 'bull'; r.bias.label = 'Bullish (Elliott count)'; r.bias.why = 'Completed correction with the 0-B line broken, but on classic Elliott rules only (no clean NEoWave count here). The backtest covered NEoWave counts, so this is not rated as the tested setup.'; }
    }
    // every chart also offers a 1-5 impulse reading as an alternate: NEoWave if one fits, else classic Elliott
    const shown = [r.primary, ...(r.alternates || [])].filter(Boolean);
    if (!shown.some((c) => IMPT.includes(c.type))) {
      let imp = (n.pool || []).find((c) => IMPT.includes(c.type)) || (ew().pool || []).find((c) => IMPT.includes(c.type)) || impulseSearch(bars, interval);
      if (imp) {
        const wasEW = imp.method === 'EW'; EW = wasEW;
        try { if (!imp.check) enrich(imp, bars, interval, bars[bars.length - 1].c, []); imp.now = imp.now || nowOf(imp); } finally { EW = false; }
        imp.impAlt = true;
        if (!r.primary) { r.primary = imp; r.method = imp.method; r.bias = biasOf(imp, r.cloud, r.close); if (r.bias.tested) r.bias.tested = false; }
        else r.alternates = [...(r.alternates || []).slice(0, 1), imp];
      }
    }
    return r;
  }
  // wider hunt for a 1-5 impulse (finished or running) on larger swing sizes, classic Elliott rules
  function impulseSearch(bars, interval) {
    const cfg = TF[interval] || TF['1d'], atr = atrPct(bars), thr = atr.map((a) => Math.max(cfg.min, (a || cfg.min / cfg.k) * cfg.k));
    EW = true;
    try {
      for (const m of [0.3, 0.5, 0.75, 1, 1.4, 2, 2.8]) {
        const piv = zigzag(bars, thr.map((x) => x * m)).piv, N = piv.length;
        const tries = [];
        const e0 = N - 1;
        if (e0 >= 4) tries.push(() => impulseLive(bars, piv.slice(e0 - 4, e0 + 1)));
        if (e0 >= 3) tries.push(() => impulseLive(bars, piv.slice(e0 - 3, e0 + 1)));
        for (let back = 0; back <= 12; back++) { const e = e0 - back; if (e >= 5) tries.push(() => impulseDone(bars, piv.slice(e - 5, e + 1))); }
        if (e0 >= 3) tries.push(() => waveThree(bars, piv, e0));
        // compaction: skip inner swings (each skipped swing must stay inside its leg)
        const W = piv.slice(Math.max(0, N - 14));
        const okSeg = (x, z) => { const lo = Math.min(W[x].p, W[z].p), hi = Math.max(W[x].p, W[z].p); for (let q = x + 1; q < z; q++) if (W[q].p < lo - 1e-9 || W[q].p > hi + 1e-9) return false; return (z - x) % 2 === 1; };
        const sets = (k, endMin) => { const out = [], cur = []; const rec = (st) => { if (cur.length === k + 1) { if (cur[k] >= endMin) out.push(cur.map((q) => W[q])); return; } for (let q = st; q < W.length; q++) { if (cur.length && !okSeg(cur[cur.length - 1], q)) continue; cur.push(q); rec(q + 1); cur.pop(); } }; rec(0); return out; };
        for (const P of sets(4, W.length - 1)) tries.push(() => impulseLive(bars, P));
        for (const P of sets(3, W.length - 1)) tries.push(() => impulseLive(bars, P));
        for (const P of sets(5, W.length - 8)) tries.push(() => impulseDone(bars, P));
        for (const t of tries) {
          const c = t(); if (!c || c.invalid) continue;
          const endI = Math.max(c.P[c.P.length - 1].i, c.livePt ? c.livePt.i : 0);
          if (endI - c.P[0].i < MIN_SPAN || c.P.some((q, k) => k && q.i - c.P[k - 1].i < MIN_LEG) || !durationOK(c)) continue;
          c.method = 'EW'; c.tag = 'imp'; c.span = Math.abs(Math.log(Math.max(...c.P.map((x) => x.p)) / Math.min(...c.P.map((x) => x.p))));
          return c;
        }
      }
    } finally { EW = false; }
    return null;
  }


  const VERSION = 'WaveFolio rule engine v3.5 (NEoWave + Elliott fallback)';
  const TFDAYS = { '1d': 1.45, '1wk': 7, '1mo': 30.4 };
  // Adds current wave label, structure, degree, confirmation state, level-order check, risk/reward, confidence and next event.
  // One row per leg of a count: dates, elapsed intervals (end bar index minus start bar index), endpoint-inclusive bars,
  // calendar days, move, ATR multiple, time against the neighbouring legs, and when the end pivot first became knowable.
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // Time comparison of two adjacent legs, on whole elapsed intervals (never rounded): shorter ÷ longer.
  // Policy: the shorter leg FAILS similarity and balance when it is strictly under one third of the longer one, i.e.
  // 3 × shorter < longer. Exactly one third (1 against 3) passes. A leg of zero intervals is a separate case.
  function legPair(iv, other) {
    const lo = Math.min(iv, other), hi = Math.max(iv, other);
    return { lo, hi, ratio: hi > 0 ? lo / hi : null, under: hi > 0 && 3 * lo < hi, zero: lo === 0 };
  }
  function legInfo(p, b, interval) {
    const cfg = TF[interval] || TF['1d'], atr = atrPct(b), P = p.P, n = b.length, rows = [], sw = p.sw || 1;
    const thrAt = (j, m) => Math.max(cfg.min, (atr[j] || cfg.min / cfg.k) * cfg.k) * m / 100;
    // earliest bar on which a swing of the given size was reversed from the pivot: before that bar the pivot could not be known
    const knownAt = (q, up, lim, m) => { for (let j = q.i + 1; j <= Math.min(n - 1, lim); j++) { const t = thrAt(j, m); if (up ? b[j].h >= q.p * (1 + t) : b[j].l <= q.p * (1 - t)) return j; } return null; };
    const iso = (i) => new Date(b[Math.min(i, n - 1)].t + 19800e3).toISOString().slice(0, 10);
    const lab = (k) => `${p.labels[k - 1]}→${p.labels[k]}`;
    const ivOf = (k) => P[k].i - P[k - 1].i;
    for (let k = 1; k < P.length; k++) {
      const a = P[k - 1], z = P[k], iv = ivOf(k), mv = z.p / a.p - 1, at = atr[a.i] || atr[z.i] || null;
      const prevIv = k > 1 ? ivOf(k - 1) : null, nextIv = k + 1 < P.length ? ivOf(k + 1) : null;
      // each adjacent pair is kept with the leg it was measured against, so a warning can name the real comparison
      const pairs = [];
      if (prevIv != null) pairs.push({ with: lab(k - 1), other: prevIv, ...legPair(iv, prevIv) });
      if (nextIv != null) pairs.push({ with: lab(k + 1), other: nextIv, ...legPair(iv, nextIv) });
      const worst = pairs.slice().sort((x, y) => (x.ratio ?? 9) - (y.ratio ?? 9))[0] || null;
      // this leg is the weak one only where IT is the shorter side of a pair that is under one third
      const weakVs = pairs.filter((x) => x.under && iv < x.other).sort((x, y) => x.ratio - y.ratio)[0] || null;
      // when did the end pivot become knowable? (1) reversed by the base swing size, (2) reversed by the swing size this
      // count was found on, (3) not reversed by itself but fixed once a later pivot of the count existed, (4) still moving.
      const later = k + 1 < P.length ? P[k + 1] : (p.livePt && p.livePt.i > z.i ? p.livePt : null);
      const lim = later ? Math.max(later.i, z.i + 1) : n - 1, up = mv < 0;
      let kI = knownAt(z, up, lim, 1), how = kI != null ? 'base swing size' : null;
      if (kI == null && sw !== 1) { kI = knownAt(z, up, lim, sw); if (kI != null) how = `${sw}× base swing size (the size this count was found on)`; }
      if (kI == null && later) { kI = later.i; how = 'fixed by the next pivot of this count'; }
      const short = iv <= SHORT_MAX;
      rows.push({ k, label: lab(k), to: p.labels[k], i0: a.i, i1: z.i, d0: iso(a.i), d1: iso(z.i), p0: a.p, p1: z.p, iv, bars: iv + 1, calDays: Math.round((b[z.i].t - b[a.i].t) / 864e5), move: mv,
        atrMult: at ? Math.abs(mv) * 100 / at : null, prevIv, nextIv, pairs, timeRatio: worst ? worst.ratio : null, ratioWith: worst ? worst.with : null, ratioText: worst ? `${worst.lo}/${worst.hi}` : null,
        short, zero: iv === 0, weakVs: weakVs ? { with: weakVs.with, other: weakVs.other, ratio: weakVs.ratio } : null,
        knownI: kI, knownD: kI != null ? iso(kI) : null, knownHow: how, provisional: kI == null, moving: kI == null,
        note: iv === 0 ? 'Zero-length leg: both ends are on the same candle, so their order inside the candle cannot be known from this timeframe.'
          : [short ? (weakVs ? `Short leg, and under one third of the neighbouring leg ${weakVs.with} in time (${iv}/${weakVs.other}): weak evidence of a same-degree wave.` : 'Short leg, but not under one third of a neighbouring leg.') : '',
            pairs.some((x) => x.under && iv > x.other) ? `Its neighbour ${pairs.filter((x) => x.under && iv > x.other).map((x) => x.with).join(' and ')} is under one third of this leg in time.` : ''].filter(Boolean).join(' ') });
    }
    const bal = timeBalance(P), shortRows = rows.filter((r) => r.short);
    // the weakest short leg: the shorter side of the worst adjacent pair. A zero-length leg is reported on its own terms.
    const w = shortRows.filter((r) => r.weakVs).sort((x, y) => x.weakVs.ratio - y.weakVs.ratio)[0];
    const weak = w ? { label: w.label, iv: w.iv, zero: w.iv === 0, otherLabel: w.weakVs.with, otherIv: w.weakVs.other, ratio: w.weakVs.ratio, ratioText: `${w.iv}/${w.weakVs.other}`, other: `${w.weakVs.with}, ${plural(w.weakVs.other, 'interval')}`,
      text: w.iv === 0 ? `leg ${w.label} starts and ends on the same candle (0 intervals), so the order of its two ends cannot be known on this timeframe` : `leg ${w.label} lasts ${plural(w.iv, 'interval')} against ${w.weakVs.other} for the neighbouring leg ${w.weakVs.with} (${w.iv}/${w.weakVs.other} = ${(w.weakVs.ratio).toFixed(2)}, under one third)` } : null;
    return { rows, short: shortRows.length, bal, weak };
  }
  function enrich(p, b, interval, close, alts) {
    const d = p.dir, lv = p.levels, T = p.type;
    p.waveLabel = p.done ? 'new structure' : T === 'W2' ? '2' : T === 'W3' ? '3' : T === 'W4' ? '4' : T === 'W5' ? '5' : T === 'IMP' ? 'A or 2 (after 5 waves)' : T === 'CORR' ? '1 or A (after C)' : T === 'TRI' ? 'thrust (after E)' : p.labels[p.labels.length - 1] + ' done';
    p.structure = ['W2', 'W3', 'W4', 'W5'].includes(T) ? 'Impulse in progress' : T === 'IMP' ? 'Impulse complete, correcting' : T === 'CORR' ? 'Correction complete' : T === 'TRI' ? 'Corrective (triangle) complete' : 'Corrective, sideways';
    const days = (Math.max(p.end, p.livePt ? p.livePt.i : 0) - p.P[0].i) * (TFDAYS[interval] || 1);
    p.degree = days < 90 ? 'Minor' : days < 365 ? 'Intermediate' : days < 1500 ? 'Primary' : 'Cycle';
    p.durationDays = Math.round(days);
    // confirmation state
    p.confirm = p.invalid ? 'invalidated'
      : T === 'CORR' || T === 'IMP' || T === 'TRI' ? (p.stage1 ? 'confirmed' : p.expired ? 'expired' : 'unconfirmed')
      : T === 'W3' ? (p.stage1 ? 'confirmed' : 'developing')
      : T === 'W2' ? (p.ripe ? 'developing' : 'unconfirmed')
      : T === 'W4' || T === 'W5' ? 'developing' : 'unconfirmed';
    // level-order validation and risk/reward
    const chk = { ok: true, entry: null, rr: null, rrTo: null, notes: [] };
    if (p.done) {
      // the pattern has played out: its trigger, targets and invalidation are history, not live levels
      p.pastLevels = { trigger: lv.trigger, invalidation: lv.invalidation, t1: lv.t1, t2: lv.t2 };
      lv.trigger = lv.invalidation = lv.t1 = lv.t2 = null; chk.retired = true;
      chk.notes.push('This pattern has finished and reached its targets, so its old trigger, targets and invalidation are no longer shown as live levels.');
    }
    if (d !== 0 && lv.invalidation != null) {
      if (lv.trigger != null && badPx(lv.trigger)) { chk.raw = { ...(chk.raw || {}), trigger: lv.trigger }; chk.triggerFail = 'trigger_' + badPx(lv.trigger); chk.notes.push('The projected trigger line is not a possible price at this candle, so no trigger is given.'); lv.trigger = null; }
      if (lv.expiredTrigger != null && badPx(lv.expiredTrigger)) lv.expiredTrigger = null;
      const pending = lv.trigger != null && !p.stage1;
      const entry = pending ? lv.trigger : close; chk.entry = entry; chk.entryIs = pending ? 'trigger' : 'last close';
      if (lv.t1 != null && lv.t2 != null && d * (lv.t2 - lv.t1) < 0) { const x = lv.t1; lv.t1 = lv.t2; lv.t2 = x; }
      if (!(d * (entry - lv.invalidation) > 0)) { chk.ok = false; chk.notes.push(`Invalidation (${fmt(lv.invalidation)}) is not on the correct side of the ${chk.entryIs} (${fmt(entry)}).`); }
      // An impossible projection (zero, negative, not a number) is withdrawn here, before any ranking or risk/reward. The raw figure stays in the audit trail only.
      const b1 = lv.t1 == null ? null : badPx(lv.t1), b2 = lv.t2 == null ? null : badPx(lv.t2);
      if (b1 || b2) { chk.raw = { t1: lv.t1, t2: lv.t2 }; chk.targetFail = b1 ? 'target1_' + b1 : 'target2_' + b2;
        chk.notes.push(`The projected target${b1 ? ' 1' : ' 2'} is not a possible price (${b1 || b2}), so no target, risk/reward or position size is given for this count. The wave count itself is unchanged.`);
        if (b1) lv.t1 = lv.t2 = null; else lv.t2 = null; }
      const ahead = (t) => t != null && d * (t - entry) > 0;
      const tgt = chk.targetFail && b1 ? null : ahead(lv.t1) ? ['T1', lv.t1] : ahead(lv.t2) ? ['T2', lv.t2] : null;
      // a target that is not ahead of the entry is not a target any more: retire it so the order invalidation < entry < T1 < T2 (reverse for shorts) always holds
      if (lv.t1 != null && !ahead(lv.t1)) { chk.notes.push(`Target 1 (${fmt(lv.t1)}) is already reached or behind the ${chk.entryIs}, so it is no longer shown as a target.`); lv.t1Hit = lv.t1; lv.t1 = null; }
      if (lv.t2 != null && !ahead(lv.t2)) lv.t2 = null;
      // a first target further away than a count of this size can sensibly reach is flagged and hidden from lists
      const far = { '1d': 0.35, '1wk': 0.6, '1mo': 1 }[interval] || 1;
      const tooFar = (t) => ahead(t) && !(Math.abs(Math.log(t / entry)) <= Math.log(1 + far)); // written so that a figure that cannot be compared counts as too far
      if (tooFar(lv.t1)) { chk.farT1 = true; chk.notes.push(`Target 1 (${fmt(lv.t1)}) is ${pct(Math.abs(lv.t1 / entry - 1))} away, too far for a ${interval === '1d' ? 'daily' : interval === '1wk' ? 'weekly' : 'monthly'} count, so targets are hidden as unreliable.`); lv.t1Far = lv.t1; lv.t1 = null; if (tooFar(lv.t2)) lv.t2 = null; }
      if (chk.ok && tgt && !chk.farT1) { chk.rr = Math.abs(tgt[1] - entry) / Math.abs(entry - lv.invalidation); chk.rrTo = tgt[0]; }
      if (chk.ok && !tgt && lv.t1Hit != null) chk.notes.push('No target remains ahead of price, so risk/reward is not calculated.');
      // final programmatic assertion of the directional order
      const seq = [lv.invalidation, entry, lv.t1, lv.t2].filter((v) => v != null);
      for (let i = 1; i < seq.length; i++) if (!(d * (seq[i] - seq[i - 1]) > 0)) chk.ok = false;
      if (seq.some((v) => badPx(v))) chk.ok = false;
      // the same validator every other consumer uses; a count without a valid first target carries no risk/reward
      chk.v = lv.t1 != null ? validateLevels({ dir: d, ref: entry, inv: lv.invalidation, t1: lv.t1, t2: lv.t2 }) : { ok: false, stopOk: chk.ok, targetOk: false, reasons: [chk.targetFail || (chk.farT1 ? 'target1_too_far' : lv.t1Hit != null ? 'target1_reached' : 'target1_missing')] };
      if (chk.rrTo === 'T1' && !chk.v.ok) { chk.rr = null; chk.rrTo = null; }
      chk.status = !chk.ok ? 'levels_failed' : chk.v.ok ? 'ok' : chk.v.reasons[0];
      chk.order = [['Invalidation', lv.invalidation], [chk.entryIs === 'trigger' ? 'Trigger' : 'Last close', entry], ['Target 1', lv.t1], ['Target 2', lv.t2]].filter((x) => x[1] != null).map(([n, v]) => `${n} ${fmt(v)}`).join(d === 1 ? ' < ' : ' > ');
    }
    p.check = chk;
    // confidence: a transparent heuristic, not a probability
    let sc = 2; const why = [], tl = [['Every count starts here', 2]]; // tl: the same arithmetic written down step by step, for display
    const gl = p.rules.filter((x) => x.kind === 'guideline' && x.ok === false).length;
    if (gl) { sc -= 1; why.push(`${gl} guideline${gl > 1 ? 's' : ''} not met`); tl.push([`${gl} guideline${gl > 1 ? 's' : ''} not met`, -1]); } else why.push('all hard rules and guidelines met');
    if (p.confirm === 'confirmed') { sc += 1; why.push('post-pattern confirmation seen'); tl.push(['post-pattern confirmation seen', 1]); }
    if (p.confirm === 'unconfirmed') { sc -= 1; why.push('not yet confirmed by price'); tl.push(['not yet confirmed by price', -1]); }
    if (p.confirm === 'expired') { sc -= 1; why.push('the confirmation window passed without confirmation'); tl.push(['the confirmation window passed without confirmation', -1]); }
    if (p.rules.some((x) => x.kind === 'confirmation' && x.ok === false)) { sc -= 1; why.push('confirmation did not arrive inside the allowed time window'); tl.push(['confirmation did not arrive inside the allowed time window', -1]); }
    if (['TRI', 'DIA', 'W2'].includes(T)) { sc -= 1; why.push(T === 'W2' ? 'only two swings to judge from' : 'pattern type is often mis-detected by algorithms'); tl.push([T === 'W2' ? 'only two swings to judge from' : 'pattern type is often mis-detected by algorithms', -1]); }
    if (alts.some((a) => a.dir && d && a.dir !== d)) { sc -= 1; why.push('an alternate count points the other way'); tl.push(['an alternate count points the other way', -1]); }
    if (!chk.ok) { sc -= 1; why.push('levels failed the order check'); tl.push(['levels failed the order check', -1]); }
    if (p.done) { sc = 0; why.push('pattern has already played out'); tl.push(['pattern has already played out', 'set to 0']); }
    // leg-by-leg evidence, and the short-leg guard: a leg of 1 to 4 intervals that is also under one third of its neighbour's
    // duration is not good evidence of a same-degree wave (similarity and balance), so such a count can never rate above Low
    const LI = legInfo(p, b, interval); p.legsInfo = LI.rows; p.shortLegs = LI.short; p.balance = LI.bal; p.weakLeg = LI.weak;
    if (LI.weak) { tl.push([`${LI.weak.text}: capped at Low`, sc > 1 ? 'capped at 1' : 0]); sc = Math.min(sc, 1); why.push(`${LI.weak.text}, so it may belong to a smaller degree`); }
    p.confidence = sc >= 3 ? 'High' : sc >= 2 ? 'Medium' : 'Low'; p.confidenceWhy = why; p.confidenceTally = { steps: tl, total: sc, bands: '3 or more High, 2 Medium, 1 or less Low' };
    // next decision point
    const up = d === 1, side = up ? 'above' : 'below', other = up ? 'below' : 'above';
    p.next = p.done ? 'Wait for a new pattern to form.'
      : T === 'CORR' ? (p.stage1 ? (p.pastT1 ? `Past target 1. Next: target 2 at ${fmt(lv.t2)}; scenario fails ${other} ${fmt(lv.invalidation)}.` : `Confirmed. Next: target 1 at ${fmt(lv.t1)}; scenario fails ${other} ${fmt(lv.invalidation)}.`) : p.expired ? `The confirmation window closed on ${day(b, p.winI)} without a close ${side} the 0-B line, so this scenario has expired. It is still invalidated ${other} ${fmt(lv.invalidation)}.` : `Confirmed only on a close ${side} the 0-B line (${fmt(lv.trigger)} now; the line moves each session; ${sessionsLeft(p.winLeft || 0)}). Invalidated ${other} ${fmt(lv.invalidation)} (intraday high or low).`)
      : T === 'W2' ? `Wave 3 is confirmed only ${side} ${fmt(lv.trigger)}. Invalidated ${other} ${fmt(lv.invalidation)}.`
      : T === 'W3' ? (p.stage1 ? `Wave 3 confirmed. Next: ${fmt(lv.t1)} (161.8%). Invalidated ${other} ${fmt(lv.invalidation)}.` : `Wave 3 is confirmed only ${side} ${fmt(lv.trigger)}. Invalidated ${other} ${fmt(lv.invalidation)}.`)
      : T === 'W4' ? `Wave 4 must hold ${side} ${fmt(lv.invalidation)}. Wave 5 starts when price turns back ${up ? 'up' : 'down'} toward ${fmt(lv.t1)}.`
      : T === 'W5' ? `Final leg. Watch for a break of the 2-4 line, which ends the trend. Count fails ${other} ${fmt(lv.invalidation)}.`
      : T === 'IMP' ? `Five waves done. A correction ${up ? 'up' : 'down'} toward ${fmt(lv.t1)} is expected; fails ${other} ${fmt(lv.invalidation)}.`
      : T === 'TRI' ? `Thrust ${up ? 'up' : 'down'} toward ${fmt(lv.t1)} expected; fails ${other} ${fmt(lv.invalidation)}.`
      : `Range ${fmt(lv.rangeLow)} to ${fmt(lv.rangeHigh)} until the pattern completes.`;
    p.direction = p.done ? 'transitional' : T === 'DIA' ? 'sideways' : T === 'W2' ? 'transitional' : (T === 'CORR' && !p.stage1) ? 'transitional' : d === 1 ? 'bullish' : d === -1 ? 'bearish' : 'sideways';
    // rule table extras
    p.rules.forEach((x) => {
      x.result = x.ok === true ? 'Pass' : x.ok === false ? (x.kind === 'guideline' ? 'Warning' : x.kind === 'info' ? 'Note' : 'Fail') : (x.kind === 'confirmation' ? 'Pending' : 'Not enough data');
      x.meaning = x.kind === 'rule' ? 'Hard rule. A failure rejects this pattern outright.' : x.kind === 'guideline' ? 'Guideline. A miss lowers confidence but does not reject the pattern.' : x.kind === 'confirmation' ? (x.result === 'Pass' ? 'Post-pattern confirmation. Price has proved it.' : 'Post-pattern confirmation. Not proved by price yet.') : 'Informational.';
      x.affects = x.kind === 'guideline' ? (x.ok === false ? 'Lowers confidence' : 'No change') : x.kind === 'confirmation' ? (x.ok === true ? 'Raises confidence' : 'Lower until met') : x.kind === 'rule' ? 'Required' : 'None';
    });
  }

  // Plain-language "where are we now" line
  function nowOf(p) {
    const up = p.dir === 1;
    if (p.done) return 'Last pattern finished and hit its targets. A new structure is forming';
    if (p.type === 'W2') return `Wave 2 pullback after a first leg ${up ? 'up' : 'down'}${p.ripe ? '. It has enough depth and time to end, so wave 3 may start soon' : '. Still early'}`;
    if (p.type === 'W3') return `Wave 3 of a 5-wave ${up ? 'rise' : 'fall'}`;
    if (p.type === 'W4') return `Wave 4 pullback inside a 5-wave ${up ? 'rise' : 'fall'} (wave 5 still to come)`;
    if (p.type === 'W5') return `Wave 5, the last leg of a 5-wave ${up ? 'rise' : 'fall'}`;
    if (p.type === 'IMP') return `All 5 waves ${up ? 'down' : 'up'} are complete. Now in the ${up ? 'bounce' : 'pullback'} that corrects them`;
    if (p.type === 'CORR') return `A-B-C correction ${up ? 'down' : 'up'} is complete. Now in the first leg of the next move ${up ? 'up' : 'down'}`;
    if (p.type === 'TRI') return `Triangle (A-B-C-D-E) is complete. Now in the thrust ${up ? 'up' : 'down'} out of it`;
    return `Inside a sideways diametric, leg ${p.labels[p.labels.length - 1]} done`;
  }

  // Signal policy from the backtest: only "completed zigzag/flat, long, stage 1 met, not past T1" is a tested Buy.
  function biasOf(p, cloud, close) {
    if (!p) return { label: 'No clear pattern', tone: 'neutral', tested: false, why: 'No rule-valid pattern ends near the current price — most likely a complex correction still forming.' };
    if (p.done) return { label: 'Targets reached', tone: 'neutral', tested: false, why: 'The last completed pattern has already hit its targets — a new structure is forming. Wait for the next setup.' };
    if (p.type === 'CORR' && p.dir === 1) {
      if (p.stage1 && !p.pastT1) return { label: 'Bullish setup confirmed', tone: 'buy', tested: true, why: 'Completed correction with the 0-B line broken (stage 1). An earlier version of this engine was backtested on Nifty 50 daily charts, where this setup was the only one that beat random entries; the current engine has not been re-tested, so treat that as background, not proof.' };
      if (p.stage1 && p.pastT1) return { label: 'Bullish, extended past T1', tone: 'bull', tested: false, why: 'Correction confirmed, but price is already past target 1. Wait for a pullback that holds above the B level.' };
      return { label: 'Watch for confirmation', tone: 'watch', tested: false, why: `Correction looks complete; the bullish scenario is confirmed only on a close above the 0-B line (${fmt(p.levels.trigger)}).` };
    }
    if (p.type === 'CORR' && p.dir === -1) return { label: p.stage1 ? 'Bearish' : 'Caution', tone: 'bear', tested: false, why: 'An upward correction has ended — the larger trend points down. Short signals did not beat random entries in the backtest.' };
    if (p.type === 'W3') return { label: p.dir === 1 ? 'Bullish (wave 3)' : 'Bearish (wave 3)', tone: p.dir === 1 ? 'bull' : 'bear', tested: false, why: 'Trend wave in progress. Wave-3 entries were no better than random in the backtest — hold, don\'t add aggressively.' };
    if (p.type === 'W2') return p.dir === 1
      ? { label: p.ripe ? 'Watch: wave 3 may start' : 'Wave 2 dip (early)', tone: 'watch', tested: false, why: `Wave 2 pullback. Wave 3 is confirmed only above ${fmt(p.levels.trigger)}; the count fails below ${fmt(p.levels.invalidation)}. Wave-3 entries did not beat random entries in the backtest, so this is a watchlist signal, not a tested buy.` }
      : { label: p.ripe ? 'Caution: wave 3 down may start' : 'Wave 2 bounce (early)', tone: 'bear', tested: false, why: `Wave 2 bounce inside a new decline. Wave 3 down is confirmed below ${fmt(p.levels.trigger)}.` };
    if (p.type === 'W4') return { label: p.dir === 1 ? 'Uptrend, wave 4 dip' : 'Downtrend, wave 4 bounce', tone: p.dir === 1 ? 'bull' : 'bear', tested: false, why: 'Wave 4 is a pause inside the trend; one more leg (wave 5) is expected. This entry was not part of the backtest, so treat it as context.' };
    if (p.type === 'W5') return { label: p.dir === 1 ? 'Late uptrend (wave 5)' : 'Late downtrend (wave 5)', tone: p.dir === 1 ? 'bull' : 'bear', tested: false, why: 'Wave 5 is the final leg. Do not add here; watch for the 2-4 line to break, which signals the trend is over.' };
    if (p.type === 'IMP') return { label: p.dir === 1 ? 'Bounce expected' : 'Pullback expected', tone: p.dir === 1 ? 'bull' : 'bear', tested: false, why: 'Five waves complete — a correction against them should follow.' };
    if (p.type === 'TRI') return { label: p.dir === 1 ? 'Thrust up expected' : 'Thrust down expected', tone: p.dir === 1 ? 'bull' : 'bear', tested: false, why: 'Triangle complete. Triangle thrusts did not beat random entries in the backtest.' };
    return { label: 'Range-bound', tone: 'neutral', tested: false, why: 'Sideways diametric — trade the range or wait for it to complete.' };
  }

  function overall(res) {
    const tf = ['1d', '1wk', '1mo'].map((k) => res[k]).filter((x) => x && !x.error);
    const dirOf = (x) => (x.primary ? x.primary.direction : 'sideways');
    const conf = tf.find((x) => x.bias.tested);
    // a wave 4 is a move AGAINST the trend: the stock is bouncing in a downtrend (or dipping in an uptrend) right now,
    // so it does not count as a vote for the trend direction until wave 5 actually resumes it
    const counter = (x) => x.primary && x.primary.type === 'W4' && !x.primary.done;
    const bulls = tf.filter((x) => !counter(x) && dirOf(x) === 'bullish').length, bears = tf.filter((x) => !counter(x) && dirOf(x) === 'bearish').length;
    const ctr = tf.filter(counter);
    const watch = tf.find((x) => x.bias.tone === 'watch');
    let v;
    if (!tf.length) v = { label: 'Insufficient data', tone: 'neutral', code: 'NODATA', text: 'Not enough price history on any timeframe to produce a wave count.' };
    else if (tf.every((x) => !x.primary)) v = { label: 'Avoid / insufficient evidence', tone: 'neutral', code: 'NODATA', text: 'No rule-valid wave count on any timeframe.' };
    else if (conf && !bears && (conf.primary.confidence === 'Low' || !conf.primary.check.ok)) v = { label: 'Bullish setup developing', tone: 'bull', code: 'DEV', text: `${conf.name} chart: completed correction with the 0-B line broken, but the count is low confidence (${(conf.primary.confidenceWhy || []).join('; ') || 'weak rule support'}), so it is not rated as confirmed.`, from: conf.interval };
    else if (conf && !bears) v = { label: 'Confirmed bullish structure', tone: 'buy', code: 'CONF', text: `${conf.name} chart: completed correction, confirmed by a break of the 0-B line. No timeframe is bearish.`, from: conf.interval };
    else if (conf) v = { label: 'Bullish setup developing', tone: 'watch', code: 'DEV', text: `${conf.name} chart has a confirmed bullish setup, but another timeframe is bearish. Treat as conditional.`, from: conf.interval };
    else if (ctr.length && bears < 2 && bulls < 2) {
      const c = ctr[ctr.length - 1], up = c.primary.dir === 1, lv = c.primary.levels;
      const daily = tf.find((x) => x.interval === '1d' && !counter(x) && x.primary);
      v = { label: up ? 'Pullback inside an uptrend' : 'Bounce inside a downtrend', tone: 'watch', code: 'WATCH', from: c.interval,
        text: `${c.name} chart: the larger trend is ${up ? 'up' : 'down'}, but price is now in a wave 4 ${up ? 'pullback' : 'bounce'} against it. Wave 5 ${up ? 'up' : 'down'} is expected after it, toward ${fmt(lv.t1)}. The ${up ? 'uptrend' : 'downtrend'} count fails ${up ? 'below' : 'above'} ${fmt(lv.invalidation)}; beyond that, the trend has likely changed.${daily ? ` Daily chart: ${daily.primary.name.toLowerCase()} (${dirOf(daily)}).` : ''}` };
    }
    else if (bears >= 2) v = { label: 'Bearish structure', tone: 'bear', code: 'BEAR', text: 'Two or more timeframes have bearish counts.' };
    else if (bulls >= 2) v = { label: 'Bullish setup developing', tone: 'bull', code: 'DEV', text: 'Two or more timeframes are bullish, but there is no confirmed entry setup right now.' };
    else if (watch) v = { label: 'Watch for confirmation', tone: 'watch', code: 'WATCH', text: `${watch.name}: ${watch.primary ? watch.primary.next : watch.bias.why}`, from: watch.interval };
    else v = { label: 'Neutral / conflicting timeframes', tone: 'neutral', code: 'NEUT', text: 'Timeframes disagree or show no clean pattern.' };
    const parts = ['1mo', '1wk', '1d'].map((k) => res[k]).filter((x) => x && !x.error).map((x) => `${x.name} ${dirOf(x)}${x.primary ? ` (${x.primary.name}, ${x.primary.confirm})` : ' (no count)'}`);
    const color = bears && bulls ? 'red' : bears >= 2 || (bears && !bulls && tf.length <= 2) ? 'red' : bulls === tf.length && tf.length >= 2 ? 'green' : 'amber';
    if (!tf.length) { v.align = { color: 'amber', label: 'No timeframe available', text: 'Not enough history to compare timeframes.' }; return v; }
    // evidence for and against, and what would change the conclusion (all taken from the counts above, nothing added)
    const ev = { bull: [], bear: [], open: [], weak: [] }, change = [];
    for (const x of tf) {
      const q = x.primary; if (!q) { ev.open.push(`${x.name}: no rule-valid count`); continue; }
      const line = `${x.name}: ${q.name} (${x.method === 'EW' ? 'Elliott' : 'NEoWave'}), ${q.confirm}, ${q.confidence.toLowerCase()} confidence`;
      const dr = dirOf(x);
      if (counter(x)) ev.open.push(`${line}; price is moving against the ${q.dir === 1 ? 'uptrend' : 'downtrend'} in wave 4`);
      else if (dr === 'bullish') ev.bull.push(line); else if (dr === 'bearish') ev.bear.push(line); else ev.open.push(`${line}; ${q.done ? 'pattern finished, nothing active' : 'direction not settled'}`);
      const opp = (x.alternates || []).find((a) => a.dir && q.dir && a.dir !== q.dir && !a.impAlt);
      if (opp) (q.dir === 1 ? ev.bear : ev.bull).push(`${x.name} alternate count (${opp.name}) points ${opp.dir === 1 ? 'up' : 'down'}`);
      const gl = q.rules.filter((r) => r.kind === 'guideline' && r.ok === false).length;
      if (gl && dr !== 'sideways' && dr !== 'transitional') ev.weak.push(`${x.name}: ${gl} guideline${gl > 1 ? 's' : ''} of the ${dr} count not met, which lowers its confidence`);
      if (!q.done && q.check.ok && q.dir) {
        const L2 = q.levels, up = q.dir === 1;
        if (L2.trigger != null && !q.stage1) change.push(`${x.name}: a close ${up ? 'above' : 'below'} ${fmt(L2.trigger)} would confirm the ${up ? 'bullish' : 'bearish'} count`);
        if (L2.invalidation != null) change.push(`${x.name}: a move ${up ? 'below' : 'above'} ${fmt(L2.invalidation)} cancels the ${up ? 'bullish' : 'bearish'} count`);
      }
    }
    v.evidence = ev; v.change = change;
    const ms = [...new Set(tf.filter((x) => x.primary).map((x) => x.method))];
    v.method = ms.length === 1 ? ms[0] : ms.length ? 'MIXED' : null;
    v.align = { color, label: color === 'green' ? 'Timeframes aligned' : color === 'red' ? (bears && bulls ? 'Timeframes conflict' : 'Downside risk') : 'Mixed / transitioning', text: parts.join(', ') + '.' };
    return v;
  }

  // Short stage code for lists: BUY, W2R (wave 2 mature), W2, W3, W4, W5, IMP, CORR, TRI, DIA, DONE, NONE + direction
  function stageOf(r) {
    if (!r || r.error) return null;
    const p = r.primary; if (!p) return { c: 'NONE', d: 0, t: 'neutral', l: r.bias.label };
    const c = p.done ? 'DONE' : r.bias.tested ? 'BUY' : p.type === 'W2' ? (p.ripe ? 'W2R' : 'W2') : p.type;
    const r2 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100), lv = p.levels, ok = p.check.ok;
    const ia = [p, ...(r.alternates || [])].some((c) => c && IMPT.includes(c.type)) ? 1 : 0;
    return { ia, m: r.method === 'EW' ? 'E' : 'N', c, d: p.dir, t: r.bias.tone, l: r.bias.label, pn: p.name, wl: p.waveLabel, dr: p.direction, cf: p.confidence[0], cs: p.confirm, dg: p.degree, sl: p.shortLegs || 0, wk: p.weakLeg ? 1 : 0,
      tr: ok && lv.trigger != null && !p.stage1 ? r2(lv.trigger) : null, inv: ok ? r2(lv.invalidation) : null, t1: ok ? r2(lv.t1) : null, rr: r2(p.check.rr), ls: p.check.status && !['ok', 'target1_reached', 'target1_missing'].includes(p.check.status) ? p.check.status : undefined };
  }

  const api = { validateLevels, auditStage, tickOf, toTick, legPair, legInfo, VERSION, setConfig, config: () => ({ ...CFG }), intervalsOf, timeBalance, SHORT_MAX, cleanPath, bodyCuts, analyze, overall, stageOf, atrPct, ichimoku, zigzag, fmt, TF };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NeoWave = api;
})(typeof window !== 'undefined' ? window : globalThis);
