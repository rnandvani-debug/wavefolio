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
  if (s.startsWith('^') || s.endsWith('.NS') || s.endsWith('.BO') || s.includes('=')) return s; // '=' marks a futures contract such as GC=F
  if (/^NIFTY[A-Z0-9]*_|^NIFTYMIDCAP150$|^NIFTYSMLCAP250$/.test(s)) return s + '.NS';
  return s + '.NS';
};

const istDay = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
// True on weekdays from 9:00 AM until 3:45 PM IST.
export const inSession = (now = Date.now()) => { const d = new Date(now + 19800e3), mnt = d.getUTCHours() * 60 + d.getUTCMinutes(); return d.getUTCDay() >= 1 && d.getUTCDay() <= 5 && mnt >= 540 && mnt < 945; };

const RANGE = { '1d': '5y', '1wk': '15y', '1mo': 'max' };

// Period key of a bar in exchange time (IST): the calendar month, or the Monday that starts its ISO week.
export const periodKey = (t, interval) => {
  const d = new Date(t + 19800e3);
  if (interval === '1mo') return d.toISOString().slice(0, 7);
  if (interval === '1wk') { const dow = (d.getUTCDay() + 6) % 7; return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow)).toISOString().slice(0, 10); }
  return d.toISOString().slice(0, 10);
};
// Collapses time-ordered bars so that each week or month appears once. Returns the bars and how many inputs were merged away.
// It never invents a period: a week or month with no input bar simply has no output bar.
export function aggregateBars(bars, interval) {
  const out = []; let key = null, merged = 0;
  for (const x of bars) {
    const k = periodKey(x.t, interval);
    if (out.length && k === key) { const y = out[out.length - 1]; y.h = Math.max(y.h, x.h); y.l = Math.min(y.l, x.l); y.c = x.c; y.v = (y.v || 0) + (x.v || 0); merged++; }
    else { out.push({ ...x }); key = k; }
  }
  return { bars: out, merged };
}
// Did the provider answer a monthly request with finer candles? The usual distance between two rows says so, also for a history of only a few weeks.
export const finerThanMonths = (bars, merged) => { const g = bars.slice(1).map((x, k) => x.t - bars[k].t).sort((x, y) => x - y); return merged > 2 || (g.length > 0 && g[g.length >> 1] < 20 * 864e5); };
// Calendar months from true daily candles. whole = the daily candles reach back to where the provider's longer series starts. Otherwise the first
// month is left out unless its first session is present, because a month with missing days has a wrong open, high and low.
export function exactMonths(days, from) {
  const gaps = days.slice(1).map((x, k) => x.t - days[k].t).sort((x, y) => x - y), daily = days.length > 0 && (gaps.length === 0 || gaps[gaps.length >> 1] < 4 * 864e5);
  if (!daily) return { whole: false, agg: { bars: [], merged: 0 } };
  if (days[0].t <= from + 8 * 864e5) return { whole: true, agg: aggregateBars(days, '1mo') };
  const d0 = new Date(days[0].t + 19800e3), full = d0.getUTCDate() <= 1 || ![...Array(d0.getUTCDate() - 1)].some((_, i) => { const w = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), i + 1)).getUTCDay(); return w >= 1 && w <= 5; });
  const k = periodKey(days[0].t, '1mo'), use = full ? days : days.filter((x) => periodKey(x.t, '1mo') !== k); return { whole: false, agg: aggregateBars(use, '1mo') };
}
// Structural checks of a series: strictly increasing time, one bar per period, OHLC bounds. Returns { ok, issues[] }.
export function periodCheck(bars, interval) {
  const issues = []; let dup = 0, order = 0, ohlc = 0; const seen = new Set();
  for (let i = 0; i < bars.length; i++) { const x = bars[i], k = periodKey(x.t, interval);
    if (seen.has(k)) dup++; seen.add(k); if (i && !(x.t > bars[i - 1].t)) order++;
    if (!(x.h >= Math.max(x.o, x.c) - 1e-9 && x.l <= Math.min(x.o, x.c) + 1e-9 && x.l > 0)) ohlc++; }
  if (dup) issues.push(`${dup} repeated ${interval === '1mo' ? 'month' : interval === '1wk' ? 'week' : 'day'} key(s)`);
  if (order) issues.push(`${order} bar(s) out of time order`); if (ohlc) issues.push(`${ohlc} bar(s) with open or close outside the high-low range`);
  return { ok: !issues.length, periods: seen.size, issues };
}

