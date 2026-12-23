// Run: node --test tests/
// Settled-session logic: which daily candles are accepted, how an empty provider row is handled, and that the three
// timeframes end on the same accepted session.
// FIXTURES: synthetic series in the SHAPE of provider responses seen on 23 Dec 2026 (a dated daily row with empty prices
// for the previous session while intraday candles for that session exist). Prices are test values, not exchange records.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRows, settleDaily, repairDaily, alignPeriods, aggregateBars, periodKey, istDate } from '../netlify/shared/yahoo.mjs';

const IST = 19800e3;
const at = (iso, hm = '09:15') => Date.parse(`${iso}T${hm}:00+05:30`);
const sec = (iso, hm) => at(iso, hm) / 1000;
// provider-shaped result: rows = [date, o, h, l, c, v] or [date, null] for an empty row
const result = (rows, meta = {}) => ({ meta, timestamp: rows.map((r) => sec(r[0], r[6] || '09:15')), indicators: { quote: [{ open: rows.map((r) => r[1]), high: rows.map((r) => r[2] ?? null), low: rows.map((r) => r[3] ?? null), close: rows.map((r) => r[4] ?? null), volume: rows.map((r) => r[5] ?? null) }] } });
const D = (d, c, v = 1000) => [d, c - 5, c + 10, c - 12, c, v];
const WEEK = [D('2026-12-17', 2701), D('2026-12-18', 2700), D('2026-12-21', 2729.4)];
const days = (b) => b.map((x) => istDate(x.t));

