// Exit research: one entry, many predeclared exit policies, and what the price did after the wave failed.
// Three things are kept apart on purpose and never merged:
//   1. the structural record  - did the ORIGINAL wave reach target 1 first, or its invalidation first (the count's own rule);
//   2. the simulated trade    - what one exit policy would have realised, net of costs, from an attainable fill;
//   3. the price path         - what price did afterwards, described, never counted as profit.
// A percentage or volatility stop never changes whether the count failed. A later recovery never re-validates a failed count.
// Pure functions, no network, no clock. Long cash positions only: a bearish view is research, not an executable overnight short.
// Served to the browser as well as used by the build, so it imports nothing. A unit test holds these to the forward book's rules.
const BOOK = { entry: 'Open of the first trading session after the list date. No fill if the stock does not trade that session, or opens at or below its invalidation, or at or above target 1.', costs: { slippagePctEachSide: 0.2, roundTripChargesPct: 0.25, note: 'Assumptions, not broker quotes. Impact cost by order size, taxes on gains and stamp duty are not modelled.' }, maxHold: 63 };

export const EXIT_RULES = {
  version: 'exit-research v1 (24 Dec 2026)',
  fixedPct: [3, 5, 7.5, 10, 12.5, 15, 20],
  atrMult: [1.5, 2, 3],
  atr: 'Wilder ATR(14) on daily candles, from the last completed candle before the entry session. Frozen at entry: never recalculated or trailed. Fewer than 15 candles before entry = no ATR, and the policy is not run.',
  entry: BOOK.entry,
  target: 'Target 1 of the original setup, frozen. After the wave fails it is only a historical reference level for comparing exits.',
  sameBar: 'Daily candles do not show the order of the high and the low. When one candle touches both the stop and the target, the stop is assumed first and the trade is marked ambiguous; the opposite assumption is reported beside it.',
  gaps: 'An open at or through a stop exits at that open, not at the stop. An open at or above the target exits at the target level (the forward book\'s rule).',
  closeTrigger: 'A close-confirmed stop triggers on a close at or below the stop and is filled at the next session\'s open.',
  timeOnly: 'Target or time, no price stop. Simulation only. It has no defined initial risk, so it is left out of equal-risk comparisons.',
  costs: BOOK.costs,
  maxHold: BOOK.maxHold,
  recoveryHorizons: [5, 10, 20, 40, 60],
  declineSteps: [5, 10, 15, 20],
};

const ok = (v) => typeof v === 'number' && isFinite(v);
const pos = (v) => ok(v) && v > 0;
const R6 = (v) => (ok(v) ? Math.round(v * 1e6) / 1e6 : null);
const barOk = (b) => b && pos(b.o) && pos(b.h) && pos(b.l) && pos(b.c) && b.h >= b.l;

// Wilder ATR(n) at the last candle of `bars` (all of them completed, all before the entry session). null when it cannot be formed.
export function wilderAtr(bars, n = 14) {
  const b = (bars || []).filter(barOk);
  if (b.length < n + 1) return null;
  const tr = []; for (let i = 1; i < b.length; i++) tr.push(Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c)));
  let a = tr.slice(0, n).reduce((s, x) => s + x, 0) / n;
  for (let i = n; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n;
  return a;
}

export const policyId = (p) => (p.type === 'wave' ? 'wave' : p.type === 'fixed' ? 'fixed-' + p.pct : p.type === 'atr' ? 'atr-' + p.k : p.type === 'time' ? 'time' : 'unknown') + (p.trigger === 'close' ? '-close' : '');
export const allPolicies = (rules = EXIT_RULES) => [{ type: 'wave' }, ...rules.fixedPct.map((pct) => ({ type: 'fixed', pct })), ...rules.atrMult.map((k) => ({ type: 'atr', k })), { type: 'time' }];

// Stop price of one policy for a long filled at `entry`. Returns { stop } or { stop: null, why }.
export function stopOf(policy, { entry, inv, atr }) {
  if (!pos(entry)) return { stop: null, why: 'no entry price' };
  if (policy.type === 'time') return { stop: null, why: 'no price stop by design' };
  let s = null;
  if (policy.type === 'wave') { if (!pos(inv)) return { stop: null, why: 'the setup has no usable invalidation' }; s = inv; }
  else if (policy.type === 'fixed') { if (!(ok(policy.pct) && policy.pct > 0 && policy.pct < 100)) return { stop: null, why: 'stop percentage must be above 0 and below 100' }; s = entry * (1 - policy.pct / 100); }
  else if (policy.type === 'atr') { if (!pos(atr)) return { stop: null, why: 'no ATR available before entry' }; if (!(ok(policy.k) && policy.k > 0)) return { stop: null, why: 'ATR multiple must be positive' }; s = entry - policy.k * atr; }
  else return { stop: null, why: 'unknown policy' };
  if (!pos(s)) return { stop: null, why: 'the stop would not be a positive price' };
  if (!(s < entry)) return { stop: null, why: 'the stop is not below the entry' };
  return { stop: s };
}

