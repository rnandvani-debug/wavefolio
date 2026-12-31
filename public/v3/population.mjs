/* Performance, second presentation: which signals are counted and how they are grouped. Reads the stored logs, writes nothing.
   Used by the page and by the tests. The recalculation in tools/audit/ is separate code and does not import this file. */
export const GROUPING = 'wf-groups-1.0.0', MIN_DECIDED = 20, MIN_RETURNS = 30;
const ok = (v) => typeof v === 'number' && isFinite(v), n0 = (v) => v.toLocaleString('en-IN');
/* lower end included, upper end not: a company of exactly 1,000 crore is in the group that starts at 1,000 */
const range = (a, z, unit) => (a === 0 ? `Under ₹${n0(z)}${unit}` : z === Infinity ? `₹${n0(a)}${unit} or more` : `₹${n0(a)} to under ₹${n0(z)}${unit}`);
export const caps = (cohorts) => cohorts.map(([a, z]) => ({ a, z, name: range(a, z, ' Cr') }));
export const trades = (liq) => liq.map(([a], i) => ({ a, z: i ? liq[i - 1][0] : Infinity })).map((g) => ({ ...g, name: range(g.a, g.z, ' Cr') + ' a day' }));
const place = (v, groups) => (ok(v) ? groups.findIndex((g) => v >= g.a && v < g.z) : -1);
/* how a record entered the log; the three never overlap */
export const originOf = (r) => (r.i ? 'start' : r.rc ? 'recount' : 'new');
/* T target first, I invalidation first, N ended with neither, P open, Z no usable levels */
export function outcome(r, ema) { if (ema ? !(ok(r.tr) && ok(r.ir)) : r.t1 == null || r.inv == null) return 'Z'; return r.o === 'T' || r.o === 'I' || r.o === 'N' ? r.o : 'P'; }
export function normal(r, ema, u, facts) { const fx = facts && facts(ema, r), late = fx && String(fx[3]).startsWith('rec-'), now = fx && !late ? fx : null; /* kept beside the log: [cap, traded value, sessions, where from]; a key starting with rec- was worked out later from dated candles */ const rec = { mc: ok(r.mc) ? r.mc : now && ok(now[0]) ? now[0] : null, adv: ok(r.adv) ? r.adv : now && ok(now[1]) ? now[1] : null }; return { r, ema, s: r.s, co: (u && u.n) || '', d: r.d, od: r.od || null, tf: r.tf || '', k: r.k, dir: r.sd === -1 ? -1 : 1, p: ok(r.p) ? r.p : null, t1: ema ? (ok(r.tr) && ok(r.p) ? r.p * r.tr : null) : r.t1 ?? null, inv: ema ? (ok(r.ir) && ok(r.p) ? r.p * r.ir : null) : r.inv ?? null, now: u && ok(u.p) ? u.p : null, o: outcome(r, ema), n: r.n, mc: rec.mc, adv: rec.adv, mcRe: null, advRe: rec.adv == null && late && ok(fx[1]) ? fx[1] : null, mcNow: u && ok(u.mc) ? u.mc : null, advNow: u && ok(u.adv) ? u.adv : null, r1: ok(r.r1) ? r.r1 : null, r5: ok(r.r5) ? r.r5 : null, r21: ok(r.r21) ? r.r21 : null, rl: ok(r.rl) ? r.rl : null }; }
/* the one population everything on the Accuracy tab is counted from */
export const scope = (rows, { origin, side, noFlag, ema, checked }) => rows.filter((x) => (ema || !origin || originOf(x.r) === origin) && (!side || (side === 'bull' ? x.dir === 1 : x.dir === -1)) && (checked ? !x.a || x.a.include : ema || !noFlag || !x.r.mq));
/* U = the price path is broken before either level was reached: it is neither open nor decided. Only the quality-checked reading uses it. */
export function tally(rows) { const t = { n: rows.length, T: 0, I: 0, N: 0, P: 0, Z: 0, U: 0 }; for (const x of rows) t[x.o]++; t.decided = t.T + t.I; t.share = t.decided ? t.T / t.decided : null; t.quoted = t.decided >= MIN_DECIDED; return t; }
/* a value recorded on the signal day is used as it is; then one reconstructed from dated candles; today's value stands in only when asked for, and is counted as an estimate */
export const sizeOf = (x, key, est) => (x[key] != null ? { v: x[key], est: false, how: 'recorded' } : x[key + 'Re'] != null ? { v: x[key + 'Re'], est: false, how: 'reconstructed' } : est && x[key + 'Now'] != null ? { v: x[key + 'Now'], est: true, how: 'estimate' } : { v: null, est: false, how: 'unknown' });
export function coverage(rows, key) { const o = { n: rows.length, recorded: 0, reconstructed: 0, estimate: 0, unknown: 0 }; for (const x of rows) o[sizeOf(x, key, true).how]++; return o; } // estimate = could be placed by today's figure, whether or not that is switched on
export function grouped(rows, by, { cohorts, liq, setups, est }) {
  if (by === 'cap' || by === 'liq') { const key = by === 'cap' ? 'mc' : 'adv', G = by === 'cap' ? caps(cohorts) : trades(liq), out = G.map((g, i) => ({ id: String(i), name: g.name, rows: [], est: 0 })), miss = { id: 'x', name: 'Not recorded on the signal day', rows: [], est: 0, miss: true };
    for (const x of rows) { const s = sizeOf(x, key, est), i = place(s.v, G), g = i < 0 ? miss : out[i]; g.rows.push(x); if (s.est) g.est++; } if (est) miss.name = 'Not recorded, and no figure today'; return [...out, miss]; }
  const T = by === 'tf' ? [['D', 'Daily chart'], ['W', 'Weekly chart'], ['M', 'Monthly chart']] : setups, out = T.map(([id, name]) => ({ id, name, rows: [], est: 0 })), m = new Map(out.map((g) => [g.id, g])), miss = { id: 'x', name: 'Not recorded', rows: [], est: 0, miss: true };
  for (const x of rows) (m.get(by === 'tf' ? x.tf : x.k) || miss).rows.push(x); return miss.rows.length ? [...out, miss] : out; }
