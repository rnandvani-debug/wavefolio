// Run: node --test tests/*.test.mjs
// Uses ARCHIVED provider input (tests/fixtures/dec2026-daily.json, captured 22 Dec 2026), plus small synthetic checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
await import('../public/neowave.js');
const NW = globalThis.NeoWave;
const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/dec2026-daily.json', import.meta.url)));
const bars = (f) => f.d.split(';').map((r) => { const [d, o, h, l, c] = r.split(',').map(Number); return { t: (f.t0 + d) * 864e5 - 19800e3 + 15.5 * 3600e3, o: o / 10, h: h / 10, l: l / 10, c: c / 10, v: 1000 }; });
const run = (name, mode = 'baseline') => { NW.setConfig({ duration: mode }); try { return NW.analyze(bars(FX[name]), '1d'); } finally { NW.setConfig({ duration: 'baseline' }); } };

test('HDFCAMC 22 Dec 2026: the flat with a one-interval first leg is reproduced, flagged and capped at Low', () => {
  const r = run('HDFCAMC'), p = r.primary;
  assert.equal(p.name, 'Flat (strong B)'); assert.deepEqual(p.P.map((q) => q.i), FX.HDFCAMC.expectP);
  assert.deepEqual(p.legsInfo.map((x) => x.iv), [1, 10, 9]);
  assert.deepEqual(p.legsInfo.map((x) => x.bars), [2, 11, 10]); // endpoint-inclusive bars = intervals + 1
  assert.equal(p.legsInfo[0].short, true); assert.ok(p.legsInfo[0].timeRatio < 1 / 3);
  assert.ok(p.weakLeg, 'weak-leg guard set'); assert.equal(p.confidence, 'Low');
  assert.ok(Math.abs(p.legsInfo[0].move - (2758.7 / 2624.6 - 1)) < 0.002); // about +5.1% in one interval
  assert.ok(p.legsInfo[0].atrMult > 1.5, 'the move is large against ATR, which is why the swing filter kept it');
});

test('HDFCAMC: pending confirmation shows sessions left, never a clamped calendar date', () => {
  const p = run('HDFCAMC').primary, st = p.rules.find((x) => /Stage 1/.test(x.name));
  assert.equal(p.confirm, 'unconfirmed'); assert.equal(p.expired, false);
  assert.equal(p.winLeft, 4); // C ended at bar 84 and lasted 9 intervals: window ends at bar 93, last bar is 89
  assert.match(st.detail, /4 more trading sessions/); assert.doesNotMatch(st.detail, /window to/);
  assert.ok(p.levels.trigger > 2500 && p.levels.trigger < 2530); // the 0-B line, about 2,514 on the last bar
});

test('expired confirmation window: trigger retired, state says expired', () => {
  const b = bars(FX.HDFCAMC), last = b.at(-1);
  // five more flat sessions inside the range: no close below the 0-B line, no new high
  for (let k = 1; k <= 6; k++) b.push({ t: last.t + k * 864e5, o: 2680, h: 2700, l: 2660, c: 2685, v: 1000 });
  const r = NW.analyze(b, '1d'), c = [r.primary, ...(r.pool || [])].find((x) => x && x.type === 'CORR' && x.P[0].i === 64 && x.P[3].i === 84);
  assert.ok(c, 'the same flat is still among the candidates'); assert.equal(c.expired, true);
  assert.equal(c.levels.trigger, null); assert.ok(c.levels.expiredTrigger > 0);
});

test('ICICIGI: Friday 11 Dec to Monday 14 Dec is ONE elapsed interval, three calendar days', () => {
  const r = run('ICICIGI'), p = r.primary;
  assert.deepEqual(p.P.map((q) => q.i), FX.ICICIGI.expectP);
  const c = p.legsInfo[2];
  assert.equal(c.d0, '2026-12-11'); assert.equal(c.d1, '2026-12-14');
  assert.equal(c.iv, 1); assert.equal(c.bars, 2); assert.equal(c.calDays, 3);
  assert.deepEqual(p.legsInfo.map((x) => x.iv), [3, 3, 1]);
});

test('duration research flag: "similar" rejects the unbalanced flat, baseline is unchanged afterwards', () => {
  const s = run('HDFCAMC', 'similar');
  const same = s.primary && s.primary.type === 'CORR' && s.primary.P[0].i === 64 && s.primary.P[1].i === 65;
  assert.equal(same, false);
  for (const c of [s.primary, ...(s.alternates || [])].filter(Boolean)) assert.ok(NW.timeBalance(c.P).ok);
  assert.equal(NW.config().duration, 'baseline');
  assert.deepEqual(run('HDFCAMC').primary.P.map((q) => q.i), FX.HDFCAMC.expectP);
});

test('min-N research flag keeps only counts whose completed legs span N intervals', () => {
  for (const n of [2, 3, 5]) { const r = run('ICICIGI', 'min' + n); for (const c of [r.primary, ...(r.alternates || [])].filter(Boolean)) assert.ok(Math.min(...NW.intervalsOf(c.P)) >= n); }
});

test('interval arithmetic helpers', () => {
  assert.deepEqual(NW.intervalsOf([{ i: 3 }, { i: 4 }, { i: 14 }]), [1, 10]);
  assert.equal(NW.timeBalance([{ i: 0 }, { i: 1 }, { i: 11 }, { i: 20 }]).ok, false);
  assert.equal(NW.timeBalance([{ i: 0 }, { i: 4 }, { i: 14 }, { i: 20 }]).ok, true);
  assert.equal(NW.setConfig({ duration: 'nonsense' }).duration, 'baseline');
});

test('appending future bars does not change an as-of analysis', () => {
  const b = bars(FX.HDFCAMC), a1 = JSON.stringify(NW.analyze(b.slice(0, 80), '1d').primary?.P);
  const a2 = JSON.stringify(NW.analyze(b.slice(0, 80), '1d').primary?.P); NW.analyze(b, '1d');
  assert.equal(a1, a2); assert.equal(JSON.stringify(NW.analyze(b.slice(0, 80), '1d').primary?.P), a1);
});
