// Course-informed checks: the supplied module (unchanged) and the adapter that feeds it settled candles.
// SYNTHETIC cases are built here from made-up prices to hit one boundary each. HISTORICAL cases use the archived December 2026 candles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WA = require('../tools/wave-audit/wave-audit.js');
globalThis.WaveAudit = WA;
await import('../public/neowave.js');
await import('../public/wave-course.js');
const NW = globalThis.NeoWave, C = globalThis.WFCourse;
const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/dec2026-daily.json', import.meta.url)));
const fxBars = (f) => f.d.split(';').map((r) => { const [d, o, h, l, c, v] = r.split(',').map(Number); return { t: (f.t0 + d) * 864e5 - 19800e3 + 15.5 * 3600e3, o: o / 10, h: h / 10, l: l / 10, c: c / 10, v: v || 0 }; });

// SYNTHETIC: straight-line candles through the given [bar, price] points; each candle spans its open and close.
function synth(pts, extra = []) {
  const bars = [];
  for (let k = 1; k < pts.length; k++) { const [i0, p0] = pts[k - 1], [i1, p1] = pts[k]; for (let i = k === 1 ? i0 : i0 + 1; i <= i1; i++) { const c = p0 + (p1 - p0) * (i - i0) / (i1 - i0), o = i === i0 ? c : p0 + (p1 - p0) * (i - 1 - i0) / (i1 - i0); bars[i] = { t: 1.7e12 + i * 864e5, o, c, h: Math.max(o, c), l: Math.min(o, c), v: 1 }; } }
  for (const x of extra) bars.push({ t: 1.7e12 + bars.length * 864e5, v: 1, ...x });
  return bars;
}
const abc = (P) => ({ name: 'Zigzag', method: 'NEO', degree: 'Minor', sw: 1, labels: ['0', 'A', 'B', 'C'], P: P.map(([i, p], k) => ({ i, p, t: k % 2 ? 'L' : 'H' })) });

