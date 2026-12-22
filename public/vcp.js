/* WaveFolio trend-template and volatility-contraction detector.
   The ideas are Mark Minervini's (trend template for a stage 2 uptrend, volatility contraction pattern, pivot buy point),
   as published in his books and taught in his workshops. This is an independent, simplified, rule-based implementation: it is not his software,
   not endorsed by him, and it has not been backtested. Daily candles only (settled closes). */
(function (root) {
  'use strict';
  const VERSION = 'WaveFolio VCP detector v1.4';
  const sma = (b, n, end = b.length) => { if (end < n) return null; let s = 0; for (let i = end - n; i < end; i++) s += b[i].c; return s / n; };
  const avgVol = (b, n, end = b.length) => { const a = b.slice(Math.max(0, end - n), end).map((x) => x.v).filter((v) => v > 0); return a.length >= Math.min(n, 5) ? a.reduce((x, y) => x + y, 0) / a.length : null; };

  // IBD-style strength score from the stock's own history: the latest quarter counts double. Ranked against all stocks at build time.
  function rsScore(b) {
    const n = b.length; if (n < 253) return null;
    const c = (k) => b[n - 1 - k].c, q = (a, z) => c(a) / c(z) - 1;
    return 0.4 * q(0, 63) + 0.2 * q(63, 126) + 0.2 * q(126, 189) + 0.2 * q(189, 252);
  }

  // The eight trend-template checks. rs = percentile rank 1-99 among all NSE stocks (our own calculation), or null.
  function trendTemplate(b, rs) {
    const n = b.length; if (n < 222) return null;
    const p = b[n - 1].c, m50 = sma(b, 50), m150 = sma(b, 150), m200 = sma(b, 200), m200a = sma(b, 200, n - 21), m200b = n >= 305 ? sma(b, 200, n - 105) : null;
    const yr = b.slice(-252), hi = Math.max(...yr.map((x) => x.h)), lo = Math.min(...yr.map((x) => x.l));
    const f = (v) => (v == null ? '—' : v.toLocaleString('en-IN', { maximumFractionDigits: v >= 1000 ? 0 : v >= 100 ? 1 : 2 })), pc = (v) => (v * 100).toFixed(0) + '%';
    const T = (name, ok, detail, need) => ({ name, ok, detail, need });
    const tests = [
      T('Price above the 150-day and 200-day averages', p > m150 && p > m200, `price ${f(p)}, 150-day ${f(m150)}, 200-day ${f(m200)}`, 'price above both'),
      T('150-day average above the 200-day average', m150 > m200, `150-day ${f(m150)}, 200-day ${f(m200)}`, '150-day higher'),
      T('200-day average rising for at least 1 month', m200a != null && m200 > m200a, `now ${f(m200)}, a month ago ${f(m200a)}${m200b != null ? `, 5 months ago ${f(m200b)}` : ''}`, 'higher than a month ago (5 months preferred)'),
      T('50-day average above the 150-day and 200-day averages', m50 > m150 && m50 > m200, `50-day ${f(m50)}`, '50-day above both'),
      T('Price at least 30% above its 52-week low', p >= lo * 1.3, `${pc(p / lo - 1)} above the low of ${f(lo)}`, '30% or more'),
      T('Price within 25% of its 52-week high', p >= hi * 0.75, `${pc(1 - p / hi)} below the high of ${f(hi)}`, 'within 25%'),
      T('Relative strength rank 70 or higher', rs == null ? null : rs >= 70, rs == null ? 'rank not available' : `rank ${rs} of 99 (WaveFolio calculation, not the IBD rating)`, '70 or more, 90s preferred'),
      T('Price above the 50-day average', p > m50, `price ${f(p)}, 50-day ${f(m50)}`, 'price above'),
    ];
    const known = tests.filter((t) => t.ok !== null);
    return { tests, pass: known.filter((t) => t.ok).length, of: known.length, all: tests.every((t) => t.ok === true), m50, m150, m200, hi52: hi, lo52: lo, long200: m200b != null && m200a > m200b };
  }

  // Swing highs and lows with a small percentage threshold, so the tight final contractions are still seen.
  function swings(b, thr) {
    const P = []; let dir = 0, hi = 0, lo = 0;
    for (let i = 1; i < b.length; i++) {
      if (b[i].h > b[hi].h) hi = i; if (b[i].l < b[lo].l) lo = i;
      if (dir >= 0 && b[i].c < b[hi].h * (1 - thr) && hi < i) { P.push({ i: hi, p: b[hi].h, k: 'H' }); dir = -1; lo = i; for (let j = hi + 1; j <= i; j++) if (b[j].l < b[lo].l) lo = j; hi = i; }
      else if (dir <= 0 && b[i].c > b[lo].l * (1 + thr) && lo < i) { if (dir === 0 && lo === 0) { dir = 1; hi = i; continue; } P.push({ i: lo, p: b[lo].l, k: 'L' }); dir = 1; hi = i; for (let j = lo + 1; j <= i; j++) if (b[j].h > b[hi].h) hi = j; lo = i; }
    }
    return P;
  }

  /* Volatility contraction pattern on daily candles.
     Base = from the highest high of the last 65 weeks to now. Inside it, each pullback (swing high to the next swing low) is a contraction.
     Hard conditions: 2 to 6 contractions (or one tight flat range of 10% or less lasting 5 weeks or more); base 3 to 65 weeks;
     deepest pullback 8% to 50%; every later pullback smaller than the one before (10% tolerance) and at a higher low;
     last pullback under 10%, because the method caps the loss near 8%; price still inside the base or just out of it. */
  function detect(b, ix) {
    const n = b.length; if (n < 120) return null;
    const win = Math.min(n - 1, 325), s0 = n - 1 - win; let hi = s0;
    for (let i = s0; i < n; i++) if (b[i].h >= b[hi].h) hi = i;
    // if the high is today's (a breakout), the base high is the highest high before the last 5 sessions
    let top = hi; if (n - 1 - top < 5) { top = s0; for (let i = s0; i < n - 5; i++) if (b[i].h >= b[top].h) top = i; }
    const baseDays = n - 1 - top; if (baseDays < 15) return null;
    // Pullbacks in time order. A new pullback is counted when price drops from a later high by at least a quarter of the previous
    // pullback's depth (2% minimum), so small wiggles inside a deep correction are ignored but tight ones on the right side are seen.
    // A lower low extends (or merges into) the earlier pullback, so every counted low is higher than the one before.
    // Once a pullback is 6% or less, later wiggles of similar size are read as one tight range: its top is the pivot, its bottom the low.
    const mk = (hI, lI) => ({ hi: b[hI].h, hiI: hI, lo: b[lI].l, loI: lI });
    const C = []; let cur = null, cand = -1;
    { let lI = top + 1; for (let i = top + 1; i < n; i++) if (b[i].l < b[lI].l) lI = i; // the first pullback runs to the lowest low of the base
      cur = mk(top, lI); C.push(cur);
      for (let i = lI + 1; i < n; i++) {
        if (b[i].l < cur.lo) { cur.lo = b[i].l; cur.loI = i; cand = -1; continue; }
        if (cand < 0 || b[i].h >= b[cand].h) { cand = i; continue; }
        const dCur = 1 - cur.lo / cur.hi, thr = Math.max(0.02, 0.25 * dCur);
        if (b[i].l <= b[cand].h * (1 - thr)) {
          if (C.length > 1 && dCur <= 0.06 && 1 - cur.lo / Math.max(cur.hi, b[cand].h) <= 0.08) { cur.hi = Math.max(cur.hi, b[cand].h); if (b[cand].h >= cur.hi) cur.hiI = cand; cur.tight = (cur.tight || 1) + 1; }
          else { cur = mk(cand, i); C.push(cur); }
          cand = -1;
        }
      }
    }
    for (const c of C) { c.depth = 1 - c.lo / c.hi; c.vol = avgVol(b, Math.max(3, c.loI - c.hiI + 1), Math.max(c.loI, c.hiI) + 1); }
    const base = { topI: top, top: b[top].h, days: baseDays, weeks: Math.round(baseDays / 5), contractions: C };
    const why = [];
    const flat = C.length === 1 && C[0].depth <= 0.10 && C[0].depth >= 0.03 && baseDays >= 25;
    if (C.length < 2 && !flat) why.push(C.length ? 'only one pullback inside the base, and it is not a tight flat range' : 'no pullback inside the base yet');
    if (C.length > 6) why.push('more than six pullbacks: loose, not tightening');
    if (baseDays > 325) why.push('base longer than 65 weeks');
    if (C.length && !flat && C[0].depth < 0.08) why.push(`first pullback ${(C[0].depth * 100).toFixed(0)}% is too shallow to be a base (under 8%)`);
    if (C.length && C[0].depth > 0.5) why.push(`first pullback ${(C[0].depth * 100).toFixed(0)}% is deeper than 50%: too much damage overhead`);
    for (let k = 1; k < C.length; k++) if (C[k].depth > C[k - 1].depth * 1.1) { why.push(`pullback ${k + 1} (${(C[k].depth * 100).toFixed(0)}%) is not smaller than pullback ${k} (${(C[k - 1].depth * 100).toFixed(0)}%)`); break; }
    const last = C[C.length - 1];
    if (last && last.depth > 0.10) why.push(`last pullback ${(last.depth * 100).toFixed(0)}% is not tight (10% or more)`);
    if (why.length || !last) return { ok: false, why, base };
    const pivot = last.hi, stop = last.lo, p = b[n - 1].c, v50 = avgVol(b, 50), v10 = avgVol(b, 10);
    if (p < stop * 0.97) return { ok: false, why: ['price has fallen below the low of the last pullback'], base };
    // volume: quiet during the last contraction and in the latest sessions
    const dry = v50 && v10 ? v10 / v50 : null, volShrink = last.vol && C[0].vol ? last.vol / C[0].vol : null;
    // state against the pivot
    let bo = -1; for (let i = Math.max(last.loI + 1, n - 10); i < n; i++) if (b[i].c > pivot && (i === 0 || b[i - 1].c <= pivot)) bo = i;
    const boVol = bo >= 0 && v50 ? b[bo].v / (avgVol(b, 50, bo) || v50) : null;
    const dist = p / pivot - 1;
    const state = p > pivot ? (dist > 0.05 ? 'EXT' : bo >= 0 ? (boVol != null && boVol >= 1.4 ? 'BO' : 'BOW') : 'EXT') : dist >= -0.05 ? 'PIV' : 'FORM';
    const label = { BO: 'Breakout on volume', BOW: 'Breakout without volume', EXT: 'Extended past the pivot', PIV: 'At the pivot', FORM: 'Base still forming' }[state];
    // loss from an entry at the pivot down to the last low, as a share of the ENTRY price (not of the stop)
    const risk = 1 - stop / pivot;
    const notes = [];
    if (dry != null) notes.push(dry <= 0.8 ? `Volume has dried up: last 10 days are ${(dry * 100).toFixed(0)}% of the 50-day average.` : `Volume has not dried up: last 10 days are ${(dry * 100).toFixed(0)}% of the 50-day average.`);
    if (volShrink != null) notes.push(volShrink < 1 ? 'Volume was lower in the last pullback than in the first.' : 'Volume was not lower in the last pullback than in the first.');
    if (risk > 0.08) notes.push(`The distance from pivot to the last low is ${(risk * 100).toFixed(0)}%, wider than the roughly 8% maximum loss the method allows.`);
    if (state === 'EXT') notes.push('Price is more than 5% past the pivot: a late entry carries more risk than the pattern intends.');
    if (state === 'BOW') notes.push('The breakout day had less than 1.4 times average volume, so demand is not confirmed.');
    let u200 = false; if (n >= 200 + baseDays) for (let i = top + 1; i < n && !u200; i += 3) { const m = sma(b, 200, i + 1); if (m && b[i].c < m) u200 = true; }
    if (u200) notes.push('Price closed below its 200-day average inside this base. Bases that undercut the 200-day fail more often.');
    // lowest volume should sit in the final range: compare it with the whole base
    const vBase = avgVol(b, baseDays, n), volLast = last.vol && vBase ? last.vol / vBase : null;
    if (volLast != null) notes.push(volLast <= 0.85 ? `Volume in the final range is ${(volLast * 100).toFixed(0)}% of the base average: supply has gone quiet there.` : `Volume in the final range is ${(volLast * 100).toFixed(0)}% of the base average: it has not gone quiet yet.`);
    // time compression: a right side that ran straight back up has had little time to shed supply
    const downD = C[0].loI - top, upD = Math.max(last.hiI, last.loI) - C[0].loI, fast = C[0].depth >= 0.15 && downD >= 8 && upD < downD * 0.35;
    if (fast) notes.push('The right side came back up much faster than the left side fell. The method prefers to wait for it to build and tighten.');
    // depth against the index over the same decline
    let vsIx = null;
    if (ix && ix.length > 50) { const t0 = b[top].t, t1 = b[C[0].loI].t; let h = null, l = null; for (const x of ix) { if (x.t < t0 - 5 * 864e5 || x.t > t1 + 864e5) continue; if (h == null || x.h > h) { h = x.h; l = x.l; } if (l == null || x.l < l) l = x.l; }
      if (h && l) { const d = 1 - l / h; vsIx = { ix: d, mult: d > 0.005 ? C[0].depth / d : null }; if (C[0].depth >= 0.2 && d > 0.02 && C[0].depth > d * 3) notes.push(`The deepest pullback (${(C[0].depth * 100).toFixed(0)}%) was ${(C[0].depth / d).toFixed(1)} times the Nifty 50's fall over the same weeks (${(d * 100).toFixed(0)}%): weaker than the market.`); } }
    const loose = u200 && C.length >= 4;
    if (loose) notes.push('Wide base with many pullbacks that also dipped under the 200-day: the look of a late-stage base, which fails more often.');
    let squat = false, viol = false;
    if (bo >= 0) {
      squat = b[bo].c < (b[bo].h + b[bo].l) / 2;
      for (let i = bo + 1; i < n; i++) { const m20 = sma(b, 20, i + 1); if (m20 && b[i].c < m20) viol = true; }
      if (squat) notes.push('The breakout day closed in the lower half of its range (a "squat"): a caution flag, not a failure, if the high is retaken within days.');
      if (viol) notes.push('Price has closed below its 20-day average since the breakout, which the method treats as a warning sign.');
    }
    const quality = (dry != null && dry <= 0.8 ? 1 : 0) + (volShrink != null && volShrink < 1 ? 1 : 0) + (risk <= 0.08 ? 1 : 0) + (C.length >= 3 ? 1 : 0) + (!u200 ? 1 : 0);
    return { ok: true, state, label, pivot, stop, risk, dist, base, n: C.length, depths: C.map((c) => c.depth), dry, volShrink, boI: bo, boVol, quality, notes, flat, u200, squat, viol, volLast, fast, vsIx, loose,
      footprint: `${base.weeks}W ${(C[0].depth * 100).toFixed(0)}/${(last.depth * 100).toFixed(0)} ${C.length}T` };
  }

  /* How the pattern fits the wave counts. st = { wd, ww, wm } stage objects from NeoWave.stageOf (c = stage code, d = direction, dr = direction word).
     A contraction base is a pause inside an uptrend, so it should sit where the wave count also expects a continuation up. */
  function combine(tt, v, st) {
    const tfs = [['Daily', st.wd], ['Weekly', st.ww], ['Monthly', st.wm]].filter(([, w]) => w && w.c && w.c !== 'NONE');
    const big = [st.ww, st.wm].filter((w) => w && w.c && w.c !== 'NONE');
    // a bounce after five waves down (IMP, d = 1) is counter-trend, so it is not support for a continuation base
    const bull = (w) => w.c !== 'IMP' && w.c !== 'DONE' && (w.dr === 'bullish' || (w.d === 1 && ['W3', 'W4', 'BUY', 'TRI', 'W2', 'W2R'].includes(w.c)));
    const bear = (w) => w.c !== 'DONE' && (w.dr === 'bearish' || (w.c === 'IMP' && w.d === 1));
    const late = big.filter((w) => (w.c === 'W5' && w.d === 1) || (w.c === 'IMP' && w.d === -1)); // final leg up, or five waves up already complete
    const tpl = tt && tt.all, has = v && v.ok;
    const name = (w) => tfs.find(([, x]) => x === w)[0];
    let code, label, tone, text;
    if (!tt) return { code: 'NA', label: 'Not enough history', tone: 'neutral', text: 'Fewer than 222 daily candles, so the trend template cannot be checked.' };
    if (has && tpl && late.length) { code = 'LATE'; tone = 'watch'; label = 'Base in a mature trend';
      text = `The contraction base and trend template are in place, but the ${name(late[0]).toLowerCase()} wave count reads the advance as ${late[0].c === 'W5' ? 'wave 5, the final leg' : 'five waves already complete'}. Late-stage bases fail more often, so the wave count argues for caution.`; }
    else if (has && tpl && big.some(bear)) { const w = big.find(bear); code = 'CONF'; tone = 'bear'; label = 'Pattern and wave count disagree';
      text = `Price action shows a contraction base in an uptrend, but the ${name(w).toLowerCase()} wave count is bearish (${w.pn || w.l}). One of the two readings is wrong; neither should be trusted alone here.`; }
    else if (has && tpl && big.some(bull)) { const w = big.find(bull); code = 'ALIGN'; tone = 'buy'; label = 'Base agrees with the wave count';
      text = `The trend template passes, a contraction base is present (${v.label.toLowerCase()}), and the ${name(w).toLowerCase()} wave count also points up (${w.pn || w.l}). The two methods, which use different rules, agree on a continuation.`; }
    else if (has && tpl) { code = 'VCP'; tone = 'bull'; label = 'Base without wave support';
      text = 'The trend template passes and a contraction base is present, but no weekly or monthly wave count points clearly up. The pattern stands on price action alone.'; }
    else if (has && !tpl) { code = 'WEAK'; tone = 'neutral'; label = 'Contraction without a confirmed uptrend';
      text = `Pullbacks are tightening, but only ${tt.pass} of ${tt.of} trend-template checks pass. Minervini's method buys this pattern only in a confirmed stage 2 uptrend.`; }
    else if (tpl && big.some(bull)) { code = 'TREND'; tone = 'bull'; label = 'Uptrend with wave support, no base yet';
      text = 'The trend template passes and a larger wave count points up, but there is no tightening base to define a low-risk pivot. Wait for one to form.'; }
    else if (tpl) { code = 'TPL'; tone = 'neutral'; label = 'Uptrend only'; text = 'The trend template passes. There is no contraction base and no bullish larger wave count.'; }
    else if (tfs.some(([, w]) => w.c === 'BUY')) { code = 'EARLY'; tone = 'watch'; label = 'Wave setup before the trend has turned';
      text = `A wave count shows a completed correction, but only ${tt.pass} of ${tt.of} trend-template checks pass. This is an early reversal read: the wave method is ahead of the trend method, which would wait for stage 2.`; }
    else { code = 'NONE'; tone = 'neutral'; label = 'No trend-template setup'; text = `${tt.pass} of ${tt.of} trend-template checks pass and there is no contraction base.`; }
    return { code, label, tone, text };
  }

  const api = { VERSION, trendTemplate, detect, combine, rsScore, sma };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VCP = api;
})(typeof window !== 'undefined' ? window : globalThis);