// Gross reward to risk of a policy at this entry. Never reuse the wave's own figure for a wider stop.
export const rrOf = (entry, stop, t1) => (pos(entry) && pos(stop) && pos(t1) && stop < entry && t1 > entry ? (t1 - entry) / (entry - stop) : null);
// Idealised two-outcome break-even hit rate before costs. Not valid for time exits or gaps.
export const breakEvenRate = (rr) => (ok(rr) && rr > 0 ? 1 / (1 + rr) : null);
// Gross exposure that puts `risk` rupees at stake with a stop `pct` percent away, before costs and limits. A test, never a size to use.
export const exposureForRisk = (risk, pct) => (pos(risk) && ok(pct) && pct > 0 ? risk / (pct / 100) : null);

// Can the position be entered on this candle? Same rule as the forward book.
export function entryFill(bar, { inv, t1 }) {
  if (!bar || !pos(bar.o)) return { filled: false, why: 'no opening price on the entry session' };
  if (pos(inv) && bar.o <= inv) return { filled: false, why: 'opened at or below the invalidation (gap)' };
  if (pos(t1) && bar.o >= t1) return { filled: false, why: 'opened at or above target 1 (gap)' };
  return { filled: true, price: bar.o };
}

// The original wave's own record, independent of every exit policy. bars[0] is the entry session.
// Touch rule (the published one): a low at or below the invalidation breaches; a high at or above target 1 reaches the target.
export function structural(bars, { inv, t1 }) {
  const out = { outcome: 'open', breach: null, target: null, sameBar: false, missing: 0 };
  if (!pos(inv) || !pos(t1)) { out.outcome = 'no-levels'; return out; }
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]; if (!barOk(b)) { out.missing++; continue; }
    const brk = b.l <= inv, hit = b.h >= t1;
    if (brk && !out.breach) out.breach = { i, d: b.d, price: R6(Math.min(b.o, inv)), gap: b.o <= inv, closeBelow: b.c <= inv, wickOnly: b.c > inv };
    if (hit && !out.target) out.target = { i, d: b.d };
    if (out.outcome === 'open' && (brk || hit)) { if (brk && hit) out.sameBar = true; out.outcome = brk ? 'invalidated-first' : 'target-first'; }
  }
  return out;
}

