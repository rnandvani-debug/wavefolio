// Portfolio test of the exits, breakdown groups, evaluation windows and the pivots kept with a signal.
// Synthetic trades only. Expected figures are worked by hand in the comments, never by calling the code under test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_RULES, GROUPS, portfolioRun } from '../public/exit-sim.mjs';
import { evaluationWindows, tradesFor } from '../scripts/exit-research.mjs';
import { openLedger, updateStock, closeLedger } from '../scripts/signals.mjs';
const FREE = { ...EXIT_RULES, costs: { slippagePctEachSide: 0, roundTripChargesPct: 0 } };
const P = { capital: 3e6, maxPositions: 2, perPosition: 1e6, riskPerTrade: 1e5, maxPositionForRisk: 2e6 };
const T = [
  { id: 'A1', s: 'A', k: 'CONF', score: 80, ed: '2027-01-04', xd: '2027-01-06', entry: 100, stop: 95, net: 0.10 },
  { id: 'B1', s: 'B', k: 'DEV', score: 70, ed: '2027-01-04', xd: '2027-01-05', entry: 250, stop: 240, net: -0.04 },
  { id: 'C1', s: 'C', k: 'DEV', score: 60, ed: '2027-01-04', xd: '2027-01-08', entry: 10, stop: 9, net: 0.5 },   // third on the day: no free slot
  { id: 'A2', s: 'A', k: 'DEV', score: 90, ed: '2027-01-06', xd: '2027-01-09', entry: 110, stop: 100, net: 0.2 }, // A is still held on its exit day
  { id: 'E1', s: 'E', k: 'DEV', score: 50, ed: '2027-01-07', xd: null, entry: 333, stop: 313, net: -0.02, open: true },
];

test('equal capital: slots, one position per stock, cash and marks are all respected', () => {
  // A: 10,000 shares = 10,00,000. B: 4,000 shares = 10,00,000. C: no slot. B closes 5 Jan: -40,000 (book 29,60,000; fall 40,000 / 30,00,000 = 1.3333%).
  // A2 on 6 Jan: A exits that day, so it is still held = skipped. A closes: +1,00,000 (realised 60,000). E: floor(10,00,000 / 333) = 3,003 shares = 9,99,999, open, marked -2% = -20,000.
  const r = portfolioRun(T, 'capital', FREE, P);
  assert.equal(r.taken, 3); assert.equal(r.closed, 2); assert.equal(r.stillOpen, 1);
  assert.deepEqual(r.skipped, { noSlot: 1, noCash: 0, sameStock: 1, noStop: 0, zeroShares: 0 });
  assert.equal(r.realised, 60000); assert.equal(r.openMarked, -20000); assert.equal(r.finalEquity, 3040000);
  assert.equal(r.maxDrawdownClosed, 0.013333); assert.equal(r.worstLosingStreak, 1);
  assert.deepEqual(r.curve, [['2027-01-05', 2960000], ['2027-01-06', 3060000]]);
});

test('equal planned risk: size comes from the distance to the stop, capped, and a trade with no stop is left out', () => {
  // A: 1,00,000 / (100 - 95) = 20,000 shares = 20,00,000 (the cap). B: 1,00,000 / 10 = 10,000 shares = 25,00,000, capped at 20,00,000, but only 10,00,000 cash is left: 4,000 shares.
  // A +2,00,000, B -40,000: realised 1,60,000. E: 1,00,000 / (333 - 313) = 5,000 shares = 16,65,000, marked -2% = -33,300. Final 30,00,000 + 1,60,000 - 33,300 = 31,26,700.
  const r = portfolioRun(T.concat([{ id: 'N1', s: 'N', k: 'DEV', score: 1, ed: '2027-01-08', xd: null, entry: 50, stop: null, net: 0.3, open: true }]), 'risk', FREE, P);
  assert.equal(r.realised, 160000); assert.equal(r.openMarked, -33300); assert.equal(r.finalEquity, 3126700); assert.equal(r.skipped.noStop, 1);
});

test('same-session candidates are taken by stored score, then confirmed first, then symbol', () => {
  const one = { ...P, maxPositions: 1 }, mk = (s, k, score) => ({ id: s, s, k, score, ed: '2027-01-04', xd: '2027-01-05', entry: 100, stop: 90, net: 0 });
  assert.equal(portfolioRun([mk('Z', 'DEV', 10), mk('Y', 'DEV', 90)], 'capital', FREE, one).takenIds[0].id, 'Y');
  assert.equal(portfolioRun([mk('A', 'DEV', null), mk('Z', 'CONF', null)], 'capital', FREE, one).takenIds[0].id, 'Z');
  assert.equal(portfolioRun([mk('M', 'DEV', 5), mk('B', 'DEV', 5)], 'capital', FREE, one).takenIds[0].id, 'B');
});

