// One exit choice for one setup: the same stop formulas as the exit comparison (exit-sim.mjs), and the same cost arithmetic as the
// position calculator and the net reward-to-risk used by the ranked list. Long cash positions only. Nothing is stored or sent from here.
import { EXIT_RULES, stopOf, policyId } from './exit-sim.mjs';
const ok = (v) => typeof v === 'number' && isFinite(v), pos = (v) => ok(v) && v > 0;
export const PLAN = { version: 'exit-plan v1 (28 Dec 2026), formulas from ' + EXIT_RULES.version, stress: 0.95, atr: 'ATR 14, daily candles, Wilder, last completed candle' };
export const CHOICES = [
  { id: 'wave', name: 'Original wave invalidation', p: { type: 'wave' } }, { id: 'wave-close', name: 'Completed close below the wave invalidation', p: { type: 'wave', trigger: 'close' } },
  ...EXIT_RULES.fixedPct.map((pct) => ({ id: 'fixed-' + pct, name: `Fixed ${pct}% below entry`, p: { type: 'fixed', pct } })), { id: 'custom', name: 'My own percentage', p: { type: 'fixed' } },
  ...EXIT_RULES.atrMult.map((k) => ({ id: 'atr-' + k, name: `ATR × ${k} below entry`, p: { type: 'atr', k } })), { id: 'time', name: 'Target or time, no price stop (research control)', p: { type: 'time' } },
];
export const choice = (id, pct) => { const c = CHOICES.find((x) => x.id === id) || CHOICES[0]; return c.id === 'custom' ? { ...c, p: { type: 'fixed', pct: +pct }, name: ok(+pct) && +pct > 0 ? `Fixed ${+pct}% below entry (mine)` : c.name } : c; };
// { entry, inv (original wave invalidation), t1, atr (rupees), adv (rupees crore a day), cap, risk (%), slip (% each side), cost (% round trip) }
export function exitPlan(o, id = 'wave', pct = null) {
  const c = choice(id, pct), out = { version: PLAN.version, id: c.id, policy: policyId(c.p), name: c.name, entry: o.entry, inv: pos(o.inv) ? o.inv : null, t1: pos(o.t1) && o.t1 > o.entry ? o.t1 : null, stop: null, why: null, dist: null, gross: null, net: null, perShare: null, qty: null, value: null, budget: null, atStop: null, stressed: null, allLost: null, part: null, notes: [] };
  if (!pos(o.entry)) { out.why = 'no entry price'; return out; }
  for (const k of ['cap', 'risk', 'slip', 'cost']) if (!ok(o[k]) || o[k] < 0) { out.why = 'capital, risk, slippage and charges must be numbers of zero or more'; return out; }
  out.budget = (o.cap * o.risk) / 100;
  if (c.p.type === 'time') { out.why = 'no price stop by design: there is no stop-based size and no reward to risk. The loss is not limited and is unknown, not zero'; return out; }
  const s = stopOf(c.p, { entry: o.entry, inv: o.inv, atr: o.atr }); if (s.stop == null) { out.why = s.why; return out; }
  const f = (o.entry * (o.slip * 2 + o.cost)) / 100; out.stop = s.stop; out.dist = (o.entry - s.stop) / o.entry; out.perShare = o.entry - s.stop + f;
  if (out.t1) { out.gross = (out.t1 - o.entry) / (o.entry - s.stop); out.net = (out.t1 - o.entry - f) / out.perShare; }
  out.qty = Math.floor(out.budget / out.perShare + 1e-9); out.value = out.qty * o.entry; out.atStop = out.qty * out.perShare; out.stressed = out.qty * (o.entry - PLAN.stress * s.stop + f); out.allLost = out.value + (out.qty * f); out.part = pos(o.adv) ? out.value / (o.adv * 1e7) : null;
  if (c.p.trigger === 'close') out.notes.push('The trade is sold at the next session\'s open after a close at or below this level. The price is not known in advance, so the loss can be larger than the figure at the level.');
  if (out.inv != null && c.id !== 'wave' && c.p.trigger !== 'close') out.notes.push(s.stop < out.inv ? 'This stop is below the wave invalidation: the count can fail while the simulated trade is still open. The count is not kept alive by a wider stop.' : 'This stop is above the wave invalidation: the trade can be stopped while the count is still valid.');
  if (out.value > o.cap) out.notes.push('The position would cost more than your capital.'); if (out.net != null && out.net < 1) out.notes.push('After costs the reward to target 1 is smaller than the risk.');
  return out;
}
