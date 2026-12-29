/* Made-up candles for the VCP record tests: an uptrend, then pullbacks of 20%, 11% and 6% under a pivot of exactly 100 with a last low of exactly 94. Never published. */
import '../public/calendar.js';
const Cal = globalThis.WFCal;
export function sessions(n, last) { const a = []; let d = Cal.isSession(last) ? last : Cal.prev(last); while (a.length < n) { a.unshift(d); d = Cal.prev(d); } return a; }
export const T = (d) => Date.parse(d + 'T03:45:00Z');
export const candle = (d, o, c, x = {}) => ({ t: T(d), o, c, h: Math.max(o, c), l: Math.min(o, c), v: 100, ...x });
const leg = (a, z, n) => Array.from({ length: n }, (_, i) => a + ((z - a) * (i + 1)) / n);
/* closes up to and including day zero, which closes at 98 */
export const BASE = [25, ...leg(25, 110, 259), ...leg(110, 88, 12), ...leg(88, 104, 14), ...leg(104, 92.5, 8), ...leg(92.5, 100, 9), ...leg(100, 94, 5), ...leg(94, 98, 3)];
export function make(closes, last, x = () => ({})) { const s = sessions(closes.length, last); return closes.map((c, i) => candle(s[i], i ? closes[i - 1] : c, c, x(i, closes.length))); }
/* a base ending on day zero, followed by the given closes or candles */
export function market(after = [], { zero = '2026-06-15', x } = {}) { const b = make(BASE, zero, x); let d = zero; for (const a of after) { d = Cal.next(d); if (a === null) continue; const p = b[b.length - 1].c, k = typeof a === 'number' ? { c: a } : a; b.push(candle(d, k.o ?? p, k.c, k)); } return b; }
export const upTo = (b, d) => b.filter((x) => x.t <= T(d));
export const days = (b) => b.map((x) => new Date(x.t + 198e5).toISOString().slice(0, 10));
