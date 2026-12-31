/* Percentage study: did a stock move t% the predicted way before s% the other way, within H trading sessions?
   One calculation for the cards, tables, matrix, history, stock page and downloads. Pure: no page, no network, no clock.
   A signal here is only { d: signal date, dir: 1 | -1, ps: the close(s) published with it }. It has no field for a wave target,
   a wave invalidation, a score or a rank, so none of them can decide a result.
   path = pathOf(...) from store.mjs: sessions in order and one settled candle [open, high, low, close] for each, on one share count.
   Rules version: change it whenever a rule changes, so an old download can still be explained. */
export const METHOD = 'wf-pct-1.0.0', MIN = 20;
export const TARGETS = [3, 5, 7.5, 10, 15, 20, 25, 30], HORIZONS = [1, 3, 5, 10, 20, 60, 120, 250], MAXH = 250;
/* T target first, S stop first, N neither within the window; then the four that are outside the rate: W window not over, U order unclear, M price missing, X reference unusable */
export const STATES = { T: 'Target first', S: 'Stop first', N: 'Neither', W: 'Still waiting', U: 'Order unclear', M: 'Missing data', X: 'Reference not usable' };
const ok = (v) => typeof v === 'number' && isFinite(v), pos = (v) => ok(v) && v > 0;
/* binary fractions: 100 x 1.05 is 105.00000000000001. A price within a billionth of a level is that level. No real price step is that small */
const EPS = 1e-9;
export const ge = (a, b) => a >= b - Math.abs(b) * EPS - 1e-12, gt = (a, b) => a > b + Math.abs(b) * EPS + 1e-12;
/* percentages typed by a reader: null, or a sentence that says what is wrong. Bullish: the stop must stay above zero. Bearish: the target must. */
export function badPair(dir, t, s, h, ignore) {
  if (!pos(t)) return 'The target must be a number above 0%.'; if (!ignore && !pos(s)) return 'The stop must be a number above 0%.';
  if (dir !== 1 && t >= 100) return 'A share price cannot fall 100% or more, so a bearish target must be under 100%.'; if (!ignore && dir !== -1 && s >= 100) return 'A share price cannot fall 100% or more, so a bullish stop must be under 100%.';
  if (t > 1000 || (!ignore && s > 1000)) return 'Use a percentage of 1,000 or less.'; if (!Number.isInteger(h) || h < 1 || h > MAXH) return `The time allowed must be a whole number of trading sessions from 1 to ${MAXH}.`; return null; }
export const levels = (R, dir, t, s) => ({ target: R * (1 + dir * t / 100), stop: R * (1 - dir * s / 100) });
const good = (b) => Array.isArray(b) && b.every(pos) && b[1] >= Math.max(b[0], b[2], b[3]) * (1 - 1e-6) && b[2] <= Math.min(b[0], b[1], b[3]) * (1 + 1e-6);
/* the reference: the settled close of the signal day. It must be the close that was published with the signal; the log stores two decimals. */
export function reference(sig, path) {
  if (!path) return { R: null, why: 'nopath' }; const i = path.at(sig.d); if (i < 0) return { R: null, why: 'nosession' }; const b = path.bar(i); if (!b || !pos(b[3])) return { R: null, why: 'noday' }; // only the close of that day is used, so its open, high and low are not judged
  const c = b[3], ps = (sig.ps || []).filter(pos); if (!ps.length) return { R: null, why: 'noprice' };
  return ps.some((p) => Math.abs(c - p) <= Math.max(0.0051, p * 0.0005)) ? { R: c, i } : { R: null, why: 'differs', saw: c }; }
export const WHY = { nopath: 'No price history is stored for this stock yet', nosession: 'The signal date is not a trading session in the stored history', noday: 'The source has no usable candle for the signal day', noprice: 'No price was published with the signal', differs: 'The price published with the signal and the price history disagree, and no split explains it',
  gap: 'No usable candle for this session, before either level was reached. It could have changed the result', both: 'Both levels were crossed on the same day and the open was between them. A daily candle cannot show which came first', part: 'A session is missing inside the window, so the largest moves are not known' };
/* first event between the session after the signal and session H. An incomplete window is never scored; what was seen so far is given as provisional. */
export function score(sig, path, { t, s, h, ignore }) {
  const r = reference(sig, path); if (r.R == null) return { st: 'X', why: r.why, saw: r.saw ?? null, R: null, n: 0 };
  const L = levels(r.R, sig.dir, t, s), n = path.n - 1 - r.i, upto = Math.min(h, n), out = { R: r.R, target: L.target, stop: ignore ? null : L.stop, n, k: null, d: null, by: null, px: null, first: null, st: null, why: null };
  const up = sig.dir === 1; let gap = null;
  for (let k = 1; k <= upto; k++) { const b = path.bar(r.i + k); if (!good(b)) { gap = path.day(r.i + k); break; }
    const [o, hi, lo] = b, hit = (x, y, lv) => (up === y ? ge(x, lv) : ge(lv, x)); // y: true for the target side
    let e = null, by = 'open', px = o; if (hit(o, true, L.target)) e = 'T'; else if (!ignore && hit(o, false, L.stop)) e = 'S';
    else { const a = hit(up ? hi : lo, true, L.target), z = !ignore && hit(up ? lo : hi, false, L.stop); e = a && z ? 'U' : a ? 'T' : z ? 'S' : null; by = e === 'U' ? 'both' : (e === 'T') === up ? 'high' : 'low'; px = e === 'U' ? null : by === 'high' ? hi : lo; }
    if (e) { Object.assign(out, { first: e, k, d: path.day(r.i + k), by, px }); break; } }
  const over = n >= h; if (gap) { out.st = 'M'; out.why = 'gap'; out.gap = gap; } else if (!over) { out.st = 'W'; out.left = h - n; } else { out.st = out.first || 'N'; if (out.st === 'U') out.why = 'both'; }
  return out; }
