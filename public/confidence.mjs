// Count confidence: what it is made of, how it sits inside the setup score, and what happened to signals of each grade.
// Reads stored signals only. It changes no score, rank or filter. A score or a grade is never a probability of success.
const ok = (v) => typeof v === 'number' && isFinite(v);
export const CONF_RULES = {
  version: 'confidence study v1 (28 Dec 2026)', minResolved: 30, minDates: 20,
  note: 'Signals logged on the same day move together, so the range shown (95% Wilson) is narrower than the real uncertainty. Groups with fewer than 30 resolved signals or 20 signal dates are not judged.',
  challenger: { id: 'confidence-cap v1', declared: '2026-12-28', from: '2026-12-29', rule: 'A setup whose driving chart is graded Low has its setup score capped at 54, so it cannot be banded High or rank above a Medium or High setup scoring 55 or more. Everything else is unchanged.', judge: 'Compared only on signals dated 29 Dec 2026 or later, after 60 signal dates and 100 resolved signals, and then repeated on the next 60 dates. It is not used in any list.' },
};
export const wilson = (k, n, z = 1.96) => { if (!n) return null; const p = k / n, q = z * z, c = (p + q / (2 * n)) / (1 + q / n), h = (z * Math.sqrt((p * (1 - p)) / n + q / (4 * n * n))) / (1 + q / n); return [Math.max(0, c - h), Math.min(1, c + h)]; };
const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// One group of ledger records. netOf(record) = simulated net return of the original-wave trade (bullish only), or null.
export function tally(rows, netOf = () => null) {
  const lev = rows.filter((r) => r.t1 != null && r.inv != null && !r.lq), T = lev.filter((r) => r.o === 'T').length, I = lev.filter((r) => r.o === 'I').length, nets = rows.map(netOf).filter(ok), dates = new Set(rows.map((r) => r.d)).size, res = T + I;
  return { signals: rows.length, stocks: new Set(rows.map((r) => r.s)).size, dates, withLevels: lev.length, target: T, invalidated: I, open: lev.length - res, openShare: lev.length ? (lev.length - res) / lev.length : null, targetShare: res ? T / res : null, range: wilson(T, res), netN: nets.length, netMean: nets.length ? nets.reduce((a, b) => a + b, 0) / nets.length : null, netMedian: med(nets), judged: res >= CONF_RULES.minResolved && dates >= CONF_RULES.minDates };
}
export const DIMS = {
  dir: ['Direction', (r) => (r.sd === 1 ? 'Bullish' : 'Bearish')], tf: ['Driving chart', (r) => ({ D: 'Daily', W: 'Weekly', M: 'Monthly' }[r.tf] || 'Not recorded')], sector: ['Sector at signal', (r) => r.sec || 'Not recorded'],
  size: ['Market cap at signal', (r) => (!ok(r.mc) ? 'Not recorded' : r.mc >= 20000 ? '₹20,000 Cr or more' : r.mc >= 5000 ? '₹5,000 to 20,000 Cr' : r.mc >= 1000 ? '₹1,000 to 5,000 Cr' : 'Under ₹1,000 Cr')],
  liq: ['Traded value at signal', (r) => (!ok(r.adv) ? 'Not recorded' : r.adv >= 50 ? '₹50 Cr a day or more' : r.adv >= 5 ? '₹5 to 50 Cr a day' : r.adv >= 1 ? '₹1 to 5 Cr a day' : 'Under ₹1 Cr a day')],
  method: ['Wave method', (r) => ({ N: 'NEoWave', E: 'Elliott' }[r.m] || 'Not recorded')], regime: ['Market regime at signal', (r) => ({ U: 'Nifty 50 above a rising 200-day average', D: 'Below a falling one', M: 'Mixed' }[r.rg] || 'Not recorded')],
};
const GR = [['H', 'High'], ['M', 'Medium'], ['L', 'Low'], ['', 'Not recorded']], ORDER = (a, b) => (a === 'Not recorded') - (b === 'Not recorded') || a.localeCompare(b, 'en', { numeric: true });
// grades down the side, one dimension across: every signal lands in exactly one cell, the unknown grade in its own row
export function byGrade(rows, dim, netOf) { const f = dim && DIMS[dim] ? DIMS[dim][1] : () => 'All', out = []; for (const [g, name] of GR) { const a = rows.filter((r) => (r.cf || '') === g); for (const k of [...new Set(a.map(f))].sort(ORDER)) out.push({ grade: name, group: k, ...tally(a.filter((r) => f(r) === k), netOf) }); } return out; }
export const BANDS = [[0, 40], [40, 55], [55, 70], [70, 85], [85, 101]];
export function byScore(rows, netOf) { const out = BANDS.map(([a, b]) => ({ band: b > 100 ? a + ' and above' : a ? `${a} to ${b - 1}` : 'Under ' + b, ...tally(rows.filter((r) => ok(r.sc) && r.sc >= a && r.sc < b), netOf) })); out.push({ band: 'Not recorded', ...tally(rows.filter((r) => !ok(r.sc)), netOf) }); return out; }
export const challengerScore = (t, cf) => (cf === 'L' ? Math.min(t, 54) : t);
export function challengerStatus(rows) { const a = rows.filter((r) => r.d >= CONF_RULES.challenger.from && ok(r.sc)), res = a.filter((r) => r.o === 'T' || r.o === 'I').length, dates = new Set(a.map((r) => r.d)).size; return { signals: a.length, dates, resolved: res, ready: dates >= 60 && res >= 100 }; }
// how a setup score is put together, with the most each part can give for this direction
export function scoreTrace(x) { const max = { st: x.side === 1 ? 25 : 20, cf: 20, al: 15, rr: 15, fu: x.side === 1 ? 15 : 0, lq: 10 }, raw = Object.values(x.c).reduce((m, v) => m + (v || 0), 0); return { parts: Object.keys(max).filter((k) => x.c[k] != null).map((k) => ({ k, got: x.c[k], max: max[k] })), raw, base: x.side === 1 ? 100 : 85, score: x.t, ceiling: x.side === 1 ? 100 : Math.round((80 / 85) * 100), lostToConfidence: Math.round(((20 - x.c.cf) / (x.side === 1 ? 100 : 85)) * 100) }; }
