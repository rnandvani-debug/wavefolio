// Daily portfolio accounts, limits and the completed-close exit. Expected figures are worked out by hand here, not by the shipped functions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyNav, drawdown, simulateClose, constrainedRun, breachCross, rankedNav, buildBooks, lockedDown, LIMITS, navCsv } from '../public/exit-books.mjs';
import { simulate, structural, EXIT_RULES } from '../public/exit-sim.mjs';
import { buildExitResearch } from '../scripts/exit-research.mjs';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import vm from 'node:vm';
const ctx = { module: { exports: {} } }; vm.runInNewContext(fs.readFileSync(new URL('../public/basket.js', import.meta.url), 'utf8'), ctx); const WB = ctx.module.exports;
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const D = ['2030-01-01', '2030-01-02', '2030-01-03', '2030-01-04', '2030-01-07', '2030-01-08'], bar = (d, o, h, l, c) => ({ d, o, h, l, c });
const closes = (list) => new Map(list.map(([d, c]) => [d, bar(d, c, c, c, c)]));

test('1 crore, 90 lakh, 97 lakh, 1.01 crore with nothing sold: the worst fall is 10%', () => {
  // one position of 1,00,000 shares at 100, no costs
  const n = dailyNav([{ s: 'A', shares: 100000, ed: D[0], entry: 100, xd: null, bars: closes([[D[0], 90], [D[1], 97], [D[2], 101]]) }], D.slice(0, 3), { capital: 1e7, slip: 0, charges: 0 });
  assert.deepEqual(n.rows.map((r) => r.nav), [9e6, 9.7e6, 1.01e7]); near(n.stats.maxDrawdown, -0.1); assert.equal(n.stats.peakDate, 'start'); assert.equal(n.stats.troughDate, D[0]); assert.equal(n.stats.recoveredOn, D[2]); assert.equal(n.stats.underwater, false); });
test('a book that ends below its starting capital can never show a zero drawdown', () => {
  const n = dailyNav([{ s: 'A', shares: 1000, ed: D[0], entry: 1000, xd: null, bars: closes([[D[0], 990], [D[1], 950]]) }], D.slice(0, 2), { capital: 1e7, slip: 0.002, charges: 0.0025 });
  assert.ok(n.stats.returnPct < 0); assert.ok(n.stats.maxDrawdown <= n.stats.returnPct); assert.equal(n.stats.underwater, true); assert.equal(n.stats.recoveredOn, null); });
test('cash, realised and accrued charges reconcile; exit costs are taken once', () => {
  // buy 100 at 1000 (0.2% slip): cost 100,200; charges 0.25% = 250.50; sold at 1100 less 0.2% = 109,780
  const p = { s: 'A', shares: 100, ed: D[0], entry: 1000, xd: D[2], exit: 1100, bars: closes([[D[0], 1010], [D[1], 1050], [D[2], 1100]]) }, n = dailyNav([p], D.slice(0, 4), { capital: 200000, slip: 0.002, charges: 0.0025 });
  near(n.rows[0].cash, 200000 - 100200); near(n.rows[0].due, 125.25); near(n.rows[0].nav, 99800 + 101000 - 125.25); near(n.rows[2].cash, 99800 + 109780 - 250.5); near(n.rows[2].realised, 109780 - 100200 - 250.5); near(n.rows[3].nav, n.rows[2].nav); near(n.rows[2].nav, 200000 + n.rows[2].realised);
  const o = dailyNav([{ ...p, xd: null }], D.slice(0, 3), { capital: 200000, slip: 0.002, charges: 0.0025 }); near(o.sellCost, 100 * 1100 * 0.002 + 125.25); near(o.netLiquidation, 200000 + 109780 - 100200 - 250.5); });
test('a missing candle keeps the last market close, is marked stale and never becomes the entry cost', () => {
  const n = dailyNav([{ s: 'A', shares: 10, ed: D[0], entry: 100, xd: null, bars: closes([[D[0], 80], [D[2], 85]]) }], D.slice(0, 3), { capital: 10000, slip: 0, charges: 0 });
  assert.equal(n.rows[1].held, 800); assert.equal(n.rows[1].stale, 1); assert.deepEqual(n.stale, [{ d: D[1], s: 'A', last: D[0] }]); });