// ---------- settled daily series: pure helpers (no network, no clock of their own) ----------
// 3:45 PM IST. Before this time a candle dated today (exchange date) is still forming and is left out of every settled
// calculation. The rule looks at the candle's own date, not at the weekday, so special sessions (a Saturday or Sunday
// session, Muhurat trading) are treated like any other day, and a holiday simply has no candle to remove.
export const SETTLE_MIN = 945;
export const istDate = istDay;
const istMinute = (t) => { const d = new Date(t + 19800e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
// Reads one provider chart result into candles. A row whose prices are empty is NOT turned into a candle: its date is
// reported in nullDays so the caller can repair it from real intraday candles or show it as missing. If the provider
// repeats a date, the later row replaces the earlier one (volumes are never added twice).
export function parseRows(r, opts = {}) {
  const q = r?.indicators?.quote?.[0] || {}, ts = r?.timestamp || [], bars = [], nullDays = []; let dup = 0;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i] * 1000, o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (o == null || h == null || l == null || c == null || !(h > 0)) { nullDays.push(istDay(t)); continue; }
    const bar = { t, o, h, l, c, v: q.volume?.[i] ?? 0 };
    if (opts.intraday) { if (bars.length && bars[bars.length - 1].t === t) { bars[bars.length - 1] = bar; dup++; } else bars.push(bar); continue; } // many candles a day: only an exact repeat of a timestamp is a duplicate
    if (bars.length && istDay(bars[bars.length - 1].t) === istDay(t)) { bars[bars.length - 1] = bar; dup++; } else bars.push(bar);
  }
  const have = new Set(bars.map((x) => istDay(x.t)));
  return { bars, nullDays: [...new Set(nullDays)].filter((d) => !have.has(d)), dup };
}
// Leaves out today's forming candle. It removes at most ONE candle, only the last one, and only when that candle is dated
// today and the clock is before 3:45 PM IST. A series that has no candle for today is returned unchanged.
export function settleDaily(bars, now = Date.now()) {
  const last = bars[bars.length - 1];
  if (last && istDay(last.t) === istDay(now) && istMinute(now) < SETTLE_MIN) return { bars: bars.slice(0, -1), held: true };
  return { bars: bars.slice(), held: false };
}
// Fills days the provider left empty in its daily series, using the provider's own intraday candles for that session.
// Nothing is invented: a day with no intraday candles stays missing. `intra` = { bars, prevClose, marketDay }.
// The close of the session just before the provider's current market day is the provider's published previous close
// (the exchange's official close); for an older day it is the last intraday candle, flagged as approximate.
export function repairDaily(bars, nullDays, intra, now = Date.now()) {
  const out = bars.slice(), repaired = [], missing = [];
  const byDay = new Map(); for (const x of (intra && intra.bars) || []) { const d = istDay(x.t); (byDay.get(d) || byDay.set(d, []).get(d)).push(x); }
  const today = istDay(now);
  for (const d of nullDays) {
    const c = byDay.get(d);
    if (d === today && istMinute(now) < SETTLE_MIN) continue; // today's forming candle is not a gap
    if (!c || c.length < 2) { missing.push(d); continue; }
    const bar = { t: Date.parse(d + 'T03:45:00Z'), o: c[0].o, h: Math.max(...c.map((x) => x.h)), l: Math.min(...c.map((x) => x.l)), c: c[c.length - 1].c, v: c.reduce((n, x) => n + (x.v || 0), 0), rp: 1 };
    let close = 'last intraday candle (approximate: the official close can differ slightly)';
    const between = [...byDay.keys()].some((k) => k > d && k < intra.marketDay) || out.some((x) => istDay(x.t) > d && istDay(x.t) < intra.marketDay);
    // the provider's previousClose belongs to the session just before its market day: usable only when that session is d
    if (intra.prevClose > 0 && intra.marketDay && intra.marketDay > d && !between && intra.prevClose >= bar.l * 0.98 && intra.prevClose <= bar.h * 1.02) {
      bar.c = intra.prevClose; bar.h = Math.max(bar.h, bar.c); bar.l = Math.min(bar.l, bar.c); close = "provider's published previous close";
    }
    out.push(bar); repaired.push({ d, candles: c.length, close });
  }
  out.sort((a, b) => a.t - b.t);
  return { bars: out, repaired, missing };
}
// Makes the last weeks or months of a weekly or monthly series agree with the settled daily series: every period that the
// daily candles cover from its first day is rebuilt from them, and a period that has no settled daily candle yet is dropped.
export function alignPeriods(bars, daily, interval) {
  if (!daily || !daily.length || !bars.length) return { bars, rebuilt: 0 };
  const firstKey = periodKey(daily[0].t, interval), lastKey = periodKey(daily[daily.length - 1].t, interval);
  const full = aggregateBars(daily, interval).bars.filter((x) => periodKey(x.t, interval) > firstKey); // the first period may be cut short by the daily range
  const fromKey = full.length ? periodKey(full[Math.max(0, full.length - 3)].t, interval) : null; // last three periods
  if (!fromKey) return { bars: bars.filter((x) => periodKey(x.t, interval) <= lastKey), rebuilt: 0 };
  const keep = bars.filter((x) => periodKey(x.t, interval) < fromKey), add = full.filter((x) => periodKey(x.t, interval) >= fromKey);
  return { bars: [...keep, ...add], rebuilt: add.length };
}
async function intraday(sym) {
  const j = await yget(`/v8/finance/chart/${encodeURIComponent(sym)}?range=1mo&interval=15m&includePrePost=false`);
  const r = j?.chart?.result?.[0], m = r?.meta || {};
  return { bars: parseRows(r, { intraday: true }).bars, prevClose: m.previousClose ?? null, marketDay: m.regularMarketTime ? istDay(m.regularMarketTime * 1000) : null };
}
// Settled, repaired daily candles for a symbol. Shared by the daily chart and by the weekly and monthly charts, so that all
// three timeframes end on the same accepted session.
async function dailySettled(sym, range, now = Date.now()) {
  const j = await yget(`/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d&includePrePost=false&events=div%2Csplit`);
  const r = j?.chart?.result?.[0];
  if (!r) throw new Error(j?.chart?.error?.description || 'No data for ' + sym);
  const p = parseRows(r); let bars = p.bars, repaired = [], missing = [];
  const recent = p.nullDays.filter((d) => Date.parse(d) > now - 30 * 864e5 && !(d === istDay(now) && istMinute(now) < SETTLE_MIN));
  const old = p.nullDays.filter((d) => !recent.includes(d) && d !== istDay(now));
  if (recent.length) {
    try { const fix = repairDaily(bars, recent, await intraday(sym), now); bars = fix.bars; repaired = fix.repaired; missing = fix.missing; }
    catch { missing = recent; }
  }
  const s = settleDaily(bars, now);
  return { meta: r.meta || {}, raw: (r.timestamp || []).length, bars: s.bars, held: s.held, dup: p.dup, repaired, missing, emptyOlder: old.length,
    splits: Object.values(r.events?.splits || {}).filter((x) => x && x.date).map((x) => istDay(x.date * 1000)).sort() };
}

