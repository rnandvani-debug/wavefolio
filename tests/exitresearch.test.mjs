// Exit research over a ledger. Synthetic ledger and candles only; expected figures are worked by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { studyRecord, summarise, buildExitResearch } from '../scripts/exit-research.mjs';
import { EXIT_RULES } from '../public/exit-sim.mjs';
const FREE = { ...EXIT_RULES, costs: { slippagePctEachSide: 0, roundTripChargesPct: 0 } };
const B = (d, o, h, l, c) => ({ d, o, h, l, c });
const AAA = [B('s0', 100, 101, 99.5, 100), B('d1', 100, 100.5, 99, 99.5), B('d2', 99.5, 99.6, 96, 97.2), B('d3', 97.5, 101, 97, 100.5), B('d4', 100.5, 103, 100, 102.8), B('d5', 103, 126, 102.5, 125.5)];
const BBB = [B('s0', 50, 50.5, 49.5, 50), B('d1', 50, 56, 49.9, 55)]; // reaches target 55 on the entry day
const SIG = [{ s: 'AAA', d: 's0', k: 'CONF', p: 100, inv: 98, t1: 125, o: 'I', tf: 'D' }, { s: 'BBB', d: 's0', k: 'DEV', p: 50, inv: 48, t1: 55, o: 'T' }, { s: 'CCC', d: 's0', k: 'DEV', p: 10 }, { s: 'DDD', d: 'd5', k: 'DEV', p: 125.5, inv: 120, t1: 140 },
  { s: 'AAA', d: 's0', k: 'BEAR', p: 100, inv: 104, t1: 90 }, { s: 'EEE', d: 's0', k: 'CONF', p: 9, inv: 8, t1: 12, i: 1 }, { s: 'FFF', d: 's0', k: 'CONF', p: 9, inv: -1, t1: 12, lq: 'invalidation_non_positive' }];
const barsOf = (s) => ({ AAA, BBB, DDD: AAA }[s] || null);

test('scope is new bullish signals only; every excluded record is counted with its reason', () => {
  const x = buildExitResearch(SIG, barsOf, 'now', FREE);
  assert.equal(x.scope.records, 5); // AAA, BBB, CCC, DDD, FFF: the bearish and the start-cohort records are outside
  assert.deepEqual([x.scope.noLevels, x.scope.noCandles, x.scope.awaitingNextSession, x.scope.studied], [2, 0, 1, 2]);
  assert.deepEqual([x.scope.targetFirst, x.scope.invalidatedFirst, x.scope.open, x.scope.ledgerDisagrees], [1, 1, 0, 0]);
  assert.equal(x.policies.length, 12); assert.equal(x.rows.length, 5);
});
test('one record carries the structural result, the entry, every policy and the recovery, linked by one id', () => {
  const r = studyRecord(SIG[0], AAA, FREE);
  assert.equal(r.id, 'AAA|s0|CONF'); assert.equal(r.st, 'I'); assert.deepEqual(r.br, { d: 'd2', px: 98, gap: 0, wick: 0 }); assert.deepEqual(r.en, { d: 'd1', px: 100 });
  assert.equal(r.tr[0][0], 'S'); assert.equal(r.tr[0][1], -0.02); // wave stop
  assert.equal(r.tr[1][0], 'S'); assert.equal(r.tr[1][1], -0.03); // fixed 3%
  assert.equal(r.tr[2][0], 'T'); assert.equal(r.tr[2][1], 0.25); // fixed 5%
  assert.equal(r.tr[8][0], 'NR'); // ATR needs 15 candles before entry; one exists
  assert.equal(r.rec[5].status, 'pending'); assert.equal(r.rec[5].sessions, 3);
});
test('summary keeps denominators and never reports a profit factor without a loss', () => {
  const x = buildExitResearch(SIG, barsOf, 'now', FREE), s5 = x.summary.all.find((p) => p.policy === 'fixed-5'), w = x.summary.all.find((p) => p.policy === 'wave'), a = x.summary.all.find((p) => p.policy === 'atr-2');
  assert.deepEqual([s5.signals, s5.filled, s5.target, s5.stopped, s5.closed], [2, 2, 2, 0, 2]); assert.equal(s5.meanNetClosed, 0.175); assert.equal(s5.profitFactor, null); assert.equal(s5.winRateClosed, 1);
  assert.deepEqual([w.stopped, w.target], [1, 1]); assert.equal(w.meanNetClosed, 0.04); assert.equal(w.profitFactor, 5); // +10% and -2%
  assert.deepEqual([a.notRun, a.filled], [2, 0]); assert.equal(a.meanNetAll, null);
  assert.equal(x.summary.confirmed[0].signals, 1); assert.equal(x.summary.developing[0].signals, 1);
  assert.equal(x.recovery.all[5].eligible, 1); assert.equal(x.recovery.all[5].pending, 1); assert.equal(x.recovery.all[5].mature, 0);
});
test('the ledger records are not changed by the study', () => {
  const before = JSON.stringify(SIG); buildExitResearch(SIG, barsOf, 'now', FREE); assert.equal(JSON.stringify(SIG), before);
});
