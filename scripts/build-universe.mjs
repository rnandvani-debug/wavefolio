// Builds public/data/universe.json: every NSE equity (series EQ/BE) with PE > 0, plus key fundamentals.
// Runs as the Netlify build command, or locally: `node scripts/build-universe.mjs`.
// Env: UNIVERSE_LIMIT (test with a few symbols), UNIVERSE_BUDGET_MIN (stop early, keep old values; default 11).
import '../netlify/shared/site-login.mjs';
import fs from 'node:fs/promises';
import { getFundamentals, getChart, scorecard, getProfile } from '../netlify/shared/yahoo.mjs';
import { openLedger, updateStock, closeLedger, flagLevels } from './signals.mjs';
await import('../public/profit.js'); const PF = globalThis.WFProfit;
await import('../public/neowave.js'); // attaches globalThis.NeoWave
const NW = globalThis.NeoWave;
await import('../public/vcp.js'); // attaches globalThis.VCP (trend template and contraction-base detector)
const VC = globalThis.VCP, VCT = new Map();
await import('../public/score.js'); // attaches globalThis.WFScore (setup score stored with each signal)
await import('../public/calendar.js'); await import('../public/basket.js'); await import('../public/switches.js'); // exchange calendar, paper-basket arithmetic, switches
await import('../public/ema.js'); // attaches globalThis.EMAR (EMA radar)
import { openEmaLedger, updateEma, closeEmaLedger } from './ema-signals.mjs';
import { barsOut } from './bars-out.mjs';
import { valueFields } from './value-fields.mjs';
const EM = globalThis.EMAR, EMROWS = {};
let REGIME = null; // Nifty 50 against its 200-day EMA on the data date: U = above a rising average, D = below a falling one, M = mixed
let IXB = null; // Nifty 50 daily candles, to compare each base's depth with the market's fall
// chart-line audit: does any drawn line (wave path or trendline) pass through a candle body?
import { newAudit, auditCount, auditRow } from './audit.mjs';
const AU = newAudit();
const LA = { counts: 0, straightWaveCuts: 0, drawnWaveCuts: 0, trendlineCuts: 0, ex: [] };
function auditLines(s, R, B) {
  for (const tf of Object.keys(R)) {
    const p = R[tf] && R[tf].primary, b = B[tf]; if (!p || !b) continue;
    LA.counts++;
    let st = 0; for (let k = 1; k < p.P.length; k++) st += NW.bodyCuts(b, p.P[k - 1], p.P[k]);
    const C = NW.cleanPath(b, p.P); let dr = 0; for (let k = 1; k < C.length; k++) dr += NW.bodyCuts(b, C[k - 1], C[k]);
    const tl = p.line ? NW.bodyCuts(b, p.line[0], p.line[1]) : 0;
    if (st) LA.straightWaveCuts++; if (dr) LA.drawnWaveCuts++; if (tl) { LA.trendlineCuts++; if (LA.ex.length < 20) LA.ex.push(s + ' ' + tf); }
  }
}
const stage = (bars, tf) => { try { return NW.stageOf(NW.analyze(bars, tf)); } catch { return null; } };

const OUT = new URL('../public/data/universe.json', import.meta.url);
const LIMIT = +(process.env.UNIVERSE_LIMIT || 0);
// A build started by a code push is a quick one: it republishes the stock data already on the live site and only refreshes
// indices, ETFs and commodities. The full refresh of every stock runs when the daily build hook fires (3:45 PM IST),
// or when FULL_REFRESH=1 is set. Netlify sets INCOMING_HOOK_TITLE only for hook-triggered builds.
// A hook call that says "structure" (title or body) only refreshes the chart-structure files, so it is a quick build too.
let FAST = !!process.env.URL && (!process.env.INCOMING_HOOK_TITLE || /structure/i.test(process.env.INCOMING_HOOK_TITLE + ' ' + (process.env.INCOMING_HOOK_BODY || ''))) && process.env.FULL_REFRESH !== '1';
let BUDGET = (+(process.env.UNIVERSE_BUDGET_MIN || 11)) * 60e3;
const CONC = 10;
const t0 = Date.now();

async function nseList() {
  const r = await fetch('https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv', {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'text/csv,*/*' },
  });
  if (!r.ok) throw new Error('NSE list HTTP ' + r.status);
  const lines = (await r.text()).trim().split(/\r?\n/);
  const head = lines.shift().split(',').map((x) => x.trim());
  const iS = head.indexOf('SYMBOL'), iN = head.indexOf('NAME OF COMPANY'), iR = head.indexOf('SERIES'), iI = head.indexOf('ISIN NUMBER');
  return lines.map((l) => l.split(',')).filter((c) => ['EQ', 'BE', 'BZ'].includes((c[iR] || '').trim())).map((c) => ({ s: c[iS].trim(), n: c[iN].trim(), i: (c[iI] || '').trim() || null }));
}

// F&O lot sizes: NSE's own market-lot file, read at every build so lot revisions and new contract months appear by themselves.
async function fnoLots() {
  const r = await fetch('https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv', {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'text/csv,*/*' },
  });
  if (!r.ok) throw new Error('NSE lot file HTTP ' + r.status);
  const lines = (await r.text()).trim().split(/\r?\n/).map((l) => l.split(',').map((x) => x.trim()));
  const months = lines[0].slice(2).filter((m) => /^[A-Z]{3}-\d{2}$/i.test(m)).slice(0, 3).map((m) => m.toUpperCase());
  if (!months.length) throw new Error('NSE lot file: no contract months found');
  const num = (v) => (/^\d+$/.test(v || '') ? +v : null);
  const rows = [], idx = []; let stocks = false;
  for (const c of lines.slice(1)) {
    if (/individual securities/i.test(c[0] || '') || /^symbol$/i.test(c[1] || '')) { stocks = true; continue; }
    const lots = months.map((_, i) => num(c[2 + i]));
    if (!c[1] || lots.every((x) => x == null)) continue;
    (stocks ? rows : idx).push({ s: c[1], n: c[0], lots });
  }
  if (rows.length < 50) throw new Error('NSE lot file: only ' + rows.length + ' stocks parsed');
  return { asOf: new Date(Date.now() + 19800e3).toISOString().slice(0, 10), months, source: 'NSE market-lot file (fo_mktlots.csv)', rows, idx };
}

