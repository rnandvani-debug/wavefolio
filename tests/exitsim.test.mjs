// Exit research. Every expected figure below is worked by hand from the candles written here (no production function produces it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_RULES, wilderAtr, stopOf, rrOf, breakEvenRate, exposureForRisk, entryFill, structural, simulate, matrix, recovery, recoverySummary, allPolicies, policyId } from '../public/exit-sim.mjs';
import { FWD_RULES } from '../scripts/top-forward.mjs';

const FREE = { ...EXIT_RULES, costs: { slippagePctEachSide: 0, roundTripChargesPct: 0 } }; // the brief's fixture has no costs
const B = (d, o, h, l, c) => ({ d, o, h, l, c });
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
// Fixture: long filled at 100, invalidation 98, low 96, recovery to 103, target 125 inside the horizon, no gaps, no costs.
const BASE = [B('d1', 100, 100.5, 99, 99.5), B('d2', 99.5, 99.6, 96, 97.2), B('d3', 97.5, 101, 97, 100.5), B('d4', 100.5, 103, 100, 102.8), B('d5', 103, 126, 102.5, 125.5)];
const SETUP = { inv: 98, t1: 125 };
const run = (bars, p, setup = SETUP) => simulate(bars, setup, p, FREE);

test('structural record: the original touch rule invalidates at 98 and a later recovery does not undo it', () => {
  const s = structural(BASE, SETUP);
  assert.equal(s.outcome, 'invalidated-first'); assert.equal(s.breach.d, 'd2'); assert.equal(s.breach.price, 98); assert.equal(s.breach.gap, false); assert.equal(s.breach.closeBelow, true);
  assert.equal(s.target.d, 'd5'); // the target was reached later: recorded, but the outcome stays invalidated-first
});
test('wave stop exits at 98; fixed 3% exits at 97; fixed 5% and 10% stay open and reach target 1', () => {
  const w = run(BASE, { type: 'wave' }); assert.equal(w.state, 'stopped'); assert.equal(w.exit, 98); near(w.gross, -0.02);
  const f3 = run(BASE, { type: 'fixed', pct: 3 }); assert.equal(f3.state, 'stopped'); assert.equal(f3.exit, 97); assert.equal(f3.exitDate, 'd2'); near(f3.net, -0.03); near(f3.r, -1);
  for (const pct of [5, 10]) { const t = run(BASE, { type: 'fixed', pct }); assert.equal(t.state, 'target'); assert.equal(t.exit, 125); assert.equal(t.exitDate, 'd5'); near(t.net, 0.25); near(t.mae, -0.04); near(t.mfe, 0.25); }
  near(run(BASE, { type: 'fixed', pct: 5 }).rr, 5); near(run(BASE, { type: 'fixed', pct: 10 }).rr, 2.5); near(run(BASE, { type: 'fixed', pct: 5 }).r, 5);
  const tm = run(BASE, { type: 'time' }); assert.equal(tm.state, 'target'); assert.equal(tm.stop, null); assert.equal(tm.r, null); // no defined risk, so no R multiple
});
test('a low of exactly 95 fires the touch-based 5% stop', () => {
  const bars = BASE.map((b) => (b.d === 'd2' ? B('d2', 99.5, 99.6, 95, 97.2) : b));
  const t = run(bars, { type: 'fixed', pct: 5 }); assert.equal(t.state, 'stopped'); assert.equal(t.exit, 95); near(t.net, -0.05);
  assert.equal(run(bars, { type: 'fixed', pct: 7.5 }).state, 'target');
});
test('a gap to 89 fills every breached stop at 89, not at the stop; a 12.5% stop is not reached', () => {
  const bars = [BASE[0], B('d2', 89, 90, 88, 89.5), B('d3', 90, 91, 89.6, 90.5)];
  for (const p of [{ type: 'wave' }, { type: 'fixed', pct: 3 }, { type: 'fixed', pct: 5 }, { type: 'fixed', pct: 10 }]) { const t = run(bars, p); assert.equal(t.state, 'stopped', policyId(p)); assert.equal(t.exit, 89); near(t.net, -0.11); assert.match(t.reason, /gapped/); }
  const wide = run(bars, { type: 'fixed', pct: 12.5 }); assert.equal(wide.state, 'open'); assert.equal(wide.label, 'Original count invalidated · simulated trade still open'); near(wide.mae, -0.12); near(wide.net, -0.095);
  const s = structural(bars, SETUP); assert.equal(s.breach.price, 89); assert.equal(s.breach.gap, true);
});
test('stop and target on one candle: stop assumed first, marked ambiguous, the other order shown', () => {
  const bars = [BASE[0], B('d2', 99, 126, 96, 120)];
  const t = run(bars, { type: 'fixed', pct: 3 }); assert.equal(t.state, 'stopped'); assert.equal(t.ambiguous, true); near(t.altIfTargetFirst, 0.25); near(t.net, -0.03);
  near(t.mfe, 0.005); near(t.mfeBound, 0.26); // known best is the first day's high of 100.5; the 126 may have come after the exit, so it is a bound, not a fact
  assert.equal(structural(bars, SETUP).sameBar, true);
});
test('entry is skipped for every policy when the entry session opens at or through a level', () => {
  for (const p of allPolicies(FREE)) { const t = run([B('d1', 97.5, 99, 97, 98.5)], p); assert.equal(t.state, 'no-fill'); assert.match(t.why, /invalidation/); }
  assert.match(run([B('d1', 125, 127, 124, 126)], { type: 'fixed', pct: 5 }).why, /target 1/);
  assert.equal(entryFill({ d: 'd1', o: null }, SETUP).filled, false);
});
test('close-confirmed stop: triggers on the close, fills at the next open', () => {
  const bars = [BASE[0], B('d2', 99.5, 99.6, 96, 96.5), B('d3', 97.5, 101, 97, 100.5)];
  const t = run(bars, { type: 'fixed', pct: 3, trigger: 'close' }); assert.equal(t.state, 'stopped'); assert.equal(t.exitDate, 'd3'); assert.equal(t.exit, 97.5); near(t.net, -0.025);
  const noTrig = run(BASE, { type: 'fixed', pct: 3, trigger: 'close' }); assert.equal(noTrig.state, 'target'); // 97.2 closed above 97: a wick alone does not trigger it
  const waiting = run(bars.slice(0, 2), { type: 'fixed', pct: 3, trigger: 'close' }); assert.equal(waiting.state, 'open'); assert.match(waiting.reason, /waiting for the next open/);
});
test('missing candles are counted, never invented; an incomplete horizon stays open and marked to market', () => {
  const bars = [BASE[0], BASE[1], { d: 'dx', o: null, h: null, l: null, c: null }, BASE[2], BASE[3]];
  const t = run(bars, { type: 'fixed', pct: 5 }); assert.equal(t.state, 'open'); assert.equal(t.missing, 1); near(t.net, 0.028); near(t.mae, -0.04); near(t.mfe, 0.03);
  assert.equal(t.waveFailedWhileOpen, true); assert.equal(t.label, 'Original count invalidated · simulated trade still open');
  assert.equal(structural(bars, SETUP).outcome, 'invalidated-first');
});
test('time exit at the maximum holding period uses that close', () => {
  const flat = Array.from({ length: 70 }, (_, i) => B('f' + i, 100, 101, 99.5, 100.5));
  const t = run(flat, { type: 'fixed', pct: 5 }); assert.equal(t.state, 'time'); assert.equal(t.held, 63); near(t.net, 0.005);
});
test('costs are applied once: 0.2% each side and 0.25% round trip', () => {
  const t = simulate(BASE, SETUP, { type: 'fixed', pct: 5 }, EXIT_RULES); // 125 * 0.998 / (100 * 1.002) - 1 - 0.0025
  near(t.net, 124.75 / 100.2 - 1 - 0.0025, 2e-6);
});
test('reward to risk, break-even rate and equal-risk exposure match the worked examples', () => {
  near(rrOf(100, 95, 120), 4); near(rrOf(100, 90, 120), 2); near(breakEvenRate(4), 0.2); near(breakEvenRate(2), 1 / 3);
  near(exposureForRisk(50000, 5), 1000000); near(exposureForRisk(50000, 10), 500000); near(exposureForRisk(50000, 15), 333333.333333, 1e-3);
  assert.equal(rrOf(100, 100, 120), null); assert.equal(rrOf(100, 95, 100), null); assert.equal(exposureForRisk(50000, 0), null);
});
test('stops must be positive, finite and below the entry; a missing ATR cannot pass', () => {
  assert.equal(stopOf({ type: 'atr', k: 2 }, { entry: 100, atr: null }).stop, null);
  assert.equal(stopOf({ type: 'atr', k: 3 }, { entry: 100, atr: 40 }).stop, null); // 100 - 120 is not a price
  assert.equal(stopOf({ type: 'fixed', pct: 100 }, { entry: 100 }).stop, null);
  assert.equal(stopOf({ type: 'wave' }, { entry: 100, inv: 101 }).stop, null);
  near(stopOf({ type: 'fixed', pct: 7.5 }, { entry: 200 }).stop, 185);
  assert.equal(run(BASE, { type: 'atr', k: 2 }).state, 'not-run');
});
test('Wilder ATR(14): constant true range of 2 gives 2; fewer than 15 candles gives none; frozen at entry', () => {
  const pre = Array.from({ length: 16 }, (_, i) => B('p' + i, 100, 101, 99, 100));
  near(wilderAtr(pre), 2); assert.equal(wilderAtr(pre.slice(0, 14)), null);
  const m = matrix(BASE, SETUP, pre, FREE); near(m.atr, 2);
  const a2 = m.trades.find((t) => t.policy === 'atr-2'); assert.equal(a2.stop, 96); assert.equal(a2.state, 'stopped'); assert.equal(a2.exit, 96); // low 96 touches 100 - 2 x 2
  const a3 = m.trades.find((t) => t.policy === 'atr-3'); assert.equal(a3.stop, 94); assert.equal(a3.state, 'target');
  assert.equal(m.trades.length, 12); assert.equal(m.structural.outcome, 'invalidated-first');
});
test('recovery after the breach: touch and close kept apart, immature windows are pending, never failures', () => {
  const after = BASE.slice(2); // sessions after the breach candle
  const r3 = recovery(after, { entry: 100, ref: 100, t1: 125, breachRef: 98 }, FREE); assert.equal(r3[5].status, 'pending'); assert.equal(r3[5].sessions, 3);
  const five = [...after, B('d6', 125, 127, 124, 126), B('d7', 126, 128, 125, 127)];
  const r = recovery(five, { entry: 100, ref: 100, t1: 125, breachRef: 98 }, FREE)[5];
  assert.equal(r.status, 'mature'); assert.equal(r.entryTouch, 1); assert.equal(r.entryClose, 1); assert.equal(r.t1Touch, 3); assert.equal(r.aboveEntryOnDayN, true);
  near(r.worstBeforeRecovery, 97 / 98 - 1); near(r.worstFromEntry, -0.03); near(r.bestAfterBreach, 128 / 98 - 1); assert.equal(r.declines[5], null);
  const down = [B('e1', 97, 97.5, 92, 93), B('e2', 93, 99.9, 92.5, 94), B('e3', 94, 100.2, 93, 96), B('e4', 96, 97, 88, 89), B('e5', 89, 90, 78, 79)];
  const q = recovery(down, { entry: 100, ref: 100, t1: 125, breachRef: 98 }, FREE)[5];
  assert.equal(q.entryTouch, 3); assert.equal(q.entryClose, null); assert.equal(q.aboveEntryOnDayN, false); // touched intraday, never closed back above
  assert.equal(q.declines[5], 1); assert.equal(q.declines[10], 4); assert.equal(q.declines[20], 5); near(q.worstBeforeRecovery, 92 / 98 - 1);
  const sum = recoverySummary([recovery(five, { entry: 100, ref: 100, t1: 125, breachRef: 98 }, FREE), recovery(down, { entry: 100, ref: 100, t1: 125, breachRef: 98 }, FREE), r3, null], FREE);
  assert.deepEqual([sum[5].eligible, sum[5].mature, sum[5].pending, sum[5].missing, sum[5].entryTouch, sum[5].entryClose, sum[5].t1Touch], [4, 2, 1, 1, 2, 1, 1]);
  assert.equal(sum[10].mature, 0); assert.equal(sum[10].pending, 3);
});
test('exit research uses the forward book\'s entry rule, costs and holding limit, word for word', () => {
  assert.equal(EXIT_RULES.entry, FWD_RULES.entry); assert.deepEqual(EXIT_RULES.costs, FWD_RULES.costs); assert.equal(EXIT_RULES.maxHold, FWD_RULES.maxHold);
});
