// SYNTHETIC signals and candles run through the real research code, shared by the suites that need the daily accounts.
const path = require('path');
module.exports = async () => {
  const { buildExitResearch } = await import(path.join(__dirname, '../../scripts/exit-research.mjs')), { buildBooks } = await import(path.join(__dirname, '../../public/exit-books.mjs')); await import(path.join(__dirname, '../../public/basket.js')); await import(path.join(__dirname, '../../public/calendar.js'));
  const D = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-11', '2027-01-12'], B = (a) => a.map(([o, h, l, c], i) => ({ d: D[i], o, h, l, c }));
  const bars = { WICK: B([[100, 101, 99.5, 100], [100, 101, 99, 100.5], [100, 100.5, 97, 99], [99, 100, 98.5, 99.5], [99.5, 100, 96.5, 97], [94, 95, 93, 94.5], [94, 96, 93.5, 95]]), DEEP: B([[100, 101, 99.5, 100], [100, 101, 99, 100], [96, 97, 88, 90], [90, 91, 84, 85], [85, 90, 85, 89], [89, 92, 88, 91], [91, 92, 90, 91]]), GOOD: B([[50, 50.5, 49.5, 50], [50, 52, 49.9, 51], [51, 56, 50.9, 55], [55, 56, 54, 55], [55, 56, 54, 55], [55, 56, 54, 55], [55, 56, 54, 55]]) };
  const SIG = [{ s: 'WICK', d: D[0], k: 'CONF', sd: 1, p: 100, inv: 98, t1: 125, o: 'I', tf: 'D', sc: 80, cf: 'L', sec: 'Industrials', adv: 40, rg: 'U', mc: 6000 }, { s: 'DEEP', d: D[0], k: 'DEV', sd: 1, p: 100, inv: 98, t1: 130, o: 'I', tf: 'W', sc: 70, cf: 'M', adv: 20, mc: 900 }, { s: 'GOOD', d: D[0], k: 'DEV', sd: 1, p: 50, inv: 48, t1: 55, o: 'T', tf: 'W', sc: 60, cf: 'H', sec: 'Energy', adv: 0.2 }];
  const X = buildExitResearch(SIG, (s) => bars[s] || null, '2027-01-12T10:20:00Z'), PATHS = X.paths; delete X.paths;
  const BK = buildBooks(X, PATHS, { allocate: globalThis.WFBasket.allocate, switches: {}, built: '2027-01-12T10:25:00Z' }), base = D[0], ix = Object.fromEntries(D.map((d, i) => [d, 1000 + i * 2]));
  const { TRI_SPEC } = await import(path.join(__dirname, '../../public/benchmark.mjs'));
  BK.benchmark = { base, price: { name: 'Nifty 500 (price index)', values: ix }, others: { 'Nifty 50 (price index)': null }, tri: { status: 'pending', spec: TRI_SPEC, reasons: [TRI_SPEC.pending], values: null } };
  return { X, PATHS, BK, SIG, D };
};
