/* A second reading of the two signal logs, kept beside them. It reads the stored records, the latest stock list and dated evidence, and writes nothing:
   the logs stay exactly as they were published. Rules version below; change it whenever a rule changes, so an old download can still be explained.
   Pure: no page, no network, no clock. The independent audit (tools/audit/preipo.py) repeats every rule in other code. */
export const VERSION = 'wf-assess-1.0.0';
export const MONTH_FIX = '2026-12-22'; // last signal date on which the "monthly" input of a stock could still be weekly candles
const ok = (v) => typeof v === 'number' && isFinite(v), pos = (v) => ok(v) && v > 0;
/* one record, one name, in both logs and in every download */
export const idOf = (r, ema) => (ema ? `ema|${r.s}|${r.d}|${r.tf}${r.n}|${r.k}` : `nw|${r.s}|${r.d}|${r.k}`);
export const LEVEL = { ok: 'Levels usable', restated: 'Levels restated for a split or bonus', none: 'No complete levels', impossible: 'Level is not a possible price', conflict: 'Levels do not fit the reference price' };
export const FOLLOW = { followed: 'Followed to the latest close', waiting: 'Waiting for the next session', nocandle: 'No newer candle from the source', stale: 'Price path stops early', gone: 'No longer in the stock list', lost: 'Signal day no longer in the price history' };
export const WHY = {
  months: 'Monthly input was weekly candles', impossible: 'A stored level is not a possible price', conflict: 'Target or invalidation is on the wrong side of the reference price, or exactly on it. The cause could not be proved, so the levels are not used',
  restated: 'Price and levels were stored on two different share counts. A dated split or bonus explains it', older: 'Logged before corrections of the first price were recorded, so an earlier change to the reference price would not show', touch: 'The level was reached exactly, to the last decimal. Until the rule for exact touches was repaired, noise in the source’s decimals hid this and the record stayed open', corrected: 'The source later changed the close of the signal day. The first price is kept in the log',
  lost: 'The source no longer sends the signal day, so the path since then is unknown and which level came first cannot be said', gone: 'The stock left the exchange list. The original levels are kept', nocandle: 'The source has no candle after the last date shown: no trade, or no feed', stale: 'The last evaluation is older than the latest price',
  priceonly: 'Return worked out from the reference price and the latest price, because the path is missing', jump: 'The price differs by more than 25% and no split or bonus could be checked, so no return is given', beyondT: 'The latest close is at or beyond the target. That alone does not show which level came first', beyondI: 'The latest close is at or beyond the invalidation level. That alone does not show which level came first',
  rounded: 'The return uses the unrounded reference price, so it differs slightly from the two rounded prices shown' };
/* strict on purpose: the rule that writes signals asks for invalidation < price < target, so a level equal to the price was never valid */
export const inOrder = (sd, p, t1, inv) => pos(p) && pos(t1) && pos(inv) && (sd === -1 ? t1 < p && p < inv : inv < p && p < t1);
/* stocks whose monthly request once came back as weekly candles: named by the stock list, or by a record already marked for it */
export const coarseSet = (stocks, nw) => new Set([...(stocks || []).filter((u) => u.mq).map((u) => u.s), ...(nw || []).filter((r) => r.mq).map((r) => r.s)]);
/* the session that lies n trading days after d */
const nth = (days, d, n) => { if (!days || !(n > 0)) return d; const i = days.findIndex((x) => x > d); return i < 0 ? null : days[i + n - 1] || null; };

