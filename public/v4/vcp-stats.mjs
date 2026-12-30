/* Counting rules for the VCP results record (data/vcp/record.json). Reads records, changes nothing. Used by the pages and by the tests;
   the audit in tools/audit/ works the same figures out again with separate code. */
import { caps, trades } from '../v3/population.mjs';
export const HZ = [1, 5, 10, 20, 60], MIN = 20, VOL_NEED = 1.4, WINDOW = 10;
const ok = (v) => typeof v === 'number' && isFinite(v);
/* which records are looked at. "live" is the only group that answers "how did VCP breakouts do"; the rest are kept apart. */
export const GROUPS = [['live', 'New breakouts, Stage 2', 'Seen on the day, from a base already on record at the previous close, with all eight trend checks passed on the breakout day.', (e) => e.y === 'B' && e.o === 'live' && e.s2 === 1],
  ['nos2', 'New breakouts, not Stage 2', 'The same event in a stock that did not pass all eight trend checks that day.', (e) => e.y === 'B' && e.o === 'live' && e.s2 !== 1],
  ['late', 'Added later', 'Worked out afterwards for a session the daily job had missed.', (e) => e.y === 'B' && e.o === 'late'],
  ['before', 'Already above the pivot', 'Above the pivot when tracking began, or first seen there without a record from the day before. The breakout itself was not observed.', (e) => e.y === 'E']];
export const NEAR = (e) => e.y === 'A' && e.o === 'live', NEAR_START = (e) => e.y === 'A' && e.o !== 'live';
export const group = (R, k) => { const g = GROUPS.find((x) => x[0] === k); return (R.events || []).filter(g ? g[3] : k === 'near' ? NEAR : k === 'nearstart' ? NEAR_START : () => false); };
/* state of one record at one horizon: up, flat, down, pending or none (cannot be scored) */
export const at = (e, h) => { const x = e.out && e.out.h && e.out.h[h]; if (!x || x.st === 'pending') return 'pending'; if (x.st !== 'ok' || !ok(x.r)) return 'none'; return x.r > 0 ? 'up' : x.r < 0 ? 'down' : 'flat'; };
export const ret = (e, h) => { const x = e.out && e.out.h && e.out.h[h]; return x && x.st === 'ok' && ok(x.r) ? x.r : null; };
export const median = (a) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
export function tally(rows, h) { const t = { n: rows.length, stocks: new Set(rows.map((e) => e.s)).size, up: 0, flat: 0, down: 0, pending: 0, none: 0 }; for (const e of rows) t[at(e, h)]++; t.scored = t.up + t.flat + t.down; t.share = t.scored ? t.up / t.scored : null; t.quoted = t.scored >= MIN;
  const v = rows.map((e) => ret(e, h)).filter((x) => x != null); t.median = median(v); t.mean = v.length ? v.reduce((m, x) => m + x, 0) / v.length : null; const s = [...v].sort((a, b) => a - b), q = (p) => { if (!s.length) return null; const i = (s.length - 1) * p, j = Math.floor(i); return s[j] + ((s[j + 1] ?? s[j]) - s[j]) * (i - j); }; t.p25 = q(0.25); t.p75 = q(0.75);
  const X = rows.filter((e) => ret(e, h) != null).map((e) => e.out.h[h]), med = (k) => median(X.map((x) => x[k]).filter(ok)); t.best = med('up'); t.worst = med('dn'); const b = X.filter((x) => ok(x.bm)); t.bmN = b.length; t.vsIndex = median(b.map((x) => x.r - x.bm)); return t; }
