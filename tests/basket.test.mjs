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