test('drawdown: peak, trough, recovery, duration and a missing value', () => {
  const s = drawdown([['a', 110], ['b', 99], ['c', 105], ['d', 111]], 100); near(s.maxDrawdown, -0.1); assert.deepEqual([s.peakDate, s.troughDate, s.recoveredOn, s.sessions], ['a', 'b', 'd', 3]);
  const m = drawdown([['a', 110], ['b', null]], 100); assert.equal(m.complete, false); assert.equal(m.missing, 1); });

// entry 100, invalidation 98
const S = { inv: 98, t1: 120 };
test('low 97, close 99: the original count fails, the completed-close trade stays open', () => {
  const b = [bar(D[0], 100, 101, 97, 99)]; assert.equal(structural(b, S).outcome, 'invalidated-first'); const t = simulateClose(b, S); assert.equal(t.state, 'open'); assert.equal(t.waveFailedWhileOpen, true); assert.equal(t.pending, false); assert.equal(simulate(b, S, { type: 'wave' }).state, 'stopped'); });
test('later close 97, next open 94: sold at 94, not at 97 or 98', () => {
  const b = [bar(D[0], 100, 101, 97, 99), bar(D[1], 99, 99.5, 96, 97), bar(D[2], 94, 96, 93, 95)], t = simulateClose(b, S); assert.equal(t.exit, 94); assert.equal(t.exitDate, D[2]); near(t.net, (94 * 0.998) / (100 * 1.002) - 1 - 0.0025, 1e-6); near(t.below, 94 / 98 - 1, 1e-6); });
test('a close exactly at the level triggers; the sale is pending until the next session exists', () => { const t = simulateClose([bar(D[0], 100, 101, 97.5, 98)], S); assert.equal(t.state, 'open'); assert.equal(t.pending, true); assert.equal(t.trigger.d, D[0]); });
test('holiday: the next session is the next candle, and no waiting day is counted; a halt is counted', () => {
  const b = [bar('2026-12-24', 100, 101, 96, 97), bar('2026-12-28', 95, 96, 94, 95)]; let t = simulateClose(b, S, EXIT_RULES, ['2026-12-24', '2026-12-28']); assert.equal(t.exitDate, '2026-12-28'); assert.equal(t.exit, 95); assert.equal(t.waited, 0);
  t = simulateClose([bar(D[0], 100, 101, 96, 97), bar(D[2], 95, 96, 94, 95)], S, EXIT_RULES, D); assert.equal(t.waited, 1); });
test('locked at the lower band: no fill that day, sold at the next attainable open', () => {
  assert.equal(lockedDown(bar(D[1], 92.15, 92.15, 92.15, 92.15), 97), true); assert.equal(lockedDown(bar(D[1], 97, 97, 97, 97), 97), false);
  const t = simulateClose([bar(D[0], 100, 101, 96, 97), bar(D[1], 92.15, 92.15, 92.15, 92.15), bar(D[2], 90, 91, 88, 89)], S, EXIT_RULES, D); assert.equal(t.exitDate, D[2]); assert.equal(t.exit, 90); assert.equal(t.waited, 1); });
test('target rests in the market: reached before a close below the level, the target is filled; a pending sale ignores the target', () => {
  let t = simulateClose([bar(D[0], 100, 121, 96, 97)], S); assert.equal(t.state, 'target'); assert.equal(t.exit, 120); assert.equal(t.ambiguous, true);
  t = simulateClose([bar(D[0], 100, 101, 96, 97), bar(D[1], 125, 126, 124, 125)], S); assert.equal(t.state, 'stopped'); assert.equal(t.exit, 125); });
test('a rebound never restores the failed count', () => { const b = [bar(D[0], 100, 101, 97, 99), bar(D[1], 99, 119, 99, 118)]; assert.equal(simulateClose(b, S).waveFailedWhileOpen, true); assert.equal(structural(b, S).outcome, 'invalidated-first'); });
test('63rd session: the time exit at the close comes before a trigger on that close', () => { const b = Array.from({ length: 63 }, (_, i) => bar('x' + String(i).padStart(3, '0'), 100, 101, 99, i === 62 ? 97 : 100)); b[62].l = 96; const t = simulateClose(b, S); assert.equal(t.state, 'time'); assert.equal(t.exit, 97); });

