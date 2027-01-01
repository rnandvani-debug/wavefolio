/* Value Radar calculations (31 Dec 2026). Pure functions: no network, no page, no storage. Used by the page, the importers and the coverage report.
   A missing figure stays null with a reason. Nothing here feeds a score, rank, wave count or signal. Method in docs/value-radar/METHOD.md */
import { ACTIONS } from '../actions.mjs';
export const VERSION = 'wf-value-1.1.0';
/* the policy is one object so that it can be shown, changed and written beside every saved result */
export const POLICY = { years: [3, 5, 10], minValid: 0.8, minPeers: 5, priceStaleDays: 10, earningsStaleMonths: 15, yearBars: 240, splitCheck: 0.15, thinCr: 1, debtHigh: 1, lowPe: 3, bigMargin: 1 };
export const ok = (v) => typeof v === 'number' && isFinite(v);
/* removes binary noise only (nine decimals), so exactly 20% is 20 and 19.999% stays 19.999 */
export const clean = (v) => (ok(v) ? +v.toFixed(9) : null);
export const below = (now, ref) => (ok(now) && ok(ref) && ref > 0 ? clean(100 * (1 - now / ref)) : null);
export const recovery = (close, high) => (ok(close) && ok(high) && close > 0 ? clean(100 * (high / close - 1)) : null);
export const median = (a) => { const b = a.filter(ok).sort((x, y) => x - y), m = b.length >> 1; return b.length ? (b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2) : null; };
const dayN = (d) => Date.parse(d + 'T00:00:00Z') / 864e5, months = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
export const idOf = (r) => r.isin || 'NSE:' + r.s;
export const LOSS = ['LR', 'LI', 'LP', 'NL', 'LU'];

/* day of a split or bonus that is later than the share count behind the earnings per share; null when there is none. The source's own record (spl) comes first, then the dated evidence list.
   The ratio is not applied: on 1 Jan 2027 the source gave 5 for 1 where the true change was 20 for 1, so the figures are withheld until a newer share count arrives */
