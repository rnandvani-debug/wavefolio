// Paper basket arithmetic. FIXTURE rows are the ten mixed-timeframe setups observed on 23 Dec 2026; they are an arithmetic
// regression case only, not a backtest and not a suggested portfolio. Expected totals were computed separately (spreadsheet-style, outside this code).
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/basket.js');
const B = globalThis.WFBasket;
const FX = [['IEX', 'M', 107.61, 99.50], ['GILLETTE', 'M', 7381.50, 6860.00], ['CASTROLIND', 'D', 189.94, 188.10], ['AMBER', 'M', 6419.00, 5856.00], ['NATCOPHARM', 'M', 861.10, 773.60], ['INDOSTAR', 'W', 177.41, 160.80], ['GUJENERGY', 'D', 226.13, 222.40], ['EVEREADY', 'D', 306.60, 301.10], ['PAISALO', 'W', 70.76, 67.69], ['SAATVIKGL', 'W', 392.65, 335.00]]
  .map(([s, tf, ref, inv]) => ({ s, tf, dir: 1, ref, inv, sector: 'Test sector ' + s, adv: 1000 }));
const open = { capital: 1e7, perName: 1e6, lossPct: 100, sectorPct: 100, partPct: 100, slip: 0, cost: 0, stress: 0.95 };

test('fixture: Rs 10 lakh a name at the reference close, whole shares, no costs', () => {
  const r = B.allocate(open, FX);
  assert.equal(r.deployed, 9990260); assert.equal(r.lossAtInv, 662505); assert.equal(r.lossBeyond, 1128892);
  assert.deepEqual(r.lines.map((l) => l.qty), [9292, 135, 5264, 155, 1161, 5636, 4422, 3261, 14132, 2546]);
  const each = r.lines.map((l) => l.lossAtInv); assert.ok(Math.abs(Math.min(...each) - 9685.76) < 0.01); assert.ok(Math.abs(Math.max(...each) - 146776.9) < 0.01);
  assert.equal(r.cashLeft, 1e7 - 9990260); assert.equal(r.overAllocated, false); assert.equal(r.lossNoFill, 9990260);
});
test('one capital balance: ten Rs 11.3 lakh requests against Rs 1 crore are capped in a fixed order and flagged', () => {
  const r = B.allocate({ ...open, perName: 1130350 }, FX);
  assert.equal(r.overAllocated, true); assert.ok(r.deployed <= 1e7); assert.ok(r.cashLeft >= 0);
  assert.equal(r.lines.slice(0, 8).every((l) => l.status === 'full'), true); assert.equal(r.lines[8].status, 'reduced'); assert.match(r.lines[8].binding[0], /cash available/); assert.equal(r.lines[9].status, 'rejected');
  assert.deepEqual(B.allocate({ ...open, perName: 1130350 }, FX).lines.map((l) => l.qty), r.lines.map((l) => l.qty)); // deterministic
  assert.ok(r.warnings.some((w) => /do not clear a portfolio/.test(w)));
});
test('the same stock on two timeframes is one exposure', () => {
  const r = B.allocate(open, [FX[0], { ...FX[0], tf: 'D' }, FX[1]]);
  assert.equal(r.lines[1].qty, 0); assert.match(r.lines[1].binding[0], /duplicate/); assert.equal(r.lines[2].qty, 135);
  const h = B.allocate(open, [FX[0]], [{ s: 'IEX', value: 500000, sector: 'X' }]); assert.equal(h.lines[0].qty, 0); assert.match(h.lines[0].binding[0], /already held/);
});
test('limits bind and say which one: loss budget, sector, participation, holdings and reserve', () => {
  const loss = B.allocate({ ...open, lossPct: 1 }, FX); assert.ok(loss.lossAtInv <= 100000); assert.ok(loss.lines.some((l) => /remaining loss budget/.test(l.binding.join())));
  const sec = B.allocate({ ...open, sectorPct: 15 }, FX.slice(0, 3).map((x) => ({ ...x, sector: 'Power' }))); assert.equal(sec.lines[0].status, 'full'); assert.match(sec.lines[1].binding[0], /sector limit \(Power\)/); assert.ok(sec.deployed <= 1500000);
  // EVEREADY: Rs 2.86 crore a day. Rs 10 lakh is about 3.5% of a day; a 2% participation cap allows about Rs 5.72 lakh.
  const ev = { ...FX[7], adv: 2.86 }, full = B.allocate(open, [ev]); assert.ok(Math.abs(full.lines[0].advShare - 999822.6 / 2.86e7) < 1e-9); assert.ok(Math.abs(full.lines[0].advShare - 0.035) < 0.0005);
  const part = B.allocate({ ...open, partPct: 2 }, [ev]); assert.equal(part.lines[0].qty, Math.floor(2.86e7 * 0.02 / 306.6)); assert.match(part.lines[0].binding[0], /participation cap/); assert.ok(Math.abs(part.lines[0].exitDays - 1) < 0.001);
  const held = B.allocate({ ...open, reserved: 2000000 }, FX, [{ s: 'ABC', value: 3000000, sector: 'Banks' }], [{ s: 'DEF', value: 1000000 }]); assert.equal(held.cashStart, 4000000); assert.ok(held.deployed <= 4000000);
});
test('missing inputs give an incomplete assessment, never a clearance', () => {
  const noAdv = B.allocate(open, [{ ...FX[0], adv: null }]); assert.equal(noAdv.complete, false); assert.match(noAdv.lines[0].notes.join(), /liquidity cannot be assessed/);
  const noSec = B.allocate(open, [{ ...FX[0], sector: '' }]); assert.equal(noSec.diversified, null); assert.ok(noSec.warnings.some((w) => /diversification/.test(w)));
  const bad = B.allocate(open, [{ s: 'X', dir: 1, ref: 100, inv: -5, adv: 10, sector: 'S' }, { s: 'Y', dir: 1, ref: 100, inv: 120, adv: 10, sector: 'S' }, { s: 'Z', dir: -1, ref: 100, inv: 110, adv: 10, sector: 'S' }]);
  assert.deepEqual(bad.lines.map((l) => l.qty), [0, 0, 0]); assert.equal(bad.complete, false); assert.match(bad.lines[2].binding[0], /short cannot be carried overnight/);
  assert.equal(B.allocate({ ...open, capital: 0 }, FX).deployed, 0); assert.equal(B.allocate({ ...open, lossPct: null }, FX).complete, false);
});
test('costs and lots: entry charges come out of cash and quantities respect the lot', () => {
  const r = B.allocate({ ...open, slip: 0.2, cost: 0.25 }, [FX[7]]); // unit cost 306.60 x (1 + 0.2% + 0.125%) = 307.59645 -> 3,251 shares
  assert.equal(r.lines[0].qty, 3251); assert.ok(Math.abs(r.lines[0].lossAtInv - 3251 * (5.5 + 306.6 * 0.0065)) < 0.01);
  assert.equal(B.allocate(open, [{ ...FX[0], lot: 3750 }]).lines[0].qty, 7500);
});

