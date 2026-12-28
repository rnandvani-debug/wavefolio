// Run: node --test tests/
// Latest-quote layer and the price basis of filters. FIXTURES: the numbers below are test values in the shape of what the
// public site showed on 23 Dec 2026 (a close near 2,672, a quote near 2,644, a threshold of 2,650). They are not exchange
// records and are not used anywhere in production code.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/calendar.js');
await import('../public/quote.js');
await import('../public/colfilter.js');
const Q = globalThis.WFQuote, CF = globalThis.CF || globalThis.WFColFilter;
const at = (iso, hm) => Date.parse(`${iso}T${hm}+05:30`);

test('price text keeps two decimals, so 2,671.70 is not shown as 2,672', () => {
  assert.equal(Q.px(2671.7), '2,671.70'); assert.equal(Q.px(2644), '2,644.00'); assert.equal(Q.px(107.56), '107.56'); assert.equal(Q.px(null), '—'); assert.equal(Q.px(54735), '54,735.00');
});
test('feed mode comes from the quote\'s own trade time: recent, delayed, stale, closed, unavailable', () => {
  const now = at('2026-12-23', '10:56:00');
  assert.equal(Q.mode({ p: 1, t: now - 60e3 }, now).k, 'recent');
  assert.equal(Q.mode({ p: 1, t: now - 3 * 60e3 }, now).k, 'recent'); // exactly 3 minutes
  assert.equal(Q.mode({ p: 1, t: now - 3 * 60e3 - 1 }, now).k, 'delayed');
  assert.equal(Q.mode({ p: 1, t: now - 20 * 60e3 - 1 }, now).k, 'stale');
  assert.equal(Q.mode({ p: 1, t: at('2026-12-22', '15:29:50') }, now).k, 'stale'); // session scheduled, but no trade today
  assert.equal(Q.mode({ p: 1, t: at('2026-12-23', '15:29:58') }, at('2026-12-23', '18:00:00')).k, 'closed');
  assert.equal(Q.mode(null, now).k, 'none'); assert.equal(Q.mode({ p: 5 }, now).k, 'untimed');
  for (const m of ['recent', 'delayed', 'stale', 'closed']) assert.doesNotMatch(JSON.stringify(Q.mode({ p: 1, t: now - 1e3 }, now)), /real.?time|live/i);
});
test('a session is called running only when trades dated today are seen; an unscheduled closure is not "open"', () => {
  const now = at('2026-12-28', '11:00:00'); // Monday, a session by the exchange calendar
  assert.equal(Q.session([{ p: 1, t: at('2026-12-24', '15:29:00') }, { p: 2, t: at('2026-12-24', '15:25:00') }], now).k, 'no-trades');
  assert.equal(Q.session([{ p: 1, t: now - 5e3 }], now).k, 'open');
  assert.equal(Q.session([], now).k, 'unknown');
  assert.equal(Q.session([{ p: 1, t: now }], at('2026-12-26', '11:00:00')).k, 'closed'); // Saturday
});
test('Christmas is a listed holiday: closed all day, and named', () => { // until 28 Dec 2026 the clock did not know holidays and called this "no trades seen"
  const s = Q.session([{ p: 1, t: at('2026-12-24', '15:29:00') }], at('2026-12-25', '11:00:00'));
  assert.equal(s.k, 'closed'); assert.match(s.text, /holiday: Christmas/); assert.equal(Q.clockOpen(at('2026-12-25', '11:00:00')), false);
});
test('out-of-order answers: an older quote never replaces a newer one', () => {
  const m = new Map(), t0 = at('2026-12-23', '10:56:00');
  Q.merge(m, { A: { p: 2644, pc: 2671.7, t: t0 } }, 1000);
  const r = Q.merge(m, { A: { p: 2672, pc: 2729.4, t: t0 - 19 * 3600e3 } }, 2000); // late answer carrying yesterday's close
  assert.equal(r.rejected, 1); assert.equal(m.get('A').p, 2644);
  Q.merge(m, { A: { p: 2650, pc: 2671.7, t: t0 + 30e3 } }, 1500); // newer trade from a request that was sent earlier
  assert.equal(m.get('A').p, 2650);
  Q.merge(m, { A: { p: 2649, pc: 2671.7, t: t0 + 30e3 } }, 1200); // same trade time, older receipt: ignored
  assert.equal(m.get('A').p, 2650);
});
test('rapid requests: twenty shuffled answers end on the newest trade', () => {
  const m = new Map(), t0 = at('2026-12-23', '11:00:00'), batch = Array.from({ length: 20 }, (_, i) => ({ p: 100 + i, pc: 100, t: t0 + i * 1000, rx: i }));
  for (const k of [7, 19, 3, 0, 12, 18, 5, 1, 16, 9, 2, 14, 11, 4, 17, 6, 10, 8, 15, 13]) Q.merge(m, { A: batch[k] }, 5000 + k);
  assert.equal(m.get('A').p, 119);
});
test('day change of a quote uses the quote\'s own previous close, not the published close', () => {
  const m = new Map(); Q.merge(m, { A: { p: 2644, pc: 2671.7, t: 1 } }, 1);
  assert.equal(+(m.get('A').chg * 100).toFixed(2), -1.04);
  Q.merge(m, { B: { p: 10, t: 1 } }, 1); assert.equal(m.get('B').chg, null); // pending previous close: unavailable, never zero
});
test('distance now and settled distance are measured to the same frozen level', () => {
  const ema = 2665;
  assert.equal(+(Q.dist(2729.4, ema) * 100).toFixed(2), 2.42); // settled close against the average
  assert.equal(+(Q.dist(2644, ema) * 100).toFixed(2), -0.79); // latest quote against the SAME average
  assert.equal(Q.dist(null, ema), null);
});
test('intraday touch is provisional and uses the day range when it is known', () => {
  assert.equal(Q.touched({ p: 2660, l: 2638, h: 2675 }, 2650, 'below'), true);
  assert.equal(Q.touched({ p: 2660, l: 2655, h: 2675 }, 2650, 'below'), false);
  assert.equal(Q.touched({ p: 2660 }, 2650, 'below'), false);
  assert.equal(Q.touched({ p: 2660, h: 2700 }, 2690, 'above'), true);
  assert.equal(Q.touched(null, 2650, 'below'), null);
});
test('after a split the quote is not compared with a pre-split close', () => {
  assert.equal(Q.comparable({ p: 2736.75 }, 54735), false); assert.equal(Q.comparable({ p: 2644 }, 2671.7), true);
});

