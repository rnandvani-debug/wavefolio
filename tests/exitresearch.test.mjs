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

test('selection versus entry is split by hand-checked arithmetic and percentiles are plain interpolation', async () => {
  const { selectionVsEntry, summarise } = await import('../scripts/exit-research.mjs');
  // signal close 100, filled next session at 102, latest close 105: selection +5%, entry gap +2%, from fill 105/102 - 1
  const rows = [{ k: 'CONF', ref: 100, lc: 105, en: { px: 102 } }, { k: 'DEV', ref: 200, lc: 190, en: { px: 198 } }, { k: 'DEV', ref: 50, lc: 60, en: { nf: 'gap beyond target' } }];
  const v = selectionVsEntry(rows);
  assert.equal(v.n, 2); assert.equal(v.noFill, 1);
  assert.equal(v.meanSelection, 0); // (+5% and -5%) / 2
  assert.equal(v.meanEntryGap, 0.005); // (+2% and -1%) / 2
  assert.equal(v.meanFromFill, Math.round(((105 / 102 - 1) + (190 / 198 - 1)) / 2 * 1e4) / 1e4);
  assert.equal(v.benchmark, null); assert.equal(v.paidUp, 1); assert.equal(v.positiveSelection, 1);
  assert.equal(selectionVsEntry([]).meanSelection, null);
  const twelve = (t) => ({ tr: Array.from({ length: 12 }, () => t) });
  const sm = summarise([twelve(['O', 0.01, -0.02, 0.03, 3, 0.5, 0, null, null, 0]), twelve(['S', -0.03, -0.04, 0.01, 2, -1, 0, null, null, 0])]);
  assert.equal(sm[0].meanRAll, -0.25); assert.deepEqual(sm[0].maeQ, [-0.038, -0.035, -0.03, -0.025, -0.022]);
});