test('slippage raises the cost of each share, so fewer whole shares are bought', () => {
  // 100 x 1.002 = 100.2 a share: floor(10,00,000 / 100.2) = 9,980 shares = 9,99,996
  const r = portfolioRun([{ id: 'A', s: 'A', k: 'CONF', score: 1, ed: '2027-01-04', xd: '2027-01-05', entry: 100, stop: 95, net: 0 }], 'capital', EXIT_RULES, P);
  assert.deepEqual(r.takenIds, [{ id: 'A', shares: 9980, cost: 999996 }]);
});

test('breakdown groups use only what was stored with the signal; a missing value is its own group, never a guess', () => {
  assert.equal(GROUPS.cap[1]({ mc: 20000 }), 'Large (Rs 20,000 Cr or more)'); assert.equal(GROUPS.cap[1]({ mc: 19999 }), 'Mid (Rs 5,000 to 20,000 Cr)'); assert.equal(GROUPS.cap[1]({ mc: 999 }), 'Micro (under Rs 1,000 Cr)'); assert.equal(GROUPS.cap[1]({}), 'Unknown');
  assert.equal(GROUPS.liquidity[1]({ adv: 5 }), 'Rs 5 to 50 Cr a day'); assert.equal(GROUPS.liquidity[1]({ adv: 0.99 }), 'Under Rs 1 Cr a day');
  assert.match(GROUPS.earnings[1]({}), /Not stored/); assert.equal(GROUPS.stage2[1]({ s2: 0 }), 'Not passed'); assert.equal(GROUPS.stage2[1]({}), 'Not stored');
  assert.equal(GROUPS.breach[1]({ br: { gap: 1, wick: 0 } }), 'Gap through the level'); assert.equal(GROUPS.breach[1]({ br: { gap: 0, wick: 1 } }), 'Wick only (close stayed above)');
});

test('evaluation windows: a signal counts only when its whole window has passed', () => {
  const rows = [{ tf: 'D', tr: [], n: 5 }, { tf: 'D', tr: [], n: 4 }, { tf: 'D', tr: [], n: 20 }, { tf: 'W', tr: [], n: 19 }, { tf: 'M', n: 300 }]; // the last one was never studied
  const w = evaluationWindows(rows);
  assert.deepEqual(w.D.map((x) => [x.sessions, x.mature, x.pending]), [[5, 2, 1], [10, 1, 2], [20, 1, 2]]);
  assert.deepEqual(w.W[0], { sessions: 20, signals: 1, mature: 0, pending: 1 }); assert.equal(w.M[0].signals, 0);
});

test('tradesFor leaves out unfilled and not-run trades and marks open ones', () => {
  const rows = [{ id: 'a', s: 'A', k: 'CONF', sc: 7, en: { d: 'd1', px: 100 }, tr: [['S', -0.02, 0, 0, 2, -1, 0, 0, 0, 0, 'd2', 98, 12.5]] }, { id: 'b', s: 'B', k: 'DEV', en: { d: 'd1', px: 50 }, tr: [['O', 0.01, 0, 0, 2, null, 0, 0, 0, 0, null, 48, 2.5]] }, { id: 'c', s: 'C', k: 'DEV', en: { nf: 'gap' }, tr: [['NF']] }, { id: 'd', s: 'D', k: 'DEV', en: { d: 'd1', px: 5 }, tr: [['NR']] }];
  assert.deepEqual(tradesFor(rows, 0), [{ id: 'a', s: 'A', k: 'CONF', score: 7, ed: 'd1', xd: 'd2', entry: 100, stop: 98, net: -0.02, open: false }, { id: 'b', s: 'B', k: 'DEV', score: undefined, ed: 'd1', xd: null, entry: 50, stop: 48, net: 0.01, open: true }]);
});

test('a new signal keeps the pivots and degree of the count behind it; nothing is added when the build has none', () => {
  const row = { s: 'AAA', d: '2027-01-04', p: 100, mc: 6000, adv: 12, v: { c: 'CONF' }, wd: { d: 1, c: 'CORR', inv: 90, t1: 120, dg: 'Minor', sl: 1 } }, bars = [{ t: 0, o: 99, h: 101, l: 98, c: 100 }];
  const piv = { D: [['2026-11-02', 80, '0'], ['2026-12-01', 110, 'A'], ['2026-12-20', 92, 'B']] };
  const a = openLedger(null); updateStock(a, 'AAA', row, bars, { piv }); const ra = closeLedger(a, '2027-01-04').sig.find((r) => r.s === 'AAA');
  assert.deepEqual(ra.pv, piv.D); assert.equal(ra.dg, 'Minor'); assert.equal(ra.sl, 1);
  const b = openLedger(null); updateStock(b, 'AAA', row, bars, {}); assert.equal('pv' in closeLedger(b, '2027-01-04').sig.find((r) => r.s === 'AAA'), false);
});
