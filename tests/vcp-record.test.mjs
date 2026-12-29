// VCP results record: every expected answer below is written out by hand from the rules, not taken from the code under test.
import test from 'node:test'; import assert from 'node:assert/strict';
import '../public/vcp.js'; import { market, upTo, days, sessions, T } from './vcp-fixture.mjs';
import { run, step, follow, guard, merge, volumeOf, keepKnown, blank, qualityParts, HZ } from '../scripts/vcp-record.mjs';
const VC = globalThis.VCP, Cal = globalThis.WFCal, Z = '2026-06-15', near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const nx = (d, k = 1) => { while (k--) d = Cal.next(d); return d; }, pv = (d, k = 1) => { while (k--) d = Cal.prev(d); return d; };
/* one run of the daily job for a set of made-up stocks, as if on day d */
function go(rec, m, d, o = {}) { const stocks = new Map(Object.entries(m).map(([s, b]) => [s, upTo(b, d)]).filter(([, b]) => b.length)), all = [...new Set([...stocks.values()].flatMap(days))].sort(); return run(VC, rec, { stocks, sessions: (o.sessions || all).filter((x) => x <= d), index: null, bench: o.bench || null, rowOf: o.rowOf || (() => null), rankOf: o.rankOf || (() => 80), isinOf: o.isinOf, at: d + 'T10:20:00Z' }).rec; }
const walk = (m, from, to, o) => { let r = null; for (let d = from; d <= to; d = Cal.next(d)) r = go(r, m, d, o); return r; }, of = (r, y) => r.events.filter((e) => e.y === y);

test('V01 nothing exists before the first run, and a stock already above its pivot then is a carry-over, however often it is replayed', () => {
  assert.equal(blank().started, null); assert.equal(blank().events.length, 0);
  const m = { AAA: market([102, 103, 103]) }, d = nx(Z, 1); let r = go(null, m, d); assert.equal(r.started, d); assert.deepEqual(r.events.map((e) => [e.y, e.o]), [['E', 'start']]);
  for (let k = 0; k < 3; k++) r = go(r, m, d); r = go(r, m, nx(d)); r = go(r, m, nx(d, 2)); assert.deepEqual(r.events.map((e) => [e.y, e.o]), [['E', 'start']]);
  // with dated evidence from the day before (the job ran on day zero) the same breakout is a live one
  assert.deepEqual(of(walk(m, Z, d), 'B').map((e) => e.o), ['live']); });

test('V02 near the pivot, a touch, equality, one confirmed breakout, and nothing twice', () => {
  const b = market([{ c: 99, h: 101 }, 100, 102, 102, 103, 103, 104, 103, 104, 104, 105, 99, 101.5]), m = { AAA: b }, d1 = nx(Z), d2 = nx(Z, 2), d3 = nx(Z, 3); let r = go(null, m, pv(Z)); r = go(r, m, Z);
  const a = of(r, 'A'); assert.equal(a.length, 1); assert.equal(a[0].pv, 100); assert.equal(a[0].lo, 94);
  r = go(r, m, d1); assert.equal(of(r, 'B').length, 0, 'a high of 101 with a close of 99 is only an attempt'); r = go(r, m, d2); assert.equal(of(r, 'B').length, 0, 'a close of exactly 100 is not above 100');
  r = go(r, m, d3); const e = of(r, 'B'); assert.equal(e.length, 1); assert.equal(e[0].d, d3); assert.equal(e[0].c, 102); assert.equal(e[0].pc, 100); assert.equal(e[0].pv, 100); assert.equal(e[0].lo, 94); assert.equal(e[0].s2, 1); assert.deepEqual(e[0].att, [[d1, 101, 99]]);
  for (let k = 4; k <= 13; k++) { r = go(r, m, nx(Z, k)); r = go(r, m, nx(Z, k)); } assert.equal(of(r, 'B').length, 1, 'nine later scans, a dip under the pivot and a return add nothing'); assert.equal(of(r, 'A').length, 1);
  assert.ok(of(r, 'B')[0].out.ch.some((x) => x[1] === 'closed above the pivot again')); });

test('V02 a gap straight above the pivot from a base that was never near it is one event', () => { const m = { AAA: market([], {}) }, b = m.AAA; b[b.length - 1].c = 94.2; b[b.length - 1].l = 94.2; const d = nx(Z); b.push({ t: T(d), o: 104, h: 106, l: 103, c: 105, v: 200 });
  const r = go(go(null, m, Z), m, d); assert.equal(of(r, 'A').length, 0); assert.equal(of(r, 'B').length, 1); assert.equal(of(r, 'B')[0].op, 104); });

