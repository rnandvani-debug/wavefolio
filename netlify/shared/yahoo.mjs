// Yahoo Finance data layer. Swap this file for a licensed vendor later; the rest of the site only uses
// getChart() and getFundamentals().
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];

async function yget(path) {
  let last;
  for (const h of HOSTS) {
    try {
      const r = await fetch(h + path, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (r.ok) return await r.json();
      last = new Error(`Yahoo ${r.status} for ${path}`);
    } catch (e) { last = e; }
  }
  throw last;
}

export const ySymbol = (s) => {
  s = String(s || '').trim().toUpperCase();
  if (!s) return s;
  if (s.startsWith('^') || s.endsWith('.NS') || s.endsWith('.BO')) return s;
  return s + '.NS';
};

const RANGE = { '1d': '5y', '1wk': '15y', '1mo': 'max' };

export async function getChart(symbol, interval = '1d') {
  const sym = ySymbol(symbol);
  const range = RANGE[interval] || '5y';
  const j = await yget(`/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false&events=div%2Csplit`);
  const r = j?.chart?.result?.[0];
  if (!r) throw new Error(j?.chart?.error?.description || 'No data for ' + sym);
  const q = r.indicators.quote[0], ts = r.timestamp || [];
  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null || h <= 0) continue;
    bars.push({ t: ts[i] * 1000, o, h, l, c, v: q.volume?.[i] ?? 0 });
  }
  // Yahoo sometimes appends today's partial bar as a duplicate period — drop exact-period duplicates.
  if (bars.length > 2 && interval !== '1d') {
    const a = new Date(bars[bars.length - 2].t + 19800e3), b = new Date(bars[bars.length - 1].t + 19800e3);
    const same = interval === '1mo' ? a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear() : (b - a) < 6 * 864e5;
    if (same) { const x = bars.pop(), y = bars[bars.length - 1]; y.h = Math.max(y.h, x.h); y.l = Math.min(y.l, x.l); y.c = x.c; }
  }
  const m = r.meta || {};
  return {
    symbol: sym, interval, currency: m.currency, name: m.longName || m.shortName || sym,
    price: m.regularMarketPrice ?? bars.at(-1)?.c, prevClose: (interval === '1d' && bars.length > 1 ? bars[bars.length - 2].c : null) ?? m.previousClose ?? m.chartPreviousClose,
    high52: m.fiftyTwoWeekHigh, low52: m.fiftyTwoWeekLow, exchange: m.fullExchangeName, bars,
  };
}

const TYPES = ['annualEBIT', 'annualTotalAssets', 'annualCurrentLiabilities', 'annualStockholdersEquity', 'annualNetIncome',
  'trailingNetIncome', 'annualOrdinarySharesNumber', 'annualTotalDebt', 'annualOperatingRevenue', 'annualTotalRevenue',
  'annualOperatingCashFlow', 'annualPretaxIncome', 'annualInterestExpense', 'annualCashAndCashEquivalents', 'annualFreeCashFlow'];

export async function getFundamentals(symbol, price) {
  const sym = ySymbol(symbol);
  const now = Math.floor(Date.now() / 1000);
  const j = await yget(`/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(sym)}?type=${TYPES.join(',')}&period1=1262304000&period2=${now}`);
  const S = {}, curs = new Set();
  for (const r of j?.timeseries?.result || []) {
    const t = r.meta?.type?.[0]; if (!t) continue;
    S[t] = (r[t] || []).filter(Boolean).map((v) => {
      if (v.currencyCode && !/SharesNumber/.test(t)) curs.add(v.currencyCode);
      return { d: v.asOfDate, v: v.reportedValue?.raw };
    }).filter((x) => x.v != null).sort((a, b) => a.d.localeCompare(b.d));
  }
  // Some Indian companies (e.g. Infosys, Wipro) report to Yahoo in USD: convert money values to INR at today's rate.
  const cur = [...curs].find((c) => c !== 'INR');
  let fx = 1;
  if (cur) {
    try { fx = (await yget(`/v8/finance/chart/${cur}INR=X?range=5d&interval=1d`)).chart.result[0].meta.regularMarketPrice || 1; } catch { fx = 1; }
    for (const [t, arr] of Object.entries(S)) if (!/SharesNumber/.test(t)) arr.forEach((x) => { x.v *= fx; });
  }
  if (price == null) { try { price = (await getChart(sym, '1d')).price; } catch { /* ignore */ } }
  return { ...computeMetrics(S, price), reportCurrency: cur || 'INR', fx: cur ? fx : null };
}

