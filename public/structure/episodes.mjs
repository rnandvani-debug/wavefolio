/* Episodes: what happened to each shape after it was frozen.
   step(state, ctx, t) looks at bar t. First it moves every open episode against ITS OWN frozen lines, then it asks detect() for
   shapes visible at the close of t-1 and opens the new ones. Nothing already written is changed: events are appended with a unique key.
   A line is stored as value = m * (bars since the origin date) + q, so dropping old candles from the feed cannot move it. */
import { CONFIG, RULES, configHash, hash, at, toScale, relVolume, tickUp, tickDown } from './core.mjs';
import { prepare, detect } from './detect.mjs';
const { max, min, abs } = Math;
const R = (x, k = 6) => (x == null || !Number.isFinite(x) ? null : +x.toPrecision(k + 4));
const OPEN = new Set(['live', 'broken']);
const pack = (a, date) => ({ k: a.kind, d: a.date, p: a.p, n: a.known });

export function newState({ sym, tf, scale, start, cfg = CONFIG, tick }) {
  return { v: 1, rules: RULES, cfg: configHash({ ...cfg, tick: tick || cfg.tick, scale: scale || cfg.scale[tf] }), sym, tf, scale: scale || cfg.scale[tf], tick: tick || cfg.tick, start, last: null, eps: [], events: [], skipped: 0 };
}
// where the replay of a fresh history begins: whole calendar years, so the same start is chosen every day of a year
export const startFor = (tf, lastDate) => { const y = +lastDate.slice(0, 4); return (tf === 'D' ? y - 1 : tf === 'W' ? y - 4 : y - 15) + '-01-01'; };

const lvl = (tr, i, o) => { const y = tr.m * (i - o) + tr.q; return tr.sc === 'log' ? Math.exp(y) : y; };
export const levelAt = lvl;
const rebase = (l, o) => (l ? { m: l.m, q: l.m * o + l.q } : null);

function open(st, ctx, c, t) {
  const bars = ctx.bars, o = c.from, first = c.A[0], cal = [...new Set(c.A.map((a) => a.kind + a.date + ':' + R(a.p, 2)))].join(',');
  const id = hash([st.sym, st.tf, c.fam, cal, c.scale, 'provider-adjusted', RULES, st.cfg].join('|'));
  if (st.eps.some((e) => e.id === id)) return null;
  const span = t - 1 - o, a = c.trig.map((x) => ({ d: x.d, m: R(x.m), q: R(x.m * o + x.q), role: x.role, sc: x.sc }));
  const ep = { id, fam: c.fam, name: c.name, dir: c.dir, scale: c.scale, og: bars[o].date, to: bars[t - 1].date, kn: bars[t - 1].date, ob: null, A: c.A.map((x) => pack(x)), X: c.extra ? c.extra.map((x) => pack(x)) : undefined, trig: a, fail: c.fail ? { d: c.fail.d, m: R(c.fail.m), q: R(c.fail.m * o + c.fail.q), role: c.fail.role, sc: c.fail.sc } : null,
    E: R(c.E), B: R(c.B), atr: R(c.atr), touches: c.touches, ev: c.ev, con: c.con, st: 'live', state: 'forming', br: null, end: null, life: min(ctx.cfg.life.max, max(ctx.cfg.life.min, span)), age: 0 };
  const g = {}; for (const k of ['up', 'lo', 'mid']) { const l = rebase(c[k], o); if (l) g[k] = [R(l.m), R(l.q)]; } if (c.apex != null) g.apex = R(c.apex - o); const rel = (p) => [p.i - o, R(p.p)];
  if (c.path) g.path = c.path.map(rel); if (c.outline) g.outline = c.outline.map(rel); if (c.pole) g.pole = c.pole.map((p) => [p.i - o, R(p.p)]); if (c.railFrom != null) g.railFrom = c.railFrom - o;
  if (c.curve) g.curve = { f: (c.curve.from ?? o) - o, n: c.curve.n, a: R(c.curve.a), b: R(c.curve.b) }; if (c.boxes) g.boxes = c.boxes.map(([p, q, l, h]) => [p - o, q - o, R(l), R(h)]); else if (c.box) g.box = 1; ep.g = g;
  if (c.note) ep.note = c.note; if (c.rank > 1) ep.rank = c.rank; if (c.hiddenBy) ep.hid = c.hiddenBy;
  if (c.zone) { ep.z = c.zone.map((x) => R(x)); ep.role = c.role; ep.visits = c.touches; ep.lastTest = c.A[c.A.length - 1].d || c.A[c.A.length - 1].date; ep.pen = 0; ep.flips = []; ep.bounce = 0; ep.inside = false; }
  // a boundary that is already broken when the shape is first seen is not a fresh event: the shape is not opened
  for (const tr of ep.trig) { const L = lvl(tr, t - 1, o); if (!(L > 0) || tr.d * (ctx.c[t - 1] - L) > ep.B) { st.skipped++; return null; } }
  if (ep.fail && ep.fail.d * (ctx.c[t - 1] - lvl(ep.fail, t - 1, o)) > ep.B) { st.skipped++; return null; }
  return ep;
}
function emit(st, ctx, ep, t, type, dir, extra = {}) {
  const x = ctx.bars[t], key = [ep.id, 1, type, x.date, st.rev || 0].join('#'); if (ep.keys && ep.keys.has(key)) return;
  const L = extra.level; st.events.push({ e: key, id: ep.id, t: x.date, y: type, d: dir, l: R(L), c: x.c, x: L ? R(x.c / L - 1, 2) : null, v: extra.vol ? R(relVolume(ctx.bars, t, ctx.cfg.event.volBars), 1) : undefined, from: extra.from, n: extra.note });
}
const close = (ep, ctx, t, st, state) => { ep.st = st; ep.state = state; ep.end = ctx.bars[t].date; };

