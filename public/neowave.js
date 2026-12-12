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
      } else if (dir === 1) {
        if (b[i].h >= ep) { ep = b[i].h; ei = i; }
        else if (b[i].l <= ep * (1 - thr)) { piv.push({ i: ei, p: ep, t: 'H' }); dir = -1; ei = i; ep = b[i].l; }
      } else {
        if (b[i].l <= ep) { ep = b[i].l; ei = i; }
        else if (b[i].h >= ep * (1 + thr)) { piv.push({ i: ei, p: ep, t: 'L' }); dir = 1; ei = i; ep = b[i].h; }
      }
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
  const dateOf = (b, i) => b[Math.min(i, b.length - 1)].t;

  // first bar after `from` where the close crosses line a-b in direction d (within maxJ), else -1
  function lineBreak(b, a, bb, from, d, maxJ) {
    for (let j = from + 1; j <= Math.min(b.length - 1, maxJ); j++) { const lv = lineAt(a, bb, j); if (d === 1 ? b[j].c > lv : b[j].c < lv) return j; }
    return -1;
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
      R('B takes at least A\'s time', B.bars >= A.bars, `${B.bars} vs ${A.bars} bars`),
      R('C is 38.2–261.8% of A', c >= 0.342 && c <= 2.7, pct(c)),
      R('Similarity & balance (price and time ≥ ⅓)', sbOK(A, B) && sbOK(B, C), 'A-B, B-C', 'guideline'),
      R('A, B, C not all equal in time', Math.max(A.bars, B.bars, C.bars) / Math.min(A.bars, B.bars, C.bars) >= 1.1, `${A.bars}, ${B.bars}, ${C.bars} bars`),
    ];
    let name = null;
    if (r >= 0.01 && r <= 0.658 && passA) { name = c < 0.618 ? 'Zigzag (truncated C)' : c <= 1.618 ? 'Zigzag' : 'Zigzag (elongated C)'; rules.unshift(R('B retraces 1–61.8% of A', true, pct(r)), R('C passes the end of A', true, '')); }
    else if (r >= 0.578 && r <= 1.382) { name = r <= 0.8 ? 'Flat (weak B)' : r <= 1 ? 'Flat (normal B)' : 'Flat (strong B)'; rules.unshift(R('B retraces ≥ 61.8% of A', true, pct(r)), R('C passes the end of A', passA, passA ? 'yes' : 'C-failure', 'info')); }
    else return null;
    if (!rules.every((x) => x.ok || x.kind !== 'rule')) return null;
    const d = -C.dir, last = b.length - 1, close = b[last].c, cEnd = P[3];
    const invalid = firstBeyond(b, cEnd.i, cEnd.p, -d, last) >= 0;
    const s1 = lineBreak(b, P[0], P[2], cEnd.i, d, last), s2 = firstBeyond(b, cEnd.i, P[2].p, d, last);
    const win = cEnd.i + C.bars;
    rules.push(R('Stage 1: 0-B line broken within C\'s time', s1 >= 0 ? s1 <= win : null, s1 >= 0 ? `on ${day(b, s1)}${s1 <= win ? '' : ' (late)'}` : `pending — line at ${fmt(lineAt(P[0], P[2], last))} now, window to ${day(b, win)}`, 'confirmation'));
    rules.push(R('Stage 2: all of C retraced within C\'s time', s2 >= 0 ? s2 <= win : null, s2 >= 0 ? `on ${day(b, s2)}` : `pending — needs ${fmt(P[2].p)}`, 'confirmation'));
    const pastT1 = d === 1 ? close >= P[2].p : close <= P[2].p;
    return {
      type: 'CORR', name, dir: d, end: cEnd.i, P, labels: ['0', 'A', 'B', 'C'], rules, invalid,
      stage1: s1 >= 0 && s1 <= win, stage2: s2 >= 0 && s2 <= win, pastT1,
      levels: { invalidation: cEnd.p, trigger: s1 < 0 ? lineAt(P[0], P[2], last) : null, t1: P[2].p, t2: P[0].p },
      line: [P[0], P[2]],
      text: `${name} from ${fmt(P[0].p)} ended at ${fmt(cEnd.p)} (${day(b, cEnd.i)}). Expected next: a move ${d === 1 ? 'up' : 'down'} toward ${fmt(P[2].p)}, then ${fmt(P[0].p)}.`,
    };
  }

  function impulseDone(b, P) {
    const L = legs(P), [w1, w2, w3, w4, w5] = L, up = w1.dir === 1;
    const s = [w1.size, w3.size, w5.size].slice().sort((a, b) => b - a);
    const overlap = up ? P[4].p <= P[1].p : P[4].p >= P[1].p;
    const t = L.map((x) => x.bars), three = [0, 1, 2].some((q) => { const m = t.slice(q, q + 3); return Math.max(...m) / Math.min(...m) < 1.1; });
    const rules = [
      R('Wave 2 ≤ 61.8% of wave 1', w2.size / w1.size <= 0.658, pct(w2.size / w1.size)),
      R('Wave 3 not the shortest', w3.size > Math.min(w1.size, w5.size), `1=${fmt(w1.size)} 3=${fmt(w3.size)} 5=${fmt(w5.size)}`),
      R('Wave 4 stays out of wave 1\'s zone', !overlap, overlap ? 'overlap → terminal only' : 'clear'),
      R('One extension ≥ 161.8% of next longest', s[0] / s[1] >= 1.578, (s[0] / s[1]).toFixed(2) + '×'),
      R('Wave 5 ≥ 38.2% of wave 4', w5.size / w4.size >= 0.342, pct(w5.size / w4.size)),
      R('5th failure allowed only after extended 3, wave 4 ≥ 61.8% of 3 and > wave 2', (up ? P[5].p > P[3].p : P[5].p < P[3].p) || (w3.size === s[0] && w4.size / w3.size >= 0.618 && w4.size > w2.size), (up ? P[5].p > P[3].p : P[5].p < P[3].p) ? 'wave 5 passed wave 3' : '5th failure'),
      R('No three adjacent waves equal in time', !three, t.join(', ') + ' bars'),
      R('Wave 2 longer than wave 1 in time (course)', w2.bars > w1.bars, `${w2.bars} vs ${w1.bars}`, 'guideline'),
      R('Wave 4 longer than wave 3 in time (course)', w4.bars > w3.bars, `${w4.bars} vs ${w3.bars}`, 'guideline'),
    ];
    if (!rules.filter((r) => r.kind === 'rule').every((r) => r.ok)) return null;
    const ext = s[0] === w1.size ? 1 : s[0] === w3.size ? 3 : 5, d = up ? -1 : 1, last = b.length - 1;
    const t1 = ext === 5 ? P[5].p - (P[5].p - P[4].p) * 0.618 : P[4].p, t2 = ext === 1 ? P[2].p : ext === 3 ? P[5].p - (P[5].p - P[0].p) * 0.618 : P[4].p;
    const s1 = lineBreak(b, P[2], P[4], P[5].i, d, last), win = P[5].i + w5.bars;
    rules.push(R('Stage 1: 2-4 line broken within wave-5 time', s1 >= 0 ? s1 <= win : null, s1 >= 0 ? `on ${day(b, s1)}` : `pending — line at ${fmt(lineAt(P[2], P[4], last))}`, 'confirmation'));
    const invalid = firstBeyond(b, P[5].i, P[5].p, up ? 1 : -1, last) >= 0;
    return {
      type: 'IMP', name: `Impulse complete (${ext}${ext === 1 ? 'st' : ext === 3 ? 'rd' : 'th'} extended)`, dir: d, end: P[5].i, P, labels: ['0', '1', '2', '3', '4', '5'], rules, invalid,
      stage1: s1 >= 0 && s1 <= win, stage2: false, pastT1: d === 1 ? b[last].c >= t1 : b[last].c <= t1,
      levels: { invalidation: P[5].p, trigger: s1 < 0 ? lineAt(P[2], P[4], last) : null, t1, t2 }, line: [P[2], P[4]],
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
      R('Point 0: prior swing retraced faster than it formed (course)', fast, fast ? 'yes' : 'no'),
      R('Wave 2 ≤ 61.8% of wave 1', r <= 0.658, pct(r)),
      R('Wave 2 longer than wave 1 in time (course)', w2.bars >= w1.bars, `${w2.bars} vs ${w1.bars} bars`),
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
      R('Wave 2 ≤ 61.8% of wave 1', r2 <= 0.658, pct(r2)),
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
      rules.push(R('Wave 4 retraces ≤ 61.8% of wave 3 so far', r4 <= 0.658, pct(r4)));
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
    rules.push(R('Wave 4 retraces ≤ 61.8% of wave 3', r4 <= 0.658, pct(r4)));
    rules.push(R('Wave 4 longer than wave 3 in time (course)', w4.bars > w3.bars, `${w4.bars} vs ${w3.bars}`, 'guideline'));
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
      R('Point 0: prior swing retraced faster than it formed (course)', fast, fast ? 'yes' : 'no'),
      R('Wave 2 retraces ≤ 61.8% of wave 1', r <= 0.658, pct(r)),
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
      R('B took less time than A', B.bars < A.bars, `${B.bars} vs ${A.bars}`),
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
    // 5–7 recent legs with similar times (adjacent 61.8–161.8%) → diametric forming
    for (const nl of [7, 6, 5]) {
      if (e < nl) continue;
      const P = pts.slice(e - nl, e + 1); if (P.some((x) => x.live)) continue;
      const L = legs(P), ratios = L.slice(1).map((x, k) => x.bars / L[k].bars);
      const bad = ratios.filter((x) => x < 0.582 || x > 1.658).length;
      if (bad > 1) continue;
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

  function day(b, i) { const d = new Date(dateOf(b, i)); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Kolkata' }); }

  // ---------- per-timeframe analysis ----------
  function analyze(bars, interval) {
    const cfg = TF[interval] || TF['1d'];
    if (!bars || bars.length < 60) return { interval, name: cfg.name, error: 'Not enough history' };
    const atr = atrPct(bars), thr = atr.map((a) => Math.max(cfg.min, (a || cfg.min / cfg.k) * cfg.k));
    const ich = ichimoku(bars), cloud = cloudState(bars, ich);
    const degrees = [1, 1.8].map((m, di) => {
      const z = zigzag(bars, thr.map((x) => x * m));
      return { di, mult: m, thr: thr[thr.length - 1] * m, piv: z.piv, live: z.live };
    });
    const cands = [], base = degrees[0].piv, N = base.length;
    const add = (c, tag) => { if (c) { c.span = Math.abs(Math.log(Math.max(...c.P.map((x) => x.p)) / Math.min(...c.P.map((x) => x.p)))); c.tag = tag; cands.push(c); } };
    // Compaction: pick k+1 pivots from the last 16 base pivots so every skipped swing stays inside its segment.
    const W = base.slice(Math.max(0, N - 16)), off = N - W.length;
    const okSeg = (a, z) => { const lo = Math.min(W[a].p, W[z].p), hi = Math.max(W[a].p, W[z].p); for (let q = a + 1; q < z; q++) if (W[q].p < lo - 1e-9 || W[q].p > hi + 1e-9) return false; return (z - a) % 2 === 1; };
    const combos = (k) => { const out = [], cur = []; const rec = (start) => { if (cur.length === k + 1) { if (cur[k] >= W.length - 4) out.push(cur.map((q) => W[q])); return; } for (let q = start; q < W.length; q++) { if (cur.length && !okSeg(cur[cur.length - 1], q)) continue; cur.push(q); rec(q + 1); cur.pop(); } }; rec(0); return out; };
    for (const P of combos(3)) add(correction(bars, P), 'c');
    for (const P of combos(5)) { add(impulseDone(bars, P), 'c'); add(triangle(bars, P), 'c'); }
    // impulses still in progress: the pattern must end at the latest confirmed pivot
    const endsNow = (P) => P[P.length - 1] === W[W.length - 1];
    for (const P of combos(3)) if (endsNow(P)) add(impulseLive(bars, P), 'c');
    for (const P of combos(4)) if (endsNow(P)) add(impulseLive(bars, P), 'c');
    for (const dg of degrees) {
      const pv = dg.piv, m = pv.length;
      if (dg.di === 1 && m >= 5) { add(impulseLive(bars, pv.slice(m - 4)), 'd'); add(impulseLive(bars, pv.slice(m - 5)), 'd'); }
    }
    for (const dg of degrees) {
      const piv = dg.piv, n = piv.length;
      if (n >= 4) add(waveThree(bars, piv, n - 1), 'd'); add(waveTwo(bars, piv), 'd'); add(diametric(bars, piv, n - 1), 'd');
    }
    // de-duplicate identical pivot sets found at several degrees
    const seen = new Set(), uniq = cands.filter((c) => { const k = c.type + c.P.map((x) => x.i).join(','); if (seen.has(k)) return false; seen.add(k); return true; });
    const last = bars.length - 1;
    uniq.forEach((c) => { c.done = c.levels.t2 != null && ['CORR', 'IMP', 'TRI'].includes(c.type) && firstBeyond(bars, c.end, c.levels.t2, c.dir, last) >= 0; });
    let valid = uniq.filter((c) => !c.invalid && !c.done);
    if (!valid.length) valid = uniq.filter((c) => !c.invalid).sort((a, b) => b.end - a.end).slice(0, 1);
    const pri = (c) => (c.type === 'CORR' && c.dir === 1 && c.stage1 && !c.pastT1 ? 9 : c.type === 'DIA' ? 1 : c.type === 'W2' ? (c.ripe ? 5 : 2) : c.type === 'TRI' ? 4 : 5);
    valid.sort((a, b) => (pri(b) - pri(a)) || (b.end - a.end) || (b.span - a.span));
    valid.forEach((c) => {
      c.now = nowOf(c);
      if (c.type === 'W3' && !c.livePt) { let lp = null; for (let j = c.end + 1; j <= last; j++) { const v = c.dir === 1 ? bars[j].h : bars[j].l; if (!lp || (c.dir === 1 ? v > lp.p : v < lp.p)) lp = { i: j, p: v }; } c.livePt = lp; c.liveLabel = '3'; }
    });
    const primary = valid[0] || null, alternates = valid.slice(1, 3);
    const piv = degrees[1].piv, live = degrees[1].live;
    const close = bars[bars.length - 1].c;
    return {
      interval, name: cfg.name, threshold: thr[thr.length - 1], degrees, pivots: piv, live, cloud, ich,
      primary, alternates, close, bias: biasOf(primary, cloud, close),
    };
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
      if (p.stage1 && !p.pastT1) return { label: 'Buy setup', tone: 'buy', tested: true, why: 'Completed correction with the 0-B line broken — the only setup that beat random entries in the 10-year backtest.' };
      if (p.stage1 && p.pastT1) return { label: 'Bullish — don\'t chase', tone: 'bull', tested: false, why: 'Correction confirmed, but price is already past target 1. Wait for a pullback that holds above the B level.' };
      return { label: 'Watch for buy trigger', tone: 'watch', tested: false, why: `Correction looks complete; buy trigger is a close above the 0-B line (${fmt(p.levels.trigger)}).` };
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
    const buy = tf.find((x) => x.bias.tested);
    const bulls = tf.filter((x) => ['buy', 'bull'].includes(x.bias.tone)).length, bears = tf.filter((x) => x.bias.tone === 'bear').length;
    if (buy) return { label: 'BUY', tone: 'buy', text: `${buy.name} chart has the backtested buy setup. ${bears ? 'A higher timeframe is bearish — size small.' : ''}`.trim(), from: buy.interval };
    if (bears >= 2) return { label: 'AVOID / SELL', tone: 'bear', text: 'Two or more timeframes point down.' };
    if (bulls >= 2) return { label: 'HOLD', tone: 'bull', text: 'Trend is up on two or more timeframes, but no tested entry right now.' };
    const watch = tf.find((x) => x.bias.tone === 'watch');
    if (watch) return { label: 'WATCH', tone: 'watch', text: `${watch.name}: ${watch.bias.why}` };
    return { label: 'NEUTRAL', tone: 'neutral', text: 'Timeframes disagree or no clean pattern — no action.' };
  }

  // Short stage code for lists: BUY, W2R (wave 2 mature), W2, W3, W4, W5, IMP, CORR, TRI, DIA, DONE, NONE + direction
  function stageOf(r) {
    if (!r || r.error) return null;
    const p = r.primary; if (!p) return { c: 'NONE', d: 0, t: 'neutral', l: r.bias.label };
    const c = p.done ? 'DONE' : r.bias.tested ? 'BUY' : p.type === 'W2' ? (p.ripe ? 'W2R' : 'W2') : p.type;
    return { c, d: p.dir, t: r.bias.tone, l: r.bias.label };
  }

  const api = { analyze, overall, stageOf, atrPct, ichimoku, zigzag, fmt, TF };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NeoWave = api;
})(typeof window !== 'undefined' ? window : globalThis);
