// Forward record of the archived Top lists. Every candle here is SYNTHETIC; expected figures are worked by hand in the comments.
// Costs in the rules: 0.2% slippage each side, 0.25% round-trip charges (0.125% charged on entry, 0.125% on exit).
import test from 'node:test';
import assert from 'node:assert/strict';
import { advance, stepForward, summarise, FWD_RULES } from '../scripts/top-forward.mjs';
const S = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'];
const bar = (d, o, h, l, c) => ({ d, o, h, l, c });
const pos = (o = {}) => ({ ld: S[0], s: 'AAA', rk: 1, tf: 'D', ref: 100, inv: 95, t1: 110, st: 'wait', dr: [], ...o });
const near = (a, b, e = 1e-5) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('entry is the next session\'s open, never the list-date close', () => {
  const p = advance(pos(), [bar(S[0], 99, 101, 98, 100), bar(S[1], 102, 104, 101, 103)], S, S[1]);
  assert.equal(p.st, 'open'); assert.equal(p.ed, S[1]); assert.equal(p.ep, 102); near(p.gap, 0.02);
  // fill 102 x 1.002 = 102.204; day one = 103 / 102.204 - 1 - 0.00125 = 0.006538
  near(p.dr[0][1], 103 / 102.204 - 1 - 0.00125);
});
test('target reached: exit at the level, both costs charged', () => {
  const p = advance(pos(), [bar(S[0], 99, 101, 98, 100), bar(S[1], 100, 104, 99, 103), bar(S[2], 104, 111, 103, 109)], S, S[2]);
  assert.equal(p.st, 'T'); assert.equal(p.xp, 110);
  // day 1: 103 / 100.2 - 1 - 0.00125 = 0.026694 ; day 2: 110 x 0.998 / 103 - 1 - 0.00125 = 0.064575 ; net = 1.026694 x 1.064575 - 1 = 0.09299
  near(p.net, (103 / 100.2 - 0.00125) * (110 * 0.998 / 103 - 0.00125) - 1); assert.ok(p.net < 0.10 && p.net > 0.09);
});
test('invalidation: at the level, or at the open when it gaps through; one candle touching both counts as invalidation', () => {
  const a = advance(pos(), [bar(S[1], 100, 101, 94, 96)], S, S[1]); assert.equal(a.st, 'I'); assert.equal(a.xp, 95);
  const g = advance(pos(), [bar(S[1], 100, 102, 99, 101), bar(S[2], 90, 92, 88, 91)], S, S[2]); assert.equal(g.st, 'I'); assert.equal(g.xp, 90); assert.match(g.why, /gapped through/);
  // gap exit: day 2 = 90 x 0.998 / 101 - 1 - 0.00125 = -0.111943
  near(g.dr[1][1], 90 * 0.998 / 101 - 1 - 0.00125);
  const both = advance(pos(), [bar(S[1], 100, 111, 94, 105)], S, S[1]); assert.equal(both.st, 'I');
});
test('unavailable fills are recorded, not skipped silently', () => {
  assert.match(advance(pos(), [bar(S[1], 94, 96, 93, 95)], S, S[1]).why, /at or below the invalidation/);
  assert.match(advance(pos(), [bar(S[1], 111, 112, 110, 111)], S, S[1]).why, /at or above target 1/);
  const nt = advance(pos(), [bar(S[2], 100, 101, 99, 100)], S, S[2]); assert.equal(nt.st, 'NF'); assert.match(nt.why, /did not trade on the session after the list/);
});
test('time exit at the close of the last allowed session; a closed position is never touched again', () => {
  const rules = { ...FWD_RULES, maxHold: 2 };
  const p = advance(pos(), [bar(S[1], 100, 101, 99, 100), bar(S[2], 100, 102, 99, 101), bar(S[3], 50, 50, 50, 50)], S, S[3], rules);
  assert.equal(p.st, 'X'); assert.equal(p.xd, S[2]); const frozen = JSON.stringify(p);
  advance(p, [bar(S[3], 50, 50, 50, 50), bar(S[4], 10, 10, 10, 10)], S, S[4], rules); assert.equal(JSON.stringify(p), frozen);
});
test('corporate actions: an adjusted series rescales the levels; a 25% overnight move while held is flagged and left out', () => {
  // list close 100 but the provider now shows 50 for that date (1:2 split): levels halve
  const p = advance(pos(), [bar(S[0], 49, 51, 49, 50), bar(S[1], 50, 52, 49.5, 51)], S, S[1]); assert.equal(p.f, 0.5); assert.equal(p.inv, 47.5); assert.equal(p.t1, 55); assert.equal(p.st, 'open');
  const c = advance(pos(), [bar(S[1], 100, 101, 99, 100), bar(S[2], 60, 61, 59, 60)], S, S[2]); assert.equal(c.st, 'CA'); assert.match(c.why, /possible corporate action/);
});
const day = (d, list) => ({ d, bull: { list: list.map(([s, rank, close, inv, t1, adv]) => ({ s, rank, tf: 'D', close, inv, t1, score: 80, adv: adv ?? 100 })) } });
test('a book only moves forward: lists enter on the following session, slots are limited, repeats are skipped', () => {
  const rules = { ...FWD_RULES, books: [2] };
  const A = { days: [day(S[0], [['AAA', 1, 100, 95, 110], ['BBB', 2, 200, 190, 220], ['CCC', 3, 50, 45, 60]])] };
  const bars = { AAA: [bar(S[0], 99, 101, 98, 100), bar(S[1], 100, 104, 99, 103), bar(S[2], 103, 106, 102, 105)], BBB: [bar(S[0], 199, 201, 198, 200), bar(S[1], 200, 202, 189, 191), bar(S[2], 191, 192, 190.5, 191)] };
  let L = stepForward(null, A, (s) => bars[s] || null, [S[0]], { 'Nifty 500 (price index)': { [S[0]]: 1000 } }, 'b0', rules);
  assert.deepEqual(L.books[2].pos.map((p) => p.st), ['wait', 'wait']); assert.equal(L.summary[2].evidence, 'insufficient'); assert.equal(L.summary[2].days, 0);
  A.days.push(day(S[1], [['AAA', 1, 103, 98, 112], ['DDD', 2, 10, 9, 12]]));
  L = stepForward(L, A, (s) => bars[s] || null, [S[0], S[1]], { 'Nifty 500 (price index)': { [S[0]]: 1000, [S[1]]: 1010 } }, 'b1', rules);
  const P = L.books[2].pos; assert.equal(P[0].st, 'open'); assert.equal(P[1].st, 'I'); // BBB hit 190 on its first day
  assert.equal(P[2].st, 'SK'); assert.match(P[2].why, /already held/); assert.equal(P[3].st, 'wait'); // DDD takes the slot BBB freed
  // book day 1 = (AAA 0.026694 + BBB (190 x 0.998 / 200.4 - 1 - 0.0025 = -0.056293)) / 2 = -0.0148
  near(L.summary[2].series[0].r, ((103 / 100.2 - 1 - 0.00125) + (190 * 0.998 / 200.4 - 1 - 0.0025)) / 2); assert.ok(L.summary[2].maxDrawdown < 0);
  const again = JSON.stringify(stepForward(JSON.parse(JSON.stringify(L)), A, (s) => bars[s] || null, [S[0], S[1]], {}, 'b1', rules).books); assert.equal(again, JSON.stringify(L.books)); // re-running a day changes nothing
  assert.equal(L.summary[2].closed, 1); assert.equal(L.summary[2].invalidation, 1); assert.equal(L.summary[2].winShare, 0); // the loss is kept
});
test('a stock the refresh did not fetch waits for its candles instead of being guessed', () => {
  const rules = { ...FWD_RULES, books: [1] }, A = { days: [day(S[0], [['AAA', 1, 100, 95, 110]])] };
  let L = stepForward(null, A, () => null, [S[0]], {}, 'b0', rules); L = stepForward(L, A, () => null, [S[0], S[1]], {}, 'b1', rules); assert.equal(L.books[1].pos[0].st, 'wait');
  L = stepForward(L, A, () => [bar(S[1], 100, 101, 99, 100), bar(S[2], 100, 103, 99, 102)], [S[0], S[1], S[2]], {}, 'b2', rules); assert.equal(L.books[1].pos[0].ed, S[1]); assert.equal(L.books[1].pos[0].dr.length, 2);
});
test('liquidity flag and benchmark excess are reported; thin history reads as insufficient evidence', () => {
  const rules = { ...FWD_RULES, books: [10] }, A = { days: [day(S[0], [['THIN', 1, 100, 95, 110, 1]])] }; // slot 10,00,000 against 5% of 1 crore = 5,00,000
  let L = stepForward(null, A, () => null, [S[0]], {}, 'b0', rules); assert.equal(L.books[10].pos[0].lq, 1);
  const s = summarise({ pos: [{ st: 'T', net: 0.05, ed: S[1], xd: S[2], dr: [[S[1], 0.02], [S[2], 0.0294]] }] }, 1, [S[1], S[2]], { X: { [S[1]]: 100, [S[2]]: 101 } });
  near(s.bookReturn, 1.02 * 1.0294 - 1); near(s.benchmarks.X, 0.01); near(s.excess.X, 1.02 * 1.0294 - 1 - 0.01); assert.equal(s.evidence, 'insufficient'); assert.deepEqual(s.need, { days: 60, closed: 100 });
});