let old = { stocks: [] };
try { old = JSON.parse(await fs.readFile(OUT, 'utf8')); } catch { /* first run */ }
// Builds start from the repo copy each time, so carry progress forward from the copy already live on the site.
let seeded = false;
if (process.env.URL) {
  try {
    const r = await fetch(process.env.URL + '/data/universe.json', { headers: { 'Cache-Control': 'no-cache' } });
    if (r.ok) { const liveU = await r.json(); if ((liveU.stocks || []).length >= old.stocks.length) { old = liveU; seeded = true; console.log('Seeded from live site:', liveU.stocks.length, 'stocks'); } }
  } catch { /* ignore */ }
}
// A quick build is only safe when the live data was read back and is a full list; otherwise do the full refresh.
const liveAgeH = old.built ? (Date.now() - Date.parse(old.built)) / 3600e3 : Infinity;
// ...and when that data is under 26 hours old, so a missed daily refresh repairs itself at the next build.
if (FAST && !(seeded && old.stocks.length > 1000 && liveAgeH < 26)) { FAST = false; console.log('Live data missing or older than 26 hours: doing a full refresh instead of a quick build.'); }
if (FAST) { BUDGET = 0; console.log('Quick build (code push): keeping the live stock data, refreshing indices, ETFs and commodities only.'); }
const prev = new Map(old.stocks.map((x) => [x.s, x]));

// Live performance ledger. It lives only on the published site, so it must be read back before every build.
// If the live copy cannot be read the build stops: the previous deploy (and its ledger) then stays in place.
const SIG = new URL('../public/data/signals.json', import.meta.url);
let ledgerRaw = null;
try { ledgerRaw = JSON.parse(await fs.readFile(SIG, 'utf8')); } catch { /* none in the repo */ }
if (process.env.URL) {
  let got = false, lastErr;
  for (let k = 0; k < 4 && !got; k++) {
    try {
      const r = await fetch(process.env.URL + '/data/signals.json', { headers: { 'Cache-Control': 'no-cache' } });
      if (r.status === 404) { got = true; console.log('No signal ledger on the live site yet: starting one.'); }
      else if (r.ok) { const j = await r.json(); if (!Array.isArray(j.sig)) throw new Error('ledger malformed'); if (!ledgerRaw || j.sig.length >= ledgerRaw.sig.length) ledgerRaw = j; got = true; console.log('Signal ledger from live site:', j.sig.length, 'signals since', j.started); }
      else throw new Error('HTTP ' + r.status);
    } catch (e) { lastErr = e; await new Promise((res) => setTimeout(res, 3000 * (k + 1))); }
  }
  if (!got) { console.error('Could not read the live signal ledger (' + (lastErr && lastErr.message) + '). Stopping so the ledger is not lost.'); process.exit(1); }
}
const ledger = openLedger(ledgerRaw);
// EMA setup ledger and EMA radar data: same rule, they live on the published site and are read back before every build.
const ESIG = new URL('../public/data/ema-signals.json', import.meta.url), EOUT = new URL('../public/data/ema.json', import.meta.url);
let eRaw = null, emaOld = null;
try { eRaw = JSON.parse(await fs.readFile(ESIG, 'utf8')); } catch { /* none in the repo */ }
if (process.env.URL) {
  let got = false, lastErr;
  for (let k = 0; k < 4 && !got; k++) {
    try {
      const r = await fetch(process.env.URL + '/data/ema-signals.json', { headers: { 'Cache-Control': 'no-cache' } });
      if (r.status === 404) { got = true; console.log('No EMA ledger on the live site yet: starting one.'); }
      else if (r.ok) { const j = await r.json(); if (!Array.isArray(j.sig)) throw new Error('EMA ledger malformed'); if (!eRaw || j.sig.length >= eRaw.sig.length) eRaw = j; got = true; console.log('EMA ledger from live site:', j.sig.length, 'setups since', j.started); }
      else throw new Error('HTTP ' + r.status);
    } catch (e) { lastErr = e; await new Promise((res) => setTimeout(res, 3000 * (k + 1))); }
  }
  if (!got) { console.error('Could not read the live EMA ledger (' + (lastErr && lastErr.message) + '). Stopping so it is not lost.'); process.exit(1); }
  try { const r = await fetch(process.env.URL + '/data/ema.json', { headers: { 'Cache-Control': 'no-cache' } }); if (r.ok) emaOld = await r.json(); } catch { /* rebuilt at the next full refresh */ }
}
const eledger = openEmaLedger(eRaw);
ledger.engine = (String(NW.VERSION).match(/v([\d.]+)/) || [])[1] || null;

let list;
try { list = await nseList(); console.log('NSE symbols:', list.length); }
catch (e) { console.warn('Could not fetch NSE list (' + e.message + '); keeping existing universe.'); list = old.stocks.map((x) => ({ s: x.s, n: x.n })); }
if (LIMIT) list = list.slice(0, LIMIT);

