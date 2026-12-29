/* How often each kind of shape appears on real daily candles and on the same candles in a random order.
   The shuffle keeps every day's own move, range and volume and destroys only their order, so each stock is its own control.
   This describes how common a shape is. It is not an error rate, says nothing about profit, and changes no rule or threshold.
   Usage: node tools/audit/families.mjs CANDLES_DIR [out.json] [shuffles] */
import fs from 'node:fs'; import path from 'node:path';
import { adapt } from '../../public/structure/bars.mjs'; import { newState, run, startFor } from '../../public/structure/episodes.mjs'; import { tickOf } from '../../public/structure/core.mjs';
await import('../../public/calendar.js'); const Cal = globalThis.WFCal, [dir, out, K = '4'] = process.argv.slice(2), WIN = 500;
const rng = (a) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const seen = (sym, bars) => { const st = newState({ sym, tf: 'D', start: startFor('D', bars.at(-1).date), tick: tickOf(bars.at(-1).c) }); run(st, bars); const m = {}; for (const e of st.eps) if (!e.z) m[e.fam] = (m[e.fam] || 0) + 1; return m; };
const shuffle = (b, seed) => { const r = rng(seed), f = b.slice(1).map((x, i) => { const p = b[i].c; return { o: x.o / p, h: x.h / p, l: x.l / p, c: x.c / p, v: x.v }; }); for (let i = f.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [f[i], f[j]] = [f[j], f[i]]; } let c = b[0].c; return [b[0], ...f.map((x, i) => { const y = { ...b[i + 1], o: x.o * c, h: x.h * c, l: x.l * c, c: x.c * c, v: x.v }; c = y.c; return y; })]; };
const real = [], fake = []; let used = 0; const skipped = [];
for (const f of fs.readdirSync(dir).filter((x) => /^(?!chart_).*\.json$|_1d\.json$/.test(x)).sort()) {
  const J = JSON.parse(fs.readFileSync(path.join(dir, f))), raw = J.bars || J.D || (J.charts && J.charts['1d'] && (J.charts['1d'].bars || J.charts['1d'])) || (J['1d'] && (J['1d'].bars || J['1d'])), s = f.replace(/^chart_|(_1d)?\.json$/g, '');
  let b; try { b = adapt(raw, 'D', { Cal }).bars; b = b.slice(0, Math.floor(b.length * 0.8)).slice(-WIN); /* the newest fifth stays sealed for a later test */ } catch { b = null; } if (!b || b.length < 250) { skipped.push(s); continue; } used++;
  real.push(seen(s, b)); for (let k = 0; k < +K; k++) fake.push(seen(s, shuffle(b, used * 1000 + k)));
}
if (!used) { console.log('BLOCKED no candles'); process.exit(3); }
const fams = [...new Set([...real, ...fake].flatMap(Object.keys))].sort(), share = (a, f) => a.filter((m) => m[f]).length / a.length, per = (a, f) => a.reduce((n, m) => n + (m[f] || 0), 0) / a.length;
const rows = fams.map((f) => ({ family: f, realShare: +(100 * share(real, f)).toFixed(1), shuffledShare: +(100 * share(fake, f)).toFixed(1), realPerChart: +per(real, f).toFixed(2), shuffledPerChart: +per(fake, f).toFixed(2) }));
const res = { stocks: used, shuffles: fake.length, window: WIN, skipped, rows, note: 'Prevalence only. No rule, threshold or rank was changed.' }; if (out) fs.writeFileSync(out, JSON.stringify(res, null, 1));
console.log(`${used} stocks, ${fake.length} shuffled charts, skipped ${skipped.length}`); console.table(rows);