// ---- the ten named regression cases: four had an empty row for the previous session, six did not ----
const EMPTY_PREV = ['HDFCAMC', 'ICICIGI', 'GILLETTE', 'ECLERX'], FULL_PREV = ['IEX', 'RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'SBIN'];
const intra = (d, o, h, l, c, n = 25) => Array.from({ length: n }, (_, i) => ({ t: at(d, '09:15') + i * 900e3, o: i ? (o + c) / 2 : o, h: i === 3 ? h : (o + c) / 2 + 1, l: i === 7 ? l : (o + c) / 2 - 1, c: i === n - 1 ? c : (o + c) / 2, v: 100 }));

for (const s of EMPTY_PREV) test(`${s}: empty row for the previous session is rebuilt from that session's intraday candles, today is left out once`, () => {
  const now = at('2026-12-23', '10:56');
  const p = parseRows(result([...WEEK, ['2026-12-22', null], [...D('2026-12-23', 2646), '10:56']]));
  assert.deepEqual(p.nullDays, ['2026-12-22']); assert.equal(p.bars.length, 4);
  const fix = repairDaily(p.bars, p.nullDays, { bars: [...intra('2026-12-22', 2730, 2737.3, 2630, 2670.8), ...intra('2026-12-23', 2654, 2674, 2638, 2645, 7)], prevClose: 2671.7, marketDay: '2026-12-23' }, now);
  assert.deepEqual(fix.repaired.map((x) => x.d), ['2026-12-22']); assert.deepEqual(fix.missing, []);
  const s2 = settleDaily(fix.bars, now);
  assert.equal(s2.held, true);
  assert.deepEqual(days(s2.bars).slice(-3), ['2026-12-18', '2026-12-21', '2026-12-22']); // not 21 Dec
  const b = s2.bars.at(-1);
  assert.equal(b.c, 2671.7); assert.equal(b.h, 2737.3); assert.equal(b.l, 2630); assert.equal(b.o, 2730); assert.equal(b.rp, 1); // marked as repaired
});
for (const s of FULL_PREV) test(`${s}: complete series, today's forming candle is removed exactly once`, () => {
  const now = at('2026-12-23', '10:56');
  const p = parseRows(result([...WEEK, D('2026-12-22', 107.56), [...D('2026-12-23', 107.86), '10:56']]));
  assert.deepEqual(p.nullDays, []);
  const s1 = settleDaily(p.bars, now), again = settleDaily(s1.bars, now);
  assert.equal(s1.bars.length, 4); assert.equal(istDate(s1.bars.at(-1).t), '2026-12-22');
  assert.equal(again.held, false); assert.equal(again.bars.length, 4); // settling twice never removes a second candle
});

test('today absent: nothing is removed (the last bar is not excluded just because today has no candle)', () => {
  const p = parseRows(result([...WEEK, D('2026-12-22', 100)]));
  const s = settleDaily(p.bars, at('2026-12-23', '09:05'));
  assert.equal(s.held, false); assert.equal(istDate(s.bars.at(-1).t), '2026-12-22');
});
test('clock edges: 15:29, 15:30 and 15:44 hold today back, 15:45 accepts it, next market open keeps it', () => {
  const b = parseRows(result([...WEEK, D('2026-12-22', 100), [...D('2026-12-23', 101), '15:29']])).bars;
  for (const hm of ['15:29', '15:30', '15:44']) assert.equal(istDate(settleDaily(b, at('2026-12-23', hm)).bars.at(-1).t), '2026-12-22', hm);
  assert.equal(istDate(settleDaily(b, at('2026-12-23', '15:45')).bars.at(-1).t), '2026-12-23');
  assert.equal(istDate(settleDaily(b, at('2026-12-24', '09:20')).bars.at(-1).t), '2026-12-23'); // delayed arrival of the next day: 23 Dec stays
});
test('delayed arrival: at 15:45 the provider still has no row for today, so the cutoff honestly stays at yesterday', () => {
  const b = parseRows(result([...WEEK, D('2026-12-22', 100)])).bars;
  assert.equal(istDate(settleDaily(b, at('2026-12-23', '15:46')).bars.at(-1).t), '2026-12-22');
});
test('previous day missing with no intraday candles: reported as missing, never filled in', () => {
  const p = parseRows(result([...WEEK, ['2026-12-22', null], [...D('2026-12-23', 50), '11:00']]));
  const fix = repairDaily(p.bars, p.nullDays, { bars: [], prevClose: 49, marketDay: '2026-12-23' }, at('2026-12-23', '11:00'));
  assert.deepEqual(fix.missing, ['2026-12-22']); assert.equal(fix.bars.length, p.bars.length);
  assert.ok(!days(fix.bars).includes('2026-12-22'));
});
test('duplicate updates: a repeated date keeps the later row and does not add the volume twice', () => {
  const p = parseRows(result([...WEEK, D('2026-12-22', 100, 500), [...D('2026-12-22', 101, 800), '15:30']]));
  assert.equal(p.dup, 1); assert.equal(p.bars.at(-1).c, 101); assert.equal(p.bars.at(-1).v, 800);
  assert.equal(new Set(days(p.bars)).size, p.bars.length);
});
test('duplicate of today in session: both rows go, yesterday stays', () => {
  const p = parseRows(result([...WEEK, D('2026-12-22', 100), D('2026-12-23', 101), [...D('2026-12-23', 102), '11:00']]));
  assert.equal(istDate(settleDaily(p.bars, at('2026-12-23', '11:01')).bars.at(-1).t), '2026-12-22');
});
test('no trades today (illiquid): empty row for today in session is not a gap and removes nothing', () => {
  const now = at('2026-12-23', '14:00');
  const p = parseRows(result([...WEEK, D('2026-12-22', 100), ['2026-12-23', null]]));
  const fix = repairDaily(p.bars, p.nullDays, { bars: [], prevClose: 100, marketDay: '2026-12-22' }, now);
  assert.deepEqual(fix.missing, []); assert.equal(istDate(settleDaily(fix.bars, now).bars.at(-1).t), '2026-12-22');
});
test('holiday and weekend: no candle is manufactured, the last session stays the cutoff', () => {
  const b = parseRows(result([...WEEK, D('2026-12-22', 100), D('2026-12-23', 101), D('2026-12-24', 102)])).bars; // 25 Dec: exchange holiday, no row
  for (const d of ['2026-12-25', '2026-12-26', '2026-12-27']) { const s = settleDaily(b, at(d, '12:00')); assert.equal(s.held, false); assert.equal(istDate(s.bars.at(-1).t), '2026-12-24'); }
});
test('special session on a Sunday: its forming candle is held back like any other day', () => {
  const b = parseRows(result([...WEEK, D('2026-12-24', 102), [...D('2026-12-27', 103), '18:20']])).bars;
  assert.equal(istDate(settleDaily(b, at('2026-12-27', '12:30')).bars.at(-1).t), '2026-12-24');
  assert.equal(istDate(settleDaily(b, at('2026-12-27', '15:45')).bars.at(-1).t), '2026-12-27');
});
test('older repaired day uses the last intraday candle and says the close is approximate', () => {
  const p = parseRows(result([D('2026-12-17', 100), ['2026-12-18', null], D('2026-12-21', 102), D('2026-12-22', 103)]));
  const fix = repairDaily(p.bars, p.nullDays, { bars: [...intra('2026-12-18', 100, 104, 99, 101.5), ...intra('2026-12-21', 101, 103, 100, 102), ...intra('2026-12-22', 102, 104, 101, 103)], prevClose: 103, marketDay: '2026-12-23' }, at('2026-12-23', '10:00'));
  assert.equal(fix.bars[1].c, 101.5); assert.match(fix.repaired[0].close, /approximate/);
  assert.deepEqual(days(fix.bars), ['2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22']);
});
test('weekly and monthly end on the same accepted session as daily, including a repaired day', () => {
  const daily = [D('2026-12-14', 2690), D('2026-12-15', 2695), D('2026-12-16', 2698), ...WEEK, [...D('2026-12-22', 2671.7), '09:15']].map((r) => ({ t: at(r[0]), o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }));
  // provider's own weekly series: its current week stops at 21 Dec (as observed), plus a forming bar dated today
  const provW = [{ t: at('2026-12-07'), o: 1, h: 2, l: 1, c: 2, v: 1 }, { t: at('2026-12-14'), o: 2685, h: 2711, l: 2678, c: 2700, v: 5000 }, { t: at('2026-12-21'), o: 2724.4, h: 2739.4, l: 2717.4, c: 2729.4, v: 1000 }];
  const w = alignPeriods(provW, daily, '1wk').bars;
  assert.equal(w.at(-1).c, 2671.7); assert.equal(w.at(-1).v, 2000); assert.equal(periodKey(w.at(-1).t, '1wk'), '2026-12-21');
  assert.equal(w.length, 3);
  const m = alignPeriods([{ t: at('2026-11-02'), o: 1, h: 2, l: 1, c: 2, v: 1 }, { t: at('2026-12-01'), o: 5, h: 6, l: 4, c: 5, v: 9 }], [{ t: at('2026-11-27'), o: 1, h: 2, l: 1, c: 2, v: 1 }, ...daily], '1mo').bars;
  assert.equal(m.at(-1).c, 2671.7); assert.equal(periodKey(m.at(-1).t, '1mo'), '2026-12');
});
test('a week that has only a forming candle is dropped from the weekly series', () => {
  const daily = WEEK.slice(0, 2).map((r) => ({ t: at(r[0]), o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] })); // settled up to Fri 18 Dec
  const prov = [{ t: at('2026-12-07'), o: 1, h: 2, l: 1, c: 2, v: 1 }, { t: at('2026-12-14'), o: 1, h: 2, l: 1, c: 2, v: 1 }, { t: at('2026-12-21', '10:30'), o: 9, h: 9, l: 9, c: 9, v: 1 }];
  const w = alignPeriods(prov, [{ t: at('2026-12-11'), o: 1, h: 2, l: 1, c: 2, v: 1 }, ...daily], '1wk').bars;
  assert.equal(periodKey(w.at(-1).t, '1wk'), '2026-12-14');
});
test('same inputs give the same accepted series (reproducible)', () => {
  const mk = () => { const p = parseRows(result([...WEEK, ['2026-12-22', null], [...D('2026-12-23', 2646), '10:56']])); const f = repairDaily(p.bars, p.nullDays, { bars: intra('2026-12-22', 2730, 2737.3, 2630, 2670.8), prevClose: null, marketDay: '2026-12-23' }, at('2026-12-23', '10:56')); return JSON.stringify(settleDaily(f.bars, at('2026-12-23', '10:56')).bars); };
  assert.equal(mk(), mk());
});