test('supplied module is shipped unchanged and its own test file passes', async () => {
  assert.equal(fs.readFileSync(new URL('../public/wave-audit.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../tools/wave-audit/wave-audit.js', import.meta.url), 'utf8'));
  const { execFileSync } = await import('node:child_process');
  assert.match(execFileSync('node', ['test.cjs'], { cwd: new URL('../tools/wave-audit/', import.meta.url), encoding: 'utf8' }), /assertions passed/);
});
test('equal time is a boundary case, never "faster" (synthetic)', () => {
  assert.equal(WA.startTest(3, 3), 'Equal time'); assert.equal(WA.startTest(3, 2), 'Faster'); assert.equal(WA.startTest(3, 4), 'Slower'); assert.equal(WA.startTest(3, null), 'Unknown');
  // up 100 to 130 in 3 bars, then back to 100 in exactly 3 bars
  const b = synth([[0, 100], [3, 130], [6, 100], [8, 110]]), piv = [{ i: 0, p: 100 }, { i: 3, p: 130 }, { i: 6, p: 100 }];
  const s = C.segmentTiming(b, piv, 1, 8); assert.equal(s.state, 'Equal time'); assert.equal(s.strict, false); assert.equal(s.inclusive, true);
  const z = C.pointZero(b, piv, piv[1], 8); assert.equal(z.strict, null); assert.equal(z.incl.to.i, 3); // the candidate origin exists only if equal time is allowed
});
test('point zero never reads a candle after the as-of bar (synthetic)', () => {
  const b = synth([[0, 100], [4, 140], [6, 100], [8, 105]]), piv = [{ i: 0, p: 100 }, { i: 4, p: 140 }];
  assert.equal(C.segmentTiming(b, piv, 1, 5).state, 'Pending'); // on bar 5 the return on bar 6 is not knowable
  assert.equal(C.segmentTiming(b, piv, 1, 6).state, 'Faster');
  const late = synth([[0, 100], [2, 140], [9, 100]]); assert.equal(C.segmentTiming(late, [{ i: 0, p: 100 }, { i: 2, p: 140 }], 1, 9).state, 'Slower');
  assert.equal(C.segmentTiming(late, [{ i: 0, p: 100 }, { i: 2, p: 140 }], 1, 6).state, 'Expired');
});
test('filter marks short legs on the same pivots and never touches X or the pattern (synthetic)', () => {
  const b = synth([[0, 200], [1, 180], [11, 195], [20, 160], [22, 165]]), p = abc([[0, 200], [1, 180], [11, 195], [20, 160]]);
  const off = C.build({ bars: b, pattern: p, pivots: null, minimum: 0 }), on = C.build({ bars: b, pattern: p, pivots: null, minimum: 3 });
  assert.equal(off.screen, true); assert.equal(off.legs.some((l) => l.below), false); // shipped baseline: no minimum
  assert.equal(on.screen, false); assert.deepEqual(on.legs.map((l) => l.below), [true, false, false]);
  assert.deepEqual(on.pin.pivots.map((x) => x.bar), off.pin.pivots.map((x) => x.bar)); assert.deepEqual(on.legs.map((l) => l.duration), [1, 10, 9]);
  assert.equal(C.build({ bars: b, pattern: p, pivots: null, minimum: 1 }).screen, true); // threshold equality: a leg equal to the minimum meets it
  const w = { name: 'Double three', method: 'NEO', sw: 1, labels: ['0', 'W', 'X', 'Y'], P: p.P }, x = C.build({ bars: synth([[0, 200], [5, 180], [6, 195], [20, 160]]), pattern: { ...w, P: [[0, 200], [5, 180], [6, 195], [20, 160]].map(([i, pr]) => ({ i, p: pr })) }, pivots: null, minimum: 3 });
  assert.equal(x.legs[1].connector, true); assert.equal(x.legs[1].below, false); assert.equal(x.screen, true);
});
test('same-candle pivots are Unknown, not forced to one bar; unfinished and unsupported counts are stated (synthetic)', () => {
  const b = synth([[0, 200], [5, 180], [9, 195], [12, 170]]);
  const same = C.build({ bars: b, pattern: abc([[0, 200], [5, 180], [5, 195], [12, 170]]), pivots: null });
  assert.equal(same.ok, false); assert.equal(same.audit, undefined); assert.equal(same.confirm, undefined); assert.equal(same.pairs[0].either, null);
  const part = C.build({ bars: b, pattern: { name: 'Impulse: wave 5 under way', method: 'EW', sw: 1, labels: ['0', '1', '2', '3', '4'], P: [[0, 200], [3, 180], [5, 190], [9, 150], [12, 170]].map(([i, p]) => ({ i, p })) }, pivots: null });
  assert.equal(part.unfinished, true); assert.equal(part.ok, false); assert.equal(part.confirm, undefined); assert.equal(part.legs.length, 4); // the missing fifth pivot is not invented
  const tri = C.build({ bars: b, pattern: { name: 'Triangle', method: 'NEO', sw: 1, labels: ['0', 'A', 'B', 'C', 'D', 'E'], P: [[0, 200], [2, 180], [4, 195], [6, 183], [9, 192], [12, 186]].map(([i, p]) => ({ i, p })) }, pivots: null });
  assert.equal(tri.unsupported, true); assert.equal(tri.audit, undefined); assert.match(tri.reason, /no dedicated checks/);
});
test('coverage is the real high-low range, and a missing input gives Unknown (synthetic)', () => {
  const b = synth([[0, 200], [4, 180], [8, 190], [12, 160]]); b[2].l = 170; // a spike below the leg's end: coverage is larger than the end-to-end move
  assert.equal(C.coverage(b, 0, 4), 3000); const d = C.build({ bars: b, pattern: abc([[0, 200], [4, 180], [8, 190], [12, 160]]), pivots: null });
  assert.equal(d.legs[0].coverage, 3000); assert.equal(Math.abs(d.legs[0].move), 2000);
  const hole = b.map((x) => ({ ...x })); hole[6].h = NaN; assert.equal(C.coverage(hole, 4, 8), null);
  const u = C.build({ bars: hole, pattern: abc([[0, 200], [4, 180], [8, 190], [12, 160]]), pivots: null }); assert.equal(u.pairs[0].price, null); assert.equal(u.pairs[0].both, null); // time passes, price unknown: strict stays Unknown
});
test('either-or candidate and both-dimensions diagnostic are separate (synthetic)', () => {
  const b = synth([[0, 200], [1, 150], [11, 190], [20, 140]]), d = C.build({ bars: b, pattern: abc([[0, 200], [1, 150], [11, 190], [20, 140]]), pivots: null });
  assert.equal(d.pairs[0].time.pass, false); assert.equal(d.pairs[0].price.pass, true); assert.equal(d.pairs[0].either, true); assert.equal(d.pairs[0].both, false);
});
test('two-stage evidence: close and wick readings side by side, last eligible bar, late event, gaps (synthetic)', () => {
  // zigzag down 200 > 170 > 185 > 150 ; C lasts 4 bars, so the window is bars 13..16
  const pts = [[0, 200], [4, 170], [8, 185], [12, 150]], p = abc(pts), base = synth(pts);
  const k = (o) => ({ o: o.c, ...o }), run = (extra) => C.build({ bars: [...base, ...extra.map((x, i) => ({ t: 1.7e12 + (13 + i) * 864e5, v: 1, ...k(x) }))], pattern: p, pivots: null }).confirm;
  // 0-B line at bar 13 = 200 - 15/8*13 = 175.6. A wick above it with a close below: wick reading Met, close reading not.
  let c = run([{ h: 177, l: 152, c: 160 }]); assert.equal(c.extreme.line.state, 'Met'); assert.equal(c.close.line.state, 'Pending'); assert.equal(c.close.remaining, 3);
  // event on the last eligible bar (16) counts; line there = 170
  c = run([{ h: 156, l: 151, c: 155 }, { h: 158, l: 153, c: 157 }, { h: 160, l: 155, c: 159 }, { h: 186, l: 158, c: 172 }]); assert.equal(c.close.line.state, 'Met'); assert.equal(c.close.line.at, 16); assert.equal(c.close.full.at, 16); assert.equal(c.close.remaining, 0);
  // the same move one bar later is too late: Expired, not Met
  c = run([{ h: 156, l: 151, c: 155 }, { h: 158, l: 153, c: 157 }, { h: 160, l: 155, c: 159 }, { h: 161, l: 156, c: 160 }, { h: 186, l: 158, c: 172 }]); assert.equal(c.close.line.state, 'Expired'); assert.equal(c.close.full.state, 'Expired');
  // a missing session in the provider data makes the window Unknown rather than shorter
  const g = C.build({ bars: [...base, { t: 1.7e12 + 13 * 864e5, o: 155, h: 156, l: 151, c: 155, v: 1 }], pattern: p, pivots: null, quality: { missing: ['2026-12-01'] } }).confirm; assert.ok(g.close.unknown); assert.ok(g.extreme.unknown);
  // reversed direction: zigzag up, confirmation is a break down
  const up = [[0, 100], [4, 130], [8, 115], [12, 150]], bu = [...synth(up), { t: 1.7e12 + 13 * 864e5, o: 150, h: 151, l: 110, c: 112, v: 1 }];
  const r = C.build({ bars: bu, pattern: abc(up), pivots: null }).confirm; assert.equal(r.close.line.state, 'Met'); assert.equal(r.close.full.state, 'Met');
});
test('impulse uses its own 2-4 line window, not the A-B-C monitor (synthetic)', () => {
  const pts = [[0, 100], [4, 120], [7, 110], [15, 160], [19, 145], [22, 170]], b = [...synth(pts), { t: 1.7e12 + 23 * 864e5, o: 168, h: 169, l: 140, c: 165, v: 1 }];
  const d = C.build({ bars: b, pattern: { name: 'Impulse complete', method: 'NEO', sw: 1, labels: ['0', '1', '2', '3', '4', '5'], P: pts.map(([i, p]) => ({ i, p })) }, pivots: null });
  assert.equal(d.confirm.kind, 'Impulse'); assert.equal(d.confirm.window, 3); assert.equal(d.confirm.extreme.state, 'Met'); assert.equal(d.confirm.close.state, 'Pending'); // wick through the line, close above it
});
test('Ichimoku context uses only the cloud visible at the as-of bar (synthetic + historical)', () => {
  const b = fxBars(FX.HDFCAMC), n = b.length - 1, a = C.ichimoku(b, n);
  const later = b.map((x) => ({ ...x })); for (let i = n - 25; i <= n; i++) { later[i].h *= 3; later[i].l *= 3; } // changing the newest 26 candles' ranges must not move the visible cloud
  const c2 = C.ichimoku(later, n); assert.equal(c2.top, a.top); assert.equal(c2.bot, a.bot);
  assert.equal(C.ichimoku(b.slice(0, 70), 69).state, 'Unknown');
});
test('historical replay, archived Dec 2026 candles: the selected count is described, not replaced', () => {
  for (const s of ['HDFCAMC', 'ICICIGI']) { const b = fxBars(FX[s]), r = NW.analyze(b, '1d'), p = r.primary, before = JSON.stringify(p.P);
    const d = C.build({ bars: b, pattern: p, pivots: C.swings(NW, b, '1d', p.sw), tf: '1d', minimum: 3 });
    assert.equal(JSON.stringify(p.P), before); assert.deepEqual(d.pin.pivots.map((x) => x.bar), p.P.map((x) => x.i)); assert.equal(d.ok, true);
    assert.deepEqual(d.legs.map((l) => l.duration), p.legsInfo.map((l) => l.iv)); assert.equal(NW.config().duration, 'baseline'); }
  const h = fxBars(FX.HDFCAMC), hp = NW.analyze(h, '1d').primary, hd = C.build({ bars: h, pattern: hp, pivots: C.swings(NW, h, '1d', hp.sw), minimum: 3 });
  assert.deepEqual(hd.legs.map((l) => l.duration), [1, 10, 9]); assert.equal(hd.screen, false); assert.equal(hd.pairs[0].either, true); assert.equal(hd.pairs[0].both, false);
});

