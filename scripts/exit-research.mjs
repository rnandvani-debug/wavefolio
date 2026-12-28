// Runs the exit research (public/exit-sim.mjs) over the signal ledger at each full refresh and writes public/data/exit-research.json.
// Scope: NEW bullish signals (not the start cohort, not re-counts, not bearish research). The original ledger records are read,
// never changed. Everything here is a simulation on daily candles: none of it is a realised result and none of it is advice.
import { EXIT_RULES, PORTFOLIO_RULES, GROUPS, matrix, entryFill, recovery, recoverySummary, allPolicies, policyId, portfolioRun } from '../public/exit-sim.mjs';
export { GROUPS };

const R4 = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v * 1e4) / 1e4 : null);
const originOf = (r) => (r.i ? 'start' : r.rc ? 'recount' : 'new');
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// 10th, 25th, 50th, 75th and 90th percentile (linear interpolation); null when there is nothing to measure
const quantiles = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return [0.1, 0.25, 0.5, 0.75, 0.9].map((q) => { const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return R4(s[lo] + (s[hi] - s[lo]) * (p - lo)); }); };
// Selection versus entry: the same signals measured two ways. "Selection" is the stock's move from the signal-day close to the latest close
// (what the pick did, before any execution). "Entry" is what was lost or gained by having to buy at the next session's fill instead of
// that close. Neither is compared with a market index here: no total-return index source is connected, so "added value" stays unanswered.
export function selectionVsEntry(rows) {
  const f = rows.filter((r) => r.en && r.en.px != null && r.ref > 0 && r.lc != null);
  const sel = f.map((r) => r.lc / r.ref - 1), gap = f.map((r) => r.en.px / r.ref - 1), exe = f.map((r) => r.lc / r.en.px - 1);
  return { n: f.length, noFill: rows.filter((r) => r.en && r.en.nf).length, meanSelection: R4(mean(sel)), medianSelection: R4(median(sel)), positiveSelection: f.length ? sel.filter((v) => v > 0).length : null,
    meanEntryGap: R4(mean(gap)), medianEntryGap: R4(median(gap)), paidUp: f.length ? gap.filter((v) => v > 0).length : null, meanFromFill: R4(mean(exe)), medianFromFill: R4(median(exe)),
    note: 'Gross price moves, before slippage and charges. Selection = latest close against the signal-day close. Entry gap = next-session fill against the signal-day close (positive means the fill was dearer). From fill = latest close against that fill.', benchmark: null };
}
const groupBy = (rows, f) => { const m = new Map(); for (const r of rows) { const k = f(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
// One policy's trades in the shape the portfolio test takes
export const tradesFor = (rows, i) => rows.filter((r) => r.tr && r.en && r.en.px != null && r.tr[i] && r.tr[i][0] !== 'NF' && r.tr[i][0] !== 'NR').map((r) => ({ id: r.id, s: r.s, k: r.k, score: r.sc, ed: r.en.d, xd: r.tr[i][10] || null, entry: r.en.px, stop: r.tr[i][11], net: r.tr[i][1], open: r.tr[i][0] === 'O' }));
// Evaluation windows registered before any result: how many signals of each chart have been open long enough to be judged at each window.
export const EVAL_WINDOWS = { D: [5, 10, 20], W: [20, 40, 60], M: [63, 126, 252] };
export function evaluationWindows(rows) { const out = {}; for (const [tf, ws] of Object.entries(EVAL_WINDOWS)) { const f = rows.filter((r) => r.tf === tf && r.tr); out[tf] = ws.map((n) => ({ sessions: n, signals: f.length, mature: f.filter((r) => (r.n || 0) >= n).length, pending: f.filter((r) => (r.n || 0) < n).length })); } return out; }
const CODE = { 'no-fill': 'NF', 'not-run': 'NR', open: 'O', stopped: 'S', target: 'T', time: 'X' };

// One ledger record against its stock's daily candles. bars: [{ d, o, h, l, c }] ascending. Returns the linked research row.
export function studyRecord(r, bars, rules = EXIT_RULES) {
  const row = { id: `${r.s}|${r.d}|${r.k}`, s: r.s, d: r.d, k: r.k, tf: r.tf || null, cf: r.cf || null, mc: r.mc ?? null, adv: r.adv ?? null, ref: r.p, inv: r.inv ?? null, t1: r.t1 ?? null, ledger: r.o || null,
    sc: r.sc ?? null, m: r.m || null, w: r.w || null, pf: r.pf || null, s2: r.s2 ?? null, sec: r.sec || null, rg: r.rg || null };
  if (r.lq || r.inv == null || r.t1 == null) { row.x = 'no-levels'; return row; }
  if (!bars || !bars.length) { row.x = 'no-candles'; return row; }
  const idx = bars.findIndex((b) => b.d === r.d);
  if (idx < 0) { row.x = 'signal-date-not-in-candles'; return row; }
  const after = bars.slice(idx + 1), pre = bars.slice(0, idx + 1);
  if (!after.length) { row.x = 'awaiting-next-session'; return row; }
  const setup = { inv: r.inv, t1: r.t1 }, mx = matrix(after, setup, pre, rules), e = entryFill(after[0], setup), st = mx.structural;
  row.n = after.length; row.atr = R4(mx.atr); row.lc = after[after.length - 1].c; row.ld = after[after.length - 1].d;
  row.st = st.outcome === 'invalidated-first' ? 'I' : st.outcome === 'target-first' ? 'T' : 'O'; row.same = st.sameBar ? 1 : 0;
  if (st.breach) row.br = { d: st.breach.d, px: R4(st.breach.price), gap: st.breach.gap ? 1 : 0, wick: st.breach.wickOnly ? 1 : 0 };
  row.en = e.filled ? { d: after[0].d, px: R4(e.price) } : { nf: e.why };
  row.tr = mx.trades.map((t) => [CODE[t.state], R4(t.net), R4(t.mae), R4(t.mfe), t.held, R4(t.r), t.ambiguous ? 1 : 0, R4(t.maeBound), R4(t.mfeBound), t.waveFailedWhileOpen ? 1 : 0, t.exitDate || null, R4(t.stop), R4(t.rr)]);
  // the candles after the signal, kept compactly so a stop of any size can be re-run in the browser on exactly the same data
  row.path = after.slice(0, rules.maxHold + 1).map((b) => [b.d, b.o, b.h, b.l, b.c]);
  if (st.breach && st.outcome === 'invalidated-first') row.rec = recovery(after.slice(st.breach.i + 1), { entry: e.filled ? e.price : null, ref: r.p, t1: r.t1, breachRef: st.breach.price }, rules);
  return row;
}

// Side-by-side figures for one group of rows, every denominator kept.
export function summarise(rows, rules = EXIT_RULES) {
  const P = allPolicies(rules).map(policyId), run = rows.filter((r) => r.tr);
  return P.map((id, i) => {
    const t = run.map((r) => r.tr[i]), by = (c) => t.filter((x) => x[0] === c), filled = t.filter((x) => x[0] !== 'NF' && x[0] !== 'NR'), closed = filled.filter((x) => x[0] !== 'O');
    const nets = filled.map((x) => x[1]).filter((v) => v != null), cn = closed.map((x) => x[1]).filter((v) => v != null), wins = cn.filter((v) => v > 0), losses = cn.filter((v) => v <= 0);
    const gl = losses.reduce((s, v) => s + v, 0), gw = wins.reduce((s, v) => s + v, 0), rs = closed.map((x) => x[5]).filter((v) => v != null);
    return { policy: id, signals: run.length, noFill: by('NF').length, notRun: by('NR').length, filled: filled.length, open: by('O').length, stopped: by('S').length, target: by('T').length, time: by('X').length, ambiguous: t.filter((x) => x[6]).length,
      openAfterWaveFailed: t.filter((x) => x[9]).length, meanNetAll: R4(mean(nets)), medianNetAll: R4(median(nets)), closed: closed.length, meanNetClosed: R4(mean(cn)), medianNetClosed: R4(median(cn)),
      winRateClosed: closed.length ? R4(wins.length / closed.length) : null, avgWin: R4(mean(wins)), avgLoss: R4(mean(losses)), profitFactor: losses.length && gl < 0 ? R4(gw / -gl) : null, expectancyR: R4(mean(rs)),
      meanRAll: R4(mean(filled.map((x) => x[5]).filter((v) => v != null))), maeQ: quantiles(filled.map((x) => x[2]).filter((v) => v != null)), mfeQ: quantiles(filled.map((x) => x[3]).filter((v) => v != null)),
      meanMae: R4(mean(filled.map((x) => x[2]).filter((v) => v != null))), meanMfe: R4(mean(filled.map((x) => x[3]).filter((v) => v != null))), meanHeld: R4(mean(filled.map((x) => x[4]))) };
  });
}

export function buildExitResearch(sig, barsOf, built, rules = EXIT_RULES) {
  const scope = sig.filter((r) => originOf(r) === 'new' && r.k !== 'BEAR');
  const rows = scope.map((r) => studyRecord(r, barsOf(r.s), rules));
  const cnt = (f) => rows.filter(f).length, inv = rows.filter((r) => r.st === 'I');
  const out = { rules, built, policies: allPolicies(rules).map(policyId),
    scope: { what: 'New bullish signals (confirmed and developing). Start cohort, re-counts and bearish research are outside this study.', records: rows.length, stocks: new Set(rows.map((r) => r.s)).size, dates: [...new Set(rows.map((r) => r.d))].sort(),
      noLevels: cnt((r) => r.x === 'no-levels'), noCandles: cnt((r) => r.x === 'no-candles' || r.x === 'signal-date-not-in-candles'), awaitingNextSession: cnt((r) => r.x === 'awaiting-next-session'), studied: cnt((r) => r.tr),
      targetFirst: cnt((r) => r.st === 'T'), invalidatedFirst: inv.length, open: cnt((r) => r.st === 'O'), invalidatedStocks: new Set(inv.map((r) => r.s)).size, wickOnlyBreaches: inv.filter((r) => r.br && r.br.wick).length, gapBreaches: inv.filter((r) => r.br && r.br.gap).length,
      ledgerDisagrees: cnt((r) => r.tr && ((r.ledger === 'I') !== (r.st === 'I') || (r.ledger === 'T') !== (r.st === 'T'))) },
    summary: { all: summarise(rows, rules), confirmed: summarise(rows.filter((r) => r.k === 'CONF'), rules), developing: summarise(rows.filter((r) => r.k === 'DEV'), rules) },
    recovery: { all: recoverySummary(inv.map((r) => r.rec), rules), wickOnly: recoverySummary(inv.filter((r) => r.br && r.br.wick).map((r) => r.rec), rules), closeBreach: recoverySummary(inv.filter((r) => r.br && !r.br.wick).map((r) => r.rec), rules) },
    selection: { all: selectionVsEntry(rows), confirmed: selectionVsEntry(rows.filter((r) => r.k === 'CONF')), developing: selectionVsEntry(rows.filter((r) => r.k === 'DEV')) },
    rows };
  // what each exit did with the trades whose original wave was invalidated: how many it kept open, stopped, or took to the old target
  out.afterInvalidation = summarise(inv, rules);
  // recovery and exit results by group, each with its own denominators
  out.recoveryBy = {}; out.summaryBy = {};
  for (const [key, [label, f]] of Object.entries(GROUPS)) {
    out.recoveryBy[key] = { label, groups: [...groupBy(inv, f)].map(([name, g]) => ({ name, events: g.length, stocks: new Set(g.map((r) => r.s)).size, summary: recoverySummary(g.map((r) => r.rec), rules) })).sort((a, b) => b.events - a.events) };
    if (key !== 'breach') out.summaryBy[key] = { label, groups: [...groupBy(rows.filter((r) => r.tr), f)].map(([name, g]) => ({ name, signals: g.length, summary: summarise(g, rules) })).sort((a, b) => b.signals - a.signals) };
  }
  out.windows = evaluationWindows(rows);
  // capital-limited book for every exit: equal capital, and equal planned risk
  out.portfolioRules = PORTFOLIO_RULES;
  out.portfolio = out.policies.map((id, i) => { const t = tradesFor(rows, i), a = portfolioRun(t, 'capital', rules), b = id === 'time' ? null : portfolioRun(t, 'risk', rules); const slim = (x) => { if (!x) return null; const { takenIds, ...rest } = x; return rest; }; return { policy: id, capital: slim(a), risk: slim(b) }; });
  // the candle paths go to their own file (public/data/exit-paths.json): loaded only when a custom stop is asked for
  { const cal = [...new Set(rows.flatMap((r) => (r.path || []).map((b) => b[0])))].sort(), ix = new Map(cal.map((d, i) => [d, i]));
    out.paths = { rules: rules.version, built, calendar: cal, note: 'Daily candles after each signal: [calendar index, open, high, low, close]. The first candle is the entry session.', rows: Object.fromEntries(rows.filter((r) => r.path).map((r) => [r.id, r.path.map((b) => [ix.get(b[0]), b[1], b[2], b[3], b[4]])])) }; for (const r of rows) delete r.path; }
  return out;
}
