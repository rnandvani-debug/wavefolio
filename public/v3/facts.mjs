/* What a level means in words and numbers. Pure: it reads a finished shape and the candles it was found on, and changes neither.
   Four things are kept apart: the line L, the buffer B (never negative), the trigger T = L + d x B (d = +1 up, -1 down) and the close C.
   Nothing here decides whether a break happened: that is already written in the stored event. */
import { levelAt, shownTrigger, OPEN } from '../structure/episodes.mjs';
import { tickUp, tickDown } from '../structure/core.mjs';
import { UNIT, STATUS, day, money } from '../structure/view.mjs';
export const LEVELS = 'wf-level-1.0.0';
const good = (x) => typeof x === 'number' && Number.isFinite(x), pos = (x) => good(x) && x > 0;
/* the trigger as an exact number and as the first price a reader can compare with, on a valid tick. Null when an input is missing. */
export function trigger(L, B, d, tick) { if (!pos(L) || !good(B) || B < 0 || (d !== 1 && d !== -1)) return null; const raw = L + d * B; if (!(raw > 0)) return null; return { raw, shown: pos(tick) ? (d === 1 ? tickUp(raw, tick) : tickDown(raw, tick)) : raw }; }
export const isBeyond = (C, L, B, d) => (pos(C) && pos(L) && good(B) && B >= 0 ? d * (C - L) > B : null); // strict: a close equal to the trigger is not beyond it
export const toTrigger = (T, C) => (pos(T) && pos(C) ? T / C - 1 : null); // signed move still needed, from the close
export const clearance = (T, C, d) => (pos(T) && pos(C) ? d * (C / T - 1) : null); // how far a close stands past the trigger, measured from the trigger; minus = it is back
export function bandNow(lo, hi, C) { if (!pos(lo) || !pos(hi) || hi < lo || !pos(C)) return null; const inside = C >= lo && C <= hi; return { lo, hi, C, inside, side: inside ? 0 : C > hi ? -1 : 1, dist: inside ? 0 : C > hi ? hi / C - 1 : lo / C - 1, toLo: lo / C - 1, toHi: hi / C - 1 }; }
export const pc = (x, d = 2) => (!good(x) ? 'unavailable' : (Math.abs(x * 100).toFixed(d) + '%'));
export const signed = (x, d = 2) => { if (!good(x)) return 'unavailable'; const t = Math.abs(x * 100).toFixed(d); return (+t === 0 ? '' : x > 0 ? '+' : '−') + t + '%'; };
export const side = (d) => (d === 1 ? 'above' : 'below'), anti = (d) => (d === 1 ? 'below' : 'above');
/* wording for a close against a trigger that a stored event says was cleared */
export function clearText(T, C, d, first = 'Closed') { const x = clearance(T, C, d); if (x == null) return 'Unavailable'; if (Math.abs(x) < 5e-5) return `${first} at the trigger price`; return x > 0 ? `${first} ${pc(x)} ${side(d)} trigger` : `${first} ${pc(x)} back ${anti(d)} the trigger`; }
const BREAK = new Set(['breakout', 'breakdown']);
export function shape(ep, ctx, events = []) {
  const t = ctx.N - 1, C = ctx.c[t], o = ctx.idx.get(ep.og); if (o == null) return null; const mine = events.filter((e) => e.id === ep.id);
  if (ep.z) return { kind: 'band', C, ...bandNow(ep.z[0], ep.z[1], C), role: ep.role, events: mine };
  const sides = ep.trig.map((tr) => { const L = levelAt(tr, t, o), g = trigger(L, ep.B, tr.d, ctx.tick); return { d: tr.d, role: tr.role, L, B: ep.B, T: g ? shownTrigger(ep, tr, t, o, ctx.tick) : null, raw: g ? g.raw : null, to: g ? toTrigger(shownTrigger(ep, tr, t, o, ctx.tick), C) : null, tr }; });
  const out = { kind: 'shape', C, sides, events: mine, atr: ep.atr }; // the side nearest to the close, in price: the same choice the stored list makes
  out.near = sides.filter((s) => s.T != null).sort((a, b) => Math.abs(a.L - C) - Math.abs(b.L - C))[0] || null;
  if (ep.br) { const tr = ep.trig[ep.br.k], bi = ctx.idx.get(ep.br.t), be = mine.find((e) => BREAK.has(e.y)), c0 = bi != null ? ctx.c[bi] : be ? be.c : null, g = trigger(ep.br.l, ep.B, tr.d, ctx.tick), s = sides[ep.br.k];
    out.brk = { id: be ? be.e : ep.id, t: ep.br.t, d: tr.d, role: tr.role, L: ep.br.l, B: ep.B, T: g ? g.shown : null, C: c0, past: g ? clearance(g.shown, c0, tr.d) : null, v: ep.br.v ?? null, today: ep.br.t === ctx.bars[t].date };
    const u = trigger(s.L, ep.B, -tr.d, ctx.tick); out.now = { T: s.T, L: s.L, C, past: clearance(s.T, C, tr.d), undo: OPEN.has(ep.st) && u ? u.shown : null, left: Math.max(0, ctx.cfg.event.window - ep.br.n) }; }
  const f = mine.filter((e) => e.y === 'failed break' || e.y === 'structure failed').pop(); if (f) { const d = f.d, g = f.l ? trigger(f.l, ep.B, d, ctx.tick) : null; out.fail = { id: f.e, t: f.t, y: f.y, d, L: f.l, T: g ? g.shown : null, C: f.c, v: f.v ?? null }; }
  return out;
}
/* one short line: what a reader most needs to know about the level */
export function line(ep, f) {
  if (!f) return 'Unavailable'; if (f.kind === 'band') return bandText(f);
  if (f.fail) return `${f.fail.y === 'failed break' ? 'Break failed' : 'Shape failed'} on ${day(f.fail.t)}`;
  if (f.brk) return f.brk.today ? clearText(f.brk.T, f.brk.C, f.brk.d) : clearText(f.now.T, f.now.C, f.brk.d, 'Now');
  if (!OPEN.has(ep.st)) return `${STATUS[ep.st] || ep.st} on ${day(ep.end)}`; const s = f.near; return s && s.to != null ? `${signed(s.to)} to ${f.sides.length > 1 ? (s.d === 1 ? 'upper ' : 'lower ') : ''}trigger` : 'Unavailable';
}
export function bandText(b) { if (!b || b.C == null) return 'Unavailable'; return b.inside ? 'Inside band' : `${pc(b.dist)} ${b.side === -1 ? 'below the close' : 'above the close'}`; }
/* the outcome of a shape kept apart from the direction it was drawn for */
export function outcome(ep) { const a = ep.fam === 'line' ? (ep.trig[0].d === 1 ? 'Resistance line' : 'Support line') : ep.dir === 1 ? 'Bullish setup' : ep.dir === -1 ? 'Bearish setup' : 'Either-side setup', x = ep.state || ''; if (ep.st === 'live') return /^wick/.test(x) ? `${a} · touched ${x.endsWith('above') ? 'above' : 'below'}, no close through` : `${a} · not broken yet`; if (ep.st === 'broken') { const d = ep.br && ep.br.d; return `${a} · closed ${side(d)}${x === 'held retest' ? ', retest held' : x === 'testing' ? ', being retested' : ''}`; } if (ep.st === 'failed') return `${a} · ${x === 'structure failed' ? 'shape failed' : 'break failed'}`; if (ep.st === 'completed') return `${a} · break held for its ten bars`; return `${a} · expired without a break`; }
export const eventWord = (e) => ({ breakout: 'Closed above', breakdown: 'Closed below', 'zone breakout': 'Closed above the band', 'zone breakdown': 'Closed below the band', 'failed break': 'Break failed', 'structure failed': 'Shape failed', 'held retest': 'Retest held', testing: 'Being retested', 'wick attempt': e.d === 1 ? 'Touched above, closed back' : 'Touched below, closed back', expired: 'Expired', 'window complete': 'Break held ten bars' })[e.y] || e.y.replace(/^(spring|upthrust).*/, (m, a) => a[0].toUpperCase() + a.slice(1)).replace(/^role flip to /, 'Now ').replace(/^wick rejection (above|below)/, 'Touched $1, closed back');
export const volText = (v, rel = 1.5) => (v == null ? 'volume comparison unavailable' : `volume ${v.toFixed(2)}× its 20-bar median${v >= rel ? ', an expansion' : v < 1 ? ', below normal' : ', no expansion'}`);
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/* same event written once; different events of one day stay different */
export function uniqueEvents(list) { const m = new Map(); for (const e of list) if (!m.has(e.e)) m.set(e.e, e); return [...m.values()]; }

