// Runs the exit research (public/exit-sim.mjs) over the signal ledger at each full refresh and writes public/data/exit-research.json.
// Scope: NEW bullish signals (not the start cohort, not re-counts, not bearish research). The original ledger records are read,
// never changed. Everything here is a simulation on daily candles: none of it is a realised result and none of it is advice.
import { EXIT_RULES, matrix, entryFill, recovery, recoverySummary, allPolicies, policyId } from '../public/exit-sim.mjs';

const R4 = (v) => (typeof v === 'number' && isFinite(v) ? Math.round(v * 1e4) / 1e4 : null);
const originOf = (r) => (r.i ? 'start' : r.rc ? 'recount' : 'new');
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const CODE = { 'no-fill': 'NF', 'not-run': 'NR', open: 'O', stopped: 'S', target: 'T', time: 'X' };

// One ledger record against its stock's daily candles. bars: [{ d, o, h, l, c }] ascending. Returns the linked research row.
export function studyRecord(r, bars, rules = EXIT_RULES) {
  const row = { id: `${r.s}|${r.d}|${r.k}`, s: r.s, d: r.d, k: r.k, tf: r.tf || null, cf: r.cf || null, mc: r.mc ?? null, adv: r.adv ?? null, ref: r.p, inv: r.inv ?? null, t1: r.t1 ?? null, ledger: r.o || null };
  if (r.lq || r.inv == null || r.t1 == null) { row.x = 'no-levels'; return row; }
  if (!bars || !bars.length) { row.x = 'no-candles'; return row; }
  const idx = bars.findIndex((b) => b.d === r.d);
  if (idx < 0) { row.x = 'signal-date-not-in-candles'; return row; }
  const after = bars.slice(idx + 1), pre = bars.slice(0, idx + 1);
  if (!after.length) { row.x = 'awaiting-next-session'; return row; }
  const setup = { inv: r.inv, t1: r.t1 }, mx = matrix(after, setup, pre, rules), e = entryFill(after[0], setup), st = mx.structural;
  row.n = after.length; row.atr = R4(mx.atr);
  row.st = st.outcome === 'invalidated-first' ? 'I' : st.outcome === 'target-first' ? 'T' : 'O'; row.same = st.sameBar ? 1 : 0;
  if (st.breach) row.br = { d: st.breach.d, px: R4(st.breach.price), gap: st.breach.gap ? 1 : 0, wick: st.breach.wickOnly ? 1 : 0 };
  row.en = e.filled ? { d: after[0].d, px: R4(e.price) } : { nf: e.why };
  row.tr = mx.trades.map((t) => [CODE[t.state], R4(t.net), R4(t.mae), R4(t.mfe), t.held, R4(t.r), t.ambiguous ? 1 : 0, R4(t.maeBound), R4(t.mfeBound), t.waveFailedWhileOpen ? 1 : 0]);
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
    rows };
  return out;
}
