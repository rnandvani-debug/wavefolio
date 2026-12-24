// Forward record of the archived Top setups lists: what would have happened to an equal-weight paper book that takes each
// day's ranked list at the NEXT session's open. It only ever moves forward from the first archived day; nothing is simulated
// backwards, closed positions are never rewritten, and losing results are kept exactly like winning ones.
// This is a paper record under stated assumptions. It is not a broker statement and has not been independently verified.
export const FWD_RULES = {
  version: 'top-forward v1 (24 Dec 2026)',
  books: [10, 25, 50],
  entry: 'Open of the first trading session after the list date. No fill if the stock does not trade that session, or opens at or below its invalidation, or at or above target 1.',
  slots: 'Each book has as many equal slots as its size. A listed stock is taken only if it is not already held and a slot is free, in rank order; otherwise it is recorded as skipped.',
  exit: 'First of: invalidation (at the level, or at the open when the open is already through it), target 1 (at the level), or the close of the 63rd session held. If one candle touches both levels, invalidation is assumed first.',
  costs: { slippagePctEachSide: 0.2, roundTripChargesPct: 0.25, note: 'Assumptions, not broker quotes. Impact cost by order size, taxes on gains and stamp duty are not modelled.' },
  liquidity: 'A position is flagged when one slot of a Rs 1 crore book exceeds 5% of the stock\'s average daily traded value. Flagged positions are kept and counted separately.',
  corporateActions: 'A list-date close that no longer matches the provider\'s candle (more than 2% apart) is treated as an adjusted series and the levels are rescaled by the same factor. An overnight move of more than 25% while held is treated as a possible corporate action: the position is closed at the last settled close, flagged, and left out of the averages.',
  benchmark: 'Nifty 500 Total Return Index is the intended benchmark. No source for it is connected, so price indices are shown and labelled as price indices. They understate the benchmark by its dividends.',
  maturity: { days: 60, closed: 100, note: 'Below these counts the record is shown as insufficient evidence. They were fixed on 23 Dec 2026, before the first archived day.' },
  maxHold: 63, capital: 1e7, partPct: 5, caGap: 0.25, adjTol: 0.02,
};
const R4 = (v) => Math.round(v * 1e6) / 1e6, ok = (v) => typeof v === 'number' && isFinite(v);
export const dayOf = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);

