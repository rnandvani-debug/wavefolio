/* Adds the newest settled session to data/paths/ (format and rules: public/pct/store.mjs). Pure logic here; scripts/build-universe.mjs reads the published copy and writes the files.
   On file = final. The source may later correct a close, send a missing candle or restate history after a split: each is written beside the record with the day it was seen, and no stored candle changes. */
import fs from 'node:fs/promises';
import { STORE } from '../public/pct/store.mjs';
const ok = (v) => typeof v === 'number' && isFinite(v) && v > 0, r7 = (v) => +v.toPrecision(7), dayOf = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
const cell = (b) => (b && ok(b.o) && ok(b.h) && ok(b.l) && ok(b.c) ? [r7(b.o), r7(b.h), r7(b.l), r7(b.c)] : 0);
export const FIRST = '2026-12-11'; // the first signal date in any log
export const blank = () => ({ index: { v: 1, rules: STORE, started: null, asOf: null, days: [], closed: [], months: [], splits: [], note: 'Settled daily candles, NSE prices from Yahoo Finance. 0 = no candle from the source.' }, months: {}, notes: { v: 1, late: [], revised: [] } });
/* sessions: exchange sessions from FIRST to the last settled one. barsOf(symbol): candles as the source sends them now, or null when the stock was not read on this run */
export function update(prev, { sessions, symbols, barsOf, at }) {
  const P = prev && prev.index && prev.index.days ? structuredClone(prev) : blank(), X = P.index, on = at.slice(0, 10), seenRev = new Set(P.notes.revised.map((r) => r[0] + r[1])), have = new Set([...X.days, ...X.closed]), last = X.days[X.days.length - 1] || '';
  const fresh = sessions.filter((d) => d > last && !have.has(d)), maps = new Map(), known = new Set([...symbols, ...Object.values(P.months).flatMap((m) => Object.keys(m.s))]);
  for (const s of known) { const b = barsOf(s); if (b && b.length) maps.set(s, new Map(b.map((x) => [x.d || dayOf(x.t), x]))); }
  const month = (d) => { const k = d.slice(0, 7); if (!P.months[k]) { P.months[k] = { days: [], s: {} }; X.months = [...new Set([...X.months, k])].sort(); } return P.months[k]; };
  const get = (s, d) => { const m = P.months[d.slice(0, 7)], i = m ? m.days.indexOf(d) : -1; return i < 0 || !m.s[s] ? 0 : m.s[s][i] || 0; }, factor = (s, d) => X.splits.reduce((f, [n, x, k]) => (n === s && d <= x ? f * k : f), 1);
  const out = { added: [], late: 0, revised: 0, splits: 0 };
  // 1. what is on file against what the source says now
  const back = X.days.slice(-30); for (const [s, m] of maps) { const old = back.map((d) => [d, get(s, d), cell(m.get(d))]).filter((x) => x[2]), both = old.filter((x) => x[1]).map(([d, a, b]) => [d, b[3] / (a[3] * factor(s, d)), a, b]);
    if (both.length) { const k = both.map((x) => x[1]), mid = [...k].sort((a, b) => a - b)[k.length >> 1], even = k.every((x) => Math.abs(x / mid - 1) < 0.002);
      if (even && ((both.length >= 2 && Math.abs(mid - 1) > 0.15) || (both.length >= 3 && Math.abs(mid - 1) > 0.005))) { X.splits.push([s, last, r7(mid), on]); out.splits++; }
      else for (const [d, q, a, b] of both) if (Math.abs(q - 1) > 0.0005 && !seenRev.has(s + d)) { P.notes.revised.push([s, d, a[3], b[3], on]); out.revised++; } }
    for (const [d, a, b] of old) if (!a) { const M = month(d), i = M.days.indexOf(d), f = factor(s, d); (M.s[s] = M.s[s] || M.days.map(() => 0))[i] = f === 1 ? b : b.map((v) => r7(v / f)); P.notes.late.push([s, d, on]); out.late++; } }
  // 2. new sessions. A calendar session on which no more than 1 stock in 100 has a candle was not held; a day the source sends for a few stocks only is kept, and the rest is filled in when it arrives
  for (const d of fresh) { let n = 0; for (const m of maps.values()) if (cell(m.get(d))) n++; if (maps.size < 1) break; if (n <= maps.size * 0.01) { if (sessions.some((x) => x > d)) X.closed.push(d); continue; }
    const M = month(d), i = M.days.length; M.days.push(d); X.days.push(d); out.added.push(d); for (const s of known) { const c = maps.has(s) ? cell(maps.get(s).get(d)) : 0; if (!M.s[s]) { if (!c) continue; M.s[s] = M.days.slice(0, i).map(() => 0); } M.s[s][i] = c; } }
  if (!X.started && X.days.length) { X.started = X.days[0]; X.firstRun = { at, sessions: X.days.length, note: 'Sessions before this run were read back from the source on this date, not recorded day by day.' }; }
  X.asOf = X.days[X.days.length - 1] || null; X.updated = at; X.late = P.notes.late.length; X.revised = P.notes.revised.length; return { store: P, out }; }

/* The build step. mode: true = add the newest session on a full refresh; 'hold' = carry the published files forward unchanged. A quick build always carries them forward.
   The published copy must be readable first: if it cannot be read the build stops, as for the other logs, so a day on file is never lost. A fault while adding keeps the published copy. */
export async function publish({ mode, full, url, dir, sessions, symbols, barsOf, at, fetcher = fetch, log = console.log }) {
  const read = async (f) => { for (let i = 0; i < 3; i++) { try { const r = await fetcher(`${url}/data/paths/${f}`, { headers: { 'Cache-Control': 'no-cache' } }); if (r.ok) return await r.json(); if (r.status === 404) return null; } catch { /* again */ } } throw new Error('unreadable: ' + f); };
  let prev = null; if (url) { const index = await read('index.json'); if (index && index.rules) { const M = await Promise.all((index.months || []).map((m) => read(m + '.json'))), notes = await read('notes.json'); if (M.some((x) => !x) || !notes) throw new Error('the published price record is incomplete'); prev = { index, months: Object.fromEntries(index.months.map((m, i) => [m, M[i]])), notes }; } }
  let store = prev; if (mode === true && full) { try { const u = update(prev, { sessions, symbols, barsOf, at }); store = u.store; log('Price record:', JSON.stringify(u.out)); } catch (e) { log('Price record not extended (the published copy is kept):', e.message); } }
  await fs.mkdir(dir, { recursive: true }); const put = (f, x) => fs.writeFile(new URL(f, dir), JSON.stringify(x));
  if (!store || !store.index.days.length) return put('index.json', { pending: true, note: 'The price record starts at the next full refresh (3:45 PM IST on trading days).' });
  await Promise.all([put('index.json', store.index), put('notes.json', store.notes), ...Object.entries(store.months).map(([m, x]) => put(m + '.json', x))]); return store; }