const out = new Map(prev);
if (!FAST) { try { IXB = (await getChart('^NSEI', '1d')).bars; const x = EM.analyze(IXB, 200, '1d'); if (x.ok) REGIME = x.dist > 0 && x.sl >= 0 ? 'U' : x.dist < 0 && x.sl <= 0 ? 'D' : 'M'; } catch { IXB = null; } }
const handOver = barsOut(!FAST && !!(globalThis.WFSwitch && (globalThis.WFSwitch.vcpRecord || globalThis.WFSwitch.signalFacts))); // settled candles for scripts/vcp-worker.mjs; does nothing while both are off
const FWDBARS = new Map(), BENCH = {}, dayOfBar = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
const BENCH_NAMES = { '^CRSLDX': 'Nifty 500 (price index)', '^CNX100': 'Nifty 100 (price index)', 'NIFTYMIDCAP150.NS': 'Nifty Midcap 150 (price index)', 'NIFTYSMLCAP250.NS': 'Nifty Smallcap 250 (price index)' };
let done = 0, kept = 0, failed = 0;
async function one({ s, n, i }) {
  try {
    const ch = await getChart(s, '1d', { splits: true });
    FWDBARS.set(s, ch.bars.slice(-130).map((x) => ({ d: dayOfBar(x.t), o: x.o, h: x.h, l: x.l, c: x.c }))); // candles for the forward record of the ranked lists
    handOver.add(s, ch.bars, i);
    const f = await getFundamentals(s, ch.price);
    const row = { s, n, p: r2(ch.price), pe: r2(f.pe), mc: f.marketCap ? Math.round(f.marketCap / 1e7) : null, roe: r4(f.roe), roce: r4(f.roce),
      de: r2(f.debtToEquity), pb: r2(f.pb), sg: r4(f.salesCagr3), pg: r4(f.profitCagr3), h52: r2(ch.high52), l52: r2(ch.low52), fin: f.isFinancial ? 1 : 0 };
    // Value Radar inputs, from what was fetched above: security ID, unrounded earnings per share, operating cash flow, and the highest intraday price of the last 52 weeks (split-adjusted candles)
    if ((globalThis.WFSwitch || {}).valueRadar) Object.assign(row, valueFields(ch, f, i));
    const sc = scorecard(f); row.q = sc.total; row.qg = sc.grade[0];
    // profitability: sign and trajectory from the provider's statements (public/profit.js); null fields mean unknown, never a loss
    try { const pc = PF.classify(PF.fromFund(f, new Date().toISOString().slice(0, 10))); row.pfc = pc.cat; row.pfb = pc.badges; row.plr = r2(pc.lossReductionPct); row.pch = r2(pc.profitChangePct); row.pqi = pc.qCompared ? pc.qImproved + '/' + pc.qCompared : null; row.pas = pc.curAsOf || null; row.pbs = /eight discrete/.test(pc.basis || '') ? 'Q8' : pc.basis ? 'FY' : null; } catch (e) { row.pfc = null; console.warn('profitability not classified for', s, e.message); }
    // sector: the provider's classification, collected once per stock and carried forward with the date it was read. It is stored only with NEW signals.
    { const was0 = prev.get(s); if (was0 && was0.sec) { row.sec = was0.sec; row.ind = was0.ind || null; row.secd = was0.secd || null; } else if (Date.now() < SECT_UNTIL && !SECT_OFF.v) { try { const pf = await getProfile(s); if (pf.sector) { row.sec = pf.sector; row.ind = pf.industry || null; row.secd = new Date().toISOString().slice(0, 10); SECT_OFF.miss = 0; } else if (++SECT_OFF.miss >= 25) SECT_OFF.v = true; } catch { if (++SECT_OFF.miss >= 25) SECT_OFF.v = true; } } }
    if (REGIME) row.rg = REGIME;
    row.om = r4(f.operatingMargin); row.nm = r4(f.netMargin); row.fcf = f.fcf == null ? null : f.fcf > 0 ? 1 : 0;
    // Fundamentals tab inputs (null when the feed lacks the figure)
    Object.assign(row, { fy: r4(f.fcfYield), ey: r4(f.earningsYield), cfp: r2(f.cfoToProfit), ic: r2(f.interestCoverage), sg5: r4(f.salesCagr5), pg5: r4(f.profitCagr5),
      fs: f.fscore, fsn: f.fscoreOf, cmin: r4(f.minReturn), gy: f.growthYears, gyn: f.growthYearsOf, ag: r4(f.assetCagr3), eg: r4(f.ebitCagr3) });
    const pb2 = ch.bars.length > 1 ? ch.bars[ch.bars.length - 2].c : null; row.chg = pb2 ? r4(ch.price / pb2 - 1) : null;
    row.d = ch.lastBar ? new Date(ch.lastBar + 19800e3).toISOString().slice(0, 10) : null; row.nb = ch.bars.length;
    // A stale answer from the provider (its last candle is OLDER than the one already published) never replaces newer data.
    const was = prev.get(s);
    if (was && was.d && row.d && row.d < was.d) { EXC.push({ s, k: 'stale-response', d: row.d, had: was.d, note: 'provider answered with older data than the published row; published row kept' }); done++; return; }
    // late correction: the provider now shows a different close for the session that was published last time
    if (was && was.d && ok2(was.p)) { const b0 = ch.bars.find((x) => new Date(x.t + 19800e3).toISOString().slice(0, 10) === was.d); if (b0 && Math.abs(b0.c / was.p - 1) > 0.0005 && was.d !== row.d) EXC.push({ s, k: 'close-corrected', d: was.d, from: was.p, to: r2(b0.c), note: 'the close published for this session differs from the provider\'s later figure' }); }
    const dq = ch.quality || {};
    if ((dq.repaired || []).length) { row.rp = dq.repaired.map((x) => x.d); for (const x of dq.repaired) EXC.push({ s, k: 'repaired-day', d: x.d, note: `daily candle was empty at the provider; rebuilt from ${x.candles} intraday candles, close = ${x.close}` }); } else delete row.rp;
    if ((dq.missing || []).length) { row.gap = dq.missing; for (const d of dq.missing) EXC.push({ s, k: 'missing-day', d, note: 'the provider has a dated row with no prices and no intraday candles; the session is absent, nothing was filled in' }); } else delete row.gap;
    if (dq.duplicates) EXC.push({ s, k: 'duplicate-row', d: row.d, note: dq.duplicates + ' repeated date(s) from the provider; the later row was used' });
    // wave stage on daily (bars already fetched) and weekly charts
    const R = { '1d': NW.analyze(ch.bars, '1d') }, B = { '1d': ch.bars };
    row.wd = NW.stageOf(R['1d']);
    let coarseMonthly = false, monthsBlocked = null; // the provider sent finer-than-monthly candles for the monthly request, so months had to be rebuilt
    for (const [k, tf] of [['ww', '1wk'], ['wm', '1mo']]) { try { const c = await getChart(s, tf, { daily: ch.bars, held: ch.todayHeld }); B[tf] = c.bars; if (tf === '1mo' && c.quality && /daily/.test(c.quality.basis || '')) { coarseMonthly = true; monthsBlocked = c.quality.blocked || null; } R[tf] = NW.analyze(B[tf], tf); row[k] = NW.stageOf(R[tf]); } catch (e) { row[k] = null; if (tf === '1mo') monthsBlocked = /verified monthly/.test(e.message) ? 'history' : 'fetch'; } }
    if (monthsBlocked) EXC.push({ s, k: 'months-blocked', d: row.d, note: monthsBlocked === 'fetch' ? 'the monthly or daily history could not be read today; no new signal is written for this stock on this run and open ones are still followed' : 'the provider sent weekly candles for months and the daily history is too short to rebuild them; weekly candles are not used in their place and no new signal is written' });
    if (coarseMonthly) row.mq = 1; else delete row.mq;
    try { const v = NW.overall(R); row.v = { c: v.code, l: v.label, t: v.tone, a: v.align.color, m: v.method }; } catch { row.v = null; }
    try { auditLines(s, R, B); for (const tf of Object.keys(R)) { const r = R[tf]; if (r) for (const p of [r.primary, ...(r.alternates || [])]) auditCount(AU, NW, s, tf, B[tf], p); } } catch { /* audit only */ }
    { const lb = ch.bars.slice(-20).filter((x) => x.v > 0); row.adv = lb.length >= 10 ? r2(lb.reduce((m, x) => m + x.c * x.v, 0) / lb.length / 1e7) : null; } // average daily traded value, Rs crore
    try { const em = EM.all({ '1d': ch.bars, '1wk': B['1wk'], '1mo': B['1mo'] }); EMROWS[s] = EM.TFS.map((tf) => em[tf].map(EM.pack)); updateEma(eledger, EM, s, row, em, ch.bars, { regime: REGIME, engine: EM.VERSION, coarseMonthly, hold: monthsBlocked }); } catch (e) { console.warn('ema', s, e.message); }
    try { row.rsr = r4(VC.rsScore(ch.bars)); VCT.set(s, { tt: VC.trendTemplate(ch.bars, null), v: VC.detect(ch.bars, IXB) }); } catch (e) { row.rsr = null; }
    out.set(s, row);
    // the pivots of the count that produced each chart's reading, kept with a new signal so the setup can be re-drawn and reviewed later
    const piv = {}; try { for (const [K, tf] of [['D', '1d'], ['W', '1wk'], ['M', '1mo']]) { const pr = R[tf] && R[tf].primary; if (pr && Array.isArray(pr.P) && B[tf]) piv[K] = pr.P.map((q, i) => [B[tf][q.i] ? dayOfBar(B[tf][q.i].t) : null, r2(q.p), (pr.labels || [])[i] ?? null]); } } catch { /* optional detail */ }
    try { updateStock(ledger, s, row, ch.bars, { coarseMonthly, piv, hold: monthsBlocked }); } catch (e) { console.warn('ledger', s, e.message); }
  } catch { failed++; if (!out.has(s)) out.set(s, { s, n }); }
  done++;
  if (done % 100 === 0) console.log(`${done}/${list.length}  ${Math.round((Date.now() - t0) / 1000)}s`);
}
const SECT_UNTIL = t0 + BUDGET * 0.6, SECT_OFF = { v: false, miss: 0 }; // sector collection gives way to prices: it stops at 60% of the time budget, or after 25 misses in a row
const ok2 = (v) => v != null && isFinite(v);
const EXC = []; // data exceptions found in this run: written to public/data/exceptions.json
const r2 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);
const r4 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 10000) / 10000);