// One exit policy on one filled long. bars[0] is the entry session (filled at its open). Returns the trade record.
export function simulate(bars, { inv, t1, atr }, policy, rules = EXIT_RULES) {
  const id = policyId(policy), slip = rules.costs.slippagePctEachSide / 100, chg = rules.costs.roundTripChargesPct / 100;
  const fill = entryFill(bars && bars[0], { inv, t1 }); // the same entry rule for every policy, so comparisons are paired
  const rec = { policy: id, state: 'no-fill', why: null, entry: null, entryDate: null, stop: null, rr: null, exit: null, exitDate: null, reason: null, held: 0, gross: null, net: null, r: null,
    mae: null, mfe: null, maeBound: null, mfeBound: null, ambiguous: false, altIfTargetFirst: null, missing: 0, waveFailedWhileOpen: false, label: null };
  if (!fill.filled) { rec.why = fill.why; return rec; }
  const entry = fill.price; rec.entry = R6(entry); rec.entryDate = bars[0].d;
  const st = stopOf(policy, { entry, inv, atr });
  if (st.stop == null && policy.type !== 'time') { rec.state = 'not-run'; rec.why = st.why; return rec; }
  const stop = st.stop; rec.stop = R6(stop); rec.rr = R6(rrOf(entry, stop, t1));
  const hasT = pos(t1) && t1 > entry;
  const net = (px) => R6((px * (1 - slip)) / (entry * (1 + slip)) - 1 - chg);
  let lo = entry, hi = entry, pendingCloseStop = false, failed = false;
  const done = (state, i, px, reason, exitBarLo, exitBarHi) => {
    rec.state = state; rec.exit = R6(px); rec.exitDate = bars[i].d; rec.reason = reason; rec.held = i + 1; rec.gross = R6(px / entry - 1); rec.net = net(px);
    rec.r = stop != null ? R6(rec.net / ((entry - stop) / entry)) : null;
    // extremes while exposed: the exit price is known to have traded; the rest of the exit candle may have come after the exit
    const loK = Math.min(lo, px), hiK = Math.max(hi, px);
    rec.mae = R6(Math.min(0, loK / entry - 1)); rec.mfe = R6(Math.max(0, hiK / entry - 1));
    rec.maeBound = R6(Math.min(0, Math.min(loK, exitBarLo) / entry - 1)); rec.mfeBound = R6(Math.max(0, Math.max(hiK, exitBarHi) / entry - 1));
    return rec;
  };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]; if (!barOk(b)) { rec.missing++; continue; }
    if (pos(inv) && b.l <= inv) failed = true;
    if (pendingCloseStop) return done('stopped', i, b.o, 'close-confirmed stop, filled at the next open', b.o, b.o);
    const touchStop = stop != null && policy.trigger !== 'close';
    if (touchStop && i > 0 && b.o <= stop) return done('stopped', i, b.o, 'gapped through the stop; filled at the open', b.o, b.o);
    if (hasT && i > 0 && b.o >= t1) return done('target', i, t1, 'opened at or above target 1', b.o, b.o);
    const sHit = touchStop && b.l <= stop, tHit = hasT && b.h >= t1;
    if (sHit && tHit) { rec.ambiguous = true; rec.altIfTargetFirst = net(t1); return done('stopped', i, stop, 'stop and target touched on one candle; stop assumed first', b.l, b.h); }
    if (sHit) return done('stopped', i, stop, 'stop touched', b.l, b.h);
    if (tHit) return done('target', i, t1, 'target 1 touched', b.l, b.h);
    lo = Math.min(lo, b.l); hi = Math.max(hi, b.h);
    if (stop != null && policy.trigger === 'close' && b.c <= stop) { pendingCloseStop = true; continue; }
    if (i + 1 >= rules.maxHold) return done('time', i, b.c, 'held ' + rules.maxHold + ' sessions', b.l, b.h);
  }
  // still open: mark to the last usable close
  const last = [...bars].reverse().find(barOk);
  rec.state = 'open'; rec.held = bars.length; rec.gross = R6(last.c / entry - 1); rec.net = net(last.c);
  rec.mae = rec.maeBound = R6(Math.min(0, lo / entry - 1)); rec.mfe = rec.mfeBound = R6(Math.max(0, hi / entry - 1));
  rec.waveFailedWhileOpen = failed && policy.type !== 'wave';
  if (rec.waveFailedWhileOpen) rec.label = 'Original count invalidated · simulated trade still open';
  if (pendingCloseStop) rec.reason = 'close-confirmed stop triggered; waiting for the next open';
  return rec;
}

// Every policy on the same entry, same candles, same target and costs: a paired comparison.
export function matrix(bars, setup, preBars, rules = EXIT_RULES, policies = allPolicies(rules)) {
  const atr = wilderAtr(preBars || []);
  return { structural: structural(bars, setup), atr: R6(atr), trades: policies.map((p) => simulate(bars, { ...setup, atr }, p, rules)) };
}

// What price did after the first structural breach. `after` = candles AFTER the breach candle (the order inside the breach candle is
// unknown, so the path starts on the next session). Each horizon is reported only when that many sessions exist; otherwise pending.
// Touch and close recoveries are separate. "Ever by day N" and "above on day N" are separate. Nothing here is a realised profit.
export function recovery(after, { entry, ref, t1, breachRef }, rules = EXIT_RULES) {
  const bars = after || [], out = {};
  for (const N of rules.recoveryHorizons) {
    const w = bars.slice(0, N), usable = w.filter(barOk);
    if (bars.length < N) { out[N] = { status: 'pending', sessions: bars.length }; continue; }
    if (usable.length < N) { out[N] = { status: 'missing', sessions: usable.length }; continue; }
    const first = (f) => { const k = w.findIndex(f); return k < 0 ? null : k + 1; };
    const r = { status: 'mature', sessions: N };
    r.entryTouch = pos(entry) ? first((b) => b.h >= entry) : null; r.entryClose = pos(entry) ? first((b) => b.c >= entry) : null;
    r.aboveEntryOnDayN = pos(entry) ? w[N - 1].c >= entry : null;
    r.refTouch = pos(ref) ? first((b) => b.h >= ref) : null; r.refClose = pos(ref) ? first((b) => b.c >= ref) : null;
    r.t1Touch = pos(t1) ? first((b) => b.h >= t1) : null;
    const base = pos(breachRef) ? breachRef : null;
    r.declines = {}; for (const s of rules.declineSteps) r.declines[s] = base ? first((b) => b.l <= base * (1 - s / 100)) : null;
    const upto = r.entryTouch ? w.slice(0, r.entryTouch) : w; // adverse move before the first return to entry (the whole window if none)
    r.worstBeforeRecovery = base ? R6(Math.min(0, Math.min(...upto.map((b) => b.l)) / base - 1)) : null;
    r.worstFromEntry = pos(entry) ? R6(Math.min(...w.map((b) => b.l)) / entry - 1) : null;
    r.bestAfterBreach = base ? R6(Math.max(...w.map((b) => b.h)) / base - 1) : null;
    out[N] = r;
  }
  return out;
}