// Move one position through the candles it has not seen yet. bars: [{ d, o, h, l, c }] ascending (the stock's own daily candles).
// sessions: ascending list of market session dates (from the index). upto: last date to process. Mutates and returns pos.
export function advance(pos, bars, sessions, upto, rules = FWD_RULES) {
  if (!bars || !bars.length || ['T', 'I', 'X', 'NF', 'CA', 'SK'].includes(pos.st)) return pos;
  const slip = rules.costs.slippagePctEachSide / 100, half = rules.costs.roundTripChargesPct / 200;
  const close = (code, d, px, why) => { pos.st = code; pos.xd = d; pos.xp = R4(px); if (why) pos.why = why; pos.net = R4(pos.dr.reduce((m, [, r]) => m * (1 + r), 1) - 1); };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]; if (b.d <= (pos.upto || pos.ld) || b.d > upto) continue;
    if (pos.st === 'wait') {
      const next = sessions.find((d) => d > pos.ld);
      if (next && b.d > next) { pos.st = 'NF'; pos.why = 'did not trade on the session after the list (' + next + ')'; pos.upto = b.d; return pos; }
      const ref = bars.find((x) => x.d === pos.ld); // rescale if the provider has since adjusted the series
      if (ref && ok(ref.c) && Math.abs(ref.c / pos.ref - 1) > rules.adjTol) { const f = ref.c / pos.ref; pos.f = R4(f); pos.inv = R4(pos.inv * f); pos.t1 = R4(pos.t1 * f); pos.ref = R4(pos.ref * f); }
      pos.upto = b.d;
      if (!ok(b.o) || b.o <= 0) { pos.st = 'NF'; pos.why = 'no opening price on the entry session'; return pos; }
      if (b.o <= pos.inv) { pos.st = 'NF'; pos.why = 'opened at or below the invalidation (gap)'; pos.gap = R4(b.o / pos.ref - 1); return pos; }
      if (b.o >= pos.t1) { pos.st = 'NF'; pos.why = 'opened at or above target 1 (gap)'; pos.gap = R4(b.o / pos.ref - 1); return pos; }
      pos.st = 'open'; pos.ed = b.d; pos.ep = R4(b.o); pos.gap = R4(b.o / pos.ref - 1); pos.n = 1; pos.mae = 0; pos.dr = [];
      const fill = b.o * (1 + slip); let end = b.c, code = null;
      if (b.l <= pos.inv) { end = pos.inv; code = 'I'; } else if (b.h >= pos.t1) { end = pos.t1; code = 'T'; }
      pos.mae = R4(Math.min(pos.mae, b.l / b.o - 1));
      pos.dr.push([b.d, R4((code ? end * (1 - slip) : end) / fill - 1 - half - (code ? half : 0))]); pos.lc = b.c;
      if (code) { close(code, b.d, end); return pos; }
      continue;
    }
    // open position
    pos.upto = b.d;
    if (!ok(b.o) || !ok(b.c)) { pos.dr.push([b.d, 0]); continue; }
    if (Math.abs(b.o / pos.lc - 1) > rules.caGap) { close('CA', b.d, pos.lc, 'overnight move of ' + ((b.o / pos.lc - 1) * 100).toFixed(0) + '%: possible corporate action; closed at the last settled close and left out of the averages'); return pos; }
    pos.n++; pos.mae = R4(Math.min(pos.mae, b.l / pos.ep - 1));
    let end = b.c, code = null;
    if (b.o <= pos.inv) { end = b.o; code = 'I'; pos.why = 'gapped through the invalidation; filled at the open'; }
    else if (b.l <= pos.inv) { end = pos.inv; code = 'I'; }
    else if (b.h >= pos.t1) { end = pos.t1; code = 'T'; }
    else if (pos.n >= rules.maxHold) { code = 'X'; }
    pos.dr.push([b.d, R4((code ? end * (1 - slip) : end) / pos.lc - 1 - (code ? half : 0))]); pos.lc = b.c;
    if (code) { close(code, b.d, end); return pos; }
  }
  return pos;
}

const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// Summary of one book from its stored positions. Pure.
export function summarise(book, size, days, bench, rules = FWD_RULES) {
  const P = book.pos, done = P.filter((p) => ['T', 'I', 'X'].includes(p.st)), rets = done.map((p) => p.net);
  const wins = rets.filter((r) => r > 0), losses = rets.filter((r) => r <= 0), mean = (a) => (a.length ? a.reduce((m, x) => m + x, 0) / a.length : null);
  const byDay = new Map(); for (const p of P) if (p.st !== 'CA') for (const [d, r] of p.dr || []) byDay.set(d, (byDay.get(d) || 0) + r / size);
  const openOn = (d) => P.filter((p) => p.ed && p.ed <= d && (!p.xd || p.xd >= d)).length;
  let eq = 1, peak = 1, dd = 0, expo = 0; const series = [];
  for (const d of days) { const r = byDay.get(d) || 0; eq *= 1 + r; peak = Math.max(peak, eq); dd = Math.min(dd, eq / peak - 1); const n = openOn(d); expo += n / size; series.push({ d, r: R4(r), eq: R4(eq), open: n }); }
  const first = days[0], last = days[days.length - 1], bx = {};
  for (const [k, s] of Object.entries(bench || {})) { const a = s[first], z = s[last]; bx[k] = ok(a) && ok(z) && a > 0 && days.length > 1 ? R4(z / a - 1) : null; }
  const entries = P.filter((p) => p.ed).length, mat = rules.maturity, sufficient = days.length >= mat.days && done.length >= mat.closed;
  return { size, days: days.length, first: first || null, last: last || null, listed: P.length, entered: entries, open: P.filter((p) => p.st === 'open').length, waiting: P.filter((p) => p.st === 'wait').length,
    closed: done.length, target: done.filter((p) => p.st === 'T').length, invalidation: done.filter((p) => p.st === 'I').length, timeExit: done.filter((p) => p.st === 'X').length,
    noFill: P.filter((p) => p.st === 'NF').length, skipped: P.filter((p) => p.st === 'SK').length, corporateAction: P.filter((p) => p.st === 'CA').length, liquidityFlag: P.filter((p) => p.lq && p.ed).length,
    netMean: rets.length ? R4(mean(rets)) : null, netMedian: rets.length ? R4(median(rets)) : null, winShare: rets.length ? R4(wins.length / rets.length) : null, avgWin: wins.length ? R4(mean(wins)) : null, avgLoss: losses.length ? R4(mean(losses)) : null,
    bookReturn: days.length ? R4(eq - 1) : null, maxDrawdown: days.length ? R4(dd) : null, avgExposure: days.length ? R4(expo / days.length) : null, turnover: days.length ? R4(entries / size / days.length) : null,
    benchmarks: bx, excess: Object.fromEntries(Object.entries(bx).map(([k, v]) => [k, v == null || !days.length ? null : R4(eq - 1 - v)])),
    evidence: sufficient ? 'sufficient by the pre-set counts' : 'insufficient', need: { days: mat.days, closed: mat.closed }, series };
}

