// Daily Top setups archive: fixed rules, deterministic order, never back-filled, never rewritten. All rows here are SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/neowave.js'); await import('../public/score.js'); await import('../public/ema.js');
import { rankTop, appendTop, TOP_RULES } from '../scripts/top-history.mjs';
const S = globalThis.WFScore, EM = globalThis.EMAR;
const row = (s, o = {}) => ({ s, p: 100, d: '2026-12-23', mc: 5000, adv: 10, q: 50, v: { c: 'CONF' }, wd: { d: 1, c: 'BUY', cf: 'H', inv: 95, t1: 115, m: 'N' }, ...o });

test('ranking is deterministic and ties are broken by the published keys', () => {
  const rows = [row('BBB'), row('AAA'), row('CCC', { q: 80 }), row('DDD', { wd: { d: 1, c: 'BUY', cf: 'H', inv: 95, t1: 108, m: 'N' } })];
  const a = rankTop(rows, 1, S, EM), b = rankTop(rows.slice().reverse(), 1, S, EM);
  assert.deepEqual(a.ranked.map((x) => x.s), b.ranked.map((x) => x.s)); // input order does not matter
  assert.deepEqual(a.ranked.map((x) => x.s), ['CCC', 'AAA', 'BBB', 'DDD']); // higher fundamentals first, then A to Z, then the lower reward-to-risk band
  assert.equal(a.ranked[2].tiedWithPrev, true); assert.equal(a.ranked[0].rank, 1);
});
test('exclusions are counted by reason and an impossible target is never ranked', () => {
  const rows = [row('OK'), row('SMALL', { mc: 200 }), row('THIN', { adv: 0.2 }), row('LOWRR', { wd: { d: 1, c: 'BUY', cf: 'H', inv: 95, t1: 102 } }), row('NEG', { v: { c: 'BEAR' }, wd: { d: -1, c: 'W5', cf: 'L', inv: 110, t1: -20.28 } }), row('NOVERDICT', { v: { c: 'NEUT' } })];
  const bull = rankTop(rows, 1, S, EM), bear = rankTop(rows, -1, S, EM);
  assert.deepEqual(bull.ranked.map((x) => x.s), ['OK']); assert.equal(bull.excluded.notCore, 2); assert.equal(bull.excluded.rewardToRiskUnder1, 1); assert.equal(bull.excluded.notTracked, 1); assert.equal(bull.excluded.otherDirection, 1);
  assert.equal(bear.ranked.length, 0); assert.equal(bear.excluded.noValidLevels, 1);
});
test('one entry per settled date: no rewrite, no back-fill', () => {
  const base = { built: '2026-12-23T10:18:00Z', engine: 'e', scoreVersion: 's', stocks: [row('AAA')], S, EM };
  const r1 = appendTop(null, { ...base, date: '2026-12-23' }); assert.equal(r1.added, true); assert.equal(r1.archive.started, '2026-12-23'); assert.equal(r1.archive.days[0].bull.list[0].s, 'AAA');
  const frozen = JSON.stringify(r1.archive.days[0]);
  const r2 = appendTop(r1.archive, { ...base, date: '2026-12-23', stocks: [row('ZZZ')] }); assert.equal(r2.added, false); assert.equal(JSON.stringify(r2.archive.days[0]), frozen);
  const r3 = appendTop(r2.archive, { ...base, date: '2026-12-22' }); assert.equal(r3.added, false); assert.match(r3.why, /back-fill/);
  const r4 = appendTop(r3.archive, { ...base, date: '2026-12-24' }); assert.equal(r4.added, true); assert.equal(r4.archive.days.length, 2);
  assert.equal(appendTop(null, { ...base, date: null }).added, false); assert.ok(TOP_RULES.order.length === 5);
});

// Rule set on 23 Dec 2026, before the first archive entry: eligibility is NET reward to risk of 1 or more.
// Reference worked by hand: close 100, invalidation 95, target 106. Friction = 100 x (2 x 0.2% + 0.25%) = 0.65.
// Gross = 6 / 5 = 1.20. Net = (6 - 0.65) / (5 + 0.65) = 0.947, so the setup is left out even though gross is above 1.
test('a setup whose reward does not cover the assumed costs is not ranked (gross 1.20, net 0.95)', () => {
  const r = rankTop([row('THINRR', { wd: { d: 1, c: 'BUY', cf: 'H', inv: 95, t1: 106, m: 'N' } }), row('OK')], 1, S, EM);
  assert.deepEqual(r.ranked.map((x) => x.s), ['OK']); assert.equal(r.excluded.rewardToRiskUnder1, 1); assert.ok(Math.abs(r.ranked[0].nrr - (15 - 0.65) / (5 + 0.65)) < 0.006);
});
test('challenger policy is archived beside the original and never changes it', async () => {
  await import('../public/profit.js');
  const stocks = [row('PROF', { pfc: 'GR' }), row('TURN', { pfc: 'TA' }), row('LOSS', { pfc: 'LR' }), row('UNK', { pfc: 'U' }), row('NOTYET')];
  const control = rankTop(stocks, 1, S, EM).ranked.map((x) => x.s);
  const r = appendTop(null, { built: 'b', engine: 'e', scoreVersion: 's', stocks, S, EM, date: '2026-12-24' }), day = r.archive.days[0];
  assert.deepEqual(day.bull.list.map((x) => x.s), control); assert.equal(day.bull.list.length, 5); // original list untouched: all five
  const ch = day.policies['profitable-core v1'];
  assert.deepEqual(ch.bull.list.map((x) => x.s).sort(), ['PROF', 'TURN']); // loss-making, unknown and unclassified are out
  assert.equal(ch.bull.excluded.earningsNotEligible, 3); assert.ok(r.archive.challengers['profitable-core v1'].rule);
});