// Roll recovery records up with honest denominators: pending and missing windows are never counted as failures.
const med = (a) => { if (!a.length) return null; const t = [...a].sort((x, y) => x - y), m = t.length >> 1; return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2; };
export function recoverySummary(list, rules = EXIT_RULES) {
  const res = {};
  for (const N of rules.recoveryHorizons) {
    const rows = list.map((x) => x && x[N]).filter(Boolean), mature = rows.filter((r) => r.status === 'mature');
    const c = (f) => mature.filter(f).length;
    res[N] = { eligible: list.length, mature: mature.length, pending: rows.filter((r) => r.status === 'pending').length, missing: rows.filter((r) => r.status === 'missing').length + (list.length - rows.length),
      entryTouch: c((r) => r.entryTouch), entryClose: c((r) => r.entryClose), aboveEntryOnDayN: c((r) => r.aboveEntryOnDayN === true), refTouch: c((r) => r.refTouch), t1Touch: c((r) => r.t1Touch),
      declines: Object.fromEntries(rules.declineSteps.map((s) => [s, c((r) => r.declines[s])])),
      notRecovered: c((r) => !r.entryTouch), medianSessionsToEntry: med(mature.map((r) => r.entryTouch).filter((v) => v != null)),
      medianWorstBeforeRecovery: med(mature.map((r) => r.worstBeforeRecovery).filter((v) => v != null)), medianBestAfterBreach: med(mature.map((r) => r.bestAfterBreach).filter((v) => v != null)) };
  }
  return res;
}

// ---- Portfolio test: the same trades put through one capital-limited book, so exits are compared with cash, slots and whole shares.
// Pre-declared rules (docs/PREREGISTRATION.md): Rs 1 crore, at most 10 positions, one position per stock at a time. Candidates that
// enter on the same session are taken in the order: higher stored setup score, confirmed before developing, then symbol A to Z.
// Cash from an exit can be used from the next session. Nothing here is a realised result: fills are daily-candle simulations.
export const PORTFOLIO_RULES = { version: 'portfolio-test v1 (25 Dec 2026)', capital: 1e7, maxPositions: 10, perPosition: 1e6, riskPerTrade: 1e5, maxPositionForRisk: 2e6,
  order: 'Same-session candidates: higher stored setup score first, then confirmed before developing, then symbol A to Z. A candidate that finds no free slot or not enough cash is skipped and counted, never queued.',
  equalCapital: 'Rs 10 lakh a position, whole shares at the fill price including assumed slippage.',
  equalRisk: 'Shares = Rs 1 lakh divided by the rupee distance from fill to that exit\'s own stop, whole shares, capped at Rs 20 lakh a position and at free cash. Exits without a price stop are left out.',
  marks: 'Open positions are carried at cost in the dated curve and marked to the latest close, net of assumed exit costs, only in the final figure. Drawdown is therefore measured on closed trades and understates drawdown inside open trades.' };
