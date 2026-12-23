// Impossible levels are blocked at the source. HISTORICAL fixture: VAIBHAVGBL weekly, 23 Dec 2026 (engine 3.4 published a first target of -20.28).
// SYNTHETIC cases: every malformed input the validator must refuse. Expected results are written by hand, not produced by the code under test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
await import('../public/neowave.js');
const NW = globalThis.NeoWave, V = NW.validateLevels;
const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/neg-target-weekly.json', import.meta.url)));
const bars = FX.d.split(';').map((r) => { const [d, o, h, l, c] = r.split(',').map(Number); return { t: (FX.t0 + d) * 864e5, o: o / 10, h: h / 10, l: l / 10, c: c / 10, v: 1 }; });

test('historical: the wave-5-down count keeps its pattern but publishes no target, risk/reward or valid status', () => {
  const r = NW.analyze(bars, '1wk'), p = r.primary;
  assert.equal(p.name, FX.expect.pattern); assert.equal(p.dir, -1);
  // independent arithmetic for the raw projection: end of wave 4 minus the rupee length of wave 1 = 171.97 - (542.40 - 350.15) = -20.28
  assert.ok(Math.abs((171.97 - (542.40 - 350.15)) - FX.expect.rawT1) < 0.005); // on the full-precision feed; the fixture stores tenths, so its own raw figure is 172.0 - (542.4 - 350.1) = -20.3
  assert.ok(Math.abs(p.check.raw.t1 - (172.0 - (542.4 - 350.1))) < 0.001); // raw figure kept for the audit trail only
  assert.equal(p.levels.t1, null); assert.equal(p.levels.t2, null); assert.equal(p.check.rr, null); assert.equal(p.check.rrTo, null);
  assert.equal(p.check.targetFail, 'target1_non_positive'); assert.equal(p.check.status, 'target1_non_positive'); assert.equal(p.check.v.ok, false);
  assert.ok(Math.abs(p.levels.invalidation - FX.expect.invalidation) < 0.05); // the stop side is untouched
});
test('historical: no scenario on any timeframe reading of the fixture carries a non-positive level', () => {
  const r = NW.analyze(bars, '1wk');
  for (const p of [r.primary, ...(r.alternates || [])]) for (const k of ['trigger', 'invalidation', 't1', 't2']) { const v = p.levels && p.levels[k]; assert.ok(v == null || (Number.isFinite(v) && v > 0), `${p.name} ${k} ${v}`); }
});
test('synthetic: valid long and valid bearish levels pass', () => {
  assert.equal(V({ dir: 1, ref: 100, inv: 95, t1: 110, t2: 120 }).ok, true);
  assert.equal(V({ dir: -1, ref: 100, inv: 105, t1: 90, t2: 80 }).ok, true);
  assert.equal(V({ dir: -1, ref: 100, inv: 105, t1: 90 }).ok, true);
});
test('synthetic: zero, null, negative, NaN and infinity are refused with a reason, and nothing is repaired', () => {
  const bad = [[0, 'target1_non_positive'], [-20.28, 'target1_non_positive'], [null, 'target1_missing'], [undefined, 'target1_missing'], [NaN, 'target1_not_a_number'], [Infinity, 'target1_infinite'], [-Infinity, 'target1_infinite'], ['90', 'target1_not_a_number']];
  for (const [t1, why] of bad) { const r = V({ dir: -1, ref: 100, inv: 105, t1 }); assert.equal(r.ok, false); assert.equal(r.targetOk, false); assert.ok(r.reasons.includes(why), `${t1}: ${r.reasons}`); assert.equal(r.levels.t1, null); assert.equal(r.stopOk, true); }
  assert.ok(V({ dir: 1, ref: 100, inv: 0, t1: 110 }).reasons.includes('invalidation_non_positive'));
  assert.ok(V({ dir: 1, ref: NaN, inv: 95, t1: 110 }).reasons.includes('reference_not_a_number'));
  assert.ok(V({ dir: 0, ref: 100, inv: 95, t1: 110 }).reasons.includes('direction_missing'));
  assert.ok(V({ dir: -1, ref: 100, inv: 105, t1: 90, t2: -5 }).reasons.includes('target2_non_positive'));
});
test('synthetic: equal and inverted levels fail; a passed stop check does not certify the target', () => {
  assert.ok(V({ dir: 1, ref: 100, inv: 100, t1: 110 }).reasons.includes('invalidation_equals_reference'));
  assert.ok(V({ dir: 1, ref: 100, inv: 105, t1: 110 }).reasons.includes('invalidation_wrong_side'));
  assert.ok(V({ dir: 1, ref: 100, inv: 95, t1: 100 }).reasons.includes('target1_equals_reference'));
  const breached = V({ dir: 1, ref: 100, inv: 95, t1: 98 }); assert.equal(breached.stopOk, true); assert.equal(breached.targetOk, false); assert.equal(breached.ok, false); assert.ok(breached.reasons.includes('target1_wrong_side'));
  assert.ok(V({ dir: -1, ref: 100, inv: 105, t1: 90, t2: 95 }).reasons.includes('target2_wrong_side'));
  assert.ok(V({ dir: 1, ref: 100, inv: 95, t1: 110, t2: 110 }).reasons.includes('target2_equals_target1'));
});
test('synthetic: levels are revalidated after tick rounding and a collision fails', () => {
  assert.equal(NW.tickOf(147.45), 0.01); assert.equal(NW.tickOf(306.6), 0.05); assert.equal(NW.tickOf(7381.5), 0.5);
  assert.equal(NW.toTick(306.62), 306.6); assert.equal(NW.toTick(7381.3), 7381.5);
  assert.ok(V({ dir: 1, ref: 7381.5, inv: 7381.3, t1: 7500 }).reasons.includes('tick_collision_invalidation')); // both round to 7381.50
  assert.ok(V({ dir: 1, ref: 500.01, inv: 480, t1: 500.02 }).reasons.includes('tick_collision_target1'));
  assert.equal(V({ dir: 1, ref: 500.01, inv: 480, t1: 500.02, tick: false }).ok, true);
});
test('published rows: the eight audited bearish rows (fixture values from the 23 Dec 2026 list) lose target, risk/reward and score points', async () => {
  // FIXTURE: symbol, published first target, published reward-to-risk. Close and invalidation are not needed to show the target is impossible.
  const rows = [['VAIBHAVGBL', -20.28, 6.8], ['ABFRL', -38.8, 8.6], ['GENESYS', -24.75, 5.9], ['KNRCON', -26.23, 6.6], ['NETWORK18', -35.2, 10.4], ['GANECOS', -253.94, 2.4], ['INDIAGLYCO', -1222, 1.5], ['KPEL', -105.05, 4.0]];
  await import('../public/score.js'); const S = globalThis.WFScore;
  for (const [s, t1, rr] of rows) { const w = { d: -1, c: 'W5', cf: 'L', inv: 172, t1, rr }, row = { s, p: 147.45, v: { c: 'BEAR' }, ww: w, adv: 10 };
    const before = S.setup({ ...row, ww: { ...w } }); assert.equal(before.rr, null, s + ' scores no reward-to-risk even before the row is cleaned'); assert.equal(before.c.rr, 0);
    const hit = NW.auditStage(w, row.p); assert.equal(hit.reason, 'target1_non_positive'); assert.equal(hit.raw.t1, t1); assert.equal(w.t1, null); assert.equal(w.rr, null); assert.equal(w.ls, 'target1_non_positive'); assert.equal(w.inv, 172); }
  assert.equal(NW.auditStage({ d: 1, inv: 95, t1: 110, rr: 2 }, 100), null); // a healthy row is left alone
  const tr = { d: -1, tr: -82.14, inv: 300, t1: null, rr: null }; assert.equal(NW.auditStage(tr, 250).reason, 'trigger_non_positive'); assert.equal(tr.tr, null);
});
test('signal log: an impossible target is flagged, never deleted or rewritten, and new records cannot carry one', async () => {
  const { flagLevels } = await import('../scripts/signals.mjs');
  const recs = [{ s: 'X', d: '2026-12-18', k: 'BEAR', t1: -20.28, inv: 172, o: 'I' }, { s: 'Y', d: '2026-12-18', k: 'BEAR', t1: 90, inv: 110 }];
  assert.equal(flagLevels(recs), 1); assert.equal(recs[0].lq, 'target1_non_positive'); assert.equal(recs[0].t1, -20.28); assert.equal(recs[0].o, 'I'); assert.equal(recs[1].lq, undefined);
  assert.equal(flagLevels(recs), 0); // idempotent
});