/* ctx: { asOf, u (row of the stock list, if any), coarse:Set, days: trading days in order, actions } */
export function assess(r, ema, ctx) {
  const { asOf, u, coarse, days, actions = [] } = ctx, sd = r.sd === -1 ? -1 : 1, why = [], p = ok(r.p) ? r.p : null, out = { v: VERSION, id: idOf(r, ema) };
  // 1. input
  const bad = ema ? r.tf === 'M' && r.d <= MONTH_FIX && (!!r.mq || (!!coarse && coarse.has(r.s))) : !!r.mq; out.input = bad ? 'months' : null; if (out.input) why.push('months');
  // 2. levels: the original ones against the original reference, never today's
  let t1 = ema ? (ok(r.tr) && ok(p) ? p * r.tr : null) : r.t1x !== undefined ? r.t1x : r.t1 ?? null, inv = ema ? (ok(r.ir) && ok(p) ? p * r.ir : null) : r.inv ?? null; const first = !ema && r.po != null && !r.adj ? r.po : p; out.t10 = t1; out.inv0 = inv;
  if (t1 == null || inv == null) out.level = 'none'; else if (!(t1 > 0) || !(inv > 0)) { out.level = 'impossible'; why.push('impossible'); }
  else if (inOrder(sd, first, t1, inv)) out.level = 'ok';
  else { const a = actions.find((x) => x.s === r.s && x.ex > r.d && pos(x.factor) && inOrder(sd, p, t1 / x.factor, inv / x.factor)); if (a) { out.level = 'restated'; t1 = t1 / a.factor; inv = inv / a.factor; out.action = a; why.push('restated'); } else { out.level = 'conflict'; why.push('conflict'); } }
  if (out.level === 'conflict' && !ema && !r.e && r.po == null) why.push('older'); if (!ema && r.po != null && !r.adj) why.push('corrected'); if (ema && r.p1 != null) why.push('corrected'); if (!ema && r.tt && (r.o === 'T' || r.o === 'I')) why.push('touch');
  out.t1 = out.level === 'impossible' ? null : t1; out.inv = inv; out.usable = out.level === 'ok' || out.level === 'restated';
  // 3. how far the price was followed. Four dates stay apart: signal day, last evaluation, latest price, date of the log
  const n = ema ? r.nb || 0 : r.n || 0, now = u && ok(u.p) ? u.p : null, nowD = now == null ? null : u.d || null; out.now = now; out.nowD = nowD;
  const implied = now != null && pos(p) ? sd * (now / p - 1) : null, tol = pos(p) ? 0.0002 + 0.012 / p : 0; let f, thru = r.ld || (ema ? (n ? nth(days, r.d, n) : r.d) : r.d);
  if (n > 0) { if (!u) f = 'gone'; else if (r.ld) f = r.ld < (nowD || asOf) ? 'stale' : 'followed'; else if (nowD && ok(r.rl) && Math.abs(implied - r.rl) <= tol) { f = 'followed'; thru = nowD; } else f = 'stale'; if (f === 'followed' && nowD && nowD < asOf) f = 'nocandle'; }
  else if (r.d >= asOf) f = 'waiting'; else if (!u) f = 'gone'; else f = nowD && nowD > r.d ? 'lost' : 'nocandle';
  out.follow = f; out.thru = thru; if (f !== 'followed' && f !== 'waiting') why.push(f);
  // 4. the return. A stored 0 without a later session is not a return
  out.rl0 = ok(r.rl) ? r.rl : null; out.rl = null; out.how = null; out.px = null; out.pxD = null;
  if (n > 0 && ok(r.rl)) { out.rl = r.rl; out.how = 'path'; if (thru && nowD === thru) { out.px = now; out.pxD = nowD; if (implied != null && Math.abs(implied - r.rl) > 0.0001 + 1e-9) why.push('rounded'); } else out.pxD = thru; }
  else if (f === 'lost' && implied != null) { if (Math.abs(now / p - 1) > 0.25) why.push('jump'); else { out.rl = implied; out.how = 'prices'; out.px = now; out.pxD = nowD; why.push('priceonly'); } }
  out.flat = out.rl === 0; // a real zero: a later session exists and the price is the same
  // 5. what counts in the quality-checked view
  const o = r.o0 !== undefined ? r.o0 : r.ox !== undefined ? r.ox : r.o || null;
  out.o0 = out.level === 'none' || (out.level === 'impossible' && !ema) ? 'Z' : o === 'T' || o === 'I' || o === 'N' ? o : 'P';
  out.o = !out.usable ? 'Z' : out.o0 === 'P' && (f === 'lost' || f === 'stale') ? 'U' : out.o0;
  if (out.usable && (out.o === 'P' || out.o === 'U') && now != null && nowD > r.d) { const e = 1e-6 * now; if (sd * (now - t1) >= -e) why.push('beyondT'); else if (sd * (inv - now) >= -e) why.push('beyondI'); }
  out.include = !out.input; out.why = why; return out; }
export const words = (a) => a.why.map((k) => WHY[k]).join('. ');
/* before and after, for one selection. Reasons may overlap; "left" counts every record once. */
export function compare(list) { const t = (rows, key) => { const x = { n: rows.length, T: 0, I: 0, N: 0, P: 0, Z: 0, U: 0 }; for (const a of rows) x[a[key]]++; x.decided = x.T + x.I; x.share = x.decided ? x.T / x.decided : null; return x; }, inn = list.filter((a) => a.include), cf = list.filter((a) => a.level === 'conflict');
  return { before: t(list, 'o0'), after: t(inn, 'o'), left: list.length - inn.length, months: list.filter((a) => a.input === 'months').length, conflict: cf.length, both: cf.filter((a) => a.input).length, restated: inn.filter((a) => a.level === 'restated').length, lost: inn.filter((a) => a.o === 'U').length, unfollowed: inn.filter((a) => a.o === 'P' && ['gone', 'stale', 'nocandle'].includes(a.follow)).length }; }
/* one or two words where a return would stand but there is none. "Pending" is kept for signals that are simply too young. */
export const SHORT = { waiting: 'Next session', nocandle: 'No new candle', stale: 'Path broken', gone: 'Unavailable', lost: 'Unavailable', followed: 'Unavailable' };
/* the same extra columns in every signal download. The published outcome and return stand beside the checked ones. */
const OUTN = { T: 'Target first', I: 'Invalidation first', N: 'Ended with neither', P: 'Open', Z: 'No usable levels', U: 'Cannot be scored' }, x100 = (v) => (v == null ? '' : +(v * 100).toFixed(8)), cellv = (v) => (v == null ? '' : v);
export const CSVH = ['Record ID', 'Basis', 'In quality-checked view', 'Level check', 'Price followed', 'Evaluated to', 'Close used for the return', 'Date of that close', 'Latest price date', 'How the return was worked out', 'Outcome in the original log', 'Return in the original log %', 'Target in the original log', 'Invalidation in the original log', 'Outcome after checks', 'Reason flags', 'Assessment rules'];
export const csvOf = (a, checked) => [a.id, checked ? 'Quality-checked' : 'Original log', a.include ? 'yes' : 'no', LEVEL[a.level], FOLLOW[a.follow], cellv(a.thru), cellv(a.px), cellv(a.pxD), cellv(a.nowD), a.how === 'path' ? 'Followed on daily closes' : a.how === 'prices' ? 'Reference price to latest price, path missing' : '', OUTN[a.o0], a.follow === 'waiting' ? '' : x100(a.rl0), cellv(a.t10), cellv(a.inv0), OUTN[a.o], words(a), a.v];
