/* A company's own usual P/E, from dated inputs only. asOf decides what was known: a result, a restatement or a split after that date cannot change the answer. */
import { POLICY, median, ok } from './engine.mjs';
const eom = (y, m) => new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10), monthsApart = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
export function monthEnds(asOf, n) { let y = +asOf.slice(0, 4), m = +asOf.slice(5, 7) - 1; if (eom(y, m) > asOf) m--; const L = []; for (let i = 0; i < n; i++) L.unshift(eom(y, m - i)); return L; }
/* what was known on day d: the newest period that had been published, in its newest revision by then. One earnings basis only, never a mix */
export function known(earn, d) { let best = null; for (const e of earn) if (e.pub <= d && (!best || e.end > best.end || (e.end === best.end && e.pub > best.pub))) best = e; return best; }
/* closes: [{d, c}] as traded that day (raw); earn: [{end, pub, eps, basis}] trailing 12-month diluted EPS as published; acts: [{d, k:'split'|'bonus'|'merger', f}] f = new shares for one old share, d = ex-date */
export function monthly({ closes, earn, acts = [], asOf, n }) {
  const C = closes.filter((x) => x.d <= asOf && ok(x.c) && x.c > 0).sort((a, b) => a.d.localeCompare(b.d)), A = acts.filter((x) => x.d <= asOf), bases = [...new Set(earn.map((e) => e.basis || ''))], basis = bases.includes('consolidated') ? 'consolidated' : bases[0], E = earn.filter((e) => (e.basis || '') === basis), first = C.length ? C[0].d : null, cut = A.filter((x) => x.k === 'merger').map((x) => x.d).sort().pop() || '';
  let i = -1; return { basis, first, points: monthEnds(asOf, n).map((d) => { while (i + 1 < C.length && C[i + 1].d <= d) i++; const p = i >= 0 ? C[i] : null, z = { d, pe: null, st: '' };
    if (!first || first > d) return { ...z, st: 'unlisted' }; if (!p || p.d.slice(0, 7) !== d.slice(0, 7)) return { ...z, st: 'noclose' }; if (cut && d < cut) return { ...z, st: 'merger' };
    const e = known(E, p.d); if (!e || !ok(e.eps)) return { ...z, st: 'noeps' }; if (cut && e.pub < cut) return { ...z, st: 'merger' }; /* results of the company before the merger */ if (monthsApart(e.end, d) > POLICY.earningsStaleMonths) return { ...z, st: 'oldeps' };
    /* the close of that day is in shares of that day, so earnings published before a split are restated for it */
    const f = A.filter((x) => ok(x.f) && x.d > (e.per || e.pub) && x.d <= p.d).reduce((k, x) => k * x.f, 1), eps = e.eps / f; if (eps <= 0) return { ...z, st: 'loss', eps, end: e.end, pub: e.pub }; return { d, pe: p.c / eps, st: 'ok', c: p.c, eps, end: e.end, pub: e.pub }; }) };
}
export function usual(inp, policy = POLICY) { const out = {}; for (const y of policy.years) { const n = y * 12, m = monthly({ ...inp, n }), P = m.points, good = P.filter((x) => x.st === 'ok'), c = (k) => P.filter((x) => x.st === k).length, full = c('unlisted') === 0, need = Math.ceil(policy.minValid * n - 1e-9);
    out[y] = { med: full && good.length >= need ? median(good.map((x) => x.pe)) : null, n: good.length, of: n, need, loss: c('loss'), miss: P.length - good.length - c('loss'), from: P[0].d, to: P[P.length - 1].d, basis: m.basis || null, why: !full ? `Listed for less than ${y} years` : good.length < need ? `Only ${good.length} of ${n} months have a positive P/E; ${need} are needed` : '' }; } return out; }