// refresh the stalest first so a time-boxed run still makes progress over several builds
const age = (x) => { const r = prev.get(x.s); return r && r.v !== undefined && r.fy !== undefined ? r.u || 0 : 0; };
list.sort((a, b) => age(a) - age(b));
const queue = [...list];
await Promise.all(Array.from({ length: CONC }, async () => {
  while (queue.length) {
    if (Date.now() - t0 > BUDGET) { kept += queue.length; queue.length = 0; break; }
    const it = queue.shift(); await one(it);
    const row = out.get(it.s); if (row) row.u = Date.now();
  }
}));

handOver.add('^NSEI', IXB); handOver.meta({ listed: list.length, done, failed, kept }); handOver.close();

// ---------- indices (price and wave counts only; an index has no company fundamentals) ----------
// Yahoo Finance tickers. A ticker Yahoo does not serve is skipped and reported, never invented.
const INDICES = [
  ['^NSEI', 'Nifty 50', 'Broad'], ['^NSMIDCP', 'Nifty Next 50', 'Broad'], ['^CNX100', 'Nifty 100', 'Broad'], ['^CNX200', 'Nifty 200', 'Broad'], ['^CRSLDX', 'Nifty 500', 'Broad'],
  ['^NSEMDCP50', 'Nifty Midcap 50', 'Broad'], ['NIFTY_MIDCAP_100.NS', 'Nifty Midcap 100', 'Broad'], ['^CNXSC', 'Nifty Smallcap 100', 'Broad'], ['NIFTYMIDCAP150.NS', 'Nifty Midcap 150', 'Broad'], ['NIFTYSMLCAP250.NS', 'Nifty Smallcap 250', 'Broad'],
  ['^NSEBANK', 'Nifty Bank', 'Sector'], ['^CNXIT', 'Nifty IT', 'Sector'], ['NIFTY_FIN_SERVICE.NS', 'Nifty Financial Services', 'Sector'], ['^CNXAUTO', 'Nifty Auto', 'Sector'], ['^CNXPHARMA', 'Nifty Pharma', 'Sector'],
  ['^CNXFMCG', 'Nifty FMCG', 'Sector'], ['^CNXMETAL', 'Nifty Metal', 'Sector'], ['^CNXREALTY', 'Nifty Realty', 'Sector'], ['^CNXENERGY', 'Nifty Energy', 'Sector'], ['^CNXINFRA', 'Nifty Infrastructure', 'Sector'],
  ['^CNXPSUBANK', 'Nifty PSU Bank', 'Sector'], ['NIFTY_PVT_BANK.NS', 'Nifty Private Bank', 'Sector'], ['^CNXMEDIA', 'Nifty Media', 'Sector'], ['NIFTY_HEALTHCARE.NS', 'Nifty Healthcare', 'Sector'], ['NIFTY_CONSR_DURBL.NS', 'Nifty Consumer Durables', 'Sector'], ['NIFTY_OIL_AND_GAS.NS', 'Nifty Oil & Gas', 'Sector'],
  ['^CNXPSE', 'Nifty PSE', 'Thematic'], ['^CNXCMDT', 'Nifty Commodities', 'Thematic'], ['^CNXCONSUM', 'Nifty India Consumption', 'Thematic'], ['^CNXSERVICE', 'Nifty Services Sector', 'Thematic'], ['^CNXMNC', 'Nifty MNC', 'Thematic'], ['^CNXDIVOPP', 'Nifty Dividend Opportunities 50', 'Thematic'], ['NIFTY_CPSE.NS', 'Nifty CPSE', 'Thematic'], ['NIFTY_IND_DEFENCE.NS', 'Nifty India Defence', 'Thematic'],
  ['^BSESN', 'BSE Sensex', 'Broad'], ['^INDIAVIX', 'India VIX (volatility, not investable)', 'Other'],
  // ---- commodities and ETFs (4th value: 'cmd' = global futures price in US dollars, 'etf' = fund traded on NSE in rupees) ----
  ['GC=F', 'Gold', 'Metal prices', 'cmd'], ['SI=F', 'Silver', 'Metal prices', 'cmd'], ['HG=F', 'Copper', 'Metal prices', 'cmd'], ['PL=F', 'Platinum', 'Metal prices', 'cmd'], ['PA=F', 'Palladium', 'Metal prices', 'cmd'], ['ALI=F', 'Aluminium', 'Metal prices', 'cmd'],
  ['CL=F', 'Crude oil (WTI)', 'Energy prices', 'cmd'], ['BZ=F', 'Crude oil (Brent)', 'Energy prices', 'cmd'], ['NG=F', 'Natural gas', 'Energy prices', 'cmd'],
  ['GOLDBEES.NS', 'Nippon India Gold BeES', 'Gold ETFs', 'etf'], ['SETFGOLD.NS', 'SBI Gold ETF', 'Gold ETFs', 'etf'], ['HDFCGOLD.NS', 'HDFC Gold ETF', 'Gold ETFs', 'etf'], ['GOLDIETF.NS', 'ICICI Prudential Gold ETF', 'Gold ETFs', 'etf'], ['AXISGOLD.NS', 'Axis Gold ETF', 'Gold ETFs', 'etf'],
  ['SILVERBEES.NS', 'Nippon India Silver BeES', 'Silver ETFs', 'etf'], ['SILVERIETF.NS', 'ICICI Prudential Silver ETF', 'Silver ETFs', 'etf'], ['HDFCSILVER.NS', 'HDFC Silver ETF', 'Silver ETFs', 'etf'], ['AXISILVER.NS', 'Axis Silver ETF', 'Silver ETFs', 'etf'],
  ['NIFTYBEES.NS', 'Nippon India Nifty 50 BeES', 'Index ETFs', 'etf'], ['BANKBEES.NS', 'Nippon India Bank BeES', 'Index ETFs', 'etf'], ['JUNIORBEES.NS', 'Nippon India Junior BeES (Next 50)', 'Index ETFs', 'etf'], ['ITBEES.NS', 'Nippon India IT BeES', 'Index ETFs', 'etf'],
  ['PSUBNKBEES.NS', 'Nippon India PSU Bank BeES', 'Index ETFs', 'etf'], ['PHARMABEES.NS', 'Nippon India Pharma BeES', 'Index ETFs', 'etf'], ['MID150BEES.NS', 'Nippon India Midcap 150 BeES', 'Index ETFs', 'etf'], ['CPSEETF.NS', 'CPSE ETF', 'Index ETFs', 'etf'],
  ['MON100.NS', 'Motilal Oswal Nasdaq 100 ETF', 'Index ETFs', 'etf'], ['MAFANG.NS', 'Mirae Asset NYSE FANG+ ETF', 'Index ETFs', 'etf'], ['HNGSNGBEES.NS', 'Nippon India Hang Seng BeES', 'Index ETFs', 'etf'],
];
const prevIdx = new Map((old.indices || []).map((x) => [x.s, x]));
const indices = [], idxFailed = [], idxPriceOnly = [], assetFailed = [];
for (const [ys, n, g, k] of INDICES) {
  const s = ys.replace(/\.NS$/, '');
  try {
    const ch = await getChart(ys, '1d');
    if (BENCH_NAMES[ys] && ch.bars && ch.bars.length) BENCH[BENCH_NAMES[ys]] = Object.fromEntries(ch.bars.slice(-130).map((x) => [dayOfBar(x.t), x.c]));
    if (!ch.bars || ch.bars.length < 30) {
      // The feed has a quote for this index but no price history: show the value, and say the wave count is unavailable.
      const qp = ch.quote && ch.quote.p; if (!(qp > 0)) throw new Error('no quote');
      const pc = ch.bars.length > 1 ? ch.bars.at(-2).c : (ch.quote && ch.quote.pc) || ch.prevClose;
      indices.push({ s, n, g, ...(k ? { k, yn: ch.name } : {}), idx: 1, po: 1, p: r2(qp), chg: pc ? r4(qp / pc - 1) : null, d: new Date((ch.providerTime || ch.lastBar || Date.now()) + 19800e3).toISOString().slice(0, 10), qt: ch.providerTime || null, u: Date.now() });
      idxPriceOnly.push(n); continue;
    }
    const row = { s, n, g, ...(k ? { k, yn: ch.name } : {}), idx: 1, p: r2(ch.bars.at(-1).c), h52: r2(ch.high52), l52: r2(ch.low52), u: Date.now() };
    const pb2 = ch.bars.length > 1 ? ch.bars[ch.bars.length - 2].c : null; row.chg = pb2 ? r4(row.p / pb2 - 1) : null;
    row.d = new Date(ch.lastBar + 19800e3).toISOString().slice(0, 10);
    const yr = ch.bars.slice(-250); if (!(row.h52 > 0)) { row.h52 = r2(Math.max(...yr.map((b) => b.h))); row.l52 = r2(Math.min(...yr.map((b) => b.l))); }
    const R = { '1d': NW.analyze(ch.bars, '1d') }; row.wd = NW.stageOf(R['1d']);
    for (const [k, tf] of [['ww', '1wk'], ['wm', '1mo']]) { try { R[tf] = NW.analyze((await getChart(ys, tf, { daily: ch.bars, held: ch.todayHeld })).bars, tf); row[k] = NW.stageOf(R[tf]); } catch { row[k] = null; } }
    try { const v = NW.overall(R); row.v = { c: v.code, l: v.label, t: v.tone, a: v.align.color, m: v.method }; } catch { row.v = null; }
    indices.push(row);
  } catch (e) { (k ? assetFailed : idxFailed).push(n); if (prevIdx.has(s)) indices.push(prevIdx.get(s)); }
}
console.log(`Indices: ${indices.length} of ${INDICES.length} available.` + (idxFailed.length ? ' No data today for: ' + idxFailed.join(', ') : ''));