export async function getChart(symbol, interval = '1d', opts = {}) {
  const sym = ySymbol(symbol), now = Date.now();
  const range = RANGE[interval] || '5y';
  let bars, m, raw, held = false, basis = 'provider', merged = 0, dq = null, blocked = null;
  if (interval === '1d') {
    const d = await dailySettled(sym, range, now);
    bars = d.bars; m = d.meta; raw = d.raw; held = d.held; dq = d;
  } else {
    const j = await yget(`/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}&includePrePost=false&events=div%2Csplit`);
    const r = j?.chart?.result?.[0];
    if (!r) throw new Error(j?.chart?.error?.description || 'No data for ' + sym);
    m = r.meta || {}; const p = parseRows(r); raw = (r.timestamp || []).length;
    // The provider does not always honour the requested interval: for range=max on a short history it returns WEEKLY bars
    // when monthly were asked for (seen 22 Dec 2026 on every stock listed after about 2017), and it can append a partial
    // duplicate of the current period. So weekly and monthly series are always re-keyed here: one bar per ISO week or per
    // calendar month in exchange time (Asia/Kolkata). Open = first, high = max, low = min, close = last, volume = sum.
    let agg = aggregateBars(p.bars, interval);
    if (interval === '1mo' && finerThanMonths(p.bars, agg.merged)) {
      // finer-than-monthly input: a week can straddle two months, so months are rebuilt exactly from daily candles. Weekly candles never stand in
      // for months: when the daily history does not reach back far enough, only the months it does cover are used and quality.blocked says why.
      let days = [], why = 'history';
      for (let i = 0; i < 2 && !days.length; i++) try {
        // explicit start and end: with range=max the provider coarsens the bars, with period1/period2 it returns true daily bars
        const dj = await yget(`/v8/finance/chart/${encodeURIComponent(sym)}?period1=0&period2=${Math.floor(now / 1000) + 86400}&interval=1d&includePrePost=false`);
        days = parseRows(dj?.chart?.result?.[0]).bars; why = 'history';
      } catch { why = 'fetch'; }
      const x = exactMonths(days, p.bars[0].t); if (x.whole) { agg = x.agg; basis = 'rebuilt from daily bars'; }
      else {
        if (!x.agg.bars.length) try { x.agg = exactMonths(opts.daily || (await dailySettled(sym, range === 'max' ? '5y' : range, now)).bars, p.bars[0].t).agg; } catch { /* no month can be proved */ }
        agg = x.agg; blocked = why; basis = 'months rebuilt from daily bars only: older months could not be verified and are left out'; if (!agg.bars.length) throw new Error('No verified monthly candles for ' + sym);
      }
    } else if (agg.merged) basis = 'provider bars with a repeated period merged';
    merged = agg.merged; bars = agg.bars;
    // The current week and month always come from the settled daily candles (the same ones the daily chart uses), so the
    // three timeframes agree on the last accepted session and a day the provider left empty is not lost from the week.
    try {
      let daily = opts.daily;
      if (!daily) { dq = await dailySettled(sym, '6mo', now); daily = dq.bars; held = dq.held; }
      else held = !!opts.held;
      const al = alignPeriods(bars, daily, interval); bars = al.bars;
    } catch { /* provider bars kept as they are */ }
  }
  const quality = { basis, ...(blocked ? { blocked } : {}), requested: interval, providerGranularity: m.dataGranularity || null, rawBars: raw, bars: bars.length, merged, rebuilt: merged > 0, check: periodCheck(bars, interval),
    held, duplicates: dq ? dq.dup : 0, repaired: dq ? dq.repaired : (opts.repaired || []), missing: dq ? dq.missing : (opts.missing || []), emptyOlder: dq ? dq.emptyOlder : 0 };
  const last = bars[bars.length - 1], qt = m.regularMarketTime ? m.regularMarketTime * 1000 : null;
  return {
    symbol: sym, interval, currency: m.currency, name: m.longName || m.shortName || sym, settled: true, todayHeld: held,
    // price = close of the last ACCEPTED candle (the research basis). The provider's latest trade is reported separately.
    price: last ? last.c : null, prevClose: bars.length > 1 ? bars[bars.length - 2].c : null,
    asOf: last ? istDay(last.t) : null,
    quote: m.regularMarketPrice > 0 ? { p: m.regularMarketPrice, t: qt, pc: m.previousClose ?? (last ? (qt && istDay(qt) > istDay(last.t) ? last.c : bars.length > 1 && qt && istDay(qt) === istDay(last.t) ? bars[bars.length - 2].c : null) : null) } : null, // daily answers carry no previousClose: use the settled close before the quote's own day
    high52: m.fiftyTwoWeekHigh, low52: m.fiftyTwoWeekLow, exchange: m.fullExchangeName, bars,
    marketTime: held ? null : qt, providerTime: qt, fetchedAt: now,
    ...(opts.splits ? { splits: (dq && dq.splits) || [] } : {}), // days on which the source recorded a split or bonus
    source: 'Yahoo Finance chart API (NSE daily candles; today is added after 3:45 PM IST)',
    firstBar: bars[0]?.t ?? null, lastBar: last?.t ?? null, quality,
  };
}