function advance(st, ctx, ep, t) {
  const o = ctx.idx.get(ep.og); if (o == null) { ep.st = 'expired'; ep.state = 'origin candle no longer in the feed'; ep.end = ctx.bars[t].date; return; }
  if (ep.z) return zone(st, ctx, ep, t); const x = ctx.bars[t], pc = ctx.c[t - 1], B = ep.B, C = ctx.cfg.event; ep.age++;
  if (ep.st === 'live') {
    if (ep.g.apex != null && t - o >= ep.g.apex) { emit(st, ctx, ep, t, 'expired', 0, { note: 'the two sides met before a close cleared either one' }); return close(ep, ctx, t, 'expired', 'expired at the apex'); }
    let state = 'forming';
    for (const tr of ep.trig) { const L = lvl(tr, t, o), P = lvl(tr, t - 1, o); if (!(L > 0)) return close(ep, ctx, t, 'expired', 'line left the price range'); const d = tr.d * (x.c - L), pre = tr.d * (pc - P), wick = tr.d * ((tr.d === 1 ? x.h : x.l) - L), probe = tr.d * ((tr.d === 1 ? x.l : x.h) - L);
      if (d > B && pre <= B) { const rv = relVolume(ctx.bars, t, C.volBars); ep.st = 'broken'; ep.br = { t: x.date, d: tr.d, k: ep.trig.indexOf(tr), v: R(rv, 1), l: R(L), n: 0 }; ep.state = tr.d === 1 ? 'breakout' : 'breakdown'; ep.xi = t; emit(st, ctx, ep, t, ep.state, tr.d, { level: L, vol: 1, from: 'forming', note: probe > B ? 'gapped clear of the line; the line itself was not traded' : undefined }); return; }
      if (wick > B) state = 'wick only ' + (tr.d === 1 ? 'above' : 'below'); else if (abs(d) <= 2 * B && state === 'forming') state = 'near ' + tr.role; }
    if (ep.fail) { const L = lvl(ep.fail, t, o); if (ep.fail.d * (x.c - L) > B) { emit(st, ctx, ep, t, 'structure failed', ep.fail.d, { level: L, vol: 1, from: ep.state, note: 'closed beyond the ' + ep.fail.role + '. This is about the shape; it is not a wave invalidation and not a personal stop.' }); return close(ep, ctx, t, 'failed', 'structure failed'); } }
    if (state !== ep.state) { if (state.startsWith('wick')) { const tr = ep.trig.find((q) => (q.d === 1) === state.endsWith('above')); emit(st, ctx, ep, t, 'wick attempt', tr.d, { level: lvl(tr, t, o), vol: 1, from: ep.state }); } ep.state = state; }
    if (ep.age >= ep.life) { emit(st, ctx, ep, t, 'expired', 0, { note: ep.life + ' bars passed without a close clearing the trigger' }); close(ep, ctx, t, 'expired', 'expired'); }
    return;
  }
  // after a break: ten bars of observation against the same frozen line
  const tr = ep.trig[ep.br.k], L = lvl(tr, t, o), d = tr.d * (x.c - L), wick = tr.d * ((tr.d === 1 ? x.h : x.l) - L), probe = tr.d * ((tr.d === 1 ? x.l : x.h) - L); ep.br.n++;
  if (ep.br.n > C.window) { emit(st, ctx, ep, t, 'window complete', tr.d, { level: L, from: ep.state, note: 'ten bars after the break without a close back through the line' }); return close(ep, ctx, t, 'completed', 'break held its window'); }
  if (d < -B) { const quick = ep.br.n <= C.reclaim; emit(st, ctx, ep, t, 'failed break', -tr.d, { level: L, vol: 1, from: ep.state, note: quick ? (tr.d === 1 ? 'upthrust: closed back below within ' : 'spring: reclaimed within ') + ep.br.n + ' bars of the break' : undefined }); return close(ep, ctx, t, 'failed', quick ? 'break reversed within 3 bars (trap)' : 'break failed'); }
  let s = 'outside'; if (probe <= B && wick >= -B) s = d > B ? 'held retest' : 'testing';
  if (s !== ep.state && !(s === 'outside' && (ep.state === 'breakout' || ep.state === 'breakdown' || ep.state === 'held retest'))) { if (s !== 'outside') emit(st, ctx, ep, t, s, tr.d, { level: L, from: ep.state }); ep.state = s; }
}
// zones keep their identity; a role only flips after a close through the band and a later test from the other side that holds
function zone(st, ctx, ep, t) {
  const x = ctx.bars[t], [lo, hi] = ep.z, B = ep.B, pc = ctx.c[t - 1], touch = x.l <= hi && x.h >= lo; ep.age++;
  const far = x.c > hi ? x.h - hi : x.c < lo ? lo - x.l : 0; if (ep.visits && far > ep.bounce) ep.bounce = R(far, 2);
  if (touch && !ep.inside) { ep.visits++; ep.lastTest = x.date; ep.tests = (ep.tests || 0) + 1; } ep.inside = touch;
  const up = x.c - hi > B && pc - hi <= B, dn = lo - x.c > B && lo - pc <= B, was = ep.role;
  if (ep.trap && t - ep.trap.i <= ctx.cfg.event.reclaim && (ep.trap.d === -1 ? x.c > hi : x.c < lo)) { emit(st, ctx, ep, t, ep.trap.d === -1 ? 'spring (failed breakdown reclaimed)' : 'upthrust (failed breakout reversed)', -ep.trap.d, { level: ep.trap.d === -1 ? hi : lo, vol: 1, from: was }); ep.trap = null; ep.flipping = 0; }
  if (dn && was === 'support') { ep.pen++; emit(st, ctx, ep, t, 'zone breakdown', -1, { level: lo, vol: 1, from: was }); ep.trap = { i: t, d: -1 }; ep.flipping = -1; ep.fi = t; }
  else if (up && was === 'resistance') { ep.pen++; emit(st, ctx, ep, t, 'zone breakout', 1, { level: hi, vol: 1, from: was }); ep.trap = { i: t, d: 1 }; ep.flipping = 1; ep.fi = t; }
  else if (was === 'support' && x.l < lo - B && x.c > hi) emit(st, ctx, ep, t, 'wick rejection below', 1, { level: lo, vol: 1 });
  else if (was === 'resistance' && x.h > hi + B && x.c < lo) emit(st, ctx, ep, t, 'wick rejection above', -1, { level: hi, vol: 1 });
  if (was === 'inside') { if (x.c > hi + B) ep.role = 'support'; else if (x.c < lo - B) ep.role = 'resistance'; }
  if (ep.flipping === 1 && t > ep.fi) { if (x.c < lo - B) ep.flipping = 0; else if (touch && x.c > hi) { ep.role = 'support'; ep.flips.push([x.date, 'support']); ep.flipping = 0; emit(st, ctx, ep, t, 'role flip to support', 1, { level: hi, from: 'resistance' }); } }
  else if (ep.flipping === -1 && t > ep.fi) { if (x.c > hi + B) ep.flipping = 0; else if (touch && x.c < lo) { ep.role = 'resistance'; ep.flips.push([x.date, 'resistance']); ep.flipping = 0; emit(st, ctx, ep, t, 'role flip to resistance', -1, { level: lo, from: 'support' }); } }
  ep.state = x.c > hi ? 'price above' : x.c < lo ? 'price below' : 'price inside'; if (touch && ep.state !== 'price inside') ep.state += ', tested today';
  const lt = ctx.idx.get(ep.lastTest); if (lt != null && t - lt > ctx.cfg.zone.idle) close(ep, ctx, t, 'expired', 'no visit for ' + ctx.cfg.zone.idle + ' bars');
}
const GROUP = { 'bull flag': 'flag', 'bear flag': 'flag', 'bull pennant': 'flag', 'bear pennant': 'flag', cup: 'cup', 'cup with handle': 'cup', saucer: 'round', 'rounded bottom': 'round', 'rounded top': 'roundtop', 'stacked ranges': 'stack', 'base on base': 'stack', 'double top': 'top', 'triple top': 'top', 'head and shoulders': 'top', 'double bottom': 'bottom', 'triple bottom': 'bottom', 'inverse head and shoulders': 'bottom' };
const grp = (f) => GROUP[f] || f;
// one episode is locked until it resolves; a look-alike on shared anchors or the same trigger over the same bars is not a new setup
function dupe(st, ctx, c, t) {
  const G = grp(c.fam), len = t - 1 - c.from + 1; const dates = new Set(c.A.map((a) => a.date));
  for (let q = st.eps.length - 1; q >= 0; q--) { const e = st.eps[q]; if (grp(e.fam) !== G) continue; const o = ctx.idx.get(e.og), to = ctx.idx.get(e.to); if (o == null || to == null) continue;
    if (c.zone) { if (OPEN.has(e.st) && min(e.z[1], c.zone[1]) - max(e.z[0], c.zone[0]) > 0.35 * (c.zone[1] - c.zone[0])) return e; continue; }
    const ov = min(to, t - 1) - max(o, c.from) + 1, share = e.A.filter((a) => dates.has(a.d)).length;
    if (OPEN.has(e.st)) { if (c.fam === 'line' && e.trig[0].d !== c.trig[0].d) continue; if (share >= 2 || (ov >= 0.5 * min(len, to - o + 1) && c.trig.every((x, i) => e.trig[i] && abs(lvl(e.trig[i], t, o) - lvl({ ...x, q: x.q }, t, 0)) <= 2 * c.E))) return e; if (c.fam === 'channel') return e; continue; }
    const en = ctx.idx.get(e.end); if (en == null || t - en > max(len, 60)) continue; // resolved: a fresh episode needs mostly new bars or a clearly different trigger
    if (share >= 2 && c.A.length - share < 2) return e; if (ov >= 0.5 * len && c.trig.some((x, i) => e.trig[i] && abs(lvl(e.trig[i], t, o) - lvl(x, t, 0)) <= 2 * c.E)) return e; }
  return null;
}
export function step(st, ctx, t) {
  for (const ep of st.eps) if (OPEN.has(ep.st)) advance(st, ctx, ep, t);
  for (const c of detect(ctx, t)) { if (dupe(st, ctx, c, t)) continue; const ep = open(st, ctx, c, t); if (!ep) continue; st.eps.push(ep); advance(st, ctx, ep, t); }
  st.last = ctx.bars[t].date;
}
export function context(bars, tf, o = {}) { const ctx = prepare(bars, tf, o); ctx.idx = new Map(bars.map((b, i) => [b.date, i])); return ctx; }
/* Runs every bar after state.last (or from the start date). Feeding one new bar a day or the whole history at once gives the same record. */
export function run(st, bars, o = {}) {
  const ctx = context(bars, st.tf, { ...o, tick: st.tick, scale: st.scale }); let from;
  if (st.last) { from = ctx.idx.get(st.last); if (from == null) throw Error('last processed date is not in the candles'); from++; } else { from = bars.findIndex((b) => b.date >= st.start); if (from < 0) from = bars.length; from = max(from, 15); }
  const known = new Set(st.events.map((e) => e.e)), n0 = st.events.length; for (let t = from; t < bars.length; t++) step(st, ctx, t);
  for (let i = n0; i < st.events.length; i++) if (known.has(st.events[i].e)) throw Error('duplicate event ' + st.events[i].e);
  return ctx;
}
// buffered trigger as shown to a reader, on a valid tick
export const shownTrigger = (ep, tr, i, o, tick) => { const L = lvl(tr, i, o); return tr.d === 1 ? tickUp(L + ep.B, tick) : tickDown(L - ep.B, tick); };
export { OPEN, grp };
