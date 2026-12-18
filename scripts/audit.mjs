// Independent audit of wave counts. It does NOT reuse the engine's own rule code: every check is recomputed
// from the pivots and candles, using the hard rules of the NEoWave skill (Neely + course), with the skill's ±4% tolerance.
// Used by the build; results go to universe.audit and /api/summary.
const TOL = 0.04;
const legsOf = (P) => P.slice(1).map((q, k) => ({ size: Math.abs(q.p - P[k].p), bars: Math.max(1, q.i - P[k].i), dir: q.p > P[k].p ? 1 : -1 }));

export function newAudit() { return { counts: 0, byTf: {}, fail: {}, ex: {}, stale: 0, staleEx: [] }; }

function bump(A, key, ex) { A.fail[key] = (A.fail[key] || 0) + 1; (A.ex[key] ||= []); if (A.ex[key].length < 8) A.ex[key].push(ex); }

export function auditCount(A, NW, sym, tf, bars, p) {
  if (!p || !bars || !bars.length) return;
  A.counts++; A.byTf[tf] = (A.byTf[tf] || 0) + 1;
  const neo = p.method !== 'EW'; A.byMethod = A.byMethod || {}; A.byMethod[neo ? 'NEO' : 'EW'] = (A.byMethod[neo ? 'NEO' : 'EW'] || 0) + 1;
  const tag = `${sym} ${tf} ${neo ? 'NEO' : 'EW'} ${p.type}`, P = p.P, L = legsOf(P), last = bars.length - 1;
  const f = (key) => bump(A, key, tag);
  // 1. pivots are real swing extremes: a high sits on that candle's high, a low on its low, and no candle between two
  //    labelled points goes beyond them (otherwise the label is on the wrong candle).
  for (let k = 0; k < P.length; k++) {
    const nb = P[k + 1] || P[k - 1], hi = nb ? P[k].p > nb.p : true, bar = bars[P[k].i];
    if (!bar || Math.abs((hi ? bar.h : bar.l) - P[k].p) > P[k].p * 0.001) { f('pivot not on the candle high/low'); break; }
  }
  for (let k = 1; k < P.length; k++) {
    const lo = Math.min(P[k - 1].p, P[k].p), hi = Math.max(P[k - 1].p, P[k].p);
    let bad = false; for (let j = P[k - 1].i + 1; j < P[k].i; j++) if (bars[j].h > hi * 1.001 || bars[j].l < lo * 0.999) { bad = true; break; }
    if (bad) { f('price went beyond a wave end between two labels'); break; }
  }
  for (let k = 2; k < P.length; k++) if (Math.sign(P[k].p - P[k - 1].p) === Math.sign(P[k - 1].p - P[k - 2].p)) { f('labels do not alternate up/down'); break; }
  // 2. drawn lines
  if (neo) for (let k = 1; k < P.length; k++) if (NW.bodyCuts(bars, P[k - 1], P[k])) { f('straight wave line cuts a candle body'); break; }
  if (neo && p.livePt && p.livePt.i > P[P.length - 1].i && NW.bodyCuts(bars, P[P.length - 1], p.livePt)) f('running wave line cuts a candle body');
  if (neo && p.line && NW.bodyCuts(bars, p.line[0], p.line[1])) f('trendline cuts a candle body');
  // 3. hard rules by pattern
  const T = p.type;
  if (T === 'IMP' || T === 'W5' || T === 'W4' || T === 'W3') {
    const [w1, w2, w3, w4, w5] = L;
    if (w2 && w2.size / w1.size > (neo ? 0.618 + TOL : 1)) f(neo ? 'impulse: wave 2 retraces more than 61.8% of wave 1' : 'elliott: wave 2 goes past the start of wave 1');
    if (w4 && (w1.dir === 1 ? P[4].p <= P[1].p : P[4].p >= P[1].p)) f('impulse: wave 4 overlaps wave 1');
    if (w5 && w3.size <= Math.min(w1.size, w5.size)) f('impulse: wave 3 is the shortest');
    if (neo && w5) { const s = [w1.size, w3.size, w5.size].sort((a, b) => b - a); if (s[0] / s[1] < 1.618 - TOL) f('impulse: no wave extended (161.8%)'); }
    if (neo && w5 && w5.size / w4.size < 0.382 - TOL) f('impulse: wave 5 under 38.2% of wave 4');
    if (neo && w5) { const t = L.map((x) => x.bars); for (let q = 0; q + 2 < t.length; q++) { const m = t.slice(q, q + 3); if (Math.max(...m) / Math.min(...m) < 1.1) { f('time: three adjacent waves equal in time'); break; } } }
    if (T === 'W4' && p.livePt && (w1.dir === 1 ? p.livePt.p <= P[1].p : p.livePt.p >= P[1].p)) f('impulse: running wave 4 already overlaps wave 1');
  }
  if (T === 'CORR') {
    const [a, b, c] = L, r = b.size / a.size, cr = c.size / a.size, passA = a.dir === 1 ? P[3].p > P[1].p : P[3].p < P[1].p;
    if (neo && b.bars < a.bars) f('zigzag/flat: B took less time than A');
    if (neo && (cr < 0.382 - TOL || cr > 2.618 * 1.04)) f('zigzag/flat: C outside 38.2-261.8% of A');
    if (r < (neo ? 0.618 - TOL : 0.578) && !passA) f('zigzag: C did not pass the end of A'); // 57.8–61.8% is a flat, where a C-failure is allowed
    if (r > 1.382 + TOL) f('flat: B beyond 138.2% of A');
  }
  if (T === 'TRI') {
    const rb = L[1].size / L[0].size; let n50 = 0; for (let q = 1; q < 5; q++) if (L[q].size / L[q - 1].size >= 0.5 - TOL) n50++;
    if (rb < 0.382 - TOL || rb > 2.618 + TOL) f('triangle: B outside 38.2-261.8% of A');
    if (n50 < 3) f('triangle: fewer than 3 of 4 legs retrace 50%');
    if (L[4].bars <= Math.min(...L.slice(0, 4).map((x) => x.bars))) f('triangle: E is the shortest in time');
  }
  if (T === 'DIA') {
    const r = L.slice(1).map((x, k) => x.bars / L[k].bars);
    if (r.some((x) => x < 0.618 - TOL || x > 1.618 + TOL)) f('diametric: adjacent legs not similar in time (61.8-161.8%)');
    if (L.length === 7 && L[6].size / L[4].size > 1.618 * 1.025) f('diametric: G longer than 161.8% of E');
  }
  // 4. state: primary must not be invalidated, levels must be on the right side of price
  if (p.invalid) f('primary count is already invalidated');
  const lv = p.levels || {}, d = p.dir, close = bars[last].c;
  if (p.check && p.check.ok && d && lv.invalidation != null && !(d * (close - lv.invalidation) > 0)) f('price is beyond the invalidation level');
  if (p.check && p.check.ok && d && lv.t1 != null && lv.t2 != null && d * (lv.t2 - lv.t1) < 0) f('target 2 before target 1');
}

export function auditRow(A, row, latest) { if (row.d && latest && row.d < latest) { A.stale++; if (A.staleEx.length < 10) A.staleEx.push(row.s + ' ' + row.d); } }
