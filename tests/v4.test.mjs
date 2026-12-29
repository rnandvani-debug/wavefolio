/* V4 corrections. Names begin with the rows of tools/audit/v4-matrix.txt they prove. Expected values are written out by hand here. */
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import '../public/calendar.js'; import '../public/ema.js'; import '../public/quote.js'; import '../public/colfilter.js';
import { normal, coverage, grouped, sizeOf } from '../public/v3/population.mjs';
import { divisible, sliced, bridge } from '../public/v3/bridge.mjs';
import { coverage as radarCover } from '../public/v3/radar.mjs';
import { rowFacts, rowClose, trigger, toTrigger, clearance, isBeyond, bandNow } from '../public/v3/facts.mjs';
import { fields, listRows, freshState, times, sp } from '../public/v4/vcp-results.mjs';
import * as SF from '../scripts/signal-facts.mjs';
const EM = globalThis.EMAR, near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`), R = (x) => ({ s: 'A', d: '2026-12-01', k: 'DEV', sd: 1, t1: 1, inv: 1, ...x });

test('F12 coverage: recorded, worked out later, only today’s figure, unknown; the four add up and never overlap', () => {
  const facts = (_, r) => ({ B: [null, 7, 20, 'rec-2026-12-29'], C: [600, 3, 20, '2026-12-01'] }[r.s]), row = (r, u) => normal(R(r), false, u, facts), rows = [row({ s: 'A', adv: 5, mc: 100 }, { mc: 1, adv: 1 }), row({ s: 'B' }, { adv: 9, mc: 900 }), row({ s: 'C' }, {}), row({ s: 'D' }, { adv: 2 }), row({ s: 'E' }, null)];
  assert.deepEqual(coverage(rows, 'adv'), { n: 5, recorded: 2, reconstructed: 1, estimate: 1, unknown: 1 }); assert.deepEqual(coverage(rows, 'mc'), { n: 5, recorded: 2, reconstructed: 0, estimate: 1, unknown: 2 });
  assert.equal(sizeOf(rows[1], 'adv', false).how, 'reconstructed'); assert.equal(sizeOf(rows[3], 'adv', false).how, 'unknown'); // today's figure is used only when asked for
  const o = { cohorts: EM.COHORTS, liq: EM.LIQ, est: false }, g = grouped(rows, 'liq', o); assert.equal(g.reduce((m, x) => m + x.rows.length, 0), 5); assert.equal(g.at(-1).rows.length, 2);
});
test('A05 size and turnover edges: 500, 1,000 crore and exactly 1 crore a day go to the group that starts there', () => {
  const g = (k, key, v) => { const G = grouped([normal(R({ [key]: v }), false, null)], k, { cohorts: EM.COHORTS, liq: EM.LIQ }); return G.find((x) => x.rows.length).name; };
  assert.equal(g('cap', 'mc', 499.99), '₹100 to under ₹500 Cr'); assert.equal(g('cap', 'mc', 500), '₹500 to under ₹1,000 Cr'); assert.equal(g('cap', 'mc', 999.99), '₹500 to under ₹1,000 Cr'); assert.equal(g('cap', 'mc', 1000), '₹1,000 to under ₹5,000 Cr');
  assert.equal(g('liq', 'adv', 0.9999), 'Under ₹1 Cr a day'); assert.equal(g('liq', 'adv', 1), '₹1 to under ₹5 Cr a day'); assert.equal(g('cap', 'mc', 1000), g('cap', 'mc', 1000.0));
});
test('F12 traded value of the signal day comes from candles up to that day only, and a gap leaves it unknown', () => {
  const day = (i) => new Date(Date.UTC(2026, 10, 2 + i, 3, 45)), b = Array.from({ length: 30 }, (_, i) => ({ t: +day(i), c: 100, v: 1e6, o: 100, h: 100, l: 100 })), d = SF.turnover(b, day(24).toISOString().slice(0, 10));
  const val = (x) => (Array.isArray(x) ? x[0] : typeof x === 'object' && x ? x.adv ?? x.v : x); near(val(d), 10, 1e-6); // 100 x 10 lakh = 10 crore
  for (let i = 25; i < 30; i++) { b[i].c = 9999; b[i].v = 1e9; } assert.deepEqual(SF.turnover(b, day(24).toISOString().slice(0, 10)), d); // wild later days change nothing
  assert.equal(SF.turnover(b, '2020-01-01'), null); assert.equal(SF.turnover(b.slice(0, 5), day(4).toISOString().slice(0, 10)), null);
});
test('A06 more than 10% is strict: 9.999 and 10.000 stay out, 10.001 comes in; missing never counts', () => {
  const ev = (s, r) => ({ s, d: '2026-01-02', y: 'B', o: 'live', s2: 1, vst: 'confirmed', vr: 2, c: 100, pv: 99, lo: 90, out: { n: 20, h: { 20: r == null ? { st: 'pending' } : { st: 'ok', r } } } }), rec = { asOf: '2026-03-01', events: [ev('A', 0.09999), ev('B', 0.1), ev('C', 0.10001), ev('D', null)] };
  const F = fields({ rec, sessions: () => 1 }, { g: 'live', h: 20 }), core = globalThis.CF.core, b = core.build(F.r20, { op: 'gt', a: '10' }); assert.ok(!b.error, b.error); const run = (st) => listRows({ ...freshState(), lf: st }, { rec, CF: { core } }, { g: 'live', h: 20 }, F).map((e) => e.s).sort();
  assert.deepEqual(run({ r20: b.cond }), ['C']); const ge = core.build(F.r20, { op: 'ge', a: '10' }); assert.deepEqual(run({ r20: ge.cond }), ['B', 'C']); assert.deepEqual(run({}), ['A', 'B', 'C', 'D']);
});
test('V04 a hair under 1.4 never reads as 1.4, and a tiny change never reads as zero', () => { assert.equal(times(1.3999), '1.3999×'); assert.equal(times(1.4), '1.4×'); assert.equal(times(1.41), '1.4×'); assert.equal(times(0.9), '0.9×'); assert.equal(sp(0.000004), '+0.0004%'); assert.equal(sp(0), '0.00%'); assert.equal(sp(-0.0294), '−2.94%'); });
test('F14 paper list measured two ways: worked example with whole shares left over', () => {
  // two slots of 500 rupees. A at 300 buys 1 share (200 left idle), B at 100 buys 5. Day 1 both +10%.
  const dr = (a) => a.map((r, i) => ['d' + (i + 1), r]), book = { pos: [{ s: 'A', rk: 1, ed: 'd1', ep: 300, st: 'open', dr: dr([0.1, 0]) }, { s: 'B', rk: 2, ed: 'd1', ep: 100, st: 'open', dr: dr([0.1, -0.1]) }] }, days = ['d1', 'd2'];
  near(divisible(book, 2, days, 1000), 550 + 495); // A 550, B 550 then 495
  near(sliced(book, 2, days), 1.1 * 0.95 - 1); // equal slices again every day
  const whole = 200 + 330 + 495, b = bridge(book, 2, days, +(1.1 * 0.95 - 1).toFixed(6), whole, 1000); near(b.stored + b.held + b.whole, b.account); near(b.account, 0.025); assert.equal(b.agrees, true); near(b.rupees.stored + b.rupees.held + b.rupees.whole, b.rupees.account);
  assert.equal(bridge(book, 2, days, 0.9, whole, 1000).agrees, false); assert.equal(bridge(book, 2, [], 0, whole), null);
});
test('F16 Radar coverage: a missing weekly close is counted as missing, never filled by a daily one; two scans in a row', () => {
  const mk = (tf, st, last, x) => ({ s: 'A', tf, st, last, trig: 102, ...x }), prep = (rows) => rows.map((r) => ({ ...r, C: rowClose(r, { p: 100, d: '2026-12-28' }, '2026-12-28') })).map((r) => ({ ...r, lf: rowFacts(r, r.C) }));
  const first = radarCover(prep([mk('D', 'Forming', '2026-12-28'), mk('W', 'Forming', '2026-12-24'), mk('W', 'Failed', '2026-12-24'), mk('M', 'Forming', '2026-11-30')]), { cols: ['s'] });
  assert.deepEqual([first.D.placed, first.W.n, first.W.placed, first.W.noClose, first.M.noClose, first.stores], [1, 1, 0, 1, 1, false]);
  const second = radarCover(prep([mk('W', 'Forming', '2026-12-24', { cl: 100 }), mk('M', 'Forming', '2026-11-30', { cl: 90 })]), { cols: ['s', 'cl'] }); assert.deepEqual([second.W.placed, second.W.near, second.M.placed, second.M.near, second.W.last, second.M.last, second.stores], [1, 1, 1, 0, '2026-12-24', '2026-11-30', true]);
});
test('A08 trigger cases: +2.00%, attempt, equality, one step past, gap, downward, inside the band, bad input', () => {
  const T = trigger(100, 2, 1, 0.05).shown; assert.equal(T, 102); near(toTrigger(T, 100), 0.02); assert.equal(isBeyond(101, 100, 2, 1), false); assert.equal(isBeyond(102, 100, 2, 1), false); assert.equal(isBeyond(101.95, 100, 2, 1), false); assert.equal(isBeyond(102.05, 100, 2, 1), true); near(clearance(T, 103, 1), 1 / 102); near(clearance(98, 97, -1), 1 / 98); assert.equal(isBeyond(140, 100, 2, 1), true);
  assert.equal(bandNow(98, 102, 100).dist, 0); for (const bad of [0, -5, null, NaN]) { assert.equal(isBeyond(bad, 100, 2, 1), null); assert.equal(toTrigger(T, bad), null); } assert.equal(toTrigger(null, 100), null); assert.equal(trigger(100, -1, 1, 0.05), null);
  near(clearance(1100.3, 1101.8, 1) * 100, 0.1363, 5e-5); near(clearance(114.51, 113.93, -1) * 100, 0.5065, 5e-5); near(clearance(322.7, 324.2, 1) * 100, 0.4648, 5e-5);
});
test('F10 a quote is named by its own trade time, never by when it was read', () => { const Q = globalThis.WFQuote || globalThis.WQ, now = Date.parse('2026-12-28T06:00:00Z'), k = (t) => Q.mode({ p: 1, t }, now).k; assert.equal(k(now - 60e3), 'recent'); assert.equal(k(now - 10 * 60e3), 'delayed'); assert.equal(k(now - 40 * 60e3), 'stale'); assert.equal(k(now - 4 * 864e5), 'stale'); assert.equal(Q.mode({ p: 1 }, now).k, 'untimed'); assert.match(Q.mode({ p: 1, t: Date.parse('2026-12-24T09:00:00Z') }, now).label, /24 Dec/); });
test('G02 release by the owner, 29 Dec 2026: tracking, results and signal facts on, filling of older gaps still off', () => { const src = fs.readFileSync(new URL('../public/switches.js', import.meta.url), 'utf8'); for (const f of ['vcpRecord', 'vcpResults', 'signalFacts']) assert.match(src, new RegExp(`${f}:\\s*true`)); assert.match(src, /signalFactsRecover:\s*false/); });
test('G05 the VCP pages and files name no path into scores, ranks or portfolios', () => { for (const f of ['scripts/vcp-record.mjs', 'scripts/vcp-worker.mjs', 'public/v4/vcp-stats.mjs', 'public/v4/vcp-results.mjs']) { const s = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'); assert.doesNotMatch(s, /writeFileSync\([^)]*(signals|toplists|exit-books|universe)\.json/); assert.doesNotMatch(s, /from '.*(neowave|score|exit-books|exit-sim)/); } });
test('V08 trading days: an unlisted full Saturday session counts when the index and most stocks traded; one stray candle, a weekend without the index and Muhurat trading do not', async () => {
  const { sessionsOf } = await import('../scripts/vcp-worker.mjs'), bar = (d) => ({ t: Date.parse(d + 'T04:00:00Z'), c: 1 }), mk = (...a) => a.map(bar), w = ['2025-01-30', '2025-01-31'];
  assert.deepEqual(sessionsOf(mk(...w, '2025-02-01', '2025-02-03'), new Map([['A', mk(...w, '2025-02-01', '2025-02-03')], ['B', mk(...w, '2025-02-01', '2025-02-03')], ['C', mk(...w, '2025-02-03')]])), [...w, '2025-02-01', '2025-02-03']);
  assert.deepEqual(sessionsOf(mk(...w, '2025-02-01'), new Map([['A', mk(...w, '2025-02-01')], ['B', mk(...w)], ['C', mk(...w)]])), w);
  assert.deepEqual(sessionsOf(mk(...w), new Map([['A', mk(...w, '2025-02-01')], ['B', mk(...w, '2025-02-01')]])), w);
  assert.deepEqual(sessionsOf(mk('2026-11-06', '2026-11-08'), new Map([['A', mk('2026-11-06', '2026-11-08')], ['B', mk('2026-11-06', '2026-11-08')]])), ['2026-11-06']);
});
test('G02 the VCP results load nothing of the chart structure layer, so that layer can be off on its own', () => { for (const f of fs.readdirSync(new URL('../public/v4/', import.meta.url)).filter((x) => x.endsWith('.mjs'))) assert.doesNotMatch(fs.readFileSync(new URL('../public/v4/' + f, import.meta.url), 'utf8'), /from '\.\.\/structure\//, f); });