// Release regression, IEX daily, archived provider candles of 23 Dec 2026 (fixture, never read by production code).
// Expected numbers are worked out here from the raw candle rows, not by the code under test.
test('IEX daily 8, 10, 16, 17 Dec 2026: 2/4/1 sessions, positional filter fails, coverage makes it a candidate only, wick and close disagree on 18 Dec', async () => {
  const rows = JSON.parse(fs.readFileSync(new URL('./fixtures/iex-dec2026-daily.json', import.meta.url))).IEX;
  const D = { d8: 20795, d10: 20797, d16: 20803, d17: 20804, d18: 20805 }, ix = (d) => rows.findIndex((r) => r[0] === d);
  const bars = rows.map(([d, o, h, l, c]) => ({ t: d * 864e5 - 19800e3 + 9.25 * 36e5, o: o / 100, h: h / 100, l: l / 100, c: c / 100 }));
  // independent reference: plain arithmetic on the rows
  const sessions = (a, b) => ix(b) - ix(a); assert.deepEqual([sessions(D.d8, D.d10), sessions(D.d10, D.d16), sessions(D.d16, D.d17)], [2, 4, 1]);
  const range = (a, b) => { const r = rows.slice(ix(a), ix(b) + 1); return Math.max(...r.map((x) => x[2])) - Math.min(...r.map((x) => x[3])); };
  const covB = range(D.d10, D.d16), covC = range(D.d16, D.d17); assert.equal(covB, 555); assert.equal(covC, 330);
  const refTime = 1 / 4, refCov = covC / covB; assert.equal(refTime, 0.25); assert.ok(Math.abs(refCov - 0.5946) < 0.0001);
  const P = [[D.d8, 'L'], [D.d10, 'H'], [D.d16, 'L'], [D.d17, 'H']].map(([d, t]) => ({ i: ix(d), p: rows[ix(d)][t === 'L' ? 3 : 2] / 100, t }));
  const run = (asOf, minimum) => C.build({ bars: bars.slice(0, ix(asOf) + 1), pattern: { P, labels: ['0', 'A', 'B', 'C'], method: 'NEO', name: 'Flat', sw: 1 }, pivots: P, tf: '1d', minimum });
  const d = run(D.d18, 3);
  assert.deepEqual(d.legs.map((l) => l.duration), [2, 4, 1]); assert.deepEqual(d.legs.map((l) => l.inclusive), [3, 5, 2]);
  assert.equal(d.screen, false, 'positional filter (3 intervals, 4 candles) must fail'); assert.deepEqual(d.legs.map((l) => l.below), [true, false, true]);
  const bc = d.pairs[1]; assert.equal(bc.time.ratio, refTime); assert.equal(bc.time.pass, false); assert.ok(Math.abs(bc.price.ratio - refCov) < 1e-9); assert.equal(bc.price.pass, true);
  assert.equal(bc.either, true, 'price coverage alone keeps it a candidate'); assert.equal(bc.both, false, 'it is not similar in both time and price');
  // 18 Dec is the only eligible session (window = 1, the length of C). Its low is under the 0-B line, its close is not.
  const line18 = 10833 + (10855 - 10833) * (ix(D.d18) - ix(D.d8)) / (ix(D.d16) - ix(D.d8)); assert.ok(rows[ix(D.d18)][3] < line18 && rows[ix(D.d18)][4] > line18);
  assert.equal(d.confirm.window, 1); assert.equal(d.confirm.extreme.line.state, 'Met'); assert.equal(d.confirm.extreme.line.at, ix(D.d18)); assert.equal(d.confirm.close.line.state, 'Expired');
  // later candles never revive the expired close reading, and the pinned pivots never move
  const later = run(20810, 3); assert.equal(later.confirm.close.line.state, 'Expired'); assert.deepEqual(later.pin.pivots.map((p) => p.date), ['2026-12-08', '2026-12-10', '2026-12-16', '2026-12-17']);
  // with no minimum the same count is described unchanged
  const off = run(D.d18, 0); assert.equal(off.screen, true); assert.deepEqual(off.legs.map((l) => l.duration), [2, 4, 1]);
});