const live = new Set(list.map((x) => x.s));
const stocks = [...out.values()].filter((x) => live.has(x.s) || LIMIT);
// ---------- trend template, contraction base and how they fit the wave count ----------
// Strength rank: each stock's weighted 12-month return, ranked 1 to 99 against every other stock here (our own calculation).
let vcpStats = old.vcp || null;
if (!FAST) {
  const ranked = stocks.filter((x) => x.rsr != null).sort((a, b) => a.rsr - b.rsr);
  ranked.forEach((x, i) => { x.rs = Math.max(1, Math.min(99, Math.round(((i + 0.5) / ranked.length) * 100))); });
  for (const x of stocks) {
    if (x.rsr == null) x.rs = null;
    const t = VCT.get(x.s); if (!t) continue;
    const tt = t.tt, v = t.v;
    if (tt) { const k = tt.tests[6]; k.ok = x.rs == null ? null : x.rs >= 70; const kn = tt.tests.filter((q) => q.ok !== null); tt.pass = kn.filter((q) => q.ok).length; tt.of = kn.length; tt.all = tt.tests.every((q) => q.ok === true); }
    x.tt = tt ? { p: tt.pass, o: tt.of, a: tt.all ? 1 : 0, f: tt.tests.map((q) => (q.ok === true ? '1' : q.ok === false ? '0' : '-')).join(''), l: tt.long200 ? 1 : 0 } : null;
    x.vc = v && v.ok ? { st: v.state, fp: v.footprint, n: v.n, dp: v.depths.map((d) => Math.round(d * 1000) / 10), pv: r2(v.pivot), sp: r2(v.stop), rk: r4(v.risk), ds: r4(v.dist), dry: r2(v.dry), bv: r2(v.boVol), q: v.quality, w: v.base.weeks, fl: (v.flat ? 'F' : '') + (v.u200 ? 'U' : '') + (v.squat ? 'S' : '') + (v.viol ? 'V' : '') + (v.fast ? 'T' : '') + (v.loose ? 'L' : '') + (v.vsIx && v.vsIx.mult > 3 && v.depths[0] >= 0.2 ? 'X' : ''), vl: r2(v.volLast) } : null;
    const c = VC.combine(tt, v, { wd: x.wd, ww: x.ww, wm: x.wm }); x.vw = { c: c.code, l: c.label, t: c.tone };
  }
  const cnt = (f) => stocks.reduce((m, x) => { const k = f(x); if (k != null) m[k] = (m[k] || 0) + 1; return m; }, {});
  vcpStats = { version: VC.VERSION, checked: stocks.filter((x) => x.tt).length, ranked: ranked.length, template: stocks.filter((x) => x.tt && x.tt.a).length, bases: stocks.filter((x) => x.vc).length,
    states: cnt((x) => (x.vc ? x.vc.st : null)), fit: cnt((x) => (x.vw ? x.vw.c : null)), contractions: cnt((x) => (x.vc ? x.vc.n : null)) };
  console.log('Trend template and bases:', JSON.stringify(vcpStats));
}
const latestD = stocks.reduce((m, x) => (x.d && x.d > m ? x.d : m), ''); if (!FAST) for (const x of stocks) auditRow(AU, x, latestD);
const universe = { regime: FAST ? (old.regime || null) : REGIME, vcp: vcpStats, lineAudit: FAST ? (old.lineAudit || null) : LA, audit: FAST ? (old.audit || null) : AU, built: FAST && old.built ? old.built : new Date().toISOString(), published: new Date().toISOString(), total: stocks.length, peFilter: 'pe > 0', engine: NW.VERSION, stats: { updated: done, failed, skipped: kept, noData: stocks.filter((x) => x.p == null).length, peNonPositive: stocks.filter((x) => x.p != null && !(x.pe > 0)).length, indexFailed: idxFailed, indexPriceOnly: idxPriceOnly, assetFailed }, indices, stocks };
let fno = null;
try { fno = await fnoLots(); console.log(`F&O lots: ${fno.rows.length} stocks, months ${fno.months.join(', ')}.`); }
catch (e) {
  console.warn('F&O lots:', e.message);
  if (old.fno && old.fno.rows && !old.fno.seed) fno = { ...old.fno, stale: true };
  else { try { fno = JSON.parse(await fs.readFile(new URL('./fno-seed.json', import.meta.url), 'utf8')); } catch { fno = null; } }
}
universe.fno = fno;
// ---------- whole-universe data check: one cutoff date, and every stock that does not sit on it ----------
// Written at every full refresh. A quick build (code push) republishes the live copy unchanged.
const XOUT = new URL('../public/data/exceptions.json', import.meta.url);
let exceptions = null;
if (FAST) { try { const r = await fetch(process.env.URL + '/data/exceptions.json', { headers: { 'Cache-Control': 'no-cache' } }); if (r.ok) exceptions = await r.json(); } catch { /* none yet */ } if (!exceptions) exceptions = { pending: true, note: 'Written at the next full refresh.', rows: [] }; }
else {
  for (const x of stocks) if (x.p != null && x.d && latestD && x.d < latestD) EXC.push({ s: x.s, k: 'older-as-of', d: x.d, note: `last accepted candle is ${x.d}; the list cutoff is ${latestD}` + (x.adv != null && x.adv < 0.05 ? ' (very thinly traded: possibly no trade)' : '') });
  const by = EXC.reduce((m, e) => { m[e.k] = (m[e.k] || 0) + 1; return m; }, {});
  exceptions = { built: universe.built, cutoff: latestD || null, engine: NW.VERSION, checked: done, counts: by, kinds: { 'older-as-of': 'last accepted candle is older than the list cutoff', 'repaired-day': 'empty daily row rebuilt from the same session\'s intraday candles', 'missing-day': 'empty daily row that could not be rebuilt; the session is absent', 'stale-response': 'provider answered with older data than already published; published row kept', 'close-corrected': 'provider later changed the close of the previously published session', 'duplicate-row': 'provider repeated a date; later row used' }, rows: EXC.sort((a, b) => (a.k + a.s < b.k + b.s ? -1 : 1)) };
  universe.cutoff = latestD || null; universe.dataCheck = { cutoff: latestD || null, counts: by, file: 'data/exceptions.json' };
  console.log('Data check: cutoff', latestD, JSON.stringify(by));
}
if (FAST) { universe.cutoff = old.cutoff || null; universe.dataCheck = old.dataCheck || null; }
// ---------- level scan: every stock, every timeframe, every build (quick builds included) ----------
// A row whose trigger, invalidation or first target is not a possible price loses its target and risk/reward here, with a reason.
// After that pass, any row that still carries a risk/reward must pass the validator, or the build stops and the last healthy copy stays live.
{
  const LS = { at: new Date().toISOString(), engine: NW.VERSION, scanned: 0, withTarget: 0, withdrawn: 0, invalidEligible: 0, byReason: {}, byTimeframe: { D: 0, W: 0, M: 0 }, byDirection: { bullish: 0, bearish: 0 }, rows: [] };
  for (const x of stocks) for (const [k, tf] of [['wd', 'D'], ['ww', 'W'], ['wm', 'M']]) {
    const w = x[k]; if (!w || (w.d !== 1 && w.d !== -1)) continue; LS.scanned++;
    const hit = NW.auditStage(w, x.p);
    if (hit) { LS.withdrawn++; LS.byReason[hit.reason] = (LS.byReason[hit.reason] || 0) + 1; LS.byTimeframe[tf]++; LS.byDirection[w.d === 1 ? 'bullish' : 'bearish']++; LS.rows.push({ s: x.s, tf, dir: w.d, reason: hit.reason, raw: hit.raw, close: x.p, d: x.d }); }
    if (w.ls && !hit) LS.byReason[w.ls] = (LS.byReason[w.ls] || 0) + 1; // withdrawn by the engine itself during this refresh
    if (w.rr != null) { LS.withTarget++; const v = NW.validateLevels({ dir: w.d, ref: w.tr != null ? w.tr : x.p, inv: w.inv, t1: w.t1 }); if (!v.ok) LS.invalidEligible++; }
  }
  const { rows, ...sum } = LS; universe.levelScan = { ...sum, file: 'data/level-scan.json' };
  await fs.mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
  await fs.writeFile(new URL('../public/data/level-scan.json', import.meta.url), JSON.stringify(LS));
  console.log('Level scan:', JSON.stringify(sum));
  if (LS.invalidEligible > 0) { console.error(`Level scan failed: ${LS.invalidEligible} rows carry a risk/reward on levels that do not pass validation. Stopping; the last published copy stays live.`); process.exit(1); }
}
const GATE = {};
// ---------- daily archive of the ranked Top setups lists (full refresh only; never back-filled, never rewritten) ----------
{
  const TOUT = new URL('../public/data/top-history.json', import.meta.url);
  let prevTop = null, readOk = false;
  if (process.env.URL) { for (let i = 0; i < 3 && !readOk; i++) { try { const r = await fetch(process.env.URL + '/data/top-history.json', { headers: { 'Cache-Control': 'no-cache' } }); if (r.ok) { prevTop = await r.json(); readOk = true; } else if (r.status === 404) { readOk = true; } } catch { /* retry */ } } }
  else readOk = true;
  if (!readOk) { console.error('Could not read the live Top setups archive. Stopping so the history is not lost.'); process.exit(1); }
  let outTop = prevTop || { pending: true, note: 'The first day is archived at the next full refresh.', days: [] };
  if (!FAST) { const { appendTop } = await import('./top-history.mjs'); const dd = stocks.map((x) => x.d).filter(Boolean).sort(); const r = appendTop(prevTop, { date: dd.length ? dd[dd.length - 1] : null, built: new Date().toISOString(), engine: NW.VERSION, scoreVersion: globalThis.WFScore.VERSION, stocks, S: globalThis.WFScore, EM: globalThis.EMAR }); outTop = r.archive; console.log('Top setups archive:', r.added ? 'added ' + outTop.days[outTop.days.length - 1].d : 'not added (' + r.why + ')', '· days held', outTop.days.length); }
  await fs.mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
  await fs.writeFile(TOUT, JSON.stringify(outTop));
  // ---------- forward record of those lists: read back from the live site, moved forward on a full refresh, never rebuilt from scratch ----------
  const FOUT = new URL('../public/data/top-forward.json', import.meta.url);
  let prevF = null, fOk = false;
  if (process.env.URL) { for (let i = 0; i < 3 && !fOk; i++) { try { const r = await fetch(process.env.URL + '/data/top-forward.json', { headers: { 'Cache-Control': 'no-cache' } }); if (r.ok) { prevF = await r.json(); fOk = true; } else if (r.status === 404) { fOk = true; } } catch { /* retry */ } } }
  else fOk = true;
  if (!fOk) { console.error('Could not read the live forward record of the Top lists. Stopping so the record is not lost.'); process.exit(1); }
  let outF = prevF || { pending: true, note: 'The forward record starts with the first archived list.', books: null };
  if (!FAST && outTop.days && outTop.days.length && IXB && IXB.length) {
    const { stepForward } = await import('./top-forward.mjs');
    const sessions = IXB.slice(-130).map((x) => dayOfBar(x.t));
    outF = stepForward(prevF && prevF.books ? prevF : null, outTop, (sym) => FWDBARS.get(sym) || null, sessions, BENCH, new Date().toISOString());
    // challenger books: the same stepping code on the challenger's own lists, kept under their own name and never mixed into the original books
    try { const prevC = (prevF && prevF.challengers) || {}, ch = {};
      for (const name of Object.keys(outTop.challengers || {})) { const view = { days: outTop.days.filter((d) => d.policies && d.policies[name]).map((d) => ({ ...d, bull: d.policies[name].bull })) };
        if (view.days.length) ch[name] = stepForward(prevC[name] && prevC[name].books ? prevC[name] : null, view, (sym) => FWDBARS.get(sym) || null, sessions, BENCH, new Date().toISOString()); }
      if (Object.keys(ch).length) outF.challengers = ch; } catch (e) { console.warn('challenger forward book not stepped:', e.message); }
    console.log('Top lists forward record:', JSON.stringify(Object.fromEntries(Object.entries(outF.summary).map(([k, v]) => [k, { days: v.days, entered: v.entered, closed: v.closed, noFill: v.noFill, evidence: v.evidence }]))));
  }
  await fs.writeFile(FOUT, JSON.stringify(outF));
  Object.assign(GATE, { top: outTop, prevTop, fwd: outF, prevFwd: prevF });
}
// run log: when the data cutoff was and when the job actually finished (kept for the last 60 runs)
universe.runs = [...(old.runs || []), { kind: FAST ? 'quick' : 'full', started: new Date(t0).toISOString(), finished: new Date().toISOString(), cutoff: FAST ? (old.cutoff || null) : (latestD || null), updated: done, failed, skipped: kept }].slice(-60);
await fs.mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
await fs.writeFile(XOUT, JSON.stringify(exceptions));
await fs.writeFile(OUT, JSON.stringify(universe));
const dates = stocks.map((x) => x.d).filter(Boolean).sort();
const L = FAST && ledgerRaw ? ledgerRaw : closeLedger(ledger, dates.length ? dates[dates.length - 1] : null);
  // exit research: derived from the ledger and the candles on every full refresh; a quick build republishes the last copy
  { const XOUT = new URL('../public/data/exit-research.json', import.meta.url); let ex = { pending: true, note: 'Exit research is worked out at the next full refresh (3:45 PM IST on trading days).' };
    if (!FAST) { try { const { buildExitResearch } = await import('./exit-research.mjs'); ex = buildExitResearch(L.sig, (sym) => FWDBARS.get(sym) || null, new Date().toISOString()); console.log('Exit research:', JSON.stringify(ex.scope)); }
      catch (e) { ex = { pending: true, failed: String(e && e.message || e), note: 'Exit research could not be worked out at this refresh. The signal ledger is not affected.' }; console.error('Exit research failed (derived research only; the refresh continues):', e); } }
    else if (process.env.URL) { try { const r = await fetch(process.env.URL + '/data/exit-research.json', { headers: { 'Cache-Control': 'no-cache' } }); if (r.ok) ex = await r.json(); } catch { /* shown as pending */ } }
    const POUT = new URL('../public/data/exit-paths.json', import.meta.url); let paths = ex.paths || null; delete ex.paths;
    if (!paths && FAST && process.env.URL) { try { const r = await fetch(process.env.URL + '/data/exit-paths.json', { headers: { 'Cache-Control': 'no-cache' } }); if (r.ok) paths = await r.json(); } catch { /* shown as unavailable */ } }
    await fs.writeFile(POUT, JSON.stringify(paths || { pending: true }));
    await fs.writeFile(XOUT, JSON.stringify(ex));
    // daily accounts, limited books and the completed-close experiment: worked out on EVERY build from the two files above, which are not changed.
    // A failure here publishes "pending" for this file only; the ledger, the ranks and the published research are not affected.
    { let bk = { pending: true, note: 'The daily accounts are worked out after the exit research and its candle paths are published.' };
      try { if (paths && paths.rows && ex.rows) { const { buildBooks } = await import('../public/exit-books.mjs'), { compare } = await import('../public/benchmark.mjs'), sw = globalThis.WFSwitch || {};
          bk = buildBooks(ex, paths, { allocate: globalThis.WFBasket.allocate, switches: sw, built: new Date().toISOString() });
          if (!bk.pending && sw.benchmark !== false) { const base = globalThis.WFCal.prev(bk.start.firstSession), { loadTri } = await import('./tri.mjs'), P500 = BENCH['Nifty 500 (price index)'] || null, tri = await loadTri({ price: P500, isSession: globalThis.WFCal.isSession }), need = [base, ...bk.sessions.filter((d) => d >= bk.start.firstSession)], cut = (m) => (m ? Object.fromEntries(need.filter((d) => m[d] != null).map((d) => [d, m[d]])) : null);
            bk.benchmark = { base, price: { name: 'Nifty 500 (price index)', values: cut(P500) }, others: Object.fromEntries(Object.entries(BENCH).filter(([k]) => k !== 'Nifty 500 (price index)').map(([k, v]) => [k, cut(v)])), tri: { status: tri.status, spec: tri.spec, reasons: tri.reasons, provider: tri.provider || null, values: tri.values ? cut(tri.values) : null } }; }
          console.log('Exit books:', JSON.stringify({ books: (bk.books || []).length, recount: bk.recount, sectors: bk.sectorCoverage, tri: bk.benchmark && bk.benchmark.tri.status })); } }
      catch (e) { bk = { pending: true, failed: String(e && e.message || e), note: 'The daily accounts could not be worked out at this build.' }; console.error('Exit books failed (the build continues):', e); }
      await fs.writeFile(new URL('../public/data/exit-books.json', import.meta.url), JSON.stringify(bk)); } }