// Index ticker shown at the top of every page. Fixed list; "s" is the key used on the site.
export const TICKER = [['^NSEI', 'Nifty 50'], ['^BSESN', 'Sensex'], ['^NSEBANK', 'Nifty Bank'], ['^CNXIT', 'Nifty IT'], ['NIFTY_FIN_SERVICE.NS', 'Nifty Fin Services'],
  ['NIFTY_MIDCAP_100.NS', 'Nifty Midcap 100'], ['^CNXSC', 'Nifty Smallcap 100'], ['^NSMIDCP', 'Nifty Next 50'], ['^CNXAUTO', 'Nifty Auto'], ['^CNXPHARMA', 'Nifty Pharma'],
  ['^CNXFMCG', 'Nifty FMCG'], ['^CNXMETAL', 'Nifty Metal'], ['^CNXREALTY', 'Nifty Realty'], ['^CNXENERGY', 'Nifty Energy'], ['^INDIAVIX', 'India VIX']];

// Latest quote for each ticker index: last traded value from the feed, the previous session's close, and the feed's own quote time.
export async function getQuotes(list = TICKER) {
  const rows = await Promise.all(list.map(async ([ys, n]) => {
    try {
      const j = await yget(`/v8/finance/chart/${encodeURIComponent(ys)}?range=5d&interval=1d&includePrePost=false`);
      const r = j?.chart?.result?.[0], m = r?.meta || {};
      if (!(m.regularMarketPrice > 0)) return null;
      const t = m.regularMarketTime ? m.regularMarketTime * 1000 : null, day = t ? istDay(t) : null;
      const ts = r.timestamp || [], cl = r.indicators?.quote?.[0]?.close || [];
      let prev = null;
      for (let i = ts.length - 1; i >= 0; i--) if (cl[i] != null && (!day || istDay(ts[i] * 1000) < day)) { prev = cl[i]; break; }
      if (prev == null) prev = m.previousClose ?? m.chartPreviousClose ?? null;
      return { s: ys.replace(/\.NS$/, ''), n, p: m.regularMarketPrice, pc: prev, chg: prev ? m.regularMarketPrice / prev - 1 : null, t };
    } catch { return null; }
  }));
  return { quotes: rows.filter(Boolean), fetchedAt: Date.now(), source: 'Yahoo Finance quote feed (can lag the exchange)' };
}

// Recent quotes for any list of site symbols, in one call to Yahoo's batch quote endpoint. Used to refresh the price and day
// change on list pages during market hours. Falls back to the per-symbol chart feed if the batch endpoint refuses.
export async function getLive(syms) {
  const map = new Map(syms.map((s) => [ySymbol(s), s])), out = {};
  let via = 'batch';
  try {
    const { cookie, crumb } = await yCrumb();
    const r = await fetch(`https://query2.finance.yahoo.com/v7/finance/quote?symbols=${encodeURIComponent([...map.keys()].join(','))}&fields=regularMarketPrice,regularMarketPreviousClose,regularMarketTime,regularMarketDayHigh,regularMarketDayLow&crumb=${encodeURIComponent(crumb)}`, { headers: { 'User-Agent': BROWSER_UA, Cookie: cookie } });
    if (!r.ok) throw new Error('quote ' + r.status);
    for (const q of (await r.json())?.quoteResponse?.result || []) {
      const s = map.get(q.symbol); if (!s || !(q.regularMarketPrice > 0)) continue;
      const pc = q.regularMarketPreviousClose ?? null;
      out[s] = { p: q.regularMarketPrice, pc, chg: pc ? q.regularMarketPrice / pc - 1 : null, t: q.regularMarketTime ? q.regularMarketTime * 1000 : null, h: q.regularMarketDayHigh ?? null, l: q.regularMarketDayLow ?? null };
    }
    if (!Object.keys(out).length) throw new Error('empty');
  } catch {
    crumbCache = null; via = 'chart';
    const list = [...map.entries()].slice(0, 30); // the fallback costs one request per symbol, so it is capped
    const g = await getQuotes(list.map(([ys]) => [ys, '']));
    for (const q of g.quotes) { const s = map.get(q.s) || map.get(q.s + '.NS'); if (s) out[s] = { p: q.p, pc: q.pc, chg: q.chg, t: q.t }; }
  }
  return { q: out, fetchedAt: Date.now(), via, source: 'Yahoo Finance quote feed (can lag the exchange)' };
}