const C = (s, o = {}) => ({ id: s, s, k: 'DEV', score: 50, ed: D[0], entry: 100, stop: 95, xd: null, exit: null, sector: 'Steel', adv: 100, bars: closes(D.map((d) => [d, 100])), ...o }), run = (c, o = {}) => constrainedRun(c, D, { allocate: WB.allocate, ...o });
test('value-only holding of 95 lakh against 1 crore: 5 lakh cash, combined risk unknown', () => {
  const A = WB.allocate({ capital: 1e7, slip: 0.2, cost: 0.25 }, [{ s: 'NEW', dir: 1, ref: 100, inv: 95, sector: 'Steel', adv: 100 }], [{ s: 'OLD', value: 95e5 }], []); assert.equal(A.cashStart, 5e5); assert.equal(A.combined.lossAtInv, null); assert.equal(A.complete, false);
  const r = run([C('NEW')], { holdings0: [{ s: 'OLD', value: 95e5 }], L: { ...LIMITS, reserved: 0 } }); assert.ok(r.log[0].qty * 100 * 1.002 <= 5e5); assert.match(r.log[0].why, /cash available/); });
test('sector limit: the third 10 lakh position in one sector is cut, the fourth is rejected', () => { const r = run(['A', 'B', 'C', 'D', 'E'].map((s) => C(s, { stop: 99 }))); const q = r.log.map((l) => l.qty); assert.ok(q[0] > 0 && q[1] > 0 && q[2] > 0); assert.equal(q[4], 0); assert.match(r.log[4].why, /sector limit/); assert.ok(r.nav.rows[0].held <= 0.3 * 1e7 * 1.001); });
test('duplicate, low volume, no recorded sector or traded value, zero cash', () => {
  assert.match(run([C('A'), C('A', { id: 'A2', score: 40 })]).log[1].why, /already held/);
  const low = run([C('A', { adv: 0.5 })]).log[0]; assert.equal(low.qty, 2500); assert.match(low.why, /participation cap/); assert.equal(low.stressExitDays, 2); // 5% of Rs 50 lakh a day = 2.5 lakh
  const st = run([C('A', { sector: null }), C('B', { adv: null })]); assert.equal(st.taken, 0); assert.equal(st.status, 'pending'); assert.match(st.log[0].why, /sector was not recorded/); assert.match(st.log[1].why, /traded value was not recorded/);
  const pt = run([C('A', { sector: null })], { strict: false }); assert.equal(pt.taken, 1); assert.equal(pt.status, 'not cleared'); assert.match(pt.log[0].why, /sector unknown/);
  assert.equal(run([C('A')], { L: { ...LIMITS, capital: 5e5 } }).taken, 0); });
test('a gap through the stop costs the gap, and money from a sale is usable only the next session', () => {
  const g = run([C('A', { xd: D[1], exit: 80, stop: 95, bars: closes([[D[0], 100], [D[1], 80]]) })]), sh = g.log[0].qty; near(g.nav.rows[1].realised, sh * 80 * 0.998 - sh * 100.2 * 1.0025, 1);
  const L1 = { ...LIMITS, maxPositions: 1 }; const r = run([C('A', { xd: D[1], exit: 100 }), C('B', { ed: D[1] }), C('E', { ed: D[2] })], { L: L1 }); assert.deepEqual(r.log.map((l) => !!l.qty), [true, false, true]); });
test('loss budget: ten wide stops cannot all be full size', () => { const r = run(Array.from({ length: 10 }, (_, i) => C('S' + i, { stop: 85, sector: 'Sec' + i }))); assert.ok(r.log.some((l) => /loss budget/.test(l.why || ''))); });

test('gap and closing breach crossed: the four cells add up, and the unfilled ones are named', () => {
  const r = (g, w, en) => ({ s: 'x', st: 'I', br: { gap: g, wick: w }, en }); const x = breachCross([r(1, 1, { px: 1 }), r(1, 0, { nf: 'opened at or below the invalidation (gap)' }), r(0, 1, { px: 1 }), r(0, 0, { px: 1 }), { st: 'O' }]);
  assert.equal(x.total, 4); assert.equal(x.cells.reduce((m, c) => m + c.signals, 0), 4); assert.equal(x.notFilled, 1); assert.deepEqual(x.notFilledWhy, { 'opened at or below the invalidation (gap)': 1 }); });