export function splitOf(r) { if (r.spl) return r.spl; const from = r.shd || r.pas; const a = from && ACTIONS.find((x) => x.s === r.s && x.ex > from && (!r.d || x.ex <= r.d)); return a ? a.ex : null; }
/* current P/E: settled close divided by positive trailing earnings per share. Zero or negative earnings give 'nm' (not meaningful), an absent figure gives 'missing' */
export function peOf(r, cut) {
  const out = { pe: null, st: 'missing', why: '', eps: null };
  if (!ok(r.p) || r.p <= 0) return { ...out, st: 'noprice', why: 'No settled close is available.' };
  const eps = ok(r.eps) ? r.eps : ok(r.pe) && r.pe !== 0 ? r.p / r.pe : r.pfc === 'BE' ? 0 : null; out.eps = eps;
  if (eps == null) return LOSS.includes(r.pfc) ? { ...out, st: 'nm', why: 'The last 12 months were a loss.' } : { ...out, why: 'The source gives no trailing earnings for this company.' };
  if (eps <= 0) return { ...out, st: 'nm', why: eps === 0 ? 'Trailing earnings are zero.' : 'The last 12 months were a loss.' };
  const sp = splitOf(r); if (sp) return { ...out, eps: null, st: 'split', why: `A split or bonus on ${sp} is newer than the share count behind the earnings, so a P/E would be wrong. It returns when the next share count is published.` };
  const pe = ok(r.eps) ? r.p / r.eps : r.pe; out.pe = pe; out.st = 'ok';
  if (cut && r.d && dayN(cut) - dayN(r.d) > POLICY.priceStaleDays) { out.st = 'stale'; out.why = `The last close is of ${r.d}, more than ${POLICY.priceStaleDays} days before the others.`; }
  else if (cut && r.pas && months(r.pas, cut) > POLICY.earningsStaleMonths) { out.st = 'stale'; out.why = `The latest earnings are for the period to ${r.pas}, more than ${POLICY.earningsStaleMonths} months ago.`; }
  return out;
}
/* 52-week high: highest intraday high of the split-adjusted daily candles when the build wrote it (hx), else the high the price source states */
export function highOf(r) {
  const own = ok(r.hx), hi = own ? r.hx : ok(r.h52) ? r.h52 : null, o = { hi, src: hi == null ? null : own ? 'candles' : 'source', hd: own ? r.hxd || null : null, flag: '', below: null, rec: null };
  if (!ok(r.p) || r.p <= 0 || hi == null) return o;
  if (hi < r.p) return { ...o, flag: 'impossible' };
  o.below = below(r.p, hi); o.rec = recovery(r.p, hi);
  if (own ? r.hxn && r.hxn < POLICY.yearBars : ok(r.nb) && r.nb < POLICY.yearBars) o.flag = 'partial'; else if (r.p / hi < POLICY.splitCheck) o.flag = 'check';
  return o;
}
/* one valuation for every security, computed once for a data revision and shared by every index view */
export function build(uni, hist) {
  const rows = uni.stocks || [], cut = uni.cutoff || rows.reduce((m, r) => (r.d && r.d > m ? r.d : m), ''), H = (hist && hist.stocks) || {}, out = new Map(), groups = new Map(), dup = [];
  for (const r of rows) { const id = idOf(r); if (out.has(id)) { dup.push(id); continue; } const v = { id, s: r.s, n: r.n || r.s, r, ...peOf(r, cut) }; out.set(id, v); if (r.ind && v.st === 'ok') { if (!groups.has(r.ind)) groups.set(r.ind, []); groups.get(r.ind).push(v); } }
  for (const g of groups.values()) g.sort((a, b) => a.pe - b.pe);
  for (const v of out.values()) { const r = v.r, g = groups.get(r.ind) || [], i = g.indexOf(v), n = g.length - (i >= 0 ? 1 : 0), at = (k) => g[i >= 0 && k >= i ? k + 1 : k].pe;
    v.peer = { n, med: null, why: '', ind: r.ind || null }; if (!r.ind) v.peer.why = 'No industry is recorded for this company.'; else if (n < POLICY.minPeers) v.peer.why = `Only ${n} other ${n === 1 ? 'company' : 'companies'} in ${r.ind} with a usable P/E; ${POLICY.minPeers} are needed.`; else v.peer.med = n % 2 ? at(n >> 1) : (at(n / 2 - 1) + at(n / 2)) / 2;
    const cur = v.st === 'ok' ? v.pe : null; v.dPeer = below(cur, v.peer.med); const h = H[v.id] || {}; v.h = {}; v.d = {};
    for (const y of POLICY.years) { const x = h[y] || null; v.h[y] = x; v.d[y] = x && ok(x.med) ? below(cur, x.med) : null; }
    v.high = highOf(r); v.mc = splitOf(r) || !ok(r.mc) ? null : r.mc; v.pb = splitOf(r) || !ok(r.pb) ? null : r.pb; v.trend = r.pfc || null; v.yoy = ok(r.pch) ? r.pch : null; v.cfo = ok(r.cfo) ? Math.sign(r.cfo) : cfoSign(r); v.cautions = cautions(v); }
  return { by: out, cut, dup, groups, version: VERSION, hist: hist || null };
}
/* sign of the latest annual operating cash flow. The published row holds cash flow ÷ profit; the sign of that year's profit is the sign of the net margin */
export function cfoSign(r) { return ok(r.cfp) && ok(r.nm) && r.nm !== 0 ? Math.sign(r.cfp) * Math.sign(r.nm) + 0 : null; }
export function peersOf(M, v) { const all = v.r.ind ? [...M.by.values()].filter((x) => x.r.ind === v.r.ind && x !== v) : []; return { in: all.filter((x) => x.st === 'ok').sort((a, b) => a.pe - b.pe), out: all.filter((x) => x.st !== 'ok') }; }