// ---- price basis of the screener: filter, order, count and export all read the SAME close ----
const F = { p: { label: 'Close price', type: 'num', get: (x) => x.p }, chg: { label: 'Day change at close', type: 'num', get: (x) => (x.chg == null ? null : +(x.chg * 100).toFixed(8)) } };
const rowsAt = (p) => [{ s: 'AAA', p, chg: -0.0211 }, { s: 'BBB', p: 2650, chg: 0.01 }, { s: 'CCC', p: 2649.95, chg: null }, { s: 'DDD', p: null, chg: 0.02 }];
const pick = (rows, cf) => CF.core.apply(rows, F, cf).map((x) => x.s);
test('a close of 2,671.70 and a quote of 2,644: the row is matched on the close on BOTH sides of 2,650, whatever the quote does', () => {
  const live = new Map(); Q.merge(live, { AAA: { p: 2644, pc: 2671.7, t: 5 } }, 1);
  for (const quote of [2644, 2672, 2655.5]) { // several refreshes
    Q.merge(live, { AAA: { p: quote, pc: 2671.7, t: live.get('AAA').t + 1 } }, 2);
    assert.deepEqual(pick(rowsAt(2671.7), { p: { op: 'lt', a: 2650 } }), ['CCC']);
    assert.deepEqual(pick(rowsAt(2671.7), { p: { op: 'gt', a: 2650 } }), ['AAA']);
  }
});
test('equality, decimals and a pending price', () => {
  assert.deepEqual(pick(rowsAt(2650), { p: { op: 'ge', a: 2650 } }), ['AAA', 'BBB']);
  assert.deepEqual(pick(rowsAt(2650), { p: { op: 'gt', a: 2650 } }), []);
  assert.deepEqual(pick(rowsAt(2650), { p: { op: 'le', a: 2649.95 } }), ['CCC']);
  assert.deepEqual(pick(rowsAt(2650), { p: { op: 'between', a: 2649.96, b: 2650 } }), ['AAA', 'BBB']);
  assert.ok(!pick(rowsAt(2650), { p: { op: 'lt', a: 1e9 } }).includes('DDD')); // no price: never matched as zero
});