const TYPES = ['annualEBIT', 'annualTotalAssets', 'annualCurrentLiabilities', 'annualStockholdersEquity', 'annualNetIncome',
  'trailingNetIncome', 'annualOrdinarySharesNumber', 'annualTotalDebt', 'annualOperatingRevenue', 'annualTotalRevenue',
  'annualOperatingCashFlow', 'annualPretaxIncome', 'annualInterestExpense', 'annualCashAndCashEquivalents', 'annualFreeCashFlow',
  'annualCapitalExpenditure', 'annualCurrentAssets', 'annualGrossProfit', 'quarterlyOperatingRevenue', 'quarterlyTotalRevenue', 'quarterlyNetIncome', 'quarterlyEBIT',
  'quarterlyStockholdersEquity', 'quarterlyTotalDebt', 'quarterlyOrdinarySharesNumber', 'trailingNetIncomeContinuousOperations'];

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
  return { ...computeMetrics(S, price), reportCurrency: cur || 'INR', fx: cur ? fx : null, fetchedAt: Date.now(),
    source: 'Yahoo Finance fundamentals time series (company filings as standardised by Yahoo)' };
}

const lastV = (a) => (a && a.length ? a[a.length - 1].v : null);
const atYear = (a, d) => a?.find((x) => x.d === d)?.v ?? null;
const cagr = (a, years) => {
  if (!a || a.length < 2) return null;
  const n = Math.min(years, a.length - 1), x0 = a[a.length - 1 - n].v, x1 = a[a.length - 1].v;
  if (!(x0 > 0) || !(x1 > 0)) return null;
  return Math.pow(x1 / x0, 1 / n) - 1;
};

// Definitions follow common Indian screening practice (checked against Screener.in on 18 stocks, 19 Dec 2026):
//  book value, PB and debt/equity use the latest balance sheet (half-year if newer than the annual one);
//  ROCE = EBIT / average (equity + borrowings) over the last two years; ROE = net profit / average equity;
//  PE = price / trailing 12-month profit, leaving out a large one-off gain from discontinued operations.
const latest = (q, a) => { const x = q?.at(-1), y = a?.at(-1); if (!x) return y || null; if (!y) return x; return x.d > y.d && x.v > 0 && x.v / y.v > 0.67 && x.v / y.v < 1.5 ? x : y; };
export function computeMetrics(S, price) {
  const ni = S.annualNetIncome, eq = S.annualStockholdersEquity, ta = S.annualTotalAssets, cl = S.annualCurrentLiabilities;
  const ebit = S.annualEBIT, rev = S.annualOperatingRevenue?.length ? S.annualOperatingRevenue : S.annualTotalRevenue;
  const shA = S.annualOrdinarySharesNumber?.at(-1), shQ = S.quarterlyOrdinarySharesNumber?.at(-1);
  const shares = shQ && shA && shQ.d > shA.d && shQ.v / shA.v > 0.8 && shQ.v / shA.v < 1.25 ? shQ.v : lastV(S.annualOrdinarySharesNumber), sharesAsOf = shares == null ? null : shQ && shares === shQ.v && shQ.d > shA?.d ? shQ.d : shA?.d ?? null;
  const ttmAll = lastV(S.trailingNetIncome) ?? lastV(ni), ttmCont = lastV(S.trailingNetIncomeContinuousOperations);
  const oneOff = ttmAll != null && ttmCont > 0 && ttmAll > ttmCont * 1.25 && S.trailingNetIncomeContinuousOperations.at(-1).d === S.trailingNetIncome?.at(-1)?.d;
  const ttmNI = oneOff ? ttmCont : ttmAll;
  const eps = shares && ttmNI != null ? ttmNI / shares : null;
  const pe = price && eps ? price / eps : null;
  const eqL = lastV(eq), eqP = eq && eq.length > 1 ? eq[eq.length - 2].v : null;
  const roe = lastV(ni) != null && eqL ? lastV(ni) / ((eqP ? (eqL + eqP) / 2 : eqL)) : null;
  // capital employed = equity + borrowings, averaged over the year
  const ceAt = (d) => { const e = atYear(eq, d); return e != null ? e + (atYear(S.annualTotalDebt, d) || 0) : null; };
  const ceDates = (eq || []).map((x) => x.d), ceL = ceDates.length ? ceAt(ceDates.at(-1)) : null, ceP = ceDates.length > 1 ? ceAt(ceDates.at(-2)) : null;
  const capEmp = ceL != null ? (ceP != null ? (ceL + ceP) / 2 : ceL) : null;
  const roce = lastV(ebit) != null && capEmp > 0 ? lastV(ebit) / capEmp : null;
  const bsEq = latest(S.quarterlyStockholdersEquity, eq), bsDebtQ = S.quarterlyTotalDebt?.find((x) => bsEq && x.d === bsEq.d);
  const bsDebt = bsDebtQ ? bsDebtQ.v : lastV(S.annualTotalDebt);
  const roa = lastV(ni) != null && lastV(ta) ? lastV(ni) / lastV(ta) : null;
  const debt = lastV(S.annualTotalDebt);
  const years = [...new Set((ni || []).map((x) => x.d))].slice(-5);
  const history = years.map((d) => ({
    year: d.slice(0, 7), revenue: atYear(rev, d), netIncome: atYear(ni, d), ebit: atYear(ebit, d), equity: atYear(eq, d),
    roe: atYear(ni, d) != null && atYear(eq, d) ? atYear(ni, d) / atYear(eq, d) : null,
    roce: atYear(ebit, d) != null && ceAt(d) > 0 ? atYear(ebit, d) / ceAt(d) : null,
    cfo: atYear(S.annualOperatingCashFlow, d), debt: atYear(S.annualTotalDebt, d),
  }));
  return {
    price, shares, sharesAsOf, marketCap: price && shares ? price * shares : null, ttmNetIncome: ttmNI, eps, pe, peExOneOff: oneOff || undefined,
    bookValue: bsEq && shares ? bsEq.v / shares : null, pb: bsEq && shares && price ? price / (bsEq.v / shares) : null, bookAsOf: bsEq ? bsEq.d : null,
    roe, roce, roa, debtToEquity: bsDebt != null && bsEq ? bsDebt / bsEq.v : null,
    netMargin: lastV(ni) != null && lastV(rev) ? lastV(ni) / lastV(rev) : null,
    salesCagr3: cagr(rev, 3), profitCagr3: cagr(ni, 3), cfoToProfit: lastV(S.annualOperatingCashFlow) && lastV(ni) ? lastV(S.annualOperatingCashFlow) / lastV(ni) : null,
    lastFY: lastV(ni) != null ? ni[ni.length - 1].d : null, history,
    fcf: lastV(S.annualFreeCashFlow), capex: lastV(S.annualCapitalExpenditure), cfo: lastV(S.annualOperatingCashFlow),
    cash: lastV(S.annualCashAndCashEquivalents), debt, ebit: lastV(ebit),
    operatingMargin: lastV(ebit) != null && lastV(rev) ? lastV(ebit) / lastV(rev) : null,
    interestCoverage: lastV(ebit) != null && lastV(S.annualInterestExpense) > 0 ? lastV(ebit) / lastV(S.annualInterestExpense) : null,
    ev: price && shares ? price * shares + (debt || 0) - (lastV(S.annualCashAndCashEquivalents) || 0) : null,
    evEbit: price && shares && lastV(ebit) > 0 ? (price * shares + (debt || 0) - (lastV(S.annualCashAndCashEquivalents) || 0)) / lastV(ebit) : null,
    salesCagr5: cagr(rev, 5), profitCagr5: cagr(ni, 5), salesGrowth1: cagr(rev, 1), profitGrowth1: cagr(ni, 1),
    ttmAsOf: S.trailingNetIncome?.length ? S.trailingNetIncome[S.trailingNetIncome.length - 1].d : null,
    quarters: (() => { const qr = S.quarterlyOperatingRevenue?.length ? S.quarterlyOperatingRevenue : S.quarterlyTotalRevenue, qn = S.quarterlyNetIncome || [], qe = S.quarterlyEBIT || [];
      const ds = [...new Set([...(qr || []), ...qn].map((x) => x.d))].sort().slice(-9); // up to nine, so a trailing year can be compared with the one before
      return ds.map((d) => ({ period: d, revenue: atYear(qr, d), netIncome: atYear(qn, d), ebit: atYear(qe, d) })); })(),
    isFinancial: lastV(ebit) == null && (S.annualInterestExpense?.length > 0),
    sharesHist: (S.annualOrdinarySharesNumber || []).slice(-3),
    ...deepMetrics(S, price),
  };
}