// settled candles behind every logged signal, for the percentage results on Performance (scripts/price-paths.mjs); it reads candles already fetched above and changes no other file
if ((globalThis.WFSwitch || {}).pctPaths) { const { publish, FIRST } = await import('./price-paths.mjs'), Cal = globalThis.WFCal;
  try { await publish({ mode: globalThis.WFSwitch.pctPaths, full: !FAST, url: process.env.URL, dir: new URL('../public/data/paths/', import.meta.url), sessions: latestD ? [...(Cal.isSession(FIRST) ? [FIRST] : []), ...Cal.between(FIRST, latestD)] : [], symbols: stocks.map((x) => x.s), barsOf: (s) => FWDBARS.get(s) || null, at: new Date().toISOString() }); }
  catch (e) { console.error('The published price record could not be read (' + e.message + '). Stopping so it is not lost; the last published copy stays live.'); process.exit(1); } }
// index lists and valuation history for Value Radar: only what config/data-rights.json allows; without a permission the files say what is missing. A fault here never stops the build
if ((globalThis.WFSwitch || {}).valueRadar) { try { const { publish } = await import('./members.mjs'), root = new URL('../', import.meta.url).pathname, rights = JSON.parse(await fs.readFile(root + 'config/data-rights.json', 'utf8')), out = root + 'public/data/value', today = new Date(Date.now() + 19800e3).toISOString().slice(0, 10);
    console.log('Index lists:', JSON.stringify(publish({ store: root + 'licensed', out, rights, today })));
    const src = root + 'licensed/earnings', has = await fs.stat(src).then(() => true, () => false); if (has) { const { run } = await import('./value-history.mjs'); const h = run({ folder: src, out, rights, asOf: today }); console.log('Valuation history:', JSON.stringify(h).slice(0, 300)); }
    if (!FAST && globalThis.WFSwitch.valueEvidence === true) { const { record } = await import('./value-evidence.mjs'), rd = async (f) => fs.readFile(out + '/' + f, 'utf8').then(JSON.parse, () => null); console.log('Valuation evidence:', JSON.stringify(record({ universe, history: await rd('history.json'), sets: ((await rd('index.json')) || {}).sets, on: true, rights, dir: root + 'licensed/evidence', at: new Date().toISOString() }))); }
  } catch (e) { console.error('Index lists not written (the build continues; the pages say that the lists are unavailable):', e.message); } }