test('ranked book: whole shares, daily marks, first peak is the capital', () => { const n = rankedNav({ pos: [{ s: 'A', rk: 1, ed: D[1], ep: 300, st: 'open', dr: [[D[1], -0.05], [D[2], 0.02]] }] }, 10, D.slice(1, 3)); const cost = Math.floor(1e6 / 300.6) * 300.6; near(n.rows[0].nav, 1e7 - cost * 0.05, 1e-3); near(n.rows[1].nav, 1e7 - cost + cost * 0.95 * 1.02, 1e-3); near(n.stats.maxDrawdown, -cost * 0.05 / 1e7, 1e-6); });

// whole pipeline on synthetic signals: the added file must reproduce the published trades and reconcile with the published books
const mk = (s, i) => ({ s, d: D[0], k: i % 2 ? 'CONF' : 'DEV', sd: 1, p: 100, inv: 95, t1: 110, sc: 50 + i, tf: 'D', adv: i % 3 ? 20 : 0.2, mc: 1000, o: undefined });
const sig = Array.from({ length: 14 }, (_, i) => mk('S' + String(i).padStart(2, '0'), i)), pre = Array.from({ length: 20 }, (_, i) => bar('2029-12-' + String(i + 5).padStart(2, '0'), 100, 101, 99, 100));
const barsOf = (s) => { const i = +s.slice(1), z = (i % 7) - 3; return [...pre, bar(D[0], 100, 101, 99, 100), ...D.slice(1).map((d, k) => { const c = 100 + z * (k + 1) * 0.9; return bar(d, c - z * 0.3, Math.max(c, c - z * 0.3) + 0.4, Math.min(c, c - z * 0.3) - 0.4, c); })]; };
test('the added books agree with the published research: same trades, same net liquidation value', () => {
  const X = buildExitResearch(sig, barsOf, 'now'), paths = X.paths; delete X.paths; const J = JSON.parse(JSON.stringify(X)), before = JSON.stringify(J), B = buildBooks(J, JSON.parse(JSON.stringify(paths)), { allocate: WB.allocate });
  assert.equal(JSON.stringify(J), before); assert.equal(B.recount.differ, 0); assert.equal(B.recount.checked, 14 * 12); assert.equal(B.books.length, 13);
  for (const b of B.books) for (const m of ['capital', 'risk']) { if (!b[m]) { assert.equal(b.policy, 'time'); continue; } assert.ok(Math.abs(b[m].nav.v1Gap) <= 60, b.policy + ' ' + m + ' ' + b[m].nav.v1Gap); const pub = J.portfolio.find((p) => p.policy === b.policy); if (pub) { assert.equal(b[m].v1.taken, pub[m].taken); assert.ok(Math.abs(b[m].v1.finalEquity - pub[m].finalEquity) <= 600); }
    if (b[m].nav.stats.returnPct < 0) assert.ok(b[m].nav.stats.maxDrawdown < 0); }
  assert.equal(B.books[0].capital.strict.status, 'pending'); assert.equal(B.sectorCoverage.recorded, 0); });
test('switches turn a new calculation off without touching the rest', () => { const X = buildExitResearch(sig, barsOf, 'now'), p = X.paths, B = buildBooks(X, p, { allocate: WB.allocate, switches: { closeExit: false, constrainedBook: false } }); assert.equal(B.books.length, 12); assert.equal(B.closeTrades, undefined); assert.equal(B.books[0].capital.strict, undefined); assert.ok(B.books[0].capital.nav); });
test('the NAV download carries every session and the drawdown', () => { const n = dailyNav([{ s: 'A', shares: 10, ed: D[0], entry: 100, xd: null, bars: closes([[D[0], 80]]) }], D.slice(0, 1), { capital: 1000, slip: 0, charges: 0 }), t = navCsv(n.rows, Object.assign([['Scope', 'test']], { start: 1000 })).split('\n'); assert.equal(t.length, 3); assert.match(t[2], /-20\.0000$/); });
