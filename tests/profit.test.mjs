// Profitability classification. Fictional companies only; expected results follow the written truth table, worked by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/profit.js';
const P = globalThis.WFProfit, near = (a, b, e = 0.005) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const yrs = (...ni) => ni.map((v, i) => ({ year: `${2022 + i}-03`, netIncome: v }));
const qs = (...ni) => ni.map((v, i) => ({ period: new Date(Date.UTC(2025, 2 + 3 * i, 30)).toISOString().slice(0, 10), netIncome: v })); // quarters three months apart from Mar 2025
const C = (o) => P.classify({ asOf: '2026-12-24', ...o });

test('loss reduction % follows the stated formula and is never computed across a sign change or from zero', () => {
  near(P.lossReductionPct(-100, -70), 30); near(P.lossReductionPct(-70, -100), -42.857, 0.001);
  assert.equal(P.lossReductionPct(-100, 20), null); assert.equal(P.lossReductionPct(50, -20), null); assert.equal(P.lossReductionPct(0, -20), null); assert.equal(P.lossReductionPct(-100, 0), null);
  near(P.profitChangePct(100, 112), 12); assert.equal(P.profitChangePct(-100, 50), null); assert.equal(P.profitChangePct(0, 50), null);
});
test('truth table, positive earnings: growing, declining, stable, turnaround, trend unknown', () => {
  assert.equal(C({ ttm: 130, annual: yrs(80, 100, 120) }).cat, 'GR'); near(C({ ttm: 130, annual: yrs(80, 100, 120) }).profitChangePct, 20);
  assert.equal(C({ ttm: 70, annual: yrs(120, 100, 80) }).cat, 'DE'); // declining but still profitable stays in the profitable lens
  assert.equal(C({ ttm: 101, annual: yrs(98, 100, 103) }).cat, 'ST'); // +3% is inside the 5% tolerance
  assert.equal(C({ ttm: 40, annual: yrs(-60, -30, 25) }).cat, 'TA'); // year before was a loss, latest year a profit
  assert.equal(C({ ttm: 15, annual: yrs(-60, -30, -5) }).cat, 'TA'); // last full year a loss, trailing year positive
  assert.equal(C({ ttm: 15 }).cat, 'PU'); assert.equal(C({ ttm: 15, annual: yrs(0, 12) }).cat, 'PU'); // no growth figure from a zero base
  for (const c of ['GR', 'DE', 'ST', 'TA', 'PU']) assert.equal(P.inLens({ pfc: c }, 'prof'), true, c);
});
test('truth table, negative earnings: reducing, increasing, flat, new loss, trend unknown', () => {
  const lr = C({ ttm: -60, annual: yrs(-150, -100, -70) }); assert.equal(lr.cat, 'LR'); near(lr.lossReductionPct, 30);
  const li = C({ ttm: -110, annual: yrs(-50, -70, -100) }); assert.equal(li.cat, 'LI'); near(li.lossReductionPct, -42.857, 0.001);
  assert.equal(C({ ttm: -99, annual: yrs(-100, -100, -98) }).cat, 'LP'); // flat losses are not "improving"
  assert.equal(C({ ttm: -20, annual: yrs(60, 40, -10) }).cat, 'NL'); assert.equal(C({ ttm: -20, annual: yrs(60, 40, 10) }).cat, 'NL');
  assert.equal(C({ ttm: -20 }).cat, 'LU');
  for (const c of ['NL', 'LR', 'LI', 'LP', 'LU', 'BE', 'U']) assert.equal(P.inLens({ pfc: c }, 'prof'), false, c);
});
test('unknown, stale and break-even are their own categories and never a loss or a pass', () => {
  const u = C({ annual: [] }); assert.equal(u.cat, 'U'); assert.equal(u.sign, null); assert.match(u.why, /No net profit figure/);
  const stale = C({ annual: [{ year: '2024-03', netIncome: 50 }, { year: '2025-03', netIncome: 60 }], asOf: '2026-12-24', ttm: null }); assert.equal(stale.cat, 'U'); assert.match(stale.why, /stale/);
  assert.equal(C({ ttm: 0, annual: yrs(5, 3, 0) }).cat, 'BE');
  assert.deepEqual(P.coreEligible({ pfc: 'U', pe: 12 })[0], false); assert.deepEqual(P.coreEligible({ pfc: 'LR', pe: null })[0], false); assert.deepEqual(P.coreEligible({ pfc: 'TA' })[0], true);
});
test('eight discrete quarters give a trailing-year comparison; cumulative periods are never added', () => {
  const c = C({ ttm: 70, ttmAsOf: '2026-12-30', quarters: qs(-30, -20, -10, -5, 10, 15, 20, 25) }); // TTM -65 a year ago, +70 now
  assert.equal(c.cat, 'TA'); assert.match(c.basis, /eight discrete quarters/); assert.equal(c.prior, -65); assert.equal(c.qCompared, 4); assert.equal(c.qImproved, 4);
  const gap = C({ ttm: 70, quarters: [...qs(-30, -20, -10, -5, 10, 15, 20), { period: '2027-06-30', netIncome: 25 }] }); // a missing quarter breaks the run: no trailing comparison is invented
  assert.equal(gap.cat, 'PU');
});
test('a single profitable quarter while the trailing year is negative is only an early recovery watch flag', () => {
  const c = C({ ttm: -40, annual: yrs(-80, -70, -60), quarters: qs(-20, -15, -10, 5) });
  assert.ok(c.badges.includes('early-recovery-watch')); assert.notEqual(c.cat, 'TA'); assert.equal(P.inLens({ pfc: c.cat }, 'prof'), false);
});
test('badges are facts that overlap: consistent, one-off, negative net worth, dilution, falling revenue', () => {
  assert.ok(C({ ttm: 130, annual: yrs(80, 100, 120) }).badges.includes('consistent')); assert.ok(!C({ ttm: 130, annual: yrs(-80, 100, 120) }).badges.includes('consistent'));
  assert.ok(C({ ttm: 30, oneOff: true, annual: yrs(20, 25, 28) }).badges.includes('one-off-gain-excluded'));
  const b = C({ ttm: -20, annual: [{ year: '2025-03', netIncome: -30, revenue: 500, equity: 10 }, { year: '2026-03', netIncome: -22, revenue: 450, equity: -5 }], shares: [{ d: '2025-03', v: 100 }, { d: '2026-03', v: 120 }] });
  assert.ok(b.badges.includes('negative-net-worth') && b.badges.includes('dilution-over-10pct') && b.badges.includes('revenue-falling'));
  assert.equal(P.inLens({ pfc: 'GR', pfb: ['consistent'] }, 'cons'), true); assert.equal(P.inLens({ pfc: 'GR', pfb: [] }, 'cons'), false);
});
test('strict screen: the path -500, -350, -200, -80, -10 passes the annual narrowing check only; annual figures alone cannot pass', () => {
  const c = C({ ttm: -8, annual: yrs(-500, -350, -200, -80, -10) }), t = Object.fromEntries(c.strict.tests.map((x) => [x.id, x.res]));
  assert.equal(t.annual, 'pass'); assert.equal(t.ttm, 'na'); assert.equal(t.quarters, 'na'); assert.equal(c.strict.pass, false); assert.ok(!c.badges.includes('strict-improving-losses'));
  assert.equal(c.cat, 'LR'); near(c.lossReductionPct, 87.5);
});
test('strict screen: full evidence passes; a missing cash flow is N/A and blocks the pass; lenders are not screened', () => {
  const full = { ttm: -44, ttmAsOf: '2026-12-30', annual: [{ year: '2024-03', netIncome: -200, revenue: 800, ebit: -150, cfo: -90, debt: 400, equity: 300 }, { year: '2025-03', netIncome: -120, revenue: 900, ebit: -80, cfo: -40, debt: 420, equity: 250 }, { year: '2026-03', netIncome: -60, revenue: 1000, ebit: -30, cfo: -10, debt: 430, equity: 220 }],
    quarters: qs(-30, -25, -20, -15, -14, -12, -10, -8) };
  const c = C(full); assert.deepEqual(c.strict.tests.map((x) => x.res), ['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass']); assert.equal(c.strict.pass, true); assert.ok(c.badges.includes('strict-improving-losses'));
  const noCf = structuredClone(full); for (const a of noCf.annual) delete a.cfo; const d = C(noCf); assert.equal(d.strict.tests.find((x) => x.id === 'cashflow').res, 'na'); assert.equal(d.strict.pass, false);
  const worse = structuredClone(full); worse.annual[2].equity = -10; assert.equal(C(worse).strict.pass, false);
  const bank = C({ ...full, isFinancial: true }); assert.equal(bank.strict.applicable, false); assert.equal(bank.strict.pass, false);
});
test('an unclassified row is admitted only on the legacy rule and is never called verified; legacy lens is kept', () => {
  assert.deepEqual(P.coreEligible({ pe: 14 })[0], true); assert.match(P.coreEligible({ pe: 14 })[1], /legacy rule/); assert.equal(P.coreEligible({ pe: null })[0], false);
  assert.equal(P.inLens({ pe: 14, pfc: 'LR' }, 'legacy'), true); assert.equal(P.inLens({ pe: -3, pfc: 'GR' }, 'legacy'), false); assert.equal(P.inLens({}, 'U'), true);
  assert.equal(P.LENSES.length, 13); assert.equal(P.inLens({ pe: 14 }, 'core'), true); assert.equal(P.inLens({ pfc: 'LR', pe: 14 }, 'core'), false); assert.equal(P.inLens({ pfc: 'TA', pe: null }, 'core'), true);
});
test('later figures do not change an earlier classification: the function only sees what it is given', () => {
  const then = { ttm: -60, annual: yrs(-150, -100, -70) }, a = JSON.stringify(C(then)); C({ ttm: 30, annual: yrs(-150, -100, -70, 30) }); assert.equal(JSON.stringify(C(then)), a);
});