// blind review pack: prepared once from the ledger, then frozen. Rebuilding it on a longer ledger would give a window code to another
// stock, and a reviewer's returned sheet would no longer match the answer key. Preparing it is not a review.
{ const ROUT = new URL('../public/data/review-pack.json', import.meta.url); const { buildReviewPack, packFrozen } = await import('./review-pack.mjs');
  let live = null, readOk = !process.env.URL;
  for (let i = 0; i < 3 && !readOk; i++) { try { const r = await fetch(process.env.URL + '/data/review-pack.json', { headers: { 'Cache-Control': 'no-cache' } }); if (r.ok) { live = await r.json(); readOk = true; } else if (r.status === 404) readOk = true; } catch { /* retry */ } }
  if (!readOk) { console.error('Could not read the live review pack. Stopping so a pack that may be with a reviewer is not replaced.'); process.exit(1); }
  let pack = live || { pending: true, note: 'The review pack is prepared at the next full refresh (3:45 PM IST on trading days).' };
  if (packFrozen(live)) console.log('Review pack: kept as published on', live.built);
  else if (!FAST) { try { pack = buildReviewPack(L.sig, stocks, new Date().toISOString()); console.log('Review pack:', JSON.stringify(pack.counts)); } catch (e) { pack = { pending: true, failed: String(e && e.message || e), note: 'The review pack could not be prepared at this refresh.' }; console.error('Review pack failed (the refresh continues):', e); } }
  await fs.writeFile(ROUT, JSON.stringify(pack)); }
{ const nl = flagLevels(L.sig); if (nl) console.log('Signal ledger: flagged', nl, 'older records whose levels are not possible prices (records kept as published).'); } // additive flag, applied on every build
await fs.writeFile(SIG, JSON.stringify(L));
// EMA radar data file and EMA ledger. A quick build republishes the live copies unchanged.
const lastD = dates.length ? dates[dates.length - 1] : null;
const emaFile = FAST ? (emaOld || { stale: true, rows: {} }) : { version: EM.VERSION, built: new Date().toISOString(), asOf: lastD, def: EM.DEF, periods: EM.PERIODS, tfs: EM.TFS, codes: EM.CODES, regime: REGIME,
  cols: ['ema', 'distPct', 'atrDist', 'slopeAtr10', 'state', 'candlesSinceTouch', 'touches', 'held', 'gaveWay', 'volRatio'], rows: Object.fromEntries(Object.entries({ ...((emaOld && emaOld.rows) || {}), ...EMROWS }).filter(([k]) => live.has(k) || LIMIT)) };
