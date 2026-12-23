// Run: node --test tests/
// Short-leg reasoning and pivot history. FIXTURES: leg durations in the shape reported from the public site on 23 Dec 2026
// (IEX 2,4,1 · ICICIGI 3,3,1 · HDFCAMC 1,10,9 · RELIANCE 19,1,170). Prices are synthetic; nothing here is an exchange record.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/neowave.js');
const NW = globalThis.NeoWave;

const bars = (n) => Array.from({ length: n }, (_, i) => { const c = 100 + Math.sin(i / 3) * 2; return { t: Date.UTC(2026, 0, 1) + i * 864e5, o: c - 0.2, h: c + 1, l: c - 1, c, v: 1000 }; });
// a count whose legs last the given numbers of intervals
const count = (ivs, extra = {}) => { let i = 5; const P = [{ i, p: 100 }]; ivs.forEach((v, k) => { i += v; P.push({ i, p: 100 + (k % 2 ? -4 : 6) }); }); return { P, labels: ['0', 'A', 'B', 'C', 'D', 'E'].slice(0, P.length), ...extra }; };
const info = (ivs, extra) => { const p = count(ivs, extra); return NW.legInfo(p, bars(p.P.at(-1).i + 40), '1d'); };

test('pair policy: strictly under one third fails; exactly one third passes; uses whole intervals, not 0.33', () => {
  assert.equal(NW.legPair(1, 3).under, false); // 1/3 exactly
  assert.equal(NW.legPair(1, 4).under, true);
  assert.equal(NW.legPair(33, 100).under, true); // 0.33 is under one third
  assert.equal(NW.legPair(34, 100).under, false);
  assert.equal(NW.legPair(4, 2).ratio, 0.5);
  assert.equal(NW.legPair(0, 5).zero, true);
});
test('IEX shape 2,4,1: the warning names B→C (1) against A→B (4), not A→B against a neighbour of 2', () => {
  const L = info([2, 4, 1]);
  assert.equal(L.weak.label, 'B→C'); assert.equal(L.weak.iv, 1); assert.equal(L.weak.otherLabel, 'A→B'); assert.equal(L.weak.otherIv, 4);
  assert.equal(L.weak.ratioText, '1/4'); assert.equal(L.weak.ratio, 0.25);
  assert.match(L.weak.text, /leg B→C lasts 1 interval against 4 for the neighbouring leg A→B \(1\/4 = 0\.25, under one third\)/);
  assert.doesNotMatch(L.weak.text, /1 intervals/);
  const ab = L.rows[1]; assert.equal(ab.label, 'A→B'); assert.equal(ab.weakVs, null); // 4 is not under one third of anything
  assert.deepEqual(ab.pairs.map((x) => [x.with, x.lo + '/' + x.hi, x.ratio]), [['0→A', '2/4', 0.5], ['B→C', '1/4', 0.25]]); // 2/4 = 0.50 shown separately
  assert.match(ab.note, /neighbour B→C is under one third of this leg/);
});
test('ICICIGI shape 3,3,1: exactly one third is the boundary and is not flagged', () => {
  const L = info([3, 3, 1]);
  assert.equal(L.weak, null); assert.equal(L.rows[2].timeRatio, 1 / 3); assert.equal(L.rows[2].weakVs, null);
  assert.equal(L.short, 3); // still listed as short legs for attention
});
test('HDFCAMC shape 1,10,9: the caution stays, on 0→A against A→B', () => {
  const L = info([1, 10, 9]);
  assert.equal(L.weak.label, '0→A'); assert.equal(L.weak.otherLabel, 'A→B'); assert.equal(L.weak.ratioText, '1/10');
});
test('RELIANCE shape 19,1,170: the one-interval leg is flagged and the real (worst) comparison is named', () => {
  const L = info([19, 1, 170]);
  assert.equal(L.weak.label, 'A→B'); assert.equal(L.weak.otherLabel, 'B→C'); assert.equal(L.weak.ratioText, '1/170');
  assert.deepEqual(L.rows[1].pairs.map((x) => x.lo + '/' + x.hi), ['1/19', '1/170']);
  assert.equal(L.rows[0].weakVs, null); assert.equal(L.rows[2].weakVs, null); // the long legs are not the weak ones
});
test('zero-length leg is reported separately and in its own words', () => {
  const L = info([6, 0, 7]);
  assert.equal(L.weak.zero, true); assert.match(L.weak.text, /same candle \(0 intervals\)/); assert.match(L.rows[1].note, /Zero-length leg/);
});
test('the corrected wording does not change which counts are held at Low confidence', () => {
  // old rule: any short leg (1 to 4 intervals) whose worst time ratio against a neighbour is under one third
  const old = (ivs) => ivs.some((iv, k) => { if (iv > NW.SHORT_MAX) return false; const r = [ivs[k - 1], ivs[k + 1]].filter((v) => v != null).map((v) => Math.min(iv, v) / Math.max(iv, v, 1)); return r.length && Math.min(...r) < 1 / 3 - 1e-9; });
  let n = 0;
  for (let a = 1; a <= 14; a++) for (let b = 1; b <= 14; b++) for (let c = 1; c <= 14; c++) { n++; assert.equal(!!info([a, b, c]).weak, old([a, b, c]), [a, b, c].join(',')); }
  assert.equal(n, 2744);
});
test('pivot history: an earlier pivot is never called provisional once a later pivot of the count exists', () => {
  const L = info([6, 5, 8], { sw: 0.3 });
  L.rows.slice(0, -1).forEach((r) => { assert.equal(r.provisional, false, r.label); assert.ok(r.knownD, r.label); assert.ok(r.knownHow, r.label); });
  // the three explanations are distinct
  const hows = new Set(['base swing size', '0.3× base swing size (the size this count was found on)', 'fixed by the next pivot of this count']);
  L.rows.forEach((r) => { if (r.knownHow) assert.ok(hows.has(r.knownHow), r.knownHow); });
});
test('pivot history: only the last pivot can still be moving, and only until price reverses from it', () => {
  const p = count([6, 5, 8]); const b = bars(p.P.at(-1).i + 1); // series ends ON the last pivot: nothing has reversed yet
  const L = NW.legInfo(p, b, '1d');
  assert.equal(L.rows.at(-1).provisional, true); assert.equal(L.rows.at(-1).knownD, null);
  assert.equal(L.rows[0].provisional, false);
});