// Found on the deploy preview against the real provider (23 Dec 2026): the day parser kept one candle per date, so a
// 15-minute response collapsed to a single candle a day and the rebuild reported "missing" instead of repairing.
// This test feeds a provider-shaped 15-minute answer through the same parser the server uses. Fixture values only.
test('intraday answer keeps every candle of a day, so an empty daily row can be rebuilt', () => {
  const day = '2026-12-22', ts = [], o = [], h = [], l = [], c = [], v = [];
  for (let i = 0; i < 25; i++) { const t = Date.parse(day + 'T03:45:00Z') / 1000 + i * 900; ts.push(t); o.push(100 + i * 0.1); h.push(101 + i * 0.1); l.push(99 + i * 0.1); c.push(100.5 + i * 0.1); v.push(1000); }
  const intra = parseRows({ timestamp: ts, indicators: { quote: [{ open: o, high: h, low: l, close: c, volume: v }] } }, { intraday: true });
  assert.equal(intra.bars.length, 25);
  assert.equal(parseRows({ timestamp: [...ts, ts[24]], indicators: { quote: [{ open: [...o, 1], high: [...h, 2], low: [...l, 1], close: [...c, 1.5], volume: [...v, 5] }] } }, { intraday: true }).dup, 1);
  const daily = parseRows(result([...WEEK, ['2026-12-22', null]]));
  const now = Date.parse('2026-12-23T05:30:00Z'); // 11:00 IST next day
  const fix = repairDaily(daily.bars, daily.nullDays, { bars: intra.bars, prevClose: null, marketDay: null }, now);
  assert.deepEqual(fix.missing, []);
  assert.equal(fix.repaired.length, 1);
  const bar = fix.bars[fix.bars.length - 1];
  assert.equal(istDate(bar.t), day); assert.equal(bar.rp, 1);
  assert.equal(bar.o, 100); assert.ok(Math.abs(bar.h - 103.4) < 1e-9); assert.equal(bar.l, 99); assert.ok(Math.abs(bar.c - 102.9) < 1e-9); assert.equal(bar.v, 25000);
});