export const median = (a) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
export const HORIZONS = [['r1', '1 day', '1 trading session'], ['r5', '1 week', '5 trading sessions'], ['r21', '1 month', '21 trading sessions']];
/* pending = too young. none = old enough, but the source has no close for it: never called pending and never zero. age(x) = sessions since the signal */
export const isDue = (x, k, age) => { const a = age && age(x); return a != null && a >= +k.slice(1); };
export const returns = (rows, age) => HORIZONS.map(([k, name, what]) => { const v = rows.map((x) => x[k]).filter((x) => x != null), none = rows.filter((x) => x[k] == null && isDue(x, k, age)).length; return { k, name, what, matured: v.length, none, pending: rows.length - v.length - none, median: median(v), up: v.length ? v.filter((x) => x > 0).length / v.length : null, quoted: v.length >= MIN_RETURNS }; });
/* sessions from the earliest signal to the last close; null when the calendar cannot say */
export const oldest = (rows, sessions, to) => { if (!rows.length) return null; const d = rows.reduce((m, x) => (x.d < m ? x.d : m), rows[0].d), n = sessions(d, to); return n == null ? Math.max(0, ...rows.map((x) => x.n || 0)) : n; };
/* one book in whole paise, so that the printed parts add up to the printed total. The value now and the larger parts are rounded once; the paisa left over goes into the cash and the open gain. `ok` compares the unrounded figures. */
export function paise(z, cap) { if (!z) return null; const c = (x) => Math.round(x * 100), nav = c(z.nav), held = c(z.held), realised = c(z.realised), start = c(cap); return { start, nav, held, cash: nav - held, realised, unrealised: nav - start - realised, ok: Math.abs(z.cash + z.held - z.nav) < 0.005 && Math.abs(cap + z.realised + z.unrealised - z.nav) < 0.005 }; }