// trades: [{ id, s, k, score, ed (entry date), xd (exit date or null when open), entry, stop, net (net return on cost, marked for open trades), open }]
export function portfolioRun(trades, mode = 'capital', rules = EXIT_RULES, P = PORTFOLIO_RULES) {
  const slip = rules.costs.slippagePctEachSide / 100;
  const cand = trades.filter((t) => t && t.ed && pos(t.entry) && ok(t.net)).slice().sort((a, b) => (a.ed < b.ed ? -1 : a.ed > b.ed ? 1 : 0) || (b.score ?? -1) - (a.score ?? -1) || (a.k === b.k ? 0 : a.k === 'CONF' ? -1 : 1) || String(a.s).localeCompare(String(b.s)));
  let cash = P.capital, realised = 0, peak = P.capital, maxDd = 0, bought = 0, streak = 0, worstStreak = 0;
  const open = [], taken = [], curve = [], skipped = { noSlot: 0, noCash: 0, sameStock: 0, noStop: 0, zeroShares: 0 };
  const closeUpTo = (date) => { // settle every position whose exit date is before `date` (cash usable from the next session)
    const due = open.filter((p) => p.xd && (date == null || p.xd < date)).sort((a, b) => (a.xd < b.xd ? -1 : a.xd > b.xd ? 1 : 0) || String(a.s).localeCompare(String(b.s)));
    for (const p of due) { open.splice(open.indexOf(p), 1); const pnl = p.cost * p.net; cash += p.cost + pnl; realised += pnl; streak = pnl < 0 ? streak + 1 : 0; worstStreak = Math.max(worstStreak, streak);
      const eq = P.capital + realised; peak = Math.max(peak, eq); maxDd = Math.max(maxDd, peak > 0 ? (peak - eq) / peak : 0); curve.push([p.xd, Math.round(eq)]); }
  };
  for (const t of cand) {
    closeUpTo(t.ed);
    if (open.some((p) => p.s === t.s)) { skipped.sameStock++; continue; }
    if (open.length >= P.maxPositions) { skipped.noSlot++; continue; }
    const px = t.entry * (1 + slip); let budget;
    if (mode === 'risk') { if (!pos(t.stop) || !(t.stop < t.entry)) { skipped.noStop++; continue; } budget = Math.min(P.maxPositionForRisk, (P.riskPerTrade / (px - t.stop)) * px); } else budget = P.perPosition;
    if (cash < Math.min(budget, px)) { skipped.noCash++; continue; }
    const shares = Math.floor(Math.min(budget, cash) / px); if (shares < 1) { skipped.zeroShares++; continue; }
    const cost = shares * px; cash -= cost; bought += cost; open.push({ s: t.s, xd: t.open ? null : t.xd, cost, net: t.net }); taken.push({ id: t.id, shares, cost: Math.round(cost) });
  }
  closeUpTo(null);
  const openMark = open.reduce((s, p) => s + p.cost * p.net, 0), openCost = open.reduce((s, p) => s + p.cost, 0);
  return { mode, candidates: cand.length, taken: taken.length, skipped, closed: taken.length - open.length, stillOpen: open.length, realised: Math.round(realised), openMarked: Math.round(openMark), openCost: Math.round(openCost),
    finalEquity: Math.round(P.capital + realised + openMark), returnPct: R6((realised + openMark) / P.capital), maxDrawdownClosed: R6(maxDd), worstLosingStreak: worstStreak, turnover: R6(bought / P.capital), cashIdle: Math.round(cash), curve, takenIds: taken };
}

// Groups used to break results down. Every group is formed from what was stored with the signal on its own day: nothing is back-filled.
const capBand = (mc) => (mc == null ? 'Unknown' : mc >= 20000 ? 'Large (Rs 20,000 Cr or more)' : mc >= 5000 ? 'Mid (Rs 5,000 to 20,000 Cr)' : mc >= 1000 ? 'Small (Rs 1,000 to 5,000 Cr)' : 'Micro (under Rs 1,000 Cr)');
const liqBand = (adv) => (adv == null ? 'Unknown' : adv >= 50 ? 'Rs 50 Cr a day or more' : adv >= 5 ? 'Rs 5 to 50 Cr a day' : adv >= 1 ? 'Rs 1 to 5 Cr a day' : 'Under Rs 1 Cr a day');
export const GROUPS = { status: ['Research status', (r) => (r.k === 'CONF' ? 'Confirmed' : 'Developing')], chart: ['Driving chart', (r) => ({ D: 'Daily', W: 'Weekly', M: 'Monthly' }[r.tf] || 'Unknown')],
  method: ['Wave method', (r) => (r.m === 'N' ? 'NEoWave' : r.m === 'E' ? 'Elliott' : 'Unknown')], pattern: ['Pattern stage', (r) => r.w || 'Unknown'], confidence: ['Count confidence', (r) => ({ H: 'High', M: 'Medium', L: 'Low' }[r.cf] || 'Not stored')],
  cap: ['Market-cap band', (r) => capBand(r.mc)], liquidity: ['Traded value', (r) => liqBand(r.adv)], earnings: ['Company earnings at signal', (r) => r.pf || 'Not stored (signal older than the earnings field)'],
  stage2: ['Stage 2 trend template at signal', (r) => (r.s2 === 1 ? 'Passed' : r.s2 === 0 ? 'Not passed' : 'Not stored')], breach: ['Breach type', (r) => (!r.br ? 'No breach' : r.br.gap ? 'Gap through the level' : r.br.wick ? 'Wick only (close stayed above)' : 'Closed below the level')] };
