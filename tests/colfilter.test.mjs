// Column-filter logic, tested on FICTIONAL signals only (no real stock data).
import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/colfilter.js';
const { core } = globalThis.CF;

const pc = (v) => (typeof v === 'number' ? +(v * 100).toFixed(8) : null);
const F = {
  dir: { label: 'Signal direction', type: 'cat', options: [['1', 'Bullish'], ['-1', 'Bearish']], get: (r) => r.sd },
  r21: { label: '1 month return', type: 'num', unit: '%', get: (r) => pc(r.r21) },
  rl: { label: 'Since signal', type: 'num', unit: '%', get: (r) => pc(r.rl) },
  raw: { label: 'Raw price change', type: 'num', unit: '%', get: (r) => (typeof r.rl === 'number' ? pc(r.rl * r.sd) : null) },
  mcs: { label: 'MCap at signal', type: 'num', unit: '₹ Cr', get: (r) => (typeof r.mc === 'number' ? r.mc : null) },
  out: { label: 'Outcome', type: 'cat', options: [['T', 'Target'], ['I', 'Invalidated'], ['P', 'Open']], get: (r) => r.o || 'P' },
  s: { label: 'Stock', type: 'text', get: (r) => r.s },
  d: { label: 'Signal date', type: 'date', get: (r) => r.d, sessions: (r) => r.n },
};
// 60 filler rows first, so the qualifying rows start on "page 2" of a 50-row page
const filler = Array.from({ length: 60 }, (_, i) => ({ s: 'FILL' + i, sd: 1, r21: 0.01, rl: 0.01, mc: 9000, d: '2030-01-02', n: 30 }));
const rows = filler.concat([
  { s: 'AAA', sd: -1, r21: 0.101, rl: 0.12, mc: 5000, d: '2030-02-03', n: 25 },   // include: +10.1% at exactly 5,000
  { s: 'BBB', sd: -1, r21: 0.10, rl: 0.11, mc: 8000, d: '2030-02-03', n: 25 },    // exactly +10%: excluded by >, admitted by >=
  { s: 'CCC', sd: -1, r21: 0.13, rl: 0.13, mc: 4500, d: '2030-02-03', n: 25 },    // cap too small
  { s: 'DDD', sd: 1, r21: 0.16, rl: 0.16, mc: 9000, d: '2030-02-03', n: 25 },     // bullish
  { s: 'EEE', sd: -1, r21: null, rl: 0.12, mc: 9000, d: '2030-02-20', n: 4 },     // month still pending, since-signal already +12%
  { s: 'FFF', sd: -1, r21: 0.20, rl: 0.20, mc: null, d: '2030-02-03', n: 25 },    // cap not recorded
  { s: 'GGG', sd: -1, r21: 0, rl: -0.05, mc: 7000, d: '2030-02-03', n: 25 },      // zero and negative
]);
const C = (k, raw) => { const r = core.build(F[k], raw); assert.ok(!r.error, r.error); return r.cond; };
const names = (st) => core.apply(rows, F, st).map((r) => r.s);