// One build step. ledger: the live copy (or null). archive: top-history. barsOf(sym) -> candles or null when the stock was not fetched this run.
// sessions: market session dates from the index, ascending. benchCloses: { name: { date: close } } for the dates in sessions.
export function stepForward(ledger, archive, barsOf, sessions, benchCloses, built, rules = FWD_RULES) {
  const L = ledger && ledger.books ? ledger : { started: null, rules, books: Object.fromEntries(rules.books.map((n) => [n, { pos: [] }])), days: [], bench: {} };
  L.rules = rules; L.updated = built; L.kind = 'forward record: positions are opened only from lists archived on the day, at prices that came after';
  const lists = (archive && archive.days) || []; if (!lists.length) { L.note = 'No list has been archived yet.'; return finish(L, rules); }
  if (!L.started) L.started = lists[0].d;
  const upto = sessions[sessions.length - 1];
  for (const n of rules.books) { const B = L.books[n] || (L.books[n] = { pos: [] }); B.seen = B.seen || [];
    const dates = sessions.filter((d) => d > (L.upto || L.started));
    const stepAll = (d) => { for (const p of B.pos) if (p.st === 'open' || p.st === 'wait') advance(p, barsOf(p.s), sessions, d, rules); };
    const addList = (day) => { if (B.seen.includes(day.d)) return; B.seen.push(day.d);
      for (const x of ((day.bull && day.bull.list) || []).filter((y) => y.rank <= n)) {
        const p = { ld: day.d, s: x.s, rk: x.rank, tf: x.tf, ref: x.close, inv: x.inv, t1: x.t1, sc: x.score, st: 'wait', dr: [] };
        if (ok(x.adv) && x.adv > 0 && rules.capital / n > x.adv * 1e7 * rules.partPct / 100) p.lq = 1;
        if (B.pos.some((q) => q.s === x.s && (q.st === 'open' || q.st === 'wait'))) { p.st = 'SK'; p.why = 'already held from an earlier list'; }
        else if (B.pos.filter((q) => q.st === 'open' || q.st === 'wait').length >= n) { p.st = 'SK'; p.why = 'no free slot'; }
        B.pos.push(p); } };
    // lists dated before the first new session are queued first, then day by day: move what is held, then queue that day's list for the next session
    for (const day of lists) if (!dates.length || day.d < dates[0]) addList(day);
    for (const d of dates) { stepAll(d); const day = lists.find((x) => x.d === d); if (day) addList(day); }
  }
  for (const d of sessions) if (d >= L.started && d <= upto && !L.days.includes(d)) L.days.push(d);
  L.days.sort(); for (const [k, s] of Object.entries(benchCloses || {})) { L.bench[k] = L.bench[k] || {}; for (const d of L.days) if (ok(s[d]) && L.bench[k][d] == null) L.bench[k][d] = s[d]; }
  L.upto = upto;
  return finish(L, rules);
}
function finish(L, rules) { const days = (L.days || []).filter((d) => d > L.started); // the list date itself has no position yet
  L.summary = Object.fromEntries(rules.books.map((n) => [n, summarise(L.books[n] || { pos: [] }, n, days, L.bench, rules)])); return L; }