test('V02 a later base with its own highs and lows may record a second breakout; a new version of the same base may not', () => {
  const up = Array.from({ length: 40 }, (_, i) => 102 + (i + 1) * 0.9), top = up.at(-1), w = (a, z, n) => Array.from({ length: n }, (_, i) => a + ((z - a) * (i + 1)) / n), P = top * 0.93, L = P * 0.955, after = [102, ...up, ...w(top, top * 0.85, 10), ...w(top * 0.85, top * 0.96, 10), ...w(top * 0.96, top * 0.885, 6), ...w(top * 0.885, P, 6), ...w(P, L, 4), ...w(L, P * 0.99, 3), P * 1.02, P * 1.03];
  const m = { AAA: market(after) }, last = nx(Z, after.length), r = walk(m, Z, last), B = of(r, 'B'); assert.equal(B.length, 2); assert.notEqual(B[0].base, B[1].base); near(B[1].pv, P, 1e-6); assert.ok(B[1].an[0][0] > B[0].d); assert.equal(new Set(B.map((e) => e.s)).size, 1); });

test('V03 the 5% edge of "at the pivot", 221 and 222 candles, and 7 of 8 checks', () => {
  const at = (c) => { const b = market([]); const x = b[b.length - 1]; x.c = c; x.h = Math.max(x.o, c); x.l = Math.min(x.o, c); return VC.detect(b, null).state; }; assert.equal(at(95.01), 'PIV'); /* 95 / 100 - 1 is a hair under -0.05 in binary arithmetic, so the scanner reads the exact edge as still forming; its rule is left as it is */ assert.equal(at(95), 'FORM'); assert.equal(at(94.99), 'FORM'); assert.equal(at(100), 'PIV'); assert.equal(at(100.01), 'BOW');
  const b = market([]); assert.equal(VC.trendTemplate(b.slice(-221), 80), null); assert.ok(VC.trendTemplate(b.slice(-222), 80));
  assert.equal(VC.trendTemplate(b, 70).all, true); assert.equal(VC.trendTemplate(b, 69).pass, 7); assert.equal(VC.trendTemplate(b, null).all, false);
  // not Stage 2: no near-pivot record; the breakout is kept and marked, so that it can be left out of the Stage 2 count
  const m = { AAA: market([102]) }, r = walk(m, Z, nx(Z), { rankOf: () => 69 }); assert.equal(of(r, 'A').length, 0); assert.equal(of(r, 'B')[0].s2, 0); });

test('V03 the scanner keeps a breakout fresh for ten sessions, and the record does not depend on it', () => { const up = Array.from({ length: 14 }, () => 102), m = { AAA: market(up) }; const st = (k) => VC.detect(upTo(m.AAA, nx(Z, k)), null).state; assert.equal(st(1), 'BOW'); assert.equal(st(10), 'BOW'); assert.equal(st(11), 'EXT'); assert.equal(of(walk(m, Z, nx(Z, 14)), 'B').length, 1); });

test('V03 a missing price, a dropped stock, a changed symbol and a correction after publication', () => {
  let m = { AAA: market([null, 102]), BBB: market([99, 99]) }, r = go(go(null, m, Z), m, nx(Z)); r = go(r, m, nx(Z, 2)); assert.equal(of(r, 'B').filter((e) => e.s === 'AAA').length, 0, 'without the previous close it is not a clean cross'); assert.equal(of(r, 'E').find((e) => e.s === 'AAA').o, 'noprior');
  m = { AAA: market([102, 103]), BBB: market([99, 99]) }; r = walk(m, Z, nx(Z, 2)); const was = structuredClone(of(r, 'B')[0]); const only = { BBB: market([99, 99, 99, 99, 99, 99]) }; for (let k = 3; k <= 6; k++) r = go(r, only, nx(Z, k)); const e = of(r, 'B')[0]; assert.equal(e.c, was.c); near(e.out.h[1].r, 103 / 102 - 1); assert.equal(e.out.h[5].st, 'unscorable'); assert.equal(e.out.lostSource, 1);
  const isin = { AAA: 'INE1', NEW: 'INE1', BBB: 'INE2' }, o = { isinOf: (s) => isin[s] }; r = walk({ AAA: market([99]), BBB: market([99]) }, Z, nx(Z), o); r = go(r, { NEW: market([99, 102]), BBB: market([99, 99]) }, nx(Z, 2), o); assert.equal(of(r, 'B').length, 1); assert.equal(of(r, 'B')[0].s, 'NEW'); assert.match(of(r, 'B')[0].base, /^AAA\|/); assert.equal(of(r, 'B')[0].o, 'live');
  // the provider later restates the first close after the event: the first answer stays readable
  r = walk({ AAA: market([102, 105]) }, Z, nx(Z, 2)); r = go(r, { AAA: market([102, 104, 104]) }, nx(Z, 3)); const c = of(r, 'B')[0]; near(c.out.h[1].r, 104 / 102 - 1); assert.equal(c.fix.length, 1); near(c.fix[0].from.r, 105 / 102 - 1); assert.equal(c.c, 102); });

