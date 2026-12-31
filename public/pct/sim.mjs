/* A separate, simulated scenario: the same percentages used as trades. It answers another question than the study and shares only the candles with it.
   Buy at the next session's open, count target and stop from that fill, sell at the first of target, stop or time. Bullish signals only: a bearish signal is research, not an overnight short. */
import { reference, ge } from './engine.mjs';
export const SIM = 'wf-pct-sim-1.0.0', RULES = { capital: 1e7, slots: 20, slip: 0.2, charge: 0.25, share: 1 };
const ok = (v) => typeof v === 'number' && isFinite(v) && v > 0, flat = (b) => b[1] === b[2];
/* NSE cash price steps since 15 April 2025, by price */
export const tick = (p) => (p < 250 ? 0.01 : p < 1000 ? 0.05 : p < 5000 ? 0.1 : p < 10000 ? 0.5 : p < 20000 ? 1 : 5);
const up = (p) => { const k = tick(p); return +(Math.ceil(p / k - 1e-7) * k).toFixed(2); }, down = (p) => { const k = tick(p); return +(Math.floor(p / k + 1e-7) * k).toFixed(2); };
/* one signal as one trade. st: T target, S stop, X time exit, O still open, NF no fill. Costs: slippage once on each fill, charges half on each side */
export function trade(sig, path, { t, s, h, ignore }, c = RULES) {
  const r = reference(sig, path); if (r.R == null) return { st: 'NF', why: 'the reference price is not usable' }; const i = r.i + 1; if (i >= path.n) return { st: 'NF', why: 'the next session has not happened yet', wait: true };
  const b1 = path.bar(i); if (!b1) return { st: 'NF', why: 'no candle on the next session' }; if (flat(b1)) return { st: 'NF', why: 'one single price all day: no fill can be assumed' };
  const E = b1[0] * (1 + c.slip / 100), T = up(E * (1 + t / 100)), S = ignore ? null : down(E * (1 - s / 100)), o = { d: path.day(i), i, entry: E, raw: b1[0], target: T, stop: S }; let due = null;
  const end = (st, px, j, gap) => { const X = px * (1 - c.slip / 100), k = c.charge / 200; return { ...o, st, exit: X, j, xd: path.day(j), k: j - i + 1, gap: !!gap, net: (X * (1 - k)) / (E * (1 + k)) - 1 }; };
  for (let j = i; j < path.n; j++) { const b = path.bar(j); if (!b) { if (j - i + 1 >= h && !due) due = 'X'; continue; }
    if (due) { if (flat(b)) continue; return end(due, b[0], j, true); }
    if (j > i) { if (S != null && ge(S, b[0])) { if (flat(b)) { due = 'S'; continue; } return end('S', b[0], j, true); } if (ge(b[0], T)) { if (!flat(b) || j - i + 1 < h) return end('T', b[0], j, true); } }
    if (S != null && ge(S, b[2])) return end('S', S, j); if (ge(b[1], T)) return end('T', T, j); // both in one candle: the stop is assumed first
    if (j - i + 1 >= h) { if (flat(b)) { due = 'X'; continue; } return end('X', b[3], j); } }
  let l = null; for (let j = path.n - 1; j >= i && !l; j--) l = path.bar(j); return { ...o, st: 'O', mark: l[3], k: path.n - i, net: null }; }
export function sums(T) { const c = T.filter((x) => x.net != null), w = c.filter((x) => x.net > 0), l = c.filter((x) => x.net < 0), a = (L) => L.reduce((m, x) => m + x.net, 0); return { n: T.length, closed: c.length, wins: w.length, losses: l.length, level: c.length - w.length - l.length, open: T.filter((x) => x.st === 'O').length, noFill: T.filter((x) => x.st === 'NF').length, avg: c.length ? a(c) / c.length : null, win: w.length ? a(w) / w.length : null, loss: l.length ? a(l) / l.length : null, pf: l.length ? a(w) / -a(l) : null }; }
/* one ₹1 crore account in date order. Same-day signals: higher traded value on the signal day first, then name. At most `share`% of that traded value per position; size unknown = not bought.
   Money from a sale can be used from the next session. The value of the account is taken at every close. */
export function account(rows, store, z, c = RULES) {
  const slot = c.capital / c.slots, by = new Map(), skip = { full: 0, cash: 0, held: 0, size: 0, unknown: 0, fill: 0, later: 0 }, book = [], curve = []; let cash = c.capital, peak = c.capital, dd = 0, exp = 0;
  for (const x of rows) { const p = store.path(x.s), t = trade(x.sig, p, z, c); if (t.st === 'NF') { skip[t.wait ? 'later' : 'fill']++; continue; } if (!by.has(t.i)) by.set(t.i, []); by.get(t.i).push({ x, p, t }); }
  const k = c.charge / 200, first = Math.min(...by.keys()); let open = [], back = 0; if (!by.size) return { skip, book, curve, trades: sums([]), nav: c.capital, dd: 0, exposure: 0, days: 0 };
  for (let i = first; i < store.days.length; i++) { cash += back; back = 0;
    for (const q of (by.get(i) || []).sort((a, b) => (b.x.adv ?? -1) - (a.x.adv ?? -1) || (a.x.s < b.x.s ? -1 : 1))) { if (open.some((y) => y.x.s === q.x.s)) { skip.held++; continue; } if (open.length >= c.slots) { skip.full++; continue; } if (!ok(q.x.adv)) { skip.unknown++; continue; }
      const each = q.t.entry * (1 + k), n = Math.floor(Math.min(slot, cash, q.x.adv * 1e7 * c.share / 100) / each); if (n < 1) { skip[cash < Math.min(slot, each) ? 'cash' : 'size']++; continue; } cash -= n * each; const y = { ...q, n, cost: n * each }; open.push(y); book.push(y); }
    let held = 0; open = open.filter((y) => { if (y.t.j === i) { back += y.n * y.t.exit * (1 - k); y.got = y.n * y.t.exit * (1 - k); return false; } const b = y.p.bar(i); if (b) y.last = b[3]; held += y.n * (y.last ?? y.t.raw); return true; });
    const nav = cash + back + held; peak = Math.max(peak, nav); dd = Math.min(dd, nav / peak - 1); exp += held / nav; curve.push([store.days[i], nav, held]); }
  const g = book.filter((y) => y.got != null).map((y) => y.got - y.cost), gw = g.filter((v) => v > 0).reduce((a, b) => a + b, 0), gl = g.filter((v) => v < 0).reduce((a, b) => a + b, 0);
  return { skip, book, curve, trades: sums(book.map((y) => y.t)), gain: gw, loss: gl, nav: curve[curve.length - 1][1], cash: cash + back, held: curve[curve.length - 1][2], dd, exposure: exp / curve.length, days: curve.length, from: curve[0][0], to: curve[curve.length - 1][0] }; }
