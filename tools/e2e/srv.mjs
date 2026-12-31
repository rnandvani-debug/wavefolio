import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const HERE = path.dirname(new URL(import.meta.url).pathname), R = path.resolve(HERE, '../..');
const { computeMetrics, qualityScore, scorecard } = await import(R + '/netlify/shared/yahoo.mjs');
await import(R + '/public/neowave.js'); const NW = globalThis.NeoWave;
const M = JSON.parse(fs.readFileSync(path.join(HERE, 'mock.json')));
// optional: a private folder of real candles kept outside the repo (REAL_DIR), for checks on actual stocks
if (process.env.REAL_DIR) for (const f of fs.readdirSync(process.env.REAL_DIR)) if (f.endsWith('.json')) M[f.slice(0, -5).replace(/^IDX_/, '^')] = JSON.parse(fs.readFileSync(path.join(process.env.REAL_DIR, f)));
M.NEWCO = { '1d': M.TCS['1d'].slice(-25), '1wk': M.TCS['1wk'].slice(-6), '1mo': M.TCS['1mo'].slice(-2) };
const yrs = ['2022-03-31', '2023-03-31', '2024-03-31', '2025-03-31', '2026-03-31'];
const ser = (b, g) => yrs.map((d, k) => ({ d, v: b * Math.pow(1 + g, k) }));
const qs = ['2025-09-30', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'].map((d, k) => ({ d, v: 6e11 + k * 1e10 }));
function S(bank) {
  const s = { annualNetIncome: ser(3.8e11, .07), annualStockholdersEquity: ser(8e11, .05), annualTotalAssets: ser(1.4e12, .06), annualOrdinarySharesNumber: ser(3.618e9, 0),
    annualOperatingRevenue: ser(1.9e12, .08), annualOperatingCashFlow: ser(4e11, .06), annualTotalDebt: ser(8e10, 0), trailingNetIncome: [{ d: '2026-09-30', v: 4.9e11 }],
    quarterlyOperatingRevenue: qs, quarterlyNetIncome: qs.map((x) => ({ d: x.d, v: x.v * .2 })), annualInterestExpense: ser(8e9, 0) };
  if (!bank) Object.assign(s, { annualEBIT: ser(5e11, .07), annualCurrentLiabilities: ser(4e11, .04), annualFreeCashFlow: ser(3.6e11, .05), annualCapitalExpenditure: ser(-4e10, 0), annualCashAndCashEquivalents: ser(9e10, 0), quarterlyEBIT: qs.map((x) => ({ d: x.d, v: x.v * .26 })) });
  return s;
}
{ // VCPMOCK: a long synthetic daily series with a 3-pullback base for TCS
  let b = [], p = 1000; const t0 = Date.UTC(2025, 3, 1); const add = (c, v = 1e5) => { b.push({ t: t0 + b.length * 86400e3, o: p, h: Math.max(p, c) * 1.004, l: Math.min(p, c) * 0.996, c, v }); p = c; };
  for (let i = 0; i < 330; i++) add(p * (1 + 0.003 + 0.004 * Math.sin(i / 3)));
  const leg = (to, d, v) => { const s0 = p; for (let i = 1; i <= d; i++) add(s0 + (to - s0) * i / d, v); };
  const top = p; leg(top * 0.8, 12, 2e5); leg(top * 0.97, 12, 1.2e5); leg(top * 0.97 * 0.91, 8, 9e4); leg(top * 0.975, 8, 8e4); leg(top * 0.975 * 0.96, 6, 4e4); leg(top * 0.972, 5, 4e4);
  M.TCS['1d'] = b; }
const uni = JSON.parse(fs.readFileSync(R + '/public/data/universe.json'));
{ const fits = [['ALIGN', 'Base agrees with the wave count', 'buy'], ['LATE', 'Base in a mature trend', 'watch'], ['CONF', 'Pattern and wave count disagree', 'bear'], ['VCP', 'Base without wave support', 'bull'], ['EARLY', 'Wave setup before the trend has turned', 'watch'], ['TPL', 'Uptrend only', 'neutral']];
  const sts = ['PIV', 'BO', 'BOW', 'EXT', 'FORM'];
  uni.stocks.forEach((r, i) => { if (!r.p) return; const f = fits[i % fits.length], hasB = i % 6 < 4; r.rs = 1 + (i * 37) % 99; r.tt = { p: i % 6 === 4 ? 5 : 8, o: 8, a: i % 6 === 4 ? 0 : 1, f: '11111111', l: 1 };
    r.vc = hasB ? { st: sts[i % 5], fp: '114W 48/9 6T', n: 6, dp: [48.2, 30.1, 22, 15.5, 11, 9.4], pv: r.p * 1.02, sp: r.p * 0.93, rk: 0.0968, ds: -0.0196, dry: 0.62, bv: 1.8, q: i % 6, w: 14, fl: i % 3 ? 'UT' : 'FXSVL', vl: 0.7 } : null; r.vw = { c: f[0], l: f[1], t: f[2] }; });
  uni.vcp = { template: 30, bases: 20 }; }
// EMAMOCK
await import(R + '/public/ema.js'); const EMM = globalThis.EMAR; const emaRows = {};
uni.regime = 'U';
uni.stocks.forEach((r, i) => { if (!r.p) return; r.adv = [0.05, 0.6, 3, 12, 80][i % 5]; emaRows[r.s] = EMM.TFS.map((tf, a) => EMM.PERIODS.map((n, b) => ((i + a + b) % 9 === 0 ? 0 : [+(r.p * (1 - ((i + a * 3 + b) % 11 - 5) / 100)).toFixed(2), ((i + a * 3 + b) % 11 - 5) * 0.6, Math.abs((i + a * 3 + b) % 11 - 5) * 0.31, ((i + b) % 7 - 3) * 0.3, (i + a + b) % 13, (i + b) % 30, (i + a) % 6, (i + a) % 4, (i + b) % 2, 0.4 + ((i + b) % 9) * 0.25]))); });
const emaFile = { version: EMM.VERSION, asOf: '2026-12-21', def: EMM.DEF, rows: emaRows };
const emaSigs = { started: '2026-12-01', sig: uni.stocks.filter((r) => r.p).slice(0, 140).map((r, i) => ({ s: r.s, tf: 'DWM'[i % 3], n: [21, 50, 100, 200][i % 4], k: ['BO', 'RB', 'BK', 'BR', 'RU'][i % 5], sd: i % 5 < 2 || i % 5 === 4 ? 1 : -1, d: '2026-12-0' + (1 + i % 9), p: r.p, e: r.p * 0.99, ds: 1, ad: 0.4, sl: 1, vr: 1.2, ir: 0.95, tr: 1.1, w: 'W3+', q: r.q, mc: r.mc, adv: r.adv, rg: 'U', cf: 2, r1: 0.004, r5: i % 3 ? 0.02 : -0.03, r21: i % 4 ? 0.05 : -0.06, rl: 0.03, dd: -0.04, nb: 12, ...(i % 3 === 0 ? { o: 'T', od: '2026-12-15' } : i % 3 === 1 ? { o: 'I', od: '2026-12-12' } : {}) })) };


uni.engine = NW.VERSION; uni.starter = false; uni.stats = { updated: 50, failed: 0, skipped: 0, noData: 3, peNonPositive: 4 };
uni.fno = JSON.parse(fs.readFileSync(R + '/scripts/fno-seed.json')); uni.fno.rows[0].lots[1] = 250; uni.fno.idx = [{ s: 'NIFTY', n: 'NIFTY 50', lots: [65, 65] }];
for (const r of uni.stocks) { const m = M[r.s]; if (!m) continue;
  const res = {}; for (const [i, k] of [['1d', 'wd'], ['1wk', 'ww'], ['1mo', 'wm']]) { res[i] = NW.analyze(m[i], i); r[k] = NW.stageOf(res[i]); }
  const v = NW.overall(res); r.v = { c: v.code, l: v.label, t: v.tone, a: v.align.color }; r.q = 62; r.qg = 'Good'; r.om = .24; r.nm = .19; r.fcf = 1; r.chg = .008; r.d = '2026-12-11'; }
M['^NSEI'] = M.RELIANCE; M['^NSEBANK'] = M.HDFCBANK; M['^CNXIT'] = M.TCS; M['NIFTY_FIN_SERVICE'] = M.ICICIBANK;
/*FNOFILL*/ { const have = new Set(uni.stocks.map((x) => x.s)); let k = 0; for (const r of uni.fno.rows) { k++; if (have.has(r.s)) continue; uni.stocks.push({ s: r.s, n: r.n + ' Limited Company', p: 123456.7 / (1 + k % 9), chg: (k % 7 - 3) / 100, h52: 200000, l52: 1000, pe: 123.4, mc: 1234567, d: '2026-12-11', v: { c: 'NEUT', l: 'Neutral / conflicting timeframes', t: 'neutral', a: 'amber' } }); } for (const r of uni.fno.rows) if (r.lots[1] === r.lots[0] && r.lots[0] % 2) r.lots[1] = r.lots[0] * 12; }
uni.indices = [['^NSEI', 'Nifty 50', 'Broad'], ['^NSEBANK', 'Nifty Bank', 'Sector'], ['^CNXIT', 'Nifty IT', 'Sector'], ['NIFTY_FIN_SERVICE', 'Nifty Financial Services', 'Sector']].map(([s, n, g]) => { const m = M[s], d = m['1d']; const r = { s, n, g, idx: 1, p: d.at(-1).c, chg: d.at(-1).c / d.at(-2).c - 1, h52: Math.max(...d.map((x) => x.h)), l52: Math.min(...d.map((x) => x.l)), d: '2026-12-11' };
  const res = {}; for (const [i, k] of [['1d', 'wd'], ['1wk', 'ww'], ['1mo', 'wm']]) { res[i] = NW.analyze(m[i], i); r[k] = NW.stageOf(res[i]); } const v = NW.overall(res); r.v = { c: v.code, l: v.label, t: v.tone, a: v.align.color }; return r; });
M['GC=F'] = M.RELIANCE; M['HG=F'] = M.ICICIBANK; M['GOLDBEES'] = M.TCS; M['SILVERBEES'] = M.HDFCBANK;
for (const [s, n, g, k] of [['GC=F', 'Gold', 'Metal prices', 'cmd'], ['HG=F', 'Copper', 'Metal prices', 'cmd'], ['GOLDBEES', 'Nippon India Gold BeES', 'Gold ETFs', 'etf'], ['SILVERBEES', 'Nippon India Silver BeES', 'Silver ETFs', 'etf']]) { const m = M[s], d = m['1d']; const r = { s, n, g, k, idx: 1, p: d.at(-1).c, chg: d.at(-1).c / d.at(-2).c - 1, h52: Math.max(...d.map((x) => x.h)), l52: Math.min(...d.map((x) => x.l)), d: '2026-12-11' };
  const res = {}; for (const [i, kk] of [['1d', 'wd'], ['1wk', 'ww'], ['1mo', 'wm']]) { res[i] = NW.analyze(m[i], i); r[kk] = NW.stageOf(res[i]); } const v = NW.overall(res); r.v = { c: v.code, l: v.label, t: v.tone, a: v.align.color }; uni.indices.push(r); }
uni.stats.assetFailed = ['Aluminium'];
uni.stats.indexFailed = ['Nifty MNC']; uni.stats.indexPriceOnly = ['Nifty Midcap 100'];
uni.indices.push({ s: 'NIFTY_MIDCAP_100', n: 'Nifty Midcap 100', g: 'Broad', idx: 1, po: 1, p: 62148.85, chg: 0.0046, d: '2026-12-11' });
// synthetic extra rows and deep fields so the Fundamentals tab can be exercised
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const base = uni.stocks.filter((x) => x.pe > 0);
for (let k = 0; k < 260; k++) { const b = base[k % base.length]; uni.stocks.push({ ...b, s: 'SYN' + k, n: 'Synthetic Industries Number ' + k + ' Limited', mc: Math.round(200 + rnd() * 60000), pe: +(5 + rnd() * 70).toFixed(1), roe: +(rnd() * .4).toFixed(4), roce: +(rnd() * .5).toFixed(4), de: +(rnd() * 2).toFixed(2), sg: +(rnd() * .4 - .05).toFixed(4), pg: +(rnd() * .6 - .1).toFixed(4), om: +(rnd() * .35).toFixed(4), nm: +(rnd() * .25).toFixed(4), fin: rnd() < .12 ? 1 : 0, p: +(50 + rnd() * 5000).toFixed(2) }); }
for (const x of uni.stocks) { if (!(x.pe > 0) || rnd() < .1) continue; const fs = 2 + Math.floor(rnd() * 8);
  Object.assign(x, { fy: x.fin ? null : +(rnd() * .12 - .02).toFixed(4), ey: x.fin ? null : +(rnd() * .15).toFixed(4), cfp: +(rnd() * 1.8).toFixed(2), ic: +(rnd() * 40).toFixed(2), sg5: x.sg, pg5: x.pg, fs: x.fin ? null : fs, fsn: x.fin ? null : 9, cmin: +((x.fin ? x.roe : x.roce) * (.6 + rnd() * .4)).toFixed(4), gy: 1 + Math.floor(rnd() * 4), gyn: 4, ag: +(rnd() * .3).toFixed(4), eg: +(rnd() * .4).toFixed(4) }); }
let qn = 0;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const j = (b, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
  const s = (u.searchParams.get('s') || '').toUpperCase();
  if (u.pathname === '/api/chart') { const i = u.searchParams.get('i') || '1d'; if (!M[s]) return j({ error: 'No data for ' + s + '.NS' }, 502); const b = M[s][i], d = M[s]['1d'];
    return j({ symbol: s.startsWith('^') || s.includes('=') ? s : s + '.NS', interval: i, name: s + ' Limited', price: d.at(-1).c, prevClose: d.at(-2).c, high52: Math.max(...d.slice(-250).map((x) => x.h)), low52: Math.min(...d.slice(-250).map((x) => x.l)), exchange: 'NSE', currency: 'INR', marketTime: d.at(-1).t + 36e6, fetchedAt: Date.now(), source: 'Yahoo Finance chart API (mock)', firstBar: b[0].t, lastBar: b.at(-1).t, bars: b, asOf: new Date(b.at(-1).t + 19800e3).toISOString().slice(0, 10), todayHeld: true, quote: { p: d.at(-1).c * 0.99, t: Date.now() - 30000, pc: d.at(-1).c }, quality: { basis: 'provider', requested: i, rawBars: b.length + 1, bars: b.length, merged: 0, rebuilt: false, held: true, duplicates: 0, repaired: s === 'TCS' && i === '1d' ? [{ d: new Date(b.at(-1).t + 19800e3).toISOString().slice(0, 10), candles: 25, close: "provider's published previous close" }] : [], missing: [], emptyOlder: 0, check: { ok: true, periods: b.length, issues: [] } } }); }
  if (u.pathname === '/api/fund') { if (s === 'NEWCO') return j({ error: 'No fundamentals' }, 502); const f = computeMetrics(S(/BANK/.test(s)), +u.searchParams.get('p') || 3200); Object.assign(f, { reportCurrency: s === 'INFY' ? 'USD' : 'INR', fx: s === 'INFY' ? 89.9 : null, fetchedAt: Date.now(), source: 'Yahoo Finance fundamentals (mock)' }); return j({ ...f, quality: qualityScore(f), scorecard: scorecard(f) }); }
  if (u.pathname === '/api/profile') return j({ symbol: s, name: s + ' Limited', summary: s + ' Limited manufactures solar PV modules and cells in India and exports to the United States. It also runs EPC projects for utility and rooftop customers, and builds inverters and battery storage systems. The company was founded in 1990 and is headquartered in Mumbai, India. '.repeat(3), sector: 'Technology', industry: 'Solar', website: 'https://example.com', employees: 5203, city: 'Mumbai', country: 'India', officers: [{ name: 'Mr. A Very Long Executive Name Indeed', title: 'Chairman & Managing Director' }, { name: 'Mr. B', title: 'CFO' }], insiders: 0.64, institutions: 0.12, dividendYield: 0.002, fetchedAt: Date.now() });
  if (u.pathname === '/api/news') { const now = Date.now(); return j({ fetchedAt: now, news: [
    { title: s + ' shares sink up to 12%: What has spooked investors? Scheme halts fresh applications', publisher: 'Upstox', link: 'https://example.com/a', t: now - 3 * 3600e3, via: 'google' },
    { title: s + ' bags 500 MW module supply order from a leading developer', publisher: 'Economic Times', link: 'https://example.com/b', t: now - 3 * 86400e3, via: 'google', order: true },
    { title: 'Why are solar stocks down today? ' + s + ' and peers fall up to 9 percent in a very very long headline that should wrap nicely on phones', publisher: 'Kotak Neo', link: 'https://example.com/c', t: now - 26 * 3600e3, via: 'yahoo' },
    { title: s + ' Q2 results: profit up 40% on strong exports', publisher: 'Moneycontrol', link: 'https://example.com/d', t: now - 20 * 86400e3, via: 'google' }] }); }
  if (u.pathname === '/api/live') { const q = {}; for (const x of (u.searchParams.get('s') || '').split(',')) q[x] = { p: 1234.5 + x.length, pc: 1200, chg: 0.0287, t: Date.now(), h: 1250, l: 1190 }; return j({ q, fetchedAt: Date.now(), session: true }); }
  if (u.pathname === '/api/quotes') { qn++; return j({ session: true, fetchedAt: Date.now(), quotes: [['^NSEI', 'Nifty 50', 25666.7], ['^BSESN', 'Sensex', 84010.2], ['^NSEBANK', 'Nifty Bank', 63250.95], ['^CNXIT', 'Nifty IT', 32949.8], ['NIFTY_FIN_SERVICE', 'Nifty Fin Services', 29110.4], ['NIFTY_MIDCAP_100', 'Nifty Midcap 100', 62148.85], ['^CNXSC', 'Nifty Smallcap 100', 18222.1], ['^CNXAUTO', 'Nifty Auto', 27001.5], ['^CNXPHARMA', 'Nifty Pharma', 23110.9], ['^INDIAVIX', 'India VIX', 11.42]].map(([s, n, p], i) => ({ s, n, p: +(p * (1 + Math.sin(qn + i) * .001)).toFixed(2), pc: p * .995, chg: (i % 3 ? .005 : -.004) + Math.sin(qn + i) * .001, t: Date.now() - 20000 })) }); }
  if (u.pathname === '/data/universe.json') return j(uni);
  if (u.pathname === '/data/ema.json') return j(emaFile);
  if (u.pathname === '/api/signals') { const q = (u.searchParams.get('s') || '').toUpperCase(); /* SIGMOCK */ return j({ started: '2026-12-14', sig: [{ s: q, k: 'CONF', sd: 1, d: '2026-03-20', p: 2500, tf: 'D', inv: 2300, t1: 2800, r1: 0.01, r5: 0.02, rl: 0.05, o: 'T', od: '2026-04-02' }], ema: { started: '2026-12-01', sig: emaSigs.sig.filter((r) => r.s === q).concat([{ s: q, tf: 'W', n: 50, k: 'BO', sd: 1, d: '2026-03-10', p: 2400, ad: 0.4, r5: 0.02, r21: 0.04, dd: -0.03 }]) } }); }
  if (u.pathname === '/data/ema-signals.json') return j(emaSigs);
  if (u.pathname === '/data/signals.json') return j(JSON.parse(fs.readFileSync(path.join(HERE, 'signals-sample.json'))));
  const f = path.join(R, 'public', u.pathname === '/' ? 'index.html' : u.pathname);
  if (process.env.SEED && f.endsWith('index.html')) { res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }); return res.end(fs.readFileSync(f, 'utf8').replace(/<head>/i, `<head><script>{const s=${process.env.SEED};for(const k in s)if(localStorage.getItem(k)===null)localStorage.setItem(k,JSON.stringify(s[k]))}</script>`)); } // a reader who already has these saved choices
  if (process.env.SWITCH_OFF && u.pathname === '/switches.js') { res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }); return res.end(fs.readFileSync(f, 'utf8').replace(new RegExp(`(\\b(?:${process.env.SWITCH_OFF.split(",").join("|")}): )true`, "g"), '$1false')); } // the same site with one switch turned off: the rollback check
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(d); });
}).listen(+process.env.PORT || 8766, () => console.log('up'));