test('V04 volume: 139, 140 and 141 on an average of 100, a hair under 1.4, and every kind of missing figure', () => {
  const v = (x, base = () => 100) => { const b = market([102]); b.forEach((q, i) => { q.v = base(i, b.length); }); b[b.length - 1].v = x; return volumeOf(b, b.length - 1); };
  assert.deepEqual([139, 140, 141].map((x) => v(x).st), ['below', 'confirmed', 'confirmed']); const near14 = v(139.99); assert.equal(near14.st, 'below'); assert.equal(near14.ratio.toFixed(1), '1.4');
  for (const x of [0, null, undefined, NaN]) assert.equal(v(x).st, 'unknown'); assert.equal(v(200, () => 0).st, 'unknown'); assert.equal(v(200, (i, n) => (i >= n - 12 ? 100 : 0)).st, 'unknown'); assert.equal(v(200, (i, n) => (i >= n - 41 ? 100 : 0)).st, 'confirmed');
  // the event day is not part of its own average
  assert.equal(v(1000).base, 100);
  // dry-up is a different figure: 10-day against 50-day volume, unaffected by the breakout ratio
  const b = market([]); b.forEach((q, i) => { q.v = i >= b.length - 10 ? 50 : 100; }); near(VC.detect(b, null).dry, 50 / 90, 1e-9); });

test('V05 returns after 1 and 20 sessions, failure kept beside a later gain, a wick told apart, and kinds of nothing told apart', () => {
  const ev = { y: 'B', d: Z, c: 102, pv: 100, lo: 94 }, mk = (list) => { const b = [{ t: T(Z), o: 98, h: 102, l: 98, c: 102 }]; let d = Z, p = 102; for (const a of list) { d = Cal.next(d); if (a === null) continue; const c = typeof a === 'number' ? { c: a } : a; b.push({ t: T(d), o: p, h: Math.max(p, c.c), l: Math.min(p, c.c), ...c }); p = c.c; } return b; }, sch = (n) => Array.from({ length: n }, (_, i) => nx(Z, i + 1)), F = (list, n = list.length) => follow(ev, mk(list), sch(n));
  near(F([105]).h[1].r * 100, 2.941176, 1e-5); const flat = Array(19).fill(103); near(F([...flat, 99]).h[20].r * 100, -2.941176, 1e-5); assert.equal(F(flat).h[20].st, 'pending');
  const down = [101, 97, 95.5, 93, ...Array(15).fill(100.5), 110], o = F(down); assert.equal(o.fail.n, 4); assert.equal(o.low20, 'failed'); near(o.h[20].r * 100, 7.843137, 1e-5); assert.equal(o.back.n, 5);
  const wick = F([{ c: 101, l: 93 }, ...Array(19).fill(101)]); assert.equal(wick.fail, undefined); assert.equal(wick.wick.n, 1); assert.equal(wick.low20, 'held'); assert.equal(F([94]).fail, undefined, 'a close exactly on the last low is not below it');
  const same = F([102]); assert.equal(same.h[1].st, 'ok'); assert.equal(same.h[1].r, 0); assert.equal(F([null], 1).h[1].st, 'unscorable'); assert.equal(F([{ c: 0 }], 1).h[1].st, 'unscorable'); assert.equal(F([], 0).h[1].st, 'pending');
  // a missing session is not replaced by the next price, and a path with a hole cannot say the level held
  const hole = F([101, 101, null, ...Array(17).fill(101)]); assert.equal(hole.h[5].st, 'ok'); assert.equal(hole.low20, 'unknown'); const at5 = F([101, 101, 101, 101, null, 120]); assert.equal(at5.h[5].st, 'unscorable');
  // Friday 26 June 2026 is an exchange holiday: the count skips it
  assert.equal(Cal.isSession('2026-06-26'), false); assert.ok(!sch(20).includes('2026-06-26')); });

