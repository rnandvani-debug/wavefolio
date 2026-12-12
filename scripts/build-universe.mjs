// Builds public/data/universe.json: every NSE equity (series EQ/BE) with PE > 0, plus key fundamentals.
// Runs as the Netlify build command, or locally: `node scripts/build-universe.mjs`.
// Env: UNIVERSE_LIMIT (test with a few symbols), UNIVERSE_BUDGET_MIN (stop early, keep old values; default 11).
import fs from 'node:fs/promises';
import { getFundamentals, getChart, scorecard } from '../netlify/shared/yahoo.mjs';
await import('../public/neowave.js'); // attaches globalThis.NeoWave
const NW = globalThis.NeoWave;
const stage = (bars, tf) => { try { return NW.stageOf(NW.analyze(bars, tf)); } catch { return null; } };

const OUT = new URL('../public/data/universe.json', import.meta.url);
const LIMIT = +(process.env.UNIVERSE_LIMIT || 0);
const BUDGET = (+(process.env.UNIVERSE_BUDGET_MIN || 11)) * 60e3;
const CONC = 10;
const t0 = Date.now();

async function nseList() {
  const r = await fetch('https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv', {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', Accept: 'text/csv,*/*' },
  });
  if (!r.ok) throw new Error('NSE list HTTP ' + r.status);
  const lines = (await r.text()).trim().split(/\r?\n/);
  const head = lines.shift().split(',').map((x) => x.trim());
  const iS = head.indexOf('SYMBOL'), iN = head.indexOf('NAME OF COMPANY'), iR = head.indexOf('SERIES');
  return lines.map((l) => l.split(',')).filter((c) => ['EQ', 'BE', 'BZ'].includes((c[iR] || '').trim())).map((c) => ({ s: c[iS].trim(), n: c[iN].trim() }));
}

let old = { stocks: [] };
try { old = JSON.parse(await fs.readFile(OUT, 'utf8')); } catch { /* first run */ }
// Builds start from the repo copy each time, so carry progress forward from the copy already live on the site.
if (process.env.URL) {
  try {
    const r = await fetch(process.env.URL + '/data/universe.json', { headers: { 'Cache-Control': 'no-cache' } });
    if (r.ok) { const liveU = await r.json(); if ((liveU.stocks || []).length >= old.stocks.length) { old = liveU; console.log('Seeded from live site:', liveU.stocks.length, 'stocks'); } }
  } catch { /* ignore */ }
}
const prev = new Map(old.stocks.map((x) => [x.s, x]));

let list;
try { list = await nseList(); console.log('NSE symbols:', list.length); }
catch (e) { console.warn('Could not fetch NSE list (' + e.message + '); keeping existing universe.'); list = old.stocks.map((x) => ({ s: x.s, n: x.n })); }
if (LIMIT) list = list.slice(0, LIMIT);

const out = new Map(prev);
let done = 0, kept = 0, failed = 0;
async function one({ s, n }) {
  try {
    const ch = await getChart(s, '1d');
    const f = await getFundamentals(s, ch.price);
    const row = { s, n, p: r2(ch.price), pe: r2(f.pe), mc: f.marketCap ? Math.round(f.marketCap / 1e7) : null, roe: r4(f.roe), roce: r4(f.roce),
      de: r2(f.debtToEquity), pb: r2(f.pb), sg: r4(f.salesCagr3), pg: r4(f.profitCagr3), h52: r2(ch.high52), l52: r2(ch.low52), fin: f.isFinancial ? 1 : 0 };
    const sc = scorecard(f); row.q = sc.total; row.qg = sc.grade[0];
    row.om = r4(f.operatingMargin); row.nm = r4(f.netMargin); row.fcf = f.fcf == null ? null : f.fcf > 0 ? 1 : 0;
    const pb2 = ch.bars.length > 1 ? ch.bars[ch.bars.length - 2].c : null; row.chg = pb2 ? r4(ch.price / pb2 - 1) : null;
    row.d = ch.lastBar ? new Date(ch.lastBar + 19800e3).toISOString().slice(0, 10) : null;
    // wave stage on daily (bars already fetched) and weekly charts
    const R = { '1d': NW.analyze(ch.bars, '1d') };
    row.wd = NW.stageOf(R['1d']);
    for (const [k, tf] of [['ww', '1wk'], ['wm', '1mo']]) { try { R[tf] = NW.analyze((await getChart(s, tf)).bars, tf); row[k] = NW.stageOf(R[tf]); } catch { row[k] = null; } }
    try { const v = NW.overall(R); row.v = { c: v.code, l: v.label, t: v.tone, a: v.align.color }; } catch { row.v = null; }
    out.set(s, row);
  } catch { failed++; if (!out.has(s)) out.set(s, { s, n }); }
  done++;
  if (done % 100 === 0) console.log(`${done}/${list.length}  ${Math.round((Date.now() - t0) / 1000)}s`);
}
const r2 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);
const r4 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 10000) / 10000);

// refresh the stalest first so a time-boxed run still makes progress over several builds
const age = (x) => { const r = prev.get(x.s); return r && r.v !== undefined ? r.u || 0 : 0; };
list.sort((a, b) => age(a) - age(b));
const queue = [...list];
await Promise.all(Array.from({ length: CONC }, async () => {
  while (queue.length) {
    if (Date.now() - t0 > BUDGET) { kept += queue.length; queue.length = 0; break; }
    const it = queue.shift(); await one(it);
    const row = out.get(it.s); if (row) row.u = Date.now();
  }
}));

const live = new Set(list.map((x) => x.s));
const stocks = [...out.values()].filter((x) => live.has(x.s) || LIMIT);
const universe = { built: new Date().toISOString(), total: stocks.length, peFilter: 'pe > 0', engine: NW.VERSION, stats: { updated: done, failed, skipped: kept, noData: stocks.filter((x) => x.p == null).length, peNonPositive: stocks.filter((x) => x.p != null && !(x.pe > 0)).length }, stocks };
await fs.mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
await fs.writeFile(OUT, JSON.stringify(universe));
console.log(`Universe: ${stocks.length} symbols, ${stocks.filter((x) => x.pe > 0).length} with PE > 0. Updated ${done}, skipped (time budget) ${kept}, failed ${failed}.`);