const CYC = /^(Basic Materials|Energy)$/;
/* reasons for care, most important first. Each is a recorded fact; none says why the price moved */
export function cautions(v) { const r = v.r, L = [], add = (k, t, check) => L.push({ k, t, check }), b = r.pfb || [], lend = r.fin === 1;
  if (v.st === 'noprice') add('price', 'No settled close is available', 'Whether the share is suspended or has changed its symbol');
  if (v.st === 'stale') add('stale', /earnings/.test(v.why) ? 'Earnings are out of date' : 'The price is out of date', 'The latest results on the exchange website');
  if (splitOf(r)) add('data', 'The share count changed after the last accounts', 'Market cap and P/E after the split or bonus, on the exchange website');
  if (v.high.flag === 'impossible') add('data', 'The close is above the recorded 52-week high', 'The price history, before using this row');
  if (v.high.flag === 'check') add('data', 'Unusually far below the 52-week high', 'Whether a split or bonus is missing from the price history');
  if (LOSS.includes(v.trend) || v.st === 'nm') add('loss', v.trend === 'LR' ? 'Loss-making, losses are shrinking' : 'Loss-making over the last 12 months', 'The latest results and how long cash will last');
  if (b.includes('one-off-gain-excluded') || b.includes('profit-not-from-operations')) add('oneoff', 'Profit may include a one-off gain', 'The exceptional items in the latest results');
  else if (v.st === 'ok' && (v.pe < POLICY.lowPe || (!lend && r.nm > POLICY.bigMargin))) add('oneoff', 'Profit looks unusually large', 'Whether a one-off gain or an error is in the last 12 months of profit');
  if (v.trend === 'DE') add('fall', 'Earnings declining', 'Whether the fall in profit is one-off or continuing');
  if (!lend && v.cfo === -1) add('cash', 'Operating cash flow was negative last year', 'Why profit did not turn into cash');
  if (r.de < 0 || b.includes('negative-net-worth')) add('worth', 'Net worth is negative', 'The balance sheet'); else if (!lend && ok(r.de) && r.de > POLICY.debtHigh) add('debt', 'Debt is larger than equity', 'Repayment dates and interest cost');
  if (ok(r.adv) && r.adv < POLICY.thinCr) add('thin', `Under ₹${POLICY.thinCr} Cr traded a day`, 'Whether you could sell at a fair price');
  if (v.high.flag === 'partial') add('new', 'Listed for less than a year', 'The offer document and lock-in dates');
  if (!L.length && lend) add('lender', 'Bad loans are not in this data', 'Gross and net NPA in the latest results');
  else if (!L.length && CYC.test(r.sec || '')) add('cycle', 'Profits here move with prices of commodities', 'Profit across a full cycle, not one good year');
  return L; }
export const RISKS = [['fall', 'Earnings declining'], ['loss', 'Loss-making'], ['cash', 'Negative operating cash flow'], ['debt', 'Debt larger than equity'], ['worth', 'Negative net worth'], ['oneoff', 'Possible one-off profit'], ['thin', 'Thinly traded'], ['new', 'Listed for less than a year'], ['stale', 'Out-of-date figures'], ['data', 'Data needs checking'], ['price', 'No price']];
/* the research view. A discount and a caution are separate and can both be shown */
export function view(v, y = 5) { const du = v.d[y], dp = v.dPeer; if (v.st === 'nm') return { k: 'nm', t: 'P/E not meaningful' }; if (v.st === 'noprice') return { k: 'na', t: 'Price unavailable' }; if (v.st === 'missing') return { k: 'na', t: 'Earnings unavailable' }; if (v.st === 'stale') return { k: 'na', t: 'Figures out of date' }; if (v.st === 'split') return { k: 'na', t: 'Share count changed' };
  if (du == null) return { k: 'short', t: 'Insufficient history', peer: dp == null ? '' : dp > 0 ? 'Below peers' : dp < 0 ? 'Above peers' : 'In line with peers' };
  if (du > 0) return dp != null && dp > 0 ? { k: 'both', t: 'Below usual and peers' } : { k: 'usual', t: 'Below usual only' }; return du < 0 ? { k: 'above', t: 'Above usual' } : { k: 'at', t: 'At its usual level' }; }
