// Run: node --test tests/
// Synthetic fixtures. They reproduce the SHAPE of the defect observed on the live site on 22 Dec 2026 (weekly bars returned
// where monthly bars were requested); they are not archived provider responses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateBars, periodKey, periodCheck } from '../netlify/shared/yahoo.mjs';

const IST = 19800e3;
const at = (y, m, d) => Date.UTC(y, m - 1, d) - IST + 9.25 * 3600e3; // 9:15 AM IST
function weekly(from, n) { const out = []; let t = from, p = 100; for (let i = 0; i < n; i++) { const o = p, c = p * (1 + ((i % 5) - 2) / 100); out.push({ t, o, h: Math.max(o, c) * 1.01, l: Math.min(o, c) * 0.99, c, v: 1000 + i }); p = c; t += 7 * 864e5; } return out; }

test('weekly bars sent as "monthly" collapse to one bar per calendar month', () => {
  const w = weekly(at(2018, 8, 6), 438); // HDFCAMC-like: 438 weekly bars from 6 Aug 2018
  const { bars, merged } = aggregateBars(w, '1mo');
  assert.equal(new Set(bars.map((x) => periodKey(x.t, '1mo'))).size, bars.length);
  assert.equal(bars.length, 101); assert.equal(merged, 438 - 101);
  assert.ok(periodCheck(bars, '1mo').ok);
  assert.equal(periodCheck(w, '1mo').ok, false); // the raw series is rejected as monthly data
});

test('aggregation rule: open first, high max, low min, close last, volume summed', () => {
  const d = [{ t: at(2026, 12, 1), o: 10, h: 12, l: 9, c: 11, v: 5 }, { t: at(2026, 12, 2), o: 11, h: 15, l: 10, c: 14, v: 7 }, { t: at(2026, 12, 3), o: 14, h: 14.5, l: 8, c: 9, v: 1 }, { t: at(2027, 1, 4), o: 9, h: 10, l: 8.5, c: 9.5, v: 2 }];
  const { bars } = aggregateBars(d, '1mo');
  assert.deepEqual(bars.map((x) => [x.o, x.h, x.l, x.c, x.v]), [[10, 15, 8, 9, 13], [9, 10, 8.5, 9.5, 2]]);
});

test('weeks are keyed by their Monday in IST; Friday and the next Monday are different weeks', () => {
  assert.equal(periodKey(at(2026, 12, 11), '1wk'), '2026-12-07'); // Friday 11 Dec
  assert.equal(periodKey(at(2026, 12, 14), '1wk'), '2026-12-14'); // Monday 14 Dec
  const { bars } = aggregateBars([{ t: at(2026, 12, 11), o: 1, h: 2, l: 1, c: 2, v: 1 }, { t: at(2026, 12, 14), o: 2, h: 3, l: 2, c: 3, v: 1 }], '1wk');
  assert.equal(bars.length, 2);
});

test('a missing month is not manufactured', () => {
  const { bars } = aggregateBars([{ t: at(2026, 1, 5), o: 1, h: 2, l: 1, c: 2, v: 1 }, { t: at(2026, 3, 2), o: 2, h: 3, l: 2, c: 3, v: 1 }], '1mo');
  assert.deepEqual(bars.map((x) => periodKey(x.t, '1mo')), ['2026-01', '2026-03']);
});

test('true monthly input is left untouched', () => {
  const mth = Array.from({ length: 24 }, (_, i) => ({ t: at(2025 + Math.floor(i / 12), (i % 12) + 1, 1), o: 10, h: 11, l: 9, c: 10, v: 1 }));
  const { bars, merged } = aggregateBars(mth, '1mo'); assert.equal(merged, 0); assert.equal(bars.length, 24);
});