const lastV = (a) => (a && a.length ? a[a.length - 1].v : null);
const atYear = (a, d) => a?.find((x) => x.d === d)?.v ?? null;
const cagr = (a, years) => {
  if (!a || a.length < 2) return null;
  const n = Math.min(years, a.length - 1), x0 = a[a.length - 1 - n].v, x1 = a[a.length - 1].v;
  if (!(x0 > 0) || !(x1 > 0)) return null;
  return Math.pow(x1 / x0, 1 / n) - 1;
};

export function computeMetrics(S, price) {
  const ni = S.annualNetIncome, eq = S.annualStockholdersEquity, ta = S.annualTotalAssets, cl = S.annualCurrentLiabilities;
  const ebit = S.annualEBIT, rev = S.annualOperatingRevenue?.length ? S.annualOperatingRevenue : S.annualTotalRevenue;
  const shares = lastV(S.annualOrdinarySharesNumber);
  const ttmNI = lastV(S.trailingNetIncome) ?? lastV(ni);
  const eps = shares && ttmNI != null ? ttmNI / shares : null;
  const pe = price && eps ? price / eps : null;
  const eqL = lastV(eq), eqP = eq && eq.length > 1 ? eq[eq.length - 2].v : null;
  const roe = lastV(ni) != null && eqL ? lastV(ni) / ((eqP ? (eqL + eqP) / 2 : eqL)) : null;
  const capEmp = lastV(ta) != null && lastV(cl) != null ? lastV(ta) - lastV(cl) : null;
  const roce = lastV(ebit) != null && capEmp > 0 ? lastV(ebit) / capEmp : null;
  const roa = lastV(ni) != null && lastV(ta) ? lastV(ni) / lastV(ta) : null;
  const debt = lastV(S.annualTotalDebt);
  const years = [...new Set((ni || []).map((x) => x.d))].slice(-5);
  const history = years.map((d) => ({
    year: d.slice(0, 7), revenue: atYear(rev, d), netIncome: atYear(ni, d), ebit: atYear(ebit, d), equity: atYear(eq, d),
    roe: atYear(ni, d) != null && atYear(eq, d) ? atYear(ni, d) / atYear(eq, d) : null,
    roce: atYear(ebit, d) != null && atYear(ta, d) != null && atYear(cl, d) != null ? atYear(ebit, d) / (atYear(ta, d) - atYear(cl, d)) : null,
    cfo: atYear(S.annualOperatingCashFlow, d),
  }));
  return {
    price, shares, marketCap: price && shares ? price * shares : null, ttmNetIncome: ttmNI, eps, pe,
    bookValue: eqL && shares ? eqL / shares : null, pb: eqL && shares && price ? price / (eqL / shares) : null,
    roe, roce, roa, debtToEquity: debt != null && eqL ? debt / eqL : null,
    netMargin: lastV(ni) != null && lastV(rev) ? lastV(ni) / lastV(rev) : null,
    salesCagr3: cagr(rev, 3), profitCagr3: cagr(ni, 3), cfoToProfit: lastV(S.annualOperatingCashFlow) && lastV(ni) ? lastV(S.annualOperatingCashFlow) / lastV(ni) : null,
    lastFY: lastV(ni) != null ? ni[ni.length - 1].d : null, history,
    isFinancial: lastV(ebit) == null && (S.annualInterestExpense?.length > 0),
  };
}

export function qualityScore(f) {
  // Simple, transparent checklist (each point = 1). Banks skip ROCE and D/E.
  const pts = [], add = (name, ok, val) => pts.push({ name, ok: ok === null ? null : !!ok, val });
  add('ROE ≥ 15%', f.roe == null ? null : f.roe >= 0.15, f.roe);
  if (!f.isFinancial) add('ROCE ≥ 15%', f.roce == null ? null : f.roce >= 0.15, f.roce);
  if (!f.isFinancial) add('Debt/Equity ≤ 1', f.debtToEquity == null ? null : f.debtToEquity <= 1, f.debtToEquity);
  add('Profit growth (3y) ≥ 10%', f.profitCagr3 == null ? null : f.profitCagr3 >= 0.1, f.profitCagr3);
  add('Sales growth (3y) ≥ 10%', f.salesCagr3 == null ? null : f.salesCagr3 >= 0.1, f.salesCagr3);
  add('PE between 0 and 40', f.pe == null ? null : f.pe > 0 && f.pe <= 40, f.pe);
  if (!f.isFinancial) add('Cash from ops ≥ 80% of profit', f.cfoToProfit == null ? null : f.cfoToProfit >= 0.8, f.cfoToProfit);
  const known = pts.filter((p) => p.ok !== null), score = known.filter((p) => p.ok).length;
  const ratio = known.length ? score / known.length : 0;
  return { points: pts, score, out: known.length, grade: ratio >= 0.8 ? 'Strong' : ratio >= 0.55 ? 'Good' : ratio >= 0.35 ? 'Average' : 'Weak' };
}