/* Pattern Radar rows. A stored row keeps its old fields as they are; the wording below is worked out next to them.
   cl = last completed close, ec = close of the break, et = trigger on the day of the break. Lists written before 29 Dec 2026 do not carry them:
   the close is then taken from the daily list only when it is the same session, otherwise the figure is unavailable. */
export function rowClose(r, u, asOf) { if (pos(r.cl)) return r.cl; return u && pos(u.p) && u.d && u.d === r.last && (r.tf === 'D' || r.evtf === 'D') ? u.p : null; }
export function rowFacts(r, C) {
  const T = pos(r.trig) ? r.trig : null, br = r.st === 'After a break' || r.st === 'Daily close above' || r.st === 'Window complete';
  if (r.st === 'Failed') return { mode: 'failed', to: null, past: null, text: 'Break failed' }; if (r.st === 'Expired') return { mode: 'over', to: null, past: null, text: 'Expired' };
  if (T == null || C == null) return { mode: br ? 'cleared' : 'pending', to: null, past: null, text: 'Unavailable' };
  if (br) { const d = r.dir === -1 ? -1 : 1, x = clearance(T, C, d); return { mode: 'cleared', to: null, past: x, d, text: clearText(T, C, d, r.resn === 0 ? 'Closed' : 'Now') }; }
  const x = toTrigger(T, C); return { mode: 'pending', to: x, past: null, d: x >= 0 ? 1 : -1, text: signed(x) + ' to trigger' };
}
export { UNIT, day, money, good };