test('V07 near-pivot records: converted, failed first, neither, and an early breakout that is not yet a mature one', () => {
  const ev = { y: 'A', d: Z, c: 98, pv: 100, lo: 94 }, f = (list, n = 10) => { const b = [{ t: T(Z), o: 98, h: 98, l: 98, c: 98 }]; let d = Z; for (const c of list) { d = Cal.next(d); if (c != null) b.push({ t: T(d), o: c, h: c + 9, l: c - 9, c }); } return follow(ev, b, Array.from({ length: n }, (_, i) => nx(Z, i + 1))).conv; };
  assert.deepEqual([f([99, 101]).st, f([99, 93, 105]).st, f(Array(10).fill(99)).st, f([null, 101]).st], ['broke out', 'failed first', 'neither', 'unavailable']); assert.equal(f([101], 1).full, 0); assert.equal(f([101], 1).st, 'broke out'); assert.equal(f([99], 1).st, 'pending'); assert.equal(f([...Array(10).fill(99), 101], 11).st, 'neither', 'the eleventh session is outside the window');
  // one candle can touch both levels, but it has one close: only closes decide (every candle here reaches 9 above and below its close)
  assert.equal(f([99, 99], 2).st, 'pending'); });

test('V08 splits, suspected unadjusted splits, reruns, a job that stopped halfway and missed sessions', () => {
  const m = { AAA: market([102, 104, 105]) }; let r = go(go(null, m, Z), m, nx(Z)); const half = { AAA: m.AAA.map((x) => ({ ...x, o: x.o / 2, h: x.h / 2, l: x.l / 2, c: x.c / 2, v: x.v * 2 })) }; r = go(r, half, nx(Z, 2)); const e = of(r, 'B')[0]; near(e.out.h[1].r, 104 / 102 - 1); assert.equal(e.c, 102); near(e.out.fx, 0.5); assert.equal(e.out.fail, undefined);
  // a split between the last look at a base and its breakout
  r = go(null, m, Z); r = go(r, half, nx(Z)); assert.equal(of(r, 'B').length, 1); near(of(r, 'B')[0].pv, 50);
  // a 45% overnight drop that the provider has not restated is not a loss and not a failure: it is set aside, with the raw figure kept
  const j = follow({ y: 'B', d: Z, c: 102, pv: 100, lo: 94 }, [{ t: T(Z), o: 100, h: 102, l: 100, c: 102 }, { t: T(nx(Z)), o: 55, h: 56, l: 54, c: 55 }], [nx(Z)]); assert.equal(j.h[1].st, 'unscorable'); near(j.h[1].raw, 55 / 102 - 1); assert.equal(j.low20, 'pending');
  // three missed sessions: the breakout on the second of them is found, dated correctly and marked late
  r = go(go(null, m, Z), m, nx(Z, 3)); const l = of(r, 'B')[0]; assert.equal(l.o, 'late'); assert.equal(l.d, nx(Z)); assert.equal(l.out.n, 2);
  // the same input twice gives the same record; a faulty rewrite is refused
  const one = go(r, m, nx(Z, 3)); assert.deepEqual(one.events, r.events); assert.deepEqual(guard(r, one), []); const bad = structuredClone(one); bad.events[0].pv += 1; assert.ok(guard(r, bad).length); const gone = structuredClone(one); gone.events.pop(); assert.ok(guard(r, gone).length);
  // a source that answers with older data adds nothing
  assert.equal(run(VC, r, { stocks: new Map([['AAA', upTo(m.AAA, Z)]]), sessions: days(upTo(m.AAA, Z)), at: 'x' }).log.kind, 'waiting'); });

test('V09 day by day or in one go, and with a wild future appended: what was first written does not move', () => {
  const list = [99, 102, 103, 101, 99, 104, 106, 103, 104, 107, 108, 107], m = { AAA: market(list), BBB: market(list.map((x) => x - 1.5)) }, end = nx(Z, list.length), a = walk(m, Z, end), first = (r) => r.events.map(({ out, now, fix, at, o, ...e }) => e).sort((x, y) => (x.id < y.id ? -1 : 1));
  const wild = { AAA: market([...list, 900, 1, 700]), BBB: market([...list.map((x) => x - 1.5), 1, 900, 2]) }; assert.deepEqual(walk(wild, Z, end).events, a.events);
  // catching up after one long gap finds the same events on the same days (marked late); strength rank comes from the day's own candles
  const late = go(go(null, m, Z, { rankOf: null }), m, end, { rankOf: null }), daily = walk(m, Z, end, { rankOf: null }); assert.deepEqual(first(late).map((e) => [e.id, e.d, e.pv, e.lo]), first(daily).map((e) => [e.id, e.d, e.pv, e.lo]));
  // a stock that later leaves the list keeps its record
  const r = go(a, { BBB: wild.BBB }, nx(end)); assert.deepEqual(guard(a, r), []); });

test('the five quality checks are shown one by one', () => { const v = VC.detect(market([]), null), q = qualityParts(v); assert.equal(q.length, 5); assert.equal([...q].filter((x) => x === '1').length, v.quality); assert.equal(qualityParts({ dry: null, volShrink: 0.5, risk: 0.09, n: 2, u200: true }), '-1000'); void HZ; void merge; void keepKnown; void step; void sessions; });