test('bearish AND 1 month > 10% AND cap >= 5,000 Cr', () => {
  const st = { dir: C('dir', { vals: ['-1'] }), r21: C('r21', { op: 'gt', a: '10' }), mcs: C('mcs', { op: 'ge', a: '5,000' }) };
  assert.deepEqual(names(st), ['AAA']);
  st.r21 = C('r21', { op: 'ge', a: '10' });
  assert.deepEqual(names(st), ['AAA', 'BBB']);
});
test('a qualifying signal from page 2 lands on page 1 after filtering', () => {
  assert.ok(rows.findIndex((r) => r.s === 'AAA') >= 50);
  const st = { dir: C('dir', { vals: ['-1'] }), r21: C('r21', { op: 'gt', a: '10' }), mcs: C('mcs', { op: 'ge', a: '5,000' }) };
  assert.equal(core.apply(rows, F, st).slice(0, 50)[0].s, 'AAA');
});
test('pending never matches a number; only "missing" finds it', () => {
  assert.ok(!names({ r21: C('r21', { op: 'gt', a: '-100' }) }).includes('EEE'));
  assert.ok(!names({ r21: C('r21', { op: 'le', a: '0' }) }).includes('EEE'));
  assert.deepEqual(names({ r21: C('r21', { op: 'missing' }) }), ['EEE']);
  assert.ok(names({ rl: C('rl', { op: 'gt', a: '10' }) }).includes('EEE')); // the horizons are independent
});
test('unrecorded cap is not zero', () => {
  assert.ok(!names({ mcs: C('mcs', { op: 'lt', a: '5000' }) }).includes('FFF'));
  assert.deepEqual(names({ mcs: C('mcs', { op: 'missing' }) }), ['FFF']);
});
test('zero, negative, equals and inclusive between', () => {
  assert.deepEqual(names({ r21: C('r21', { op: 'eq', a: '0' }) }), ['GGG']);
  assert.deepEqual(names({ rl: C('rl', { op: 'lt', a: '-1' }) }), ['GGG']);
  assert.deepEqual(names({ r21: C('r21', { op: 'between', a: '10', b: '13' }) }), ['AAA', 'BBB', 'CCC']);
});
test('raw change versus direction-adjusted return', () => {
  // bearish signal, price fell 12%: +12 signed, -12 raw
  assert.ok(names({ rl: C('rl', { op: 'ge', a: '12' }) }).includes('AAA'));
  assert.ok(names({ raw: C('raw', { op: 'le', a: '-12' }) }).includes('AAA'));
  assert.ok(!names({ raw: C('raw', { op: 'gt', a: '0' }) }).includes('AAA'));
});
test('OR inside a field, AND across fields', () => {
  assert.equal(names({ dir: C('dir', { vals: ['1', '-1'] }) }).length, rows.length);
  assert.deepEqual(names({ dir: C('dir', { vals: ['1', '-1'] }), r21: C('r21', { op: 'gt', a: '15' }) }), ['DDD', 'FFF']);
});
test('invalid input is rejected with a reason', () => {
  assert.match(core.build(F.r21, { op: 'gt', a: 'abc' }).error, /number/);
  assert.match(core.build(F.r21, { op: 'between', a: '20', b: '10' }).error, /above the upper bound/);
  assert.match(core.build(F.d, { op: 'range', a: '2030-03-01', b: '2030-02-01' }).error, /after the end date/);
  assert.ok(core.build(F.dir, { vals: [] }).error);
  assert.equal(core.parseNum('1,25,000.5'), 125000.5);
  assert.equal(core.parseNum('-12%'), -12);
});
test('text and date filters', () => {
  assert.deepEqual(names({ s: C('s', { op: 'list', v: 'aaa, ggg' }) }), ['AAA', 'GGG']);
  assert.deepEqual(names({ s: C('s', { op: 'starts', v: 'ee' }) }), ['EEE']);
  assert.deepEqual(names({ d: C('d', { op: 'lastN', a: '5' }) }), ['EEE']);
  assert.deepEqual(names({ d: C('d', { op: 'on', a: '2030-02-20' }) }), ['EEE']);
});
test('chip text', () => {
  assert.equal(core.describe(F.mcs, C('mcs', { op: 'ge', a: '5,000' })), 'MCap at signal ≥ 5,000 ₹ Cr');
  assert.equal(core.describe(F.r21, C('r21', { op: 'gt', a: '10' })), '1 month return > 10%');
  assert.equal(core.describe(F.dir, C('dir', { vals: ['-1'] })), 'Signal direction: Bearish');
});
test('one unit per heading', () => { const u = CF.unitFor; for (const [l, x] of [['Close ₹', '₹'], ['Day % (close)', '%'], ['Base wk', 'weeks'], ['MCap ₹Cr', '₹ Cr'], ['Traded ₹Cr/day', '₹ Cr/day'], ['Traded ₹Cr', '₹ Cr/day'], ['Est. notional, 1 lot ₹', '₹']]) assert.equal(u(l, x), '', l); assert.equal(u('MCap', '₹ Cr'), '₹ Cr'); assert.equal(u('Day', '%'), '%'); assert.equal(u('Stock', undefined), ''); });
