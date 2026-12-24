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
test('strict screen: full evidence passes; a missing cash flow is N/A and blocks the pass; lenders have their own list and cannot pass without filings', () => {
  const full = { ttm: -44, ttmAsOf: '2026-12-30', annual: [{ year: '2024-03', netIncome: -200, revenue: 800, ebit: -150, cfo: -90, debt: 400, equity: 300 }, { year: '2025-03', netIncome: -120, revenue: 900, ebit: -80, cfo: -40, debt: 420, equity: 250 }, { year: '2026-03', netIncome: -60, revenue: 1000, ebit: -30, cfo: -10, debt: 430, equity: 220 }],
    quarters: qs(-30, -25, -20, -15, -14, -12, -10, -8) };
  const c = C(full); assert.deepEqual(c.strict.tests.map((x) => x.res), ['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass']); assert.equal(c.strict.pass, true); assert.ok(c.badges.includes('strict-improving-losses'));
  const noCf = structuredClone(full); for (const a of noCf.annual) delete a.cfo; const d = C(noCf); assert.equal(d.strict.tests.find((x) => x.id === 'cashflow').res, 'na'); assert.equal(d.strict.pass, false);
  const worse = structuredClone(full); worse.annual[2].equity = -10; assert.equal(C(worse).strict.pass, false);
  // 25 Dec 2026: lenders now get their own list instead of no list. Profit direction is tested; asset quality, capital and provisioning are N/A
  // (they need exchange filings), so a lender can never pass this screen on provider data alone. -200 to -120 is 40%, -120 to -60 is 50%.
  const bank = C({ ...full, isFinancial: true }); assert.equal(bank.strict.applicable, true); assert.equal(bank.strict.lender, true); assert.equal(bank.strict.pass, false);
  assert.deepEqual(bank.strict.tests.map((x) => [x.id, x.res]), [['annual', 'pass'], ['quarters', 'pass'], ['income', 'pass'], ['networth', 'pass'], ['networth-trend', 'fail'], ['npa', 'na'], ['capital', 'na'], ['provisions', 'na'], ['margin', 'na']]);
  assert.ok(!bank.badges.includes('strict-improving-losses'));
});
test('an unclassified row is admitted only on the legacy rule and is never called verified; legacy lens is kept', () => {
  assert.deepEqual(P.coreEligible({ pe: 14 })[0], true); assert.match(P.coreEligible({ pe: 14 })[1], /legacy rule/); assert.equal(P.coreEligible({ pe: null })[0], false);
  assert.equal(P.inLens({ pe: 14, pfc: 'LR' }, 'legacy'), true); assert.equal(P.inLens({ pe: -3, pfc: 'GR' }, 'legacy'), false); assert.equal(P.inLens({}, 'U'), true);
  assert.equal(P.LENSES.length, 13); assert.equal(P.inLens({ pe: 14 }, 'core'), true); assert.equal(P.inLens({ pfc: 'LR', pe: 14 }, 'core'), false); assert.equal(P.inLens({ pfc: 'TA', pe: null }, 'core'), true);
});
test('later figures do not change an earlier classification: the function only sees what it is given', () => {
  const then = { ttm: -60, annual: yrs(-150, -100, -70) }, a = JSON.stringify(C(then)); C({ ttm: 30, annual: yrs(-150, -100, -70, 30) }); assert.equal(JSON.stringify(C(then)), a);
});

test('a turnaround made by a one-off, or with negative net worth, is labelled a turnaround but kept out of the core list', () => {
  const P = globalThis.WFProfit;
  // trailing profit +300 after a loss of -200, but the latest year's operating profit is -50: the profit is not from operations
  const oneOff = P.classify({ asOf: '2026-12-24', ttm: 300, ttmAsOf: '2026-09-30', annual: [{ year: '2025-03-31', netIncome: -200, revenue: 1000, ebit: -80, equity: 500 }, { year: '2026-03-31', netIncome: 300, revenue: 1000, ebit: -50, equity: 800 }], quarters: [] });
  assert.equal(oneOff.cat, 'TA'); assert.ok(oneOff.badges.includes('profit-not-from-operations'));
  const e1 = P.coreEligible({ pfc: oneOff.cat, pfb: oneOff.badges }); assert.equal(e1[0], false); assert.match(e1[1], /did not come from operations/);
  // same turnaround with operating profit +120 and positive net worth: eligible
  const real = P.classify({ asOf: '2026-12-24', ttm: 300, ttmAsOf: '2026-09-30', annual: [{ year: '2025-03-31', netIncome: -200, revenue: 1000, ebit: -80, equity: 500 }, { year: '2026-03-31', netIncome: 300, revenue: 1200, ebit: 120, equity: 800 }], quarters: [] });
  assert.equal(real.cat, 'TA'); assert.equal(real.badges.includes('profit-not-from-operations'), false); assert.equal(P.coreEligible({ pfc: real.cat, pfb: real.badges })[0], true);
  // negative net worth blocks a turnaround; it does not relabel it
  const neg = P.classify({ asOf: '2026-12-24', ttm: 300, ttmAsOf: '2026-09-30', annual: [{ year: '2025-03-31', netIncome: -200, revenue: 1000, ebit: 10, equity: -900 }, { year: '2026-03-31', netIncome: 300, revenue: 1200, ebit: 120, equity: -600 }], quarters: [] });
  assert.equal(neg.cat, 'TA'); assert.equal(P.coreEligible({ pfc: neg.cat, pfb: neg.badges })[0], false);
  // a lender has no operating-profit line: the operating test is not applied to it
  const bank = P.classify({ asOf: '2026-12-24', ttm: 300, ttmAsOf: '2026-09-30', isFinancial: true, annual: [{ year: '2025-03-31', netIncome: 250, revenue: 1000, ebit: 0, equity: 500 }, { year: '2026-03-31', netIncome: 300, revenue: 1200, ebit: 0, equity: 800 }], quarters: [] });
  assert.equal(bank.badges.includes('profit-not-from-operations'), false);
  // an ordinary profitable company with the same flag stays in its category and in the core list, with the badge visible
  assert.equal(P.coreEligible({ pfc: 'GR', pfb: ['profit-not-from-operations'] })[0], true);
});

test('cash view: burn, runway and financing dependence come only from supplied figures', () => {
  const V = globalThis.WFProfit.cashView, yr = (cfo, debt) => ({ year: '2026-03', netIncome: -1, cfo, debt });
  // free cash flow -200 with 150 of cash: 150 / 200 = 0.75 years
  const a = V({ fcf: -200, cash: 150, annual: [{ year: '2025-03', debt: 100 }, yr(-120, 160)] }); assert.equal(a.burn, 200); assert.equal(a.runwayYears, 0.75); assert.match(a.state, /under one year.*depends on new financing; debt rose/);
  const b = V({ fcf: 50, cash: 10, annual: [yr(80, 0)] }); assert.equal(b.burn, 0); assert.equal(b.runwayYears, null); assert.match(b.state, /Not burning cash/);
  // no free cash flow: operating cash flow is used and the basis says so; no cash balance means the runway is unknown, not zero
  const c = V({ annual: [yr(-100, null)] }); assert.equal(c.burn, 100); assert.equal(c.runwayYears, null); assert.match(c.basis, /operating cash flow/); assert.match(c.state, /runway is unknown/);
  const d = V({ annual: [{ year: '2026-03' }] }); assert.equal(d.burn, null); assert.match(d.state, /^Unknown/);
  // 500 of cash against a burn of 200 is 2.5 years
  assert.match(V({ fcf: -200, cash: 500, annual: [yr(-1, 1)] }).state, /two years or more/);
});
