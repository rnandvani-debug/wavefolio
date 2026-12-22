// Old signals built on weekly-as-monthly data are marked, never removed. Fictional records only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flagMonthly, MONTHLY_FIX_DATE } from '../scripts/signals.mjs';

const recs = () => [
  { s: 'ZZZ', d: '2030-01-01', k: 'CONF' },                                             // after the fix date
  { s: 'ZZZ', d: '2026-12-15', k: 'CONF', e: 'WaveFolio rule engine v3.2' },            // before the fix, old engine
  { s: 'ZZZ', d: '2026-12-22', k: 'DEV', e: 'WaveFolio rule engine v3.4 (NEoWave + Elliott fallback)' }, // logged by the fixed engine
  { s: 'ZZZ', d: '2026-12-22', k: 'BEAR', e: 'WaveFolio rule engine v3.3' },
  { s: 'ZZZ', d: '2026-12-14', k: 'CONF' },                                             // no engine stamp at all
];
test('only pre-fix signals of affected stocks are marked', () => {
  const r = recs(); assert.equal(flagMonthly(r, { coarseMonthly: true }), 3);
  assert.deepEqual(r.map((x) => x.mq || 0), [0, 1, 0, 1, 1]);
  assert.equal(r.length, 5); // nothing is deleted
});
test('unaffected stocks are untouched, and marking twice changes nothing', () => {
  const a = recs(); assert.equal(flagMonthly(a, { coarseMonthly: false }), 0); assert.equal(flagMonthly(a, undefined), 0);
  assert.ok(a.every((x) => !x.mq));
  const b = recs(); flagMonthly(b, { coarseMonthly: true }); assert.equal(flagMonthly(b, { coarseMonthly: true }), 0);
  assert.equal(MONTHLY_FIX_DATE, '2026-12-22');
});