await fs.writeFile(EOUT, JSON.stringify(emaFile));
const EL = FAST && eRaw ? eRaw : closeEmaLedger(eledger, lastD);
await fs.writeFile(ESIG, JSON.stringify(EL));
console.log(`EMA radar: ${Object.keys(emaFile.rows || {}).length} stocks. EMA ledger: ${EL.sig.length} setups (${EL.added || 0} new today).`);
// ---------- publication gate: the last step. Anything financially impossible or rewritten stops the build and the previous deploy stays live. ----------
{ const { publishGate } = await import('./publish-check.mjs');
  const bad = publishGate({ universe, audit: NW.auditStage, ledger: L, prevLedger: ledgerRaw, ...GATE });
  await fs.writeFile(new URL('../public/data/publish-check.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), kind: FAST ? 'quick' : 'full', engine: NW.VERSION, failures: bad, checked: { stocks: stocks.length, signals: L.sig.length, archivedDays: (GATE.top && GATE.top.days || []).length } }));
  if (bad.length) { console.error('Publication gate FAILED (' + bad.length + '):\n' + bad.join('\n')); process.exit(1); }
  console.log('Publication gate: passed.'); }
console.log(`Signal ledger: ${L.sig.length} signals since ${L.started}.`);
console.log(`Universe: ${stocks.length} symbols, ${stocks.filter((x) => x.pe > 0).length} with PE > 0. Updated ${done}, skipped (time budget) ${kept}, failed ${failed}.`);
