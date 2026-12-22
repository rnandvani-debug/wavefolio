// The stability tool on the archived candles: its tallies must add up, and a chart that never changes must never be relabelled.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stability } from '../scripts/stability.mjs';
await import('../public/neowave.js');
const NW = globalThis.NeoWave;
const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/dec2026-daily.json', import.meta.url)));
const bars = (f) => f.d.split(';').map((r) => { const [d, o, h, l, c] = r.split(',').map(Number); return { t: (f.t0 + d) * 864e5 - 19800e3 + 15.5 * 3600e3, o: o / 10, h: h / 10, l: l / 10, c: c / 10, v: 1000 }; });

test('tallies add up and every step is classified', () => {
  for (const s of ['HDFCAMC', 'ICICIGI']) {
    const r = stability(NW, bars(FX[s]), '1d', 50);
    assert.equal(r.relabelled + r.flipped + r.extended + r.unchanged, r.steps);
    assert.ok(r.relabelRate >= 0 && r.relabelRate <= 1); assert.ok(r.longestStable <= r.steps);
    assert.ok(r.rows.every((x) => ['first', 'first count', 'unchanged', 'extended', 'relabelled', 'direction flipped'].includes(x.change)));
  }
});
test('the last step reproduces the live count for the archived date', () => {
  const r = stability(NW, bars(FX.HDFCAMC), '1d', 89); assert.equal(r.rows[r.rows.length - 1].name, FX.HDFCAMC.expectName);
});
