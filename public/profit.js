// WaveFolio profitability classification: earnings SIGN and TRAJECTORY, kept as two dimensions.
// One mutually exclusive primary category per company (for totals) plus overlapping factual badges (for filters).
// Research assumptions, versioned and frozen before any test of them. Figures come from the data provider's annual and
// quarterly statements, not from exchange filings: no filing time, audit status or restatement history is known here, and
// the output says so. A missing figure is "unknown", never a loss and never a pass. Runs at the daily build and in the browser.
(function (root) {
  const VERSION = 'profitability v1 (24 Dec 2026)';
  const RULES = {
    version: VERSION,
    source: 'Data provider statements (annual and quarterly net income, revenue, operating profit, cash flow, debt, equity). Not exchange filings: filing time, audit status, restatements and the consolidated or standalone basis are not available and are shown as unknown.',
    comparison: 'Trailing twelve months against the trailing twelve months a year earlier when eight discrete quarters exist; otherwise the latest financial year against the year before it, and the label says which was used.',
    tolerancePct: 5, // a change in positive profit within +/- 5% is "stable", not growing or declining
    staleMonths: 18, // latest statement older than this = stale = unknown
    order: ['unknown sign -> Insufficient data', 'zero -> Break-even', 'positive: prior negative -> Recent turnaround; then Growing / Declining / Stable; else Profitable, trend unknown',
      'negative: prior positive or zero -> New loss; else Losses reducing / Losses increasing / Persistent or mixed losses; else Loss-making, trend unknown'],
    strict: 'Strict improving-losses screen: at least 20% narrowing in each of the last two annual comparisons over three loss years, trailing twelve months still negative and narrower than a year earlier, three of the latest four quarters better than the same quarter a year earlier, revenue not falling, operating margin improving, operating cash flow positive or improving, debt to revenue stable or falling, positive net worth. Any test that cannot be run is N/A and the screen is not passed. Not applied to lenders.',
  };
  const CATS = { // code: [label, lens group, shown in the investor default?]
    U: ['Insufficient data', 'unknown', false], BE: ['Break-even', 'breakeven', false],
    TA: ['Recent turnaround', 'turnaround', true], GR: ['Profitable and growing', 'profitable', true], DE: ['Profitable and declining', 'profitable', true], ST: ['Profitable, stable', 'profitable', true], PU: ['Profitable, trend unknown', 'profitable', true],
    NL: ['New loss', 'loss', false], LR: ['Losses reducing', 'loss', false], LI: ['Losses increasing', 'loss', false], LP: ['Persistent or mixed losses', 'loss', false], LU: ['Loss-making, trend unknown', 'loss', false],
  };
  const LENSES = [['all', 'All companies'], ['core', 'Core list: verified profitable or recent turnaround'], ['prof', 'All profitable'], ['cons', 'Consistently profitable'], ['GR', 'Growing profitable'], ['DE', 'Declining profitable'], ['TA', 'Recent turnaround'], ['LR', 'Losses reducing'], ['LI', 'Losses increasing'], ['LP', 'Persistent or mixed losses'], ['BE', 'Break-even'], ['U', 'Insufficient data'], ['legacy', 'Legacy: trailing PE above 0']];
  const ok = (v) => typeof v === 'number' && isFinite(v);
  const sgn = (v) => (!ok(v) ? null : v > 0 ? 1 : v < 0 ? -1 : 0);

  // Loss reduction % = 100 x (|prior loss| - |current loss|) / |prior loss|. Only defined when BOTH periods are losses.
  // -100 -> -70 gives +30; -70 -> -100 gives -42.86. Never computed across a sign change or from a zero base.
  function lossReductionPct(prior, cur) { return ok(prior) && ok(cur) && prior < 0 && cur < 0 ? (100 * (Math.abs(prior) - Math.abs(cur))) / Math.abs(prior) : null; }
  // Change in profit, only when both periods are positive.
  function profitChangePct(prior, cur) { return ok(prior) && ok(cur) && prior > 0 && cur > 0 ? 100 * (cur / prior - 1) : null; }
  const monthsBetween = (a, b) => { const x = new Date(a), y = new Date(b); return isNaN(x) || isNaN(y) ? null : (y.getFullYear() - x.getFullYear()) * 12 + y.getMonth() - x.getMonth(); };
  // Discrete quarters, oldest first: [{ period: 'YYYY-MM-DD', netIncome }]. Returns the TTM ending at index i, or null unless four consecutive quarters exist.
  function ttmAt(q, i) { if (i < 3) return null; let s = 0; for (let k = i - 3; k <= i; k++) { if (!ok(q[k].netIncome)) return null; if (k > i - 3) { const m = monthsBetween(q[k - 1].period, q[k].period); if (m == null || m < 2 || m > 4) return null; } s += q[k].netIncome; } return s; }

  // fin: { asOf (today, 'YYYY-MM-DD'), ttm, ttmAsOf, annual: [{ year: 'YYYY-MM', netIncome, revenue, ebit, cfo, equity, debt }] oldest first,
  //        quarters: [{ period, netIncome, revenue }] oldest first, isFinancial, oneOff, shares: [{ d, v }] }
  function classify(fin) {
    fin = fin || {};
    const A = (fin.annual || []).filter((x) => x && x.year), Q = (fin.quarters || []).filter((x) => x && x.period);
    const out = { v: VERSION, cat: 'U', sign: null, basis: null, cur: null, prior: null, curAsOf: null, lossReductionPct: null, profitChangePct: null, badges: [], why: null, qImproved: null, qCompared: 0, strict: null, unknown: ['filing time', 'audit status', 'restatements', 'consolidated or standalone basis'] };
    const lastA = A[A.length - 1], prevA = A[A.length - 2], qi = Q.length - 1;
    // current earnings: provider TTM, else four discrete quarters, else the latest financial year
    let cur = ok(fin.ttm) ? fin.ttm : null, curAsOf = fin.ttmAsOf || null, curKind = 'ttm';
    if (cur == null && qi >= 3 && ttmAt(Q, qi) != null) { cur = ttmAt(Q, qi); curAsOf = Q[qi].period; }
    if (cur == null && lastA && ok(lastA.netIncome)) { cur = lastA.netIncome; curAsOf = lastA.year; curKind = 'annual'; }
    if (cur == null) { out.why = 'No net profit figure is available for the trailing twelve months or the latest financial year.'; return out; }
    if (fin.asOf && curAsOf) { const age = monthsBetween(curAsOf.length === 7 ? curAsOf + '-28' : curAsOf, fin.asOf); if (age != null && age > RULES.staleMonths) { out.why = `Latest statement is ${age} months old (limit ${RULES.staleMonths}): stale.`; out.curAsOf = curAsOf; return out; } }
    out.cur = cur; out.curAsOf = curAsOf; const signNow = sgn(cur); out.sign = signNow;
    // trend: (a) trailing year against the trailing year before it when eight discrete quarters exist, else (b) full financial years
    let tc = null, tp = null; // trend current, trend prior
    if (qi >= 7 && ttmAt(Q, qi) != null && ttmAt(Q, qi - 4) != null) { tc = ttmAt(Q, qi); tp = ttmAt(Q, qi - 4); out.basis = 'Trailing twelve months against a year earlier (eight discrete quarters)'; }
    else if (lastA && prevA && ok(lastA.netIncome) && ok(prevA.netIncome)) { tc = lastA.netIncome; tp = prevA.netIncome; out.basis = 'Latest financial year (' + lastA.year + ') against the year before; the sign is from the trailing twelve months'; }
    out.trendCur = tc; out.prior = tp;
    const tol = RULES.tolerancePct;
    if (signNow === 0) out.cat = 'BE';
    else if (signNow > 0) {
      if (tc == null) out.cat = 'PU';
      else if (tc <= 0) out.cat = 'TA'; // the last full period was a loss or nil and the trailing year is now positive
      else if (tp < 0) out.cat = 'TA';
      else if (tp === 0) out.cat = 'PU'; // no growth figure from a zero base
      else { const ch = profitChangePct(tp, tc); out.profitChangePct = ch; out.cat = ch > tol ? 'GR' : ch < -tol ? 'DE' : 'ST'; }
    } else {
      if (tc == null) out.cat = 'LU';
      else if (tc >= 0) out.cat = 'NL'; // the last full period was not a loss; the trailing year is
      else if (tp >= 0) out.cat = 'NL';
      else { const lr = lossReductionPct(tp, tc); out.lossReductionPct = lr; out.cat = lr > tol ? 'LR' : lr < -tol ? 'LI' : 'LP'; }
    }
    // quarters against the same quarter a year earlier (seasonal businesses compare year on year)
    const pairs = []; for (let i = Q.length - 1; i >= 4 && pairs.length < 4; i--) { const a = Q[i], b = Q[i - 4]; if (ok(a.netIncome) && ok(b.netIncome) && monthsBetween(b.period, a.period) === 12) pairs.push([b.netIncome, a.netIncome, a.period]); }
    out.qCompared = pairs.length; out.qImproved = pairs.length ? pairs.filter(([b, a]) => a > b).length : null;
    // badges: facts that can overlap
    const last3 = A.slice(-3);
    if (last3.length === 3 && last3.every((x) => ok(x.netIncome) && x.netIncome > 0) && signNow > 0) out.badges.push('consistent');
    if (signNow < 0 && Q.length && ok(Q[qi].netIncome) && Q[qi].netIncome > 0) out.badges.push('early-recovery-watch'); // one profitable quarter while the trailing year is still a loss
    if (fin.oneOff) out.badges.push('one-off-gain-excluded');
    // a net profit while the latest year's operating profit is zero or negative did not come from the business itself (a waiver, a sale, a tax credit): flagged, never guessed at
    if (signNow > 0 && !fin.isFinancial && lastA && ok(lastA.ebit) && lastA.ebit <= 0) out.badges.push('profit-not-from-operations');
    { const eq = lastA && lastA.equity; if (ok(eq) && eq <= 0) out.badges.push('negative-net-worth'); }
    { const sh = fin.shares || []; if (sh.length >= 2 && ok(sh[sh.length - 1].v) && ok(sh[sh.length - 2].v) && sh[sh.length - 2].v > 0 && sh[sh.length - 1].v / sh[sh.length - 2].v > 1.1) out.badges.push('dilution-over-10pct'); }
    if (lastA && prevA && ok(lastA.revenue) && ok(prevA.revenue) && lastA.revenue < prevA.revenue) out.badges.push('revenue-falling');
    out.cash = cashView(fin);
    out.strict = strictScreen(fin, out);
    if (out.strict.pass) out.badges.push('strict-improving-losses');
    return out;
  }

  // The stricter opt-in screen. Every test is listed with pass / fail / N/A and its measured figures. One N/A = not passed.
  // Rupee amounts in test details: crores with Indian grouping once the figure is that large, the plain figure otherwise.
  const rs = (v) => (v < 0 ? '\u2212' : '') + '\u20b9' + (Math.abs(v) >= 1e7 ? Math.round(Math.abs(v) / 1e7).toLocaleString('en-IN') + ' Cr' : Math.abs(v).toLocaleString('en-IN'));
  function strictScreen(fin, c) {
    const A = (fin.annual || []).filter((x) => x && x.year), tests = [], add = (id, label, res, detail) => tests.push({ id, label, res, detail });
    if (fin.isFinancial) return lenderScreen(fin, c);
    const a3 = A.slice(-3);
    if (a3.length < 3 || !a3.every((x) => ok(x.netIncome))) add('annual', 'At least 20% narrower loss in each of the last two annual comparisons', 'na', 'Three comparable financial years are not available');
    else if (!a3.every((x) => x.netIncome < 0)) add('annual', 'At least 20% narrower loss in each of the last two annual comparisons', 'fail', 'Not all three years are losses: ' + a3.map((x) => rs(x.netIncome)).join(', '));
    else { const r1 = lossReductionPct(a3[0].netIncome, a3[1].netIncome), r2 = lossReductionPct(a3[1].netIncome, a3[2].netIncome); add('annual', 'At least 20% narrower loss in each of the last two annual comparisons', r1 >= 20 && r2 >= 20 ? 'pass' : 'fail', `${r1.toFixed(1)}% then ${r2.toFixed(1)}%`); }
    const Q = (fin.quarters || []).filter((x) => x && x.period), qi = Q.length - 1, t0 = qi >= 7 ? ttmAt(Q, qi) : null, t1 = qi >= 7 ? ttmAt(Q, qi - 4) : null;
    if (t0 == null || t1 == null) add('ttm', 'Trailing twelve months still a loss and narrower than a year earlier', 'na', 'Eight discrete quarters are not available');
    else add('ttm', 'Trailing twelve months still a loss and narrower than a year earlier', t0 < 0 && t1 < 0 && Math.abs(t0) < Math.abs(t1) ? 'pass' : 'fail', `${rs(t1)} to ${rs(t0)}`);
    if (c.qCompared < 4) add('quarters', 'Three of the latest four quarters better than the same quarter a year earlier', 'na', `${c.qCompared} of 4 quarter pairs available`);
    else add('quarters', 'Three of the latest four quarters better than the same quarter a year earlier', c.qImproved >= 3 ? 'pass' : 'fail', `${c.qImproved} of 4 improved`);
    const L = A[A.length - 1], P = A[A.length - 2], both = (k) => L && P && ok(L[k]) && ok(P[k]);
    add('revenue', 'Revenue not falling', both('revenue') ? (L.revenue >= P.revenue ? 'pass' : 'fail') : 'na', both('revenue') ? `${rs(P.revenue)} to ${rs(L.revenue)}` : 'Revenue for two years is not available');
    { const have = both('revenue') && both('ebit') && L.revenue > 0 && P.revenue > 0; add('margin', 'Operating margin improving', have ? (L.ebit / L.revenue > P.ebit / P.revenue ? 'pass' : 'fail') : 'na', have ? `${(100 * P.ebit / P.revenue).toFixed(1)}% to ${(100 * L.ebit / L.revenue).toFixed(1)}%` : 'Operating profit or revenue is not available, or revenue is zero'); }
    add('cashflow', 'Operating cash flow positive or improving', L && ok(L.cfo) ? (L.cfo > 0 || (P && ok(P.cfo) && L.cfo > P.cfo) ? 'pass' : (P && ok(P.cfo) ? 'fail' : 'na')) : 'na', L && ok(L.cfo) ? `${P && ok(P.cfo) ? rs(P.cfo) + ' to ' : ''}${rs(L.cfo)}` : 'Operating cash flow is not available');
    { const have = both('debt') && both('revenue') && L.revenue > 0 && P.revenue > 0; add('debt', 'Debt stable or falling relative to revenue', have ? (L.debt / L.revenue <= P.debt / P.revenue * 1.02 ? 'pass' : 'fail') : 'na', have ? `${(L.debt / L.revenue).toFixed(2)} from ${(P.debt / P.revenue).toFixed(2)} times revenue` : 'Debt or revenue is not available, or revenue is zero'); }
    add('networth', 'Positive net worth', L && ok(L.equity) ? (L.equity > 0 ? 'pass' : 'fail') : 'na', L && ok(L.equity) ? rs(L.equity) : 'Net worth is not available');
    return { pass: tests.every((t) => t.res === 'pass'), applicable: true, tests };
  }

  // Banks and lenders: their own list of tests. Profit direction can be read from the provider's statements; asset quality, capital
  // and provisioning cannot (they need exchange filings), so those tests are listed as N/A and the screen cannot pass until they are sourced.
  function lenderScreen(fin, c) {
    const A = (fin.annual || []).filter((x) => x && x.year), tests = [], add = (id, label, res, detail) => tests.push({ id, label, res, detail }), a3 = A.slice(-3);
    const T1 = 'At least 20% narrower loss in each of the last two annual comparisons';
    if (a3.length < 3 || !a3.every((x) => ok(x.netIncome))) add('annual', T1, 'na', 'Three comparable financial years are not available');
    else if (!a3.every((x) => x.netIncome < 0)) add('annual', T1, 'fail', 'Not all three years are losses: ' + a3.map((x) => rs(x.netIncome)).join(', '));
    else { const r1 = lossReductionPct(a3[0].netIncome, a3[1].netIncome), r2 = lossReductionPct(a3[1].netIncome, a3[2].netIncome); add('annual', T1, r1 >= 20 && r2 >= 20 ? 'pass' : 'fail', `${r1.toFixed(1)}% then ${r2.toFixed(1)}%`); }
    if (c.qCompared < 4) add('quarters', 'Three of the latest four quarters better than the same quarter a year earlier', 'na', `${c.qCompared} of 4 quarter pairs available`);
    else add('quarters', 'Three of the latest four quarters better than the same quarter a year earlier', c.qImproved >= 3 ? 'pass' : 'fail', `${c.qImproved} of 4 improved`);
    const L = A[A.length - 1], P = A[A.length - 2], both = (k) => L && P && ok(L[k]) && ok(P[k]);
    add('income', 'Total income not falling', both('revenue') ? (L.revenue >= P.revenue ? 'pass' : 'fail') : 'na', both('revenue') ? `${rs(P.revenue)} to ${rs(L.revenue)}` : 'Income for two years is not available');
    add('networth', 'Positive net worth', L && ok(L.equity) ? (L.equity > 0 ? 'pass' : 'fail') : 'na', L && ok(L.equity) ? rs(L.equity) : 'Net worth is not available');
    add('networth-trend', 'Net worth not shrinking', both('equity') ? (L.equity >= P.equity ? 'pass' : 'fail') : 'na', both('equity') ? `${P.equity} to ${L.equity}` : 'Net worth for two years is not available');
    const NEED = 'Needs the company\'s exchange filings; no verified source is connected';
    add('npa', 'Gross and net bad loans (NPA) falling', 'na', NEED); add('capital', 'Capital adequacy above the regulatory minimum with a margin', 'na', NEED); add('provisions', 'Provision coverage stable or rising', 'na', NEED); add('margin', 'Net interest margin stable or rising', 'na', NEED);
    return { pass: false, applicable: true, lender: true, why: 'Lender criteria: asset quality, capital and provisioning are not available from the data provider, so this screen cannot be passed yet.', tests };
  }
  // Cash position of the latest financial year, for loss-makers above all: how long the cash lasts at the current burn, and whether
  // interest is covered. Every figure is from the provider's statements; a missing input gives "unknown", never a zero.
  function cashView(fin) {
    const A = ((fin && fin.annual) || []).filter((x) => x && x.year), L = A[A.length - 1] || {}, P = A[A.length - 2] || {};
    const fcf = ok(fin && fin.fcf) ? fin.fcf : null, cfo = ok(L.cfo) ? L.cfo : null, cash = ok(fin && fin.cash) ? fin.cash : null, flow = fcf != null ? fcf : cfo;
    const burn = flow == null ? null : flow < 0 ? -flow : 0;
    const out = { cfo, fcf, cash, basis: fcf != null ? 'free cash flow' : cfo != null ? 'operating cash flow (free cash flow not supplied)' : null, burn, runwayYears: burn > 0 && cash != null ? cash / burn : null, interestCover: ok(fin && fin.interestCover) ? fin.interestCover : null,
      debtChange: ok(L.debt) && ok(P.debt) ? L.debt - P.debt : null, state: null };
    out.state = burn == null ? 'Unknown: no cash-flow figure' : burn === 0 ? 'Not burning cash in the latest year' : out.runwayYears == null ? 'Burning cash; cash balance unknown, so the runway is unknown' : out.runwayYears < 1 ? 'Burning cash: under one year of cash at this rate, so it depends on new financing' : out.runwayYears < 2 ? 'Burning cash: one to two years of cash at this rate' : 'Burning cash: two years or more of cash at this rate';
    if (burn > 0 && out.debtChange > 0) out.state += '; debt rose in the year';
    return out;
  }

  // Lens test on a list row. Row fields written by the build: pfc (category code), pfb (badge list). A row the build has not
  // classified yet (no pfc) is judged only by the legacy rule and is never called verified.
  const inLens = (row, lens) => {
    if (!lens || lens === 'all') return true;
    if (lens === 'legacy') return row.pe > 0;
    if (lens === 'core') return coreEligible(row)[0];
    const c = row.pfc; if (!c) return lens === 'U';
    if (lens === 'prof') return !!(CATS[c] && CATS[c][2]);
    if (lens === 'cons') return (row.pfb || []).includes('consistent');
    return c === lens;
  };
  // Core eligibility for the investor default: verified profitable or a recent turnaround. Returns [eligible, reason].
  const TA_BLOCK = [['profit-not-from-operations', 'the profit did not come from operations (operating profit was zero or negative)'], ['one-off-gain-excluded', 'a one-off gain is in the trailing profit'], ['negative-net-worth', 'net worth is negative']];
  const coreEligible = (row) => {
    if (!row.pfc) return [row.pe > 0, row.pe > 0 ? 'Not yet classified: admitted on the legacy rule (trailing PE above 0) until the next refresh' : 'Not yet classified and no positive trailing PE'];
    const c = CATS[row.pfc], b = row.pfb || [];
    if (row.pfc === 'TA') { const w = TA_BLOCK.filter(([k]) => b.includes(k)).map(([, t]) => t); if (w.length) return [false, 'Recent turnaround, but outside the core list until it is supported: ' + w.join('; ')]; }
    return c && c[2] ? [true, c[0]] : [false, (c ? c[0] : 'Unknown') + ': outside the core list by rule (loss-making, break-even or unknown earnings are research-only)'];
  };
  // Shape the provider's fundamentals answer (the /api/fund object) into the classifier's input. Used by the build and the stock page.
  const fromFund = (f, asOf) => ({ asOf, ttm: ok(f.ttmNetIncome) ? f.ttmNetIncome : null, ttmAsOf: f.ttmAsOf || null, annual: (f.history || []).map((h) => ({ year: h.year, netIncome: h.netIncome, revenue: h.revenue, ebit: h.ebit, cfo: h.cfo, equity: h.equity, debt: h.debt })),
    quarters: (f.quarters || []).map((q) => ({ period: q.period, netIncome: q.netIncome, revenue: q.revenue })), isFinancial: !!f.isFinancial, oneOff: !!f.peExOneOff, shares: f.sharesHist || [],
    cash: ok(f.cash) ? f.cash : null, fcf: ok(f.fcf) ? f.fcf : null, interestCover: ok(f.interestCoverage) ? f.interestCoverage : null });
  const api = { VERSION, RULES, CATS, LENSES, classify, fromFund, strictScreen, lenderScreen, cashView, lossReductionPct, profitChangePct, inLens, coreEligible, label: (c) => (CATS[c] ? CATS[c][0] : 'Not classified yet') };
  root.WFProfit = api; if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