// Extra measures for the Fundamentals tab: a Piotroski-style 9-point strength test, consistency over the years on record, and yields.
function deepMetrics(S, price) {
  const ni = S.annualNetIncome || [], ta = S.annualTotalAssets, cl = S.annualCurrentLiabilities, ca = S.annualCurrentAssets, eq = S.annualStockholdersEquity;
  const ebit = S.annualEBIT, rev = S.annualOperatingRevenue?.length ? S.annualOperatingRevenue : S.annualTotalRevenue;
  const cfo = S.annualOperatingCashFlow, debt = S.annualTotalDebt, gp = S.annualGrossProfit, sh = S.annualOrdinarySharesNumber;
  const fin = lastV(ebit) == null && (S.annualInterestExpense?.length > 0);
  const ds = ni.map((x) => x.d), d1 = ds.at(-1), d0 = ds.at(-2);
  const A = (a, d) => (d ? atYear(a, d) : null), div = (a, b) => (a != null && b > 0 ? a / b : null);
  const up = (a, b) => (a == null || b == null ? null : a > b);
  let tests = null;
  if (!fin && d1 && d0) {
    const gm = (d) => div(A(gp, d), A(rev, d)) ?? div(A(ebit, d), A(rev, d));
    tests = [
      ['Net profit positive', A(ni, d1) == null ? null : A(ni, d1) > 0],
      ['Operating cash flow positive', A(cfo, d1) == null ? null : A(cfo, d1) > 0],
      ['Return on assets improved', up(div(A(ni, d1), A(ta, d1)), div(A(ni, d0), A(ta, d0)))],
      ['Cash flow higher than profit', A(cfo, d1) == null || A(ni, d1) == null ? null : A(cfo, d1) > A(ni, d1)],
      ['Debt to assets fell or stayed nil', (() => { const a = div(A(debt, d1) ?? 0, A(ta, d1)), b = div(A(debt, d0) ?? 0, A(ta, d0)); return a == null || b == null ? null : a <= b; })()],
      ['Current ratio improved', up(div(A(ca, d1), A(cl, d1)), div(A(ca, d0), A(cl, d0)))],
      ['No new shares issued', A(sh, d1) == null || A(sh, d0) == null ? null : A(sh, d1) <= A(sh, d0) * 1.01],
      ['Margin improved', up(gm(d1), gm(d0))],
      ['Asset turnover improved', up(div(A(rev, d1), A(ta, d1)), div(A(rev, d0), A(ta, d0)))],
    ].map(([name, ok]) => ({ name, ok }));
  }
  const known = tests ? tests.filter((t) => t.ok !== null) : [];
  // lowest return on capital (return on equity for lenders) over the last four years on record
  const rets = ds.slice(-4).map((d) => (fin ? div(A(ni, d), A(eq, d)) : (A(ebit, d) != null && A(eq, d) != null ? div(A(ebit, d), A(eq, d) + (A(debt, d) || 0)) : null))).filter((v) => v != null);
  const last5 = ni.slice(-5); let gy = 0; for (let i = 1; i < last5.length; i++) if (last5[i].v > last5[i - 1].v) gy++;
  const shares = lastV(sh), mcap = price && shares ? price * shares : null;
  const ev = mcap != null ? mcap + (lastV(debt) || 0) - (lastV(S.annualCashAndCashEquivalents) || 0) : null;
  return {
    fscore: known.length >= 7 ? known.filter((t) => t.ok).length : null, fscoreOf: known.length >= 7 ? known.length : null, fscoreTests: tests,
    minReturn: rets.length >= 3 ? Math.min(...rets) : null, minReturnYears: rets.length,
    growthYears: last5.length > 1 ? gy : null, growthYearsOf: last5.length > 1 ? last5.length - 1 : null,
    fcfYield: lastV(S.annualFreeCashFlow) != null && mcap > 0 ? lastV(S.annualFreeCashFlow) / mcap : null,
    earningsYield: lastV(ebit) != null && ev > 0 ? lastV(ebit) / ev : null,
    assetCagr3: cagr(ta, 3), ebitCagr3: cagr(ebit, 3),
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

// Transparent scorecard by dimension. Each score is the share of simple checks passed (0-100), or null when data is missing.
export function scorecard(f) {
  const P = (v, d = 1) => (v == null || !isFinite(v) ? 'n/a' : (v * 100).toFixed(d) + '%');
  const N = (v, d = 1) => (v == null || !isFinite(v) ? 'n/a' : (+v).toFixed(d));
  const dim = (name, checks, limits) => {
    const known = checks.filter((c) => c.ok !== null);
    return { name, score: known.length ? Math.round(100 * known.filter((c) => c.ok).length / known.length) : null, checks, limits, period: f.lastFY || null };
  };
  const c = (text, v, test, show) => ({ text, value: show, ok: v == null || !isFinite(v) ? null : !!test(v) });
  const fin = f.isFinancial;
  const dims = [
    dim('Growth', [c('Sales growth 3y ≥ 10% a year', f.salesCagr3, (v) => v >= 0.1, P(f.salesCagr3)), c('Profit growth 3y ≥ 10% a year', f.profitCagr3, (v) => v >= 0.1, P(f.profitCagr3)), c('Profit grew in the latest year', f.profitGrowth1, (v) => v > 0, P(f.profitGrowth1))], 'Based on annual figures only; one-off items are not adjusted.'),
    dim('Profitability', [c('ROE ≥ 15%', f.roe, (v) => v >= 0.15, P(f.roe)), ...(fin ? [] : [c('ROCE ≥ 15%', f.roce, (v) => v >= 0.15, P(f.roce)), c('Operating margin ≥ 12%', f.operatingMargin, (v) => v >= 0.12, P(f.operatingMargin))]), c('Net margin ≥ 8%', f.netMargin, (v) => v >= 0.08, P(f.netMargin))], fin ? 'Bank or lender: ROCE and operating margin do not apply. NIM, GNPA and capital adequacy are not available from this source.' : 'ROCE uses total assets minus current liabilities.'),
    dim('Balance sheet', fin ? [] : [c('Debt/equity ≤ 1', f.debtToEquity, (v) => v <= 1, N(f.debtToEquity, 2)), c('Interest cover ≥ 4×', f.interestCoverage, (v) => v >= 4, N(f.interestCoverage) + '×')], fin ? 'Not scored for banks and lenders: leverage is their business model. Asset-quality data is unavailable.' : 'Total debt includes lease liabilities where Yahoo reports them.'),
    dim('Cash flow', fin ? [] : [c('Cash from operations ≥ 80% of profit', f.cfoToProfit, (v) => v >= 0.8, N(f.cfoToProfit, 2) + '×'), c('Free cash flow positive', f.fcf, (v) => v > 0, f.fcf == null ? 'n/a' : '₹' + Math.round(f.fcf / 1e7).toLocaleString('en-IN') + ' Cr')], fin ? 'Not scored for banks and lenders: operating cash flow is not meaningful for them.' : 'Latest financial year only.'),
    dim('Valuation', [c('PE between 0 and 40', f.pe, (v) => v > 0 && v <= 40, N(f.pe)), c('PE below 3y profit growth × 2 (PEG ≤ 2)', f.pe > 0 && f.profitCagr3 > 0 ? f.pe / (f.profitCagr3 * 100) : null, (v) => v <= 2, f.pe > 0 && f.profitCagr3 > 0 ? N(f.pe / (f.profitCagr3 * 100), 2) : 'n/a')], 'No historical valuation bands or peer comparison: no verified source available.'),
  ];
  const scored = dims.filter((d) => d.score != null);
  const total = scored.length ? Math.round(scored.reduce((a, d) => a + d.score, 0) / scored.length) : null;
  return { dims, total, grade: total == null ? 'Unavailable' : total >= 75 ? 'Strong' : total >= 55 ? 'Good' : total >= 35 ? 'Average' : 'Weak',
    unavailable: ['Governance / ownership (shareholding, promoter pledge)', 'Earnings momentum (analyst estimates, guidance)', 'Sector-relative strength (no sector classification in the feed)'] };
}

// ---------------- company profile and news ----------------
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
let crumbCache = null; // { cookie, crumb, at }
async function yCrumb() {
  if (crumbCache && Date.now() - crumbCache.at < 3600e3) return crumbCache;
  const r = await fetch('https://fc.yahoo.com', { headers: { 'User-Agent': BROWSER_UA }, redirect: 'manual' });
  const raw = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [r.headers.get('set-cookie') || ''];
  const cookie = raw.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
  if (!cookie) throw new Error('no cookie');
  const c = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': BROWSER_UA, Cookie: cookie } });
  const crumb = (await c.text()).trim();
  if (!c.ok || !crumb || crumb.length > 40 || /[<{ ]/.test(crumb)) throw new Error('no crumb');
  crumbCache = { cookie, crumb, at: Date.now() };
  return crumbCache;
}
const raw = (v) => (v && typeof v === 'object' ? v.raw ?? null : v ?? null);

// Business description, sector, industry and key facts. Every field is null when the feed lacks it.
export async function getProfile(symbol) {
  const sym = ySymbol(symbol);
  const out = { symbol: sym, fetchedAt: Date.now(), source: 'Yahoo Finance company profile', summary: null, sector: null, industry: null, website: null, employees: null, city: null, country: null, officers: [], insiders: null, institutions: null, dividendYield: null, beta: null, name: null };
  try {
    const { cookie, crumb } = await yCrumb();
    const r = await fetch(`https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=assetProfile,summaryDetail,defaultKeyStatistics,price&crumb=${encodeURIComponent(crumb)}`, { headers: { 'User-Agent': BROWSER_UA, Cookie: cookie } });
    const j = await r.json();
    const q = j?.quoteSummary?.result?.[0];
    if (q) {
      const a = q.assetProfile || {}, s = q.summaryDetail || {}, k = q.defaultKeyStatistics || {};
      Object.assign(out, { summary: a.longBusinessSummary || null, sector: a.sector || null, industry: a.industry || null, website: a.website || null, employees: a.fullTimeEmployees ?? null,
        city: a.city || null, country: a.country || null, officers: (a.companyOfficers || []).slice(0, 4).map((o) => ({ name: o.name, title: o.title })),
        insiders: raw(k.heldPercentInsiders), institutions: raw(k.heldPercentInstitutions), dividendYield: raw(s.dividendYield), beta: raw(s.beta), name: q.price?.longName || null });
    }
  } catch (e) { crumbCache = null; out.profileError = String(e.message || e); }
  if (!out.sector) {
    // fallback without a session: the search endpoint carries sector and industry
    try {
      const j = await yget(`/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=3&newsCount=0`);
      const m = (j.quotes || []).find((x) => x.symbol === sym) || (j.quotes || [])[0];
      if (m) Object.assign(out, { sector: out.sector || m.sectorDisp || m.sector || null, industry: out.industry || m.industryDisp || m.industry || null, name: out.name || m.longname || m.shortname || null });
    } catch { /* leave as unavailable */ }
  }
  return out;
}

const decode = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, '').trim();
const ORDER = /\b(order|orders|contract|contracts|letter of award|LoA|LOI|bags|wins|secures|bagged|won)\b/i;

// Recent headlines: Google News (India edition) search on the company name, plus Yahoo Finance news. Newest first, duplicates removed.
export async function getNews(symbol, name) {
  const sym = ySymbol(symbol), base = String(symbol).replace(/\.NS$/, '');
  const clean = String(name || '').replace(/\b(limited|ltd\.?|the)\b/gi, '').replace(/[^A-Za-z0-9&.\- ]/g, ' ').replace(/\s+/g, ' ').trim();
  const items = [], errors = [];
  const q = clean ? `"${clean}" share OR stock OR shares` : `${base} NSE share`;
  try {
    const r = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:30d')}&hl=en-IN&gl=IN&ceid=IN:en`, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/rss+xml,text/xml' } });
    if (!r.ok) throw new Error('Google News ' + r.status);
    const xml = await r.text();
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const it = m[1], g = (t) => (it.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1];
      const pub = decode(g('source')), title = decode(g('title')).replace(new RegExp('\\s+-\\s+' + pub.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'), '');
      const t = Date.parse(decode(g('pubDate')));
      if (title && isFinite(t)) items.push({ title, publisher: pub || null, link: decode(g('link')), t, via: 'Google News' });
    }
  } catch (e) { errors.push(String(e.message || e)); }
  try {
    const j = await yget(`/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=0&newsCount=10`);
    for (const n of j.news || []) if (n.title && n.providerPublishTime) items.push({ title: n.title, publisher: n.publisher || null, link: n.link, t: n.providerPublishTime * 1000, via: 'Yahoo Finance' });
  } catch (e) { errors.push(String(e.message || e)); }
  const seen = new Set(), key = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
  const news = items.sort((a, b) => b.t - a.t).filter((x) => { const k = key(x.title); if (seen.has(k)) return false; seen.add(k); return true; })
    .filter((x) => !clean || x.via === 'Yahoo Finance' || x.title.toLowerCase().includes(clean.toLowerCase().split(' ')[0]))
    .slice(0, 25).map((x) => ({ ...x, order: ORDER.test(x.title) }));
  return { symbol: sym, query: q, news, fetchedAt: Date.now(), errors, source: 'Google News (India) and Yahoo Finance headlines' };
}