/* how far it went, whatever happened to the stop. The whole window is needed; `sofar` is the same measure on the sessions that exist. */
export function movement(sig, path, h) {
  const r = reference(sig, path); if (r.R == null) return { st: 'X', why: r.why }; const n = path.n - 1 - r.i, upto = Math.min(h, n), R = r.R, up = sig.dir === 1; let hi = -Infinity, lo = Infinity, last = null, seen = 0;
  for (let k = 1; k <= upto; k++) { const b = path.bar(r.i + k); if (!good(b)) return { st: 'M', why: 'part', gap: path.day(r.i + k), n }; hi = Math.max(hi, b[1]); lo = Math.min(lo, b[2]); last = b[3]; seen = k; }
  const v = !seen ? null : { fav: Math.max(0, up ? hi / R - 1 : 1 - lo / R), adv: Math.max(0, up ? 1 - lo / R : hi / R - 1), chg: sig.dir * (last / R - 1), raw: last / R - 1, close: last, hi, lo, k: seen };
  return n >= h ? { st: 'ok', n, ...v } : { st: 'W', n, left: h - n, sofar: v }; }
export const reached = (m, pct, strict) => m.st === 'ok' && (strict ? gt(m.fav, pct / 100) : ge(m.fav, pct / 100));
/* every signal is in exactly one of the seven states. rate = target first / (target first + stop first + neither), full windows only */
export function tally(rows) { const c = { n: rows.length, T: 0, S: 0, N: 0, W: 0, U: 0, M: 0, X: 0, soT: 0, soS: 0, soU: 0 }; const K = new Set(), D = new Set(); for (const x of rows) { c[x.z.st]++; if (x.z.st === 'W' && x.z.first) c['so' + x.z.first]++; K.add(x.s); D.add(x.d); }
  c.elig = c.T + c.S + c.N; c.quoted = c.elig >= MIN; c.rate = c.elig ? c.T / c.elig : null; c.hit = c.T + c.S; c.among = c.hit ? c.T / c.hit : null; c.low = c.elig + c.U ? c.T / (c.elig + c.U) : null; c.stocks = K.size; c.dates = D.size;
  const e = rows.filter((x) => 'TSN'.includes(x.z.st)); c.eStocks = new Set(e.map((x) => x.s)).size; c.eDates = new Set(e.map((x) => x.d)).size; const q = e.filter((x) => x.z.st !== 'N').map((x) => x.z.k); c.meanK = q.length ? q.reduce((a, b) => a + b, 0) / q.length : null; c.open = c.elig ? c.N / c.elig : null; return c; }
/* "moved t% at some point, including n that hit the stop first": both numbers from the same signals, those with a scored first event and a complete path */
export function everMoved(rows, pct) { const m = rows.filter((x) => 'TSN'.includes(x.z.st) && x.m.st === 'ok'), y = m.filter((x) => reached(x.m, pct)); return { n: m.length, yes: y.length, stopFirst: y.filter((x) => x.z.st === 'S').length, rate: m.length ? y.length / m.length : null, quoted: m.length >= MIN }; }
export const CUM = [[3], [5], [7.5], [10], [15], [20], [20, 1], [25], [30]], BUCKETS = [[0, 3], [3, 5], [5, 7.5], [7.5, 10], [10, 15], [15, 20], [20, Infinity]];
export const cumulative = (rows) => { const m = rows.filter((x) => x.m.st === 'ok'); return CUM.map(([p, strict]) => ({ p, strict: !!strict, n: m.length, yes: m.filter((x) => reached(x.m, p, strict)).length })); };
export const inBucket = (m, a, z) => m.st === 'ok' && (a === 0 || ge(m.fav, a / 100)) && (z === Infinity || !ge(m.fav, z / 100));
export const buckets = (rows, B = BUCKETS) => { const m = rows.filter((x) => x.m.st === 'ok'); return B.map(([a, z]) => ({ a, z, n: m.length, yes: m.filter((x) => inBucket(x.m, a, z)).length })); };
export const median = (a) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), i = b.length >> 1; return b.length % 2 ? b[i] : (b[i - 1] + b[i]) / 2; };
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
/* the close after H sessions, in the predicted direction. Zero is flat, never right. A tiny binary remainder is zero. */
export const sign = (v) => (Math.abs(v) <= EPS ? 0 : v > 0 ? 1 : -1);
export function atClose(ms) { const m = ms.filter((x) => x.st === 'ok'), c = m.map((x) => x.chg); return { n: m.length, right: c.filter((v) => sign(v) === 1).length, flat: c.filter((v) => sign(v) === 0).length, wrong: c.filter((v) => sign(v) === -1).length, mean: avg(c), median: median(c), raw: avg(m.map((x) => x.raw)), adv: avg(m.map((x) => x.adv)), wait: ms.filter((x) => x.st === 'W').length, gone: ms.filter((x) => x.st === 'M' || x.st === 'X').length, quoted: m.length >= MIN }; }