// ---------- existing holdings (v2, 24 Dec 2026). All holdings below are SYNTHETIC. Expected figures are worked by hand in the comments. ----------
// Reported defect: Rs 1 crore capital, Rs 95 lakh of holdings, no setup added -> every loss scenario showed 0.
test('reported defect: holdings with no invalidation give UNKNOWN risk, never zero', () => {
  const r = B.allocate({ ...open, lossPct: 5 }, [], [{ s: 'HELD', value: 9500000, sector: '' }]);
  assert.equal(r.cashStart, 500000); assert.equal(r.exposurePct, 0.95);
  assert.equal(r.existingTotals.lossAtInv, null); assert.equal(r.existingTotals.lossBeyond, null); assert.equal(r.existingTotals.lossStress, null);
  assert.equal(r.combined.lossAtInv, null); assert.equal(r.combined.lossBeyond, null);
  assert.equal(r.existingTotals.lossNoFill, 9500000); assert.equal(r.combined.lossNoFill, 9500000); // a total loss of what is held is always known
  assert.equal(r.complete, false); assert.ok(r.warnings.some((w) => /Existing portfolio risk unknown — assessment incomplete/.test(w)));
  assert.equal(r.diversified, null); // an unknown sector is never counted as diversification
  assert.equal(r.proposed.lossAtInv, 0); // nothing proposed: that zero is about the proposal only
});
// H1: 1,000 shares at 500, bought at 400, invalidation 450, stress fall 20%. Value 5,00,000. At invalidation 1,000 x 50 = 50,000.
//     Beyond (0.95 x 450 = 427.5): 1,000 x 72.5 = 72,500. Stress 20% of 5,00,000 = 1,00,000. Unrealised gain 1,000 x 100 = 1,00,000.
// H2: 200 shares at 2,500, invalidation 2,300, stress fall 30%. Value 5,00,000. At invalidation 200 x 200 = 40,000.
//     Beyond (0.95 x 2,300 = 2,185): 200 x 315 = 63,000. Stress 1,50,000.
const H1 = { s: 'HONE', qty: 1000, price: 500, avg: 400, inv: 450, stressPct: 20, sector: 'A', adv: 10 }, H2 = { s: 'HTWO', qty: 200, price: 2500, inv: 2300, stressPct: 30, sector: 'B', adv: 0.5 };
test('existing, proposed and combined risk are three separate figures', () => {
  const r = B.allocate(open, [FX[0]], [H1, H2]);
  assert.deepEqual([r.existingTotals.value, r.existingTotals.lossAtInv, r.existingTotals.lossBeyond, r.existingTotals.lossStress], [1000000, 90000, 135500, 250000]);
  assert.equal(r.existing.lines[0].pnl, 100000);
  // proposed: IEX 9,292 shares, 9,292 x (107.61 - 99.50) = 75,358.12
  assert.equal(r.proposed.lossAtInv, 75358); assert.equal(r.combined.lossAtInv, 165358); assert.equal(r.combined.value, 1000000 + 999912);
  assert.equal(r.cashStart, 9000000); assert.equal(r.complete, true);
});
test('existing loss uses up the loss budget before anything new is sized', () => {
  // budget 1% of 1 crore = 1,00,000; existing 90,000 leaves 10,000; IEX risks 8.11 a share -> floor(10,000 / 8.11) = 1,233 shares
  const r = B.allocate({ ...open, lossPct: 1 }, [FX[0]], [H1, H2]);
  assert.equal(r.lines[0].qty, 1233); assert.match(r.lines[0].binding[0], /loss budget/);
  const over = B.allocate({ ...open, lossPct: 0.5 }, [FX[0]], [H1, H2]); // budget 50,000 < existing 90,000
  assert.equal(over.lines[0].qty, 0); assert.ok(over.warnings.some((w) => /already uses more than your whole loss budget/.test(w)));
});
test('one holding without an invalidation makes the combined figure unknown, with the known part kept apart', () => {
  const r = B.allocate(open, [FX[0]], [H1, { ...H2, inv: undefined }]);
  assert.equal(r.existingTotals.lossAtInv, null); assert.equal(r.existingTotals.knownAtInv, 50000); assert.equal(r.existingTotals.unknownInv, 1);
  assert.equal(r.combined.lossAtInv, null); assert.equal(r.combined.atLeastAtInv, 125358); assert.equal(r.existingTotals.lossStress, 250000); assert.equal(r.complete, false);
});
test('existing positions that already break a limit are warned about; exit days keep their precision', () => {
  // HTWO: 5,00,000 against 0.5 crore a day at a 5% cap = 5,00,000 / 2,50,000 = 2 days. HONE: 5,00,000 / (10 crore x 5% = 50,00,000) = 0.1 day.
  const r = B.allocate({ ...open, perName: 400000, sectorPct: 4, partPct: 5 }, [], [H1, H2]);
  assert.equal(r.existing.lines[1].exitDays, 2); assert.ok(Math.abs(r.existing.lines[0].exitDays - 0.1) < 1e-12);
  assert.ok(r.warnings.some((w) => /HONE: the holding .* above your per-stock limit/.test(w))); assert.ok(r.warnings.some((w) => /Existing holdings in A \(5\.0% of capital\) are already above your sector limit/.test(w)));
  assert.ok(r.warnings.some((w) => /HTWO: this holding is larger than your participation cap/.test(w)));
  // a small position in a liquid stock: 10,000 / (1,000 crore x 5%) = 0.00002 days. Positive, and must stay positive.
  const tiny = B.allocate({ ...open, partPct: 5 }, [], [{ s: 'TINY', qty: 10, price: 1000, inv: 900, sector: 'A', adv: 1000 }]).existing.lines[0].exitDays;
  assert.ok(tiny > 0 && tiny < 0.001);
});
test('a price at or below the holding\'s invalidation is not treated as a known bound', () => {
  const r = B.allocate(open, [], [{ ...H1, inv: 520 }]); assert.equal(r.existingTotals.lossAtInv, null); assert.match(r.existing.lines[0].notes[0], /at or below your invalidation/);
});
test('cash and sector restrictions still work with detailed holdings', () => {
  const r = B.allocate({ ...open, sectorPct: 10 }, [{ ...FX[0], sector: 'A' }], [H1]); // sector A limit 10,00,000, 5,00,000 used -> 5,00,000 / 107.61 = 4,646 shares
  assert.equal(r.lines[0].qty, 4646); assert.match(r.lines[0].binding[0], /sector limit/);
});