export const VOL = [['confirmed', 'Volume 1.4× the average or more'], ['below', 'Volume below 1.4×'], ['unknown', 'Volume unavailable']];
export const byVolume = (rows, h) => VOL.map(([k, name]) => ({ k, name, rows: rows.filter((e) => (e.vst || 'unknown') === k) })).map((g) => ({ ...g, t: tally(g.rows, h) }));
/* near-pivot records. The rate uses only records whose full window has passed and whose path is complete; an early breakout is shown but does not enter it. */
export function conversion(rows) { const t = { n: rows.length, broke: 0, failed: 0, neither: 0, early: 0, earlyFail: 0, pending: 0, unavailable: 0 }; for (const e of rows) { const c = (e.out && e.out.conv) || { st: 'pending' }; if (c.st === 'unavailable') t.unavailable++; else if (c.st === 'pending') t.pending++; else if (!c.full) t[c.st === 'broke out' ? 'early' : 'earlyFail']++; else t[c.st === 'broke out' ? 'broke' : c.st === 'failed first' ? 'failed' : 'neither']++; } t.scored = t.broke + t.failed + t.neither; t.share = t.scored ? t.broke / t.scored : null; t.quoted = t.scored >= MIN; return t; }
export const convOf = (e) => { const c = (e.out && e.out.conv) || { st: 'pending' }; return c.st === 'unavailable' ? 'unavailable' : c.st === 'pending' ? 'pending' : c.full ? { 'broke out': 'broke', 'failed first': 'failed', neither: 'neither' }[c.st] : c.st === 'broke out' ? 'early' : 'earlyFail'; };
/* closed below the original last low within 20 sessions. Same rule: the rate waits until all 20 sessions have passed. */
export const lowOf = (e) => { const o = e.out || {}; if (o.low20 === 'unknown') return 'unknown'; if ((o.n || 0) < 20) return o.low20 === 'failed' ? 'earlyFail' : 'pending'; return o.low20 === 'failed' ? 'failed' : o.low20 === 'held' ? 'held' : 'unknown'; };
export function lows(rows) { const t = { n: rows.length, failed: 0, held: 0, earlyFail: 0, pending: 0, unknown: 0 }; for (const e of rows) t[lowOf(e)]++; t.scored = t.failed + t.held; t.share = t.scored ? t.failed / t.scored : null; t.quoted = t.scored >= MIN; t.back = rows.filter((e) => e.out && e.out.fail && e.out.back).length; t.both = rows.filter((e) => e.out && e.out.fail && at(e, 20) === 'up').length; return t; }
/* facts as written down on the breakout day; a record without the fact goes to "Not recorded" and is never placed by today's figure. Size and liquidity use the same groups as the wave and EMA tables. */
const sized = (key, G) => G.map((g) => [g.name, (e) => ok(e[key]) && e[key] >= g.a && e[key] < g.z]);
export const CUTS = { cap: ['Company size', (o) => sized('mc', caps(o.cohorts)), (e) => ok(e.mc)], liq: ['Daily traded value', (o) => sized('adv', trades(o.liq)), (e) => ok(e.adv)],
  q: ['Base quality', [[0, 2], [3, 3], [4, 4], [5, 5]].map(([a, z]) => [a === z ? `${a} of 5` : `${a} to ${z} of 5`, (e) => ok(e.q) && e.q >= a && e.q <= z]), (e) => ok(e.q)],
  rs: ['Strength rank', [[70, 80], [80, 90], [90, 100]].map(([a, z]) => [`${a} to ${z - 1}`, (e) => ok(e.rs) && e.rs >= a && e.rs < z]), (e) => ok(e.rs) && e.rs >= 70],
  wk: ['Base length', [[0, 8], [8, 26], [26, 999]].map(([a, z]) => [a === 0 ? 'Under 8 weeks' : z === 999 ? '26 weeks or more' : `${a} to under ${z} weeks`, (e) => ok(e.wk) && e.wk >= a && e.wk < z]), (e) => ok(e.wk)],
  n: ['Number of pullbacks', [[1, 2], [3, 3], [4, 6]].map(([a, z]) => [a === z ? String(a) : `${a} to ${z}`, (e) => Array.isArray(e.dp) && e.dp.length >= a && e.dp.length <= z]), (e) => Array.isArray(e.dp)],
  last: ['Last pullback', [[0, 0.04], [0.04, 0.08], [0.08, 1]].map(([a, z]) => [a === 0 ? 'Under 4%' : z === 1 ? '8% or more' : '4% to under 8%', (e) => { const d = (e.dp || []).at(-1); return ok(d) && d >= a && d < z; }]), (e) => ok((e.dp || []).at(-1))],
  risk: ['Pivot to last low', [[0, 0.05], [0.05, 0.08], [0.08, 1]].map(([a, z]) => [a === 0 ? 'Under 5%' : z === 1 ? '8% or more' : '5% to under 8%', (e) => { const d = 1 - e.lo / e.pv; return d >= a && d < z; }]), () => true],
  rg: ['Market trend that day', [['U', 'Nifty 50 above a rising 200-day EMA'], ['M', 'Mixed'], ['D', 'Nifty 50 below a falling 200-day EMA']].map(([k, n]) => [n, (e) => e.rg === k]), (e) => !!e.rg],
  wv: ['Wave count that day', [['ALIGN', 'Pointed up as well'], ['LATE', 'Late in its advance'], ['CONF', 'Disagreed']].map(([k, n]) => [n, (e) => e.wv === k]).concat([['No clear larger count', (e) => !!e.wv && !['ALIGN', 'LATE', 'CONF'].includes(e.wv)]]), (e) => !!e.wv],
  sec: ['Industry group', (o) => [...new Set((o.rows || []).map((e) => e.sec).filter(Boolean))].sort().map((s) => [s, (e) => e.sec === s]), (e) => !!e.sec],
  gap: ['How far above the pivot it closed', [['Up to 5% above', (e) => !JUMP(e)], ['More than 5% above, past the scanner’s Fresh range', (e) => JUMP(e)]], () => true] };
