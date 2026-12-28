/* What to draw for one shape, as dated instructions. Pure. Positions are bar numbers; the painter turns them into pixels.
   A straight fit is sampled bar by bar in its own price scale, so it stays true on a linear and on a log axis. */
import { toScale } from '../structure/core.mjs';
import { levelAt, OPEN } from '../structure/episodes.mjs';
import { shape, eventWord, bandNow } from './facts.mjs';
import { money, day } from '../structure/view.mjs';
const { max, min } = Math;
export const AHEAD = 4; // bars a projection may run past the last candle
export const SHOWN = new Set(['breakout', 'breakdown', 'held retest', 'failed break', 'structure failed', 'wick attempt', 'testing']);
export const railOf = (a) => (a.k === 'L' ? 'lower' : 'upper');
/* the numbered points of a shape, oldest first: used by the drawing and by the list under it, so number 3 is the same candle in both */
export function contacts(ep) { return [...ep.A.map((a) => ({ ...a, base: true })), ...(ep.X || []).map((a) => ({ ...a, base: false }))].filter((a) => a.d).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)).map((a, i) => ({ ...a, n: i + 1, rail: a.k === 'S' ? 'step' : railOf(a) })); }
// where a line must stop: where the shape ended, where its sides meet, ten bars after a break, or a few bars past the last candle
export function stopOf(ep, ctx) { const o = ctx.idx.get(ep.og), last = ctx.N - 1; let e = ep.end && ctx.idx.has(ep.end) ? ctx.idx.get(ep.end) : last + AHEAD; if (ep.br && ctx.idx.has(ep.br.t)) e = min(e, ctx.idx.get(ep.br.t) + ctx.cfg.event.window); if (ep.g && ep.g.apex != null) e = min(e, o + ep.g.apex); if (OPEN.has(ep.st) && ep.life && ctx.idx.has(ep.kn)) e = min(e, ctx.idx.get(ep.kn) + ep.life); return max(e, ctx.idx.get(ep.to)); }
function run(l, scale, o, a, b) { const inv = toScale(scale).inv, out = [], n = max(2, min(60, Math.ceil(b - a) + 1)); for (let i = 0; i < n; i++) { const x = a + (b - a) * i / (n - 1), y = inv(l[0] * x + l[1]); if (y > 0 && Number.isFinite(y)) out.push([o + x, y]); } return out; }
export function figure(ep, ctx, { sel = true, events = [], centre = false } = {}) {
  const o = ctx.idx.get(ep.og); if (o == null) return []; const id = ep.id, out = [], last = ctx.N - 1, tone = sel ? 'sel' : 'off', w = sel ? 2.4 : 1.2;
  if (ep.z) { const b = bandNow(ep.z[0], ep.z[1], ctx.c[last]), t = b.inside ? (ep.role === 'resistance' ? 'resistance' : 'support') : b.side === -1 ? 'support' : 'resistance'; return [{ type: 'band', id, a: o, b: last + AHEAD, lo: ep.z[0], hi: ep.z[1], tone: t, sel, text: `${b.inside ? 'Inside band' : t === 'support' ? 'Support' : 'Resistance'} ${money(ep.z[0])} to ${money(ep.z[1])}` }]; }
  const g = ep.g || {}, to = ctx.idx.get(ep.to), stop = stopOf(ep, ctx), tent = ep.fam === 'line' && ep.touches < 3, push = (pts, x) => pts.length > 1 && out.push({ type: 'seg', id, tone, pts, sel, w, ...x });
  const rail = (l, role, part = 'observed') => { if (!l) return; const a = part === 'centre' ? 0 : g.railFrom || 0; if (part === 'centre') { push(run(l, ep.scale, o, a, to - o), { role, part, w: 1.1, dash: [2, 3] }); return; }
    push(run(l, ep.scale, o, a, to - o), { role, part: tent ? 'tentative' : 'observed', ...(tent ? { w: 1.5, dash: [2, 3] } : {}) }); if (stop > to) push(run(l, ep.scale, o, to - o, stop - o), { role, part: 'projection', w: sel ? 1.5 : 1, dash: [6, 4] }); };
  if (g.boxes) for (const [a, b, lo, hi] of g.boxes) out.push({ type: 'box', id, a: o + a, b: o + b, lo, hi, tone, sel, w }); else if (g.box) out.push({ type: 'box', id, a: o, b: to, lo: g.lo[1], hi: g.up[1], tone, sel, w });
  rail(g.up, 'upper'); if (!g.boxes) rail(g.lo, 'lower'); if (centre && ep.fam === 'channel') rail(g.mid, 'centre', 'centre');
  for (const k of ['path', 'outline', 'pole']) if (g[k]) { const p = g[k].map(([x, y]) => [o + x, y]); if (k === 'outline') p.push(p[0]); push(p, { role: k, part: 'observed', w: sel ? (k === 'path' ? 1.6 : 2.25) : 1 }); }
  if (g.curve) { const { f, n, a, b } = g.curve, p = [], s = max(1, Math.floor(n / 60)); for (let i = 0; i < n; i++) if (i % s === 0 || i === n - 1) { const x = 2 * i / (n - 1) - 1; p.push([o + f + i, a + b * x * x]); } push(p, { role: 'curve', part: 'observed' }); }
  if ((!g.up && !g.lo) || g.curve) for (const tr of ep.trig) { const s = tr.m || !ep.A.length ? 0 : ctx.idx.get(ep.A[ep.A.length - 1].d) - o, l = [tr.m, tr.q]; push(run(l, tr.sc, o, max(0, s), max(s + 1, stop - o)), { role: 'trigger', part: 'trigger', w: 1.5, dash: [6, 4] }); }
  if (sel) { for (const c of contacts(ep)) { const i = ctx.idx.get(c.d); if (i != null && c.k !== 'S') out.push({ type: 'dot', id, i, p: c.p, n: c.n, rail: c.rail, base: c.base }); }
    for (const e of events) { const m = mark(e, ctx); if (m) out.push(m); } }
  return out;
}
export function mark(e, ctx) { const i = ctx.idx.get(e.t); if (i == null) return null; return { type: 'event', id: e.id, eid: e.e, i, d: e.d, at: e.y === 'wick attempt' ? -e.d : e.d, p: (e.y === 'wick attempt' ? -e.d : e.d) >= 0 ? ctx.l[i] : ctx.h[i], text: `${eventWord(e)} · ${day(e.t).replace(/ \d{4}$/, '')}` }; }
/* the events that belong on the chart for a selected shape: its break, and what became of it. Never another shape's event. */
export function eventsFor(ep, events) { const mine = events.filter((e) => e.id === ep.id && SHOWN.has(e.y)); if (!mine.length || ep.z) return []; const b = mine.find((e) => e.y === 'breakout' || e.y === 'breakdown'), z = mine[mine.length - 1]; return b && b !== z ? [b, z] : [z]; }
/* bars that must be on screen for this shape: every contact, the break, some room before and after */
export function span(ep, ctx) { const o = ctx.idx.get(ep.z ? ep.A[0] && ctx.idx.has(ep.A[0].d) ? ep.A[0].d : ep.og : ep.og), e = ep.end && ctx.idx.has(ep.end) ? ctx.idx.get(ep.end) : ctx.N - 1, last = min(ctx.N - 1, max(e, ctx.idx.get(ep.to) || 0) + (ep.end ? 25 : 0)), pad = max(8, Math.round((last - o) * 0.12)); return { from: max(0, o - pad), to: last }; }
/* the prices Fit setup must keep in view */
export function prices(ep, ctx) { if (ep.z) return ep.z.slice(); const f = shape(ep, ctx), v = [...ep.A, ...(ep.X || [])].map((a) => a.p); if (f) for (const s of f.sides) if (s.T && Math.abs(s.T / f.C - 1) < 0.12) v.push(s.T); return v.filter((x) => x > 0); }
export const lineAt = (ep, k, ctx) => { const tr = ep.trig[k]; return levelAt(tr, ctx.N - 1, ctx.idx.get(ep.og)); };
