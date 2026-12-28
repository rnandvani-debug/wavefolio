/* One compact row per setup for the Pattern Radar. Results are what happened up to the last close, with their own number of bars; they never choose a row. */
import { OPEN } from './episodes.mjs';
import { rank, distance, isBase } from './view.mjs';
import { relVolume, tickUp, tickDown } from './core.mjs';
import { dailyBreaks } from './compute.mjs';
export const COLS = ['s', 'tf', 'fam', 'name', 'dir', 'st', 'state', 'kn', 'evd', 'evt', 'evtf', 'rv', 'dist', 'trig', 'touch', 'age', 'res', 'resn', 'id', 'last',
  // added 28 Dec 2026, always at the end so older readers and stored lists keep working: last completed close, close of the break, trigger on the day of the break, buffer, bars the shape took to form
  'cl', 'ec', 'et', 'bf', 'sp'];
export const PER_TF = 3, R = (x, k = 4) => (x == null || !Number.isFinite(x) ? null : +x.toFixed(k));
const trigOf = (l, B, d, tick) => (l > 0 && B >= 0 ? (d === 1 ? tickUp(l + B, tick) : tickDown(l - B, tick)) : null);
const ST = { live: 'Forming', broken: 'After a break', failed: 'Failed', completed: 'Window complete', expired: 'Expired' };
export function rowsFor(sym, out, ctxs) {
  const rows = []; for (const tf of ['D', 'W', 'M']) { const S = out[tf] && out[tf].state, c = ctxs[tf]; if (!S || !c) continue; const t = c.N - 1; let n = 0; const seen = [];
    for (const [e] of S.eps.map((e) => [e, rank(e, c)]).filter(([, r]) => r > -1).sort((a, b) => b[1] - a[1] || a[0].id.localeCompare(b[0].id))) { if (n >= PER_TF) break; const ds = new Set(e.A.map((a) => a.d)); if (seen.some((x) => x.A.filter((a) => ds.has(a.d)).length >= 2)) continue; seen.push(e); n++; const g = distance(e, c), b = e.br ? c.idx.get(e.br.t) : null, d = e.br ? e.br.d : 0; let ev = null; for (let i = S.events.length - 1; i >= 0 && !ev; i--) if (S.events[i].id === e.id) ev = S.events[i];
      rows.push([sym, tf, e.fam, e.name, e.br ? d : e.trig.length === 1 ? e.trig[0].d : 0, ST[e.st], e.state, e.kn, ev && ev.t, ev && ev.y, tf, e.br ? R(e.br.v, 2) : null, g && R(g.pct), g && R(g.trigger, 2), e.touches, t - c.idx.get(e.kn), b != null ? R(c.c[t] / c.c[b] - 1) : null, b != null ? t - b : null, e.id, c.bars[t].date, R(c.c[t], 2), b != null ? R(c.c[b], 2) : null, e.br ? trigOf(e.br.l, e.B, e.br.d, c.tick) : null, R(e.B), c.idx.get(e.to) - c.idx.get(e.og) + 1]); } }
  if (out.W && out.W.state && ctxs.W && ctxs.D) { const D = ctxs.D, t = D.N - 1; for (const x of dailyBreaks(out.W.state, ctxs.W, D.bars, { isBase, relVol: relVolume })) { const i = D.idx.get(x.t); if (i == null || t - i > 20) continue; const e = out.W.state.eps.find((q) => q.id === x.id); rows.push([sym, 'W', e.fam, e.name, 1, 'Daily close above', 'weekly base, daily break', e.kn, x.t, 'daily breakout', 'D', R(x.v, 2), R(x.l / D.c[t] - 1), R(x.l + e.B, 2), e.touches, t - i, R(D.c[t] / D.c[i] - 1), t - i, e.id, D.bars[t].date, R(D.c[t], 2), R(D.c[i], 2), trigOf(x.l, e.B, 1, D.tick), R(e.B), null]); } }
  return rows; }
export { OPEN };