export function cut(rows, k, h, o) { const [, l, has] = CUTS[k], list = typeof l === 'function' ? l({ ...o, rows }) : l, out = list.map(([name, f]) => { const r = rows.filter(f); return { name, rows: r, t: tally(r, h) }; }), miss = rows.filter((e) => !has(e) || !list.some(([, f]) => f(e))); if (miss.length) out.push({ name: 'Not recorded that day', rows: miss, t: tally(miss, h), miss: true }); return out; }
/* sessions still to go before the first record is old enough, or null when nothing is waiting */
export const toGo = (rows, h) => { const w = rows.filter((e) => at(e, h) === 'pending').map((e) => h - ((e.out && e.out.n) || 0)).filter((x) => x > 0); return w.length ? Math.min(...w) : null; };
/* Is the daily job healthy, and separately, is there enough to read? One summary for the VCP page, Performance and Data sources. Pure: rec and status as published, now in ms,
   Cal = the exchange calendar, on = the two switches. A state is never taken from a switch alone: "recording" needs a run on file. */
const IST = (ms) => new Date(ms + 198e5).toISOString(), D = (x) => (x ? `${+x.slice(8, 10)} ${'JanFebMarAprMayJunJulAugSepOctNovDec'.substr((+x.slice(5, 7) - 1) * 3, 3)} ${x.slice(0, 4)}` : null);
export const clock = (iso) => { if (!iso) return null; const t = IST(Date.parse(iso)), h = +t.slice(11, 13); return `${D(t.slice(0, 10))}, ${h % 12 || 12}:${t.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'} IST`; };
export function finished(now, Cal) { const [d, t] = IST(now).split('T'); return Cal.isSession(d) && t >= '16:45' ? d : Cal.prev(d); }
export function nextRun(now, Cal) { const [d, t] = IST(now).split('T'); return Cal.isSession(d) && t < '15:45' ? d : Cal.next(d); }
export function health(rec, status, now, Cal, on = {}, h = 20) {
  const st = status || {}, want = finished(now, Cal), runs = (rec && rec.runs) || [], last = runs[runs.length - 1] || null, B = rec ? group(rec, 'live') : [], A = rec ? group(rec, 'near') : [], t = tally(B, h), n = conversion(A), fresh = last && last.session === (rec && rec.asOf) ? last : null, out = {};
  const P = (k, tone, title, text) => Object.assign(out, { pipe: k, tone, title, text }), due = `The next run is due after 3:45 PM IST on ${D(nextRun(now, Cal))}.`, dated = rec ? ` What you see is the last good copy, to ${D(rec.asOf)}.` : ' Nothing has been recorded yet.';
  if (on.down) P('unreadable', 'watch', 'The record could not be loaded', 'This says nothing about the daily job. Reload the page to try again.');
  else if (on.write === false && !rec) P('disabled', 'neutral', 'Tracking is switched off', 'The daily job is not recording VCP setups.');
  else if (on.write !== true && rec) P('paused', 'neutral', 'Tracking is paused', `No new setups are added.${dated}`);
  else if (!rec && st.ok === false) P('failed', 'bear', 'The first run did not finish', `It was not used.${dated} ${due}`);
  else if (!rec) P('awaiting', 'neutral', 'Waiting for the first run', `Tracking has not started. ${due}`);
  else if (st.ok === false) P('failed', 'bear', 'The last run was not used', `Something was wrong with it, so nothing was added.${dated} ${due}`);
  else if ((st.batch && (st.batch.session !== rec.asOf || st.batch.events !== rec.events.length)) || (st.session && st.session !== rec.asOf)) P('partial', 'watch', 'An update is only partly visible', 'The files belong to two different runs. Reload in a few minutes. Counts may change.');
  else if (rec.asOf < want) P('delayed', 'watch', `Behind by ${plural(Cal.between(rec.asOf, want).length, 'session')}`, `The record runs to ${D(rec.asOf)}. The last finished session is ${D(want)}. A missed day is worked out later and marked “Added later”.`);
  else P('healthy', 'bull', 'Up to date', `The last run used the settled closes of ${D(rec.asOf)}. ${due}`);
  const S = (k, x) => Object.assign(out, { sample: k, sampleText: x });
  if (!rec) S('none', 'There is nothing to measure yet.');
  else if (!B.length && !A.length && new Set(runs.map((r) => r.session)).size < 2) S('carry', 'Only the first run is complete. It found setups that were already there, and those are kept apart. New ones can appear from the next session.');
  else if (!B.length && !A.length) S('zero', 'The job is running. No Stage 2 stock has yet made a new setup that qualifies.');
  else if (!B.length) S('nobreak', 'New setups are being followed. None has broken out yet.');
  else if (!t.scored) S(B.some((e) => at(e, 1) !== 'pending') ? 'waiting' : 'collecting', `${plural(B.length, 'new breakout')} on record. ${toGo(B, h) ? `The first ${h}-session result is due after ${plural(toGo(B, h), 'more session')}.` : 'None can be scored yet.'}`);
  else if (!t.quoted) S('small', `${plural(t.scored, 'breakout')} scored after ${h} sessions. A percentage is shown from ${MIN}.`);
  else S('ready', `${plural(t.scored, 'breakout')} scored after ${h} sessions.`);
  // the first date on which a result can exist, only from records that are really there
  const reach = (rows, k) => { const w = rows.map((e) => k - ((e.out && e.out.n) || 0)).filter((x) => x > 0); if (!w.length || !rec) return null; let d = rec.asOf; for (let i = Math.min(...w); i > 0; i--) d = Cal.next(d); return d; };
  out.dueB = reach(B.filter((e) => at(e, h) === 'pending'), h); out.dueA = reach(A.filter((e) => ['pending', 'early', 'earlyFail'].includes(convOf(e))), WINDOW);
  const N = (v) => (v == null ? 'Unavailable' : v.toLocaleString('en-IN')), first = runs[0], okAt = st.okAt || (st.ok && st.session ? st.at : null);
  out.facts = !rec ? [['First good run', 'None yet'], ...(st.ok === false ? [['Latest attempt', clock(st.at) || 'Unavailable']] : []), ['Next run due', `${D(nextRun(now, Cal))}, after 3:45 PM IST`]] : [
    ['Started', D(rec.started)], ['First good run', clock(first && first.at) || 'Unavailable'], ['Last good run', clock(okAt || rec.updated) || 'Unavailable'], ['Latest attempt', `${clock(st.at || rec.updated) || 'Unavailable'}${st.ok === false ? ' (not used)' : ''}`],
    ['Settled closes used to', D(st.session || rec.asOf)], ['Shown on this page to', D(rec.asOf)], ['Next run due', `${D(nextRun(now, Cal))}, after 3:45 PM IST`],
    ['Stage 2 stocks with a base, last run', N(fresh && fresh.eligible)], ['New records in the last run', N(last ? last.added : null)], ['All records', N(rec.events.length)], ['Already there when first seen', N(rec.events.filter((e) => e.o === 'start' || e.o === 'noprior').length)], ['Added later for a missed day', N(rec.events.filter((e) => e.o === 'late').length)],
    ['New breakouts, Stage 2', N(B.length)], [`Of those, after ${h} sessions`, `${N(t.scored)} scored, ${N(t.pending)} waiting, ${N(t.none)} not scorable`], [`First ${h}-session result`, t.scored ? 'Available' : out.dueB ? D(out.dueB) : 'Not known: no new breakout yet'],
    ['New setups near the pivot', N(A.length)], ['Of those, after 10 sessions', `${N(n.scored)} scored, ${N(n.pending + n.early + n.earlyFail)} with the window open, ${N(n.unavailable)} not scorable`], ['First 10-session result', n.scored ? 'Available' : out.dueA ? D(out.dueA) : 'Not known: no new setup yet']];
  return out; }
const plural = (n, w) => `${n.toLocaleString('en-IN')} ${w}${n === 1 ? '' : 's'}`;
/* a breakout that closed more than 5% above its pivot on the day itself: a true first close above it, but never on the scanner's Fresh list */
export const JUMP = (e) => e.y === 'B' && ok(e.c) && e.pv > 0 && e.c / e.pv > 1.05;