export const VIEWS = [['both', 'Below usual and peers'], ['usual', 'Below usual only'], ['at', 'At its usual level'], ['above', 'Above usual'], ['short', 'Insufficient history'], ['nm', 'P/E not meaningful'], ['na', 'Price or earnings unavailable']];
export const flat = (v) => (v.trend === 'TA' ? 'y' : v.yoy != null ? (v.yoy >= 0 ? 'y' : 'n') : LOSS.includes(v.trend) ? 'n' : '');
/* "Quality at a discount": every condition with its own answer. Not used for banks and lenders */
export function quality(v, set, y = 5) { if (v.r.fin === 1) return { fits: false, na: true, list: [] }; const c = (k, t, has, pass, val) => ({ k, t, st: !has ? 'missing' : pass ? 'pass' : 'fail', val });
  const s = { min: 20, peer: 0, ...set }, L = [c('eps', 'Positive trailing earnings', v.st === 'ok' || v.st === 'nm', v.st === 'ok', ''), c('usual', `P/E at least ${s.min}% below its own ${y}-year median`, v.d[y] != null, v.d[y] >= s.min, v.d[y]), c('peer', 'P/E below the peer median', v.dPeer != null, v.dPeer > s.peer, v.dPeer), c('cash', 'Positive operating cash flow last year', v.cfo != null, v.cfo > 0, ''), c('trend', 'Earnings not lower than a year earlier', flat(v) !== '', flat(v) === 'y', v.yoy)];
  return { fits: L.every((x) => x.st === 'pass'), na: false, list: L }; }

/* ---------- membership ---------- */
/* joins an official list to the tracked securities. ISIN first; a symbol is used only when the tracked row has no ISIN yet. Every member stays, matched or not */
export function join(members, M) { if (!M.sym) { M.sym = new Map(); for (const v of M.by.values()) M.sym.set(v.s, v); } const seen = new Set(), out = { list: [], unmatched: [], dup: [] };
  for (const m of members) { if (seen.has(m.isin)) { out.dup.push(m.isin); continue; } seen.add(m.isin); let v = M.by.get(m.isin); if (!v) { const w = M.sym.get(m.s); if (w && !w.r.isin) v = w; } if (!v) { v = { id: m.isin, s: m.s, n: m.n, out: true, r: { s: m.s, n: m.n }, pe: null, st: 'noprice', why: 'This security is not in the tracked NSE stock list.', eps: null, peer: { n: 0, med: null, why: 'Not in the tracked NSE stock list.', ind: null }, dPeer: null, h: {}, d: {}, high: { hi: null, flag: '', below: null, rec: null }, trend: null, yoy: null, cfo: null, cautions: [{ k: 'price', t: 'Not in the tracked NSE stock list', check: 'Whether it is suspended, renamed or listed elsewhere' }] }; out.unmatched.push(m.isin); } out.list.push({ v, m }); }
  return out; }
/* several indices together: one row per security, with each membership kept apart. Weights are never added up. A list that is not available makes the result incomplete */
export function combine(sets, mode, M) { const R = new Map(), miss = sets.filter((x) => !x.members).map((x) => x.id), have = sets.filter((x) => x.members);
  for (const x of have) for (const { v, m } of join(x.members, M).list) { if (!R.has(v.id)) R.set(v.id, { v, in: [] }); R.get(v.id).in.push({ id: x.id, w: m.w ?? null, eff: x.effective || null }); }
  const every = mode === 'every', rows = [...R.values()].filter((q) => !every || q.in.length === have.length);
  return { rows: every && miss.length ? [] : rows, partial: every && miss.length ? rows : null, incomplete: miss.length > 0, missing: miss, distinct: R.size, memberships: [...R.values()].reduce((a, q) => a + q.in.length, 0) }; }
