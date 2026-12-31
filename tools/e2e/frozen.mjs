/* Serves one copy of the site (SITE_DIR) on one frozen set of published files and candles (FROZEN_DIR), so an old and a new copy can be
   compared on identical inputs. The folder is private and stays outside the repo. Nothing is fetched from outside and nothing is made up:
   a stock that is not in the folder answers with an error, exactly as an unavailable provider would.
   GET /__set?slow=SBIN:1500&quotes=off&empty=... changes the conditions for the failure checks; /__set with nothing puts them back; /__log lists the requests. */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const HERE = path.dirname(new URL(import.meta.url).pathname), SITE = path.resolve(process.env.SITE_DIR || path.join(HERE, '../../public')), FZ = process.env.FROZEN_DIR;
if (!FZ || !fs.existsSync(path.join(FZ, 'data/signals.json'))) { console.error('FROZEN_DIR is missing or has no data/signals.json'); process.exit(2); }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const cache = new Map(), read = (f) => { if (!cache.has(f)) cache.set(f, fs.existsSync(f) ? fs.readFileSync(f) : null); return cache.get(f); };
const U = JSON.parse(read(path.join(FZ, 'data/universe.json'))), by = new Map(U.stocks.concat(U.indices || []).map((r) => [r.s, r])), NOW = Date.parse(process.env.FROZEN_NOW || '2026-12-28T17:30:00Z');
let C = {}, log = [];
http.createServer((q, s) => {
  const u = new URL(q.url, 'http://x'), p = decodeURIComponent(u.pathname), sym = (u.searchParams.get('s') || '').toUpperCase().replace('^', 'IDX');
  const send = (b, st = 200, t = 'application/json') => { const go = () => { s.writeHead(st, { 'content-type': t, 'cache-control': 'no-store' }); s.end(b); }, w = (C.slow || '').split(',').map((x) => x.split(':')).find(([k]) => k === sym || p.includes(k)); if (C.slow && w) setTimeout(go, +w[1]); else go(); };
  if (p === '/__set') { C = Object.fromEntries(u.searchParams); return send('{}'); } if (p === '/__log') { const l = log; if (u.searchParams.get('clear')) log = []; return send(JSON.stringify(l)); }
  if (p.startsWith('/api/') || p.startsWith('/data/')) log.push(p + u.search);
  if (C.fail && p.includes(C.fail)) return send('{"error":"unavailable"}', 502);
  if (p === '/api/chart') { const b = read(path.join(FZ, 'api', `chart_${sym}_${u.searchParams.get('i') || '1d'}.json`)); return b ? send(b) : send(JSON.stringify({ error: 'No data for ' + sym }), 502); }
  if (p === '/api/fund' || p === '/api/profile' || p === '/api/signals') { const b = read(path.join(FZ, 'api', `${p.slice(5)}_${sym}.json`)); return b ? send(b) : send('{"error":"not in the frozen set"}', 502); }
  if (p === '/api/live') { const o = {}; if (C.quotes !== 'off') for (const x of (u.searchParams.get('s') || '').split(',')) { const r = by.get(x); if (r && r.p) o[x] = { p: r.p, pc: r.chg != null ? r.p / (1 + r.chg) : r.p, chg: r.chg, t: NOW - 7 * 36e5 }; } return C.quotes === 'off' ? send('{"error":"blocked"}', 502) : send(JSON.stringify({ q: o, fetchedAt: NOW, session: false })); }
  if (p === '/api/quotes') return C.quotes === 'off' ? send('{"error":"blocked"}', 502) : send(JSON.stringify({ session: false, fetchedAt: NOW, quotes: (U.indices || []).filter((r) => !r.k && r.p).slice(0, 10).map((r) => ({ s: r.s, n: r.n, p: r.p, pc: r.chg != null ? r.p / (1 + r.chg) : r.p, chg: r.chg, t: NOW - 7 * 36e5 })) }));
  if (p.startsWith('/api/')) return send('{"news":[],"error":"not in the frozen set"}', 502);
  if (p.startsWith('/data/')) { const n = p.slice(6).replace('structure/radar.json', 'structure-radar.json').replace('structure/manifest.json', 'structure-manifest.json'), f = path.join(process.env.FROZEN_OVER || FZ, 'data', n), b = read(f) || read(path.join(FZ, 'data', n)); return b && !n.includes('..') ? send(b, 200, n.endsWith('.gz') ? 'application/octet-stream' : 'application/json') : send('nf', 404, 'text/plain'); }
  const f = path.join(SITE, p === '/' ? 'index.html' : p); if (!f.startsWith(SITE)) return send('nf', 404); fs.readFile(f, (e, d) => (e ? send('nf', 404, 'text/plain') : send(process.env.SWITCH_OFF && p === '/switches.js' ? String(d).replace(new RegExp(`(\\b(?:${process.env.SWITCH_OFF.split(',').join('|')}): )true`, 'g'), '$1false') : d, 200, types[path.extname(f)] || 'application/octet-stream')));
}).listen(+process.env.PORT || 8790, () => console.log('up ' + SITE));
