/* VCP results record: what the VCP scanner showed, written down on the day, and what the price did afterwards.
   Pure logic, no files and no network (scripts/vcp-worker.mjs does the reading and writing). It never touches a score, a rank, a wave count,
   an EMA setup or a portfolio, and it uses the scanner in public/vcp.js exactly as it is.

   Words used here
     base      one tightening base of one stock. Its id is made once, from the stock, the daily chart, the date of the base's first high and a running number.
     A record  "near the pivot": the first completed close at which the scanner shows a Stage 2 stock at the pivot of that base.
     B record  "breakout": the first close above the pivot that was already on record at the previous session's close, with that previous close at or below it.
     E record  a stock found already above its pivot with no such earlier evidence. Kept, listed apart, never counted as a new breakout.
   Where a record comes from (o): live = seen on the day; start = already there when tracking began; noprior = first seen without the day before;
     late = worked out afterwards for a session the job missed. The four are never added together.
   When a base is the same base: it shares the date of its first high, or any pullback high or low, with the base on record. Then a moved pivot is a new
     version of the same base. Only a base that shares none of these dates, and (after a breakout) starts on or after the breakout day, is a new one. */
export const RULES = 'vcp-record-1.0.0';
export const HZ = [1, 5, 10, 20, 60], CONVERT_WITHIN = 10, FAIL_WITHIN = 20, VOL_NEED = 1.4, VOL_BASE = 50, VOL_VALID = 40, CA_GAP = 0.25, ADJ = 0.02, SAME = 0.0005, KEEP_CHECKING = 70;
const ok = (v) => typeof v === 'number' && isFinite(v);
export const dayOf = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
export const blank = () => ({ v: 1, rules: RULES, started: null, asOf: null, events: [], runs: [], state: {} });

/* the scanner's own baseline: the average of the sessions with volume among the 50 before the event day, the event day left out */
export function volumeOf(b, i) { const v = b[i] && b[i].v, a = b.slice(Math.max(0, i - VOL_BASE), i).map((x) => x.v).filter((x) => ok(x) && x > 0), avg = a.length ? a.reduce((m, x) => m + x, 0) / a.length : null;
  const out = { vol: ok(v) && v > 0 ? v : null, base: avg, valid: a.length, ratio: null, st: 'unknown' };
  if (out.vol == null || avg == null || !(avg > 0) || a.length < VOL_VALID) { out.why = out.vol == null ? 'no volume on the breakout day' : `only ${a.length} of the ${VOL_BASE} sessions before it have volume`; return out; }
  out.ratio = out.vol / avg; out.st = out.ratio >= VOL_NEED ? 'confirmed' : 'below'; return out; }

const anchorsOf = (v, b) => { const s = [dayOf(b[v.base.topI].t)]; for (const c of v.base.contractions) s.push(dayOf(b[c.hiI].t), dayOf(b[c.loI].t)); return [...new Set(s)]; };
const legs = (v, b) => v.base.contractions.map((c) => [dayOf(b[c.hiI].t), c.hi, dayOf(b[c.loI].t), c.lo]);
/* the five parts of the scanner's quality count, each as passed (1), failed (0) or unknown (-) */
export const qualityParts = (v) => [v.dry == null ? '-' : v.dry <= 0.8 ? '1' : '0', v.volShrink == null ? '-' : v.volShrink < 1 ? '1' : '0', v.risk <= 0.08 ? '1' : '0', v.n >= 3 ? '1' : '0', v.u200 ? '0' : '1'].join('');
const flagsOf = (v) => (v.flat ? 'F' : '') + (v.u200 ? 'U' : '') + (v.squat ? 'S' : '') + (v.viol ? 'V' : '') + (v.fast ? 'T' : '') + (v.loose ? 'L' : '') + (v.vsIx && v.vsIx.mult > 3 && v.depths[0] >= 0.2 ? 'X' : '');

/* One stock, one session. b = candles up to and including that session. Everything used here was known at that close.
   ctx: { d, prevSession, origin: 'live'|'late'|'start', at, rank, row } ; returns the records to add. */
export function step(VC, st, s, b, ctx) {
  const n = b.length, last = b[n - 1], out = []; if (!n || dayOf(last.t) !== ctx.d || !(last.c > 0)) return out;
  const cur = st[s] || null, seenBefore = !!(cur && cur.d === ctx.prevSession), lateBefore = !!(cur && cur.late), kind = ctx.origin === 'start' ? 'start' : ctx.origin === 'late' || (seenBefore && lateBefore) ? 'late' : 'live';
  const tt = VC.trendTemplate(b, ctx.rank ?? null), s2 = tt ? (tt.all ? 1 : 0) : null, v = VC.detect(b, ctx.ix || null), good = !!(v && v.ok);
  const facts = () => ({ rs: ctx.rank ?? null, tt: tt ? tt.tests.map((q) => (q.ok === true ? '1' : q.ok === false ? '0' : '-')).join('') : null, s2, ...(ctx.row || {}) });
  const mk = (y, o, base, X) => ({ id: `${base.id}|${y}`, y, o, s, base: base.id, rev: base.rev, d: ctx.d, at: ctx.at, c: last.c, op: last.o, h: last.h, l: last.l, vol: ok(last.v) ? last.v : null, pc: n > 1 ? b[n - 2].c : null, rules: RULES, det: VC.VERSION, ...facts(), ...X });
  let ep = cur && cur.ep ? cur.ep : null;
  // a split or bonus since the last look: the provider restates its history, so the frozen levels of an unbroken base are restated by the same factor
  if (ep && seenBefore && n > 1 && ok(cur.c) && Math.abs(b[n - 2].c / cur.c - 1) > ADJ && ep.pv) { const f = b[n - 2].c / cur.c; ep.pv *= f; ep.lo *= f; ep.fx = (ep.fx || 1) * f; }
  // 1. the break is tested first, against what was on record at the previous close
  if (ep && ep.st === 'armed' && ep.ok && seenBefore && dayOf(b[n - 2].t) === ctx.prevSession) {
    const pc = b[n - 2].c;
    if (last.c > ep.pv && pc <= ep.pv) { const q = volumeOf(b, n - 1); ep.st = 'broken'; ep.bd = ctx.d;
      out.push(mk('B', kind, ep, { s2p: ep.s2 ?? null, pv: ep.pv, lo: ep.lo, first: ep.first, an: ep.legs, fp: ep.fp, dp: ep.dp, wk: ep.wk, q: ep.q, qp: ep.qp, dry: ep.dry, fl: ep.fl, pvd: ctx.prevSession, att: ep.att || [], vr: q.ratio, vb: q.base, vn: q.valid, vst: q.st, ...(q.why ? { vwhy: q.why } : {}), sc: good ? v.state : null, scpv: good ? v.pivot : null })); }
    else if (last.h > ep.pv && last.c <= ep.pv) (ep.att = ep.att || []).push([ctx.d, last.h, last.c]);
  }
  // 2. then today's reading of the base is written down for tomorrow
  if (good) {
    const an = anchorsOf(v, b), same = ep && (an.some((x) => ep.all.includes(x)) || (ep.bd && an[0] < ep.bd)), read = { pv: v.pivot, lo: v.stop, legs: legs(v, b), fp: v.footprint, dp: v.depths, wk: v.base.weeks, q: v.quality, qp: qualityParts(v), dry: v.dry, fl: flagsOf(v), s2 };
    if (!same) { const k = (cur && cur.k ? cur.k : 0) + 1; ep = { id: `${s}|D|${an[0]}|${k}`, k, all: an, rev: 1, first: ctx.d, st: 'armed', ...read }; }
    else { ep.all = [...new Set([...ep.all, ...an])].slice(-60); if (ep.st === 'armed') { if (ep.pv !== read.pv || ep.lo !== read.lo) ep.rev++; Object.assign(ep, read); } }
    ep.ok = 1; const above = last.c > v.pivot;
    if (ep.st === 'armed' && above) { ep.st = 'before'; ep.bd = ctx.d; if (s2 === 1) { const q = v.boI >= 0 ? volumeOf(b, v.boI) : null; out.push(mk('E', ctx.origin === 'start' ? 'start' : kind === 'late' ? 'late' : 'noprior', ep, { pv: v.pivot, lo: v.stop, first: ep.first, an: ep.legs, fp: ep.fp, dp: ep.dp, wk: ep.wk, q: ep.q, qp: ep.qp, dry: ep.dry, fl: ep.fl, sc: v.state, scd: v.boI >= 0 ? dayOf(b[v.boI].t) : null, vr: q ? q.ratio : null, vst: q ? q.st : 'unknown' })); } }
    if (ep.st === 'armed' && v.state === 'PIV' && s2 === 1 && !ep.a) { ep.a = ctx.d; out.push(mk('A', ctx.origin === 'start' ? 'start' : !seenBefore ? 'noprior' : kind, ep, { pv: v.pivot, lo: v.stop, first: ep.first, an: ep.legs, fp: ep.fp, dp: ep.dp, wk: ep.wk, q: ep.q, qp: ep.qp, dry: ep.dry, fl: ep.fl, ds: v.dist })); }
  } else if (ep) { if (ep.ok) ep.lost = ctx.d; ep.ok = 0; }
  st[s] = { d: ctx.d, c: last.c, k: ep ? ep.k : cur && cur.k, ep, ...(ctx.origin === 'late' ? { late: 1 } : {}), sc: good && s2 === 1 ? v.state : null };
  return out;
}

/* What happened after a record. sched = the exchange's sessions after the record's day, up to the last settled one. bars = the stock's candles as the provider shows them now.
   Closes against closes of one series, so a split restated through the whole history cannot look like a gain or a loss. */
export function follow(ev, bars, sched, bench) {
  const by = new Map((bars || []).map((x) => [dayOf(x.t), x])), b0 = by.get(ev.d), o = { n: sched.length, h: {} }, good = (x) => x && ok(x.c) && x.c > 0;
  if (!good(b0)) { for (const h of HZ) o.h[h] = sched.length < h ? { st: 'pending' } : { st: 'unscorable', why: 'the candle of the record day is no longer supplied', d: sched[h - 1] }; o.path = 'unknown'; return o; }
  const f = b0.c / ev.c, adj = Math.abs(f - 1) > ADJ ? f : 1, pv = ev.pv * adj, lo = ev.lo * adj; if (adj !== 1) o.fx = adj;
  // the walk: failure, attempts to come back, best and worst price, and anything that makes the path unreadable
  let prev = b0.c, gap = null, jump = null, mx = null, mn = null, under = false; const ch = [], best = {};
  sched.forEach((d, i) => { const x = by.get(d), k = i + 1; if (!good(x)) { if (!gap) gap = { d, n: k }; return; }
    if (!jump && ok(x.o) && x.o > 0 && Math.abs(x.o / prev - 1) > CA_GAP) jump = { d, n: k, by: x.o / prev - 1 };
    if (ok(x.h)) mx = mx == null ? x.h : Math.max(mx, x.h); if (ok(x.l)) mn = mn == null ? x.l : Math.min(mn, x.l);
    if (ev.y !== 'A') { if (!o.wick && ok(x.l) && x.l < lo && x.c >= lo) o.wick = { d, n: k, l: x.l }; if (!o.fail && x.c < lo) { o.fail = { d, n: k, c: x.c }; } else if (o.fail && !o.back && x.c > pv) o.back = { d, n: k, c: x.c };
      if (x.c <= pv && !under) { under = true; ch.push([d, 'back at or under the pivot', x.c]); } else if (x.c > pv && under) { under = false; ch.push([d, 'closed above the pivot again', x.c]); } }
    prev = x.c; if (HZ.includes(k)) best[k] = [mx == null ? null : mx / b0.c - 1, mn == null ? null : mn / b0.c - 1]; });
  if (ch.length) o.ch = ch.slice(0, 40); if (gap) o.gap = gap; if (jump) o.jump = jump;
  for (const h of HZ) { if (sched.length < h) { o.h[h] = { st: 'pending' }; continue; } const d = sched[h - 1], x = by.get(d);
    if (!good(x)) o.h[h] = { st: 'unscorable', d, why: 'no closing price for that session' }; else if (jump && jump.n <= h) o.h[h] = { st: 'unscorable', d, c: x.c, raw: x.c / b0.c - 1, why: `opened ${(Math.abs(jump.by) * 100).toFixed(0)}% ${jump.by > 0 ? 'higher' : 'lower'} on ${jump.d}: possible corporate action not yet restated by the provider` };
    else { const r = x.c / b0.c - 1; o.h[h] = { st: 'ok', d, c: x.c, r, ...(best[h] ? { up: best[h][0], dn: best[h][1] } : {}) }; if (bench && ok(bench[ev.d]) && ok(bench[d]) && bench[ev.d] > 0) o.h[h].bm = bench[d] / bench[ev.d] - 1; } }
  const lastBar = [...sched].reverse().find((d) => good(by.get(d))); if (lastBar) o.last = { d: lastBar, c: by.get(lastBar).c, r: by.get(lastBar).c / b0.c - 1 };
  // the original last low, within 20 sessions: only a path with every session in it can say "held"
  const upTo = (N) => (o.fail && o.fail.n <= N && !(gap && gap.n < o.fail.n) && !(jump && jump.n <= o.fail.n) ? 'failed' : sched.length < N ? 'pending' : (gap && gap.n <= N) || (jump && jump.n <= N) ? 'unknown' : 'held');
  if (ev.y !== 'A') o.low20 = upTo(FAIL_WITHIN);
  if (ev.y === 'A') { let res = null; for (let i = 0; i < Math.min(sched.length, CONVERT_WITHIN) && !res; i++) { const x = by.get(sched[i]); if (!good(x) || (jump && jump.n === i + 1)) { res = { st: 'unavailable', d: sched[i], n: i + 1 }; } else if (x.c > pv) res = { st: 'broke out', d: sched[i], n: i + 1, c: x.c }; else if (x.c < lo) res = { st: 'failed first', d: sched[i], n: i + 1, c: x.c }; }
    if (!res) res = { st: sched.length >= CONVERT_WITHIN ? 'neither' : 'pending' }; res.full = sched.length >= CONVERT_WITHIN ? 1 : 0; o.conv = res; o.h = {}; }
  return o;
}

/* The source stopped supplying the stock (left the list, or a failed download): what was already known stays, and only horizons that came due since are marked as not scorable. */
export function keepKnown(was, now) { if (now.path !== 'unknown' || !was || was.path === 'unknown') return now; const o = structuredClone(was); o.n = now.n; for (const h of Object.keys(now.h)) if (!o.h[h] || o.h[h].st === 'pending') { if (now.h[h].st !== 'pending') o.h[h] = { ...now.h[h], why: 'prices stopped being supplied before this session' }; }
  if (o.low20 === 'pending' && now.n >= FAIL_WITHIN) o.low20 = 'unknown'; if (o.conv && o.conv.st === 'pending' && now.n >= CONVERT_WITHIN) o.conv = { st: 'unavailable', full: 1 }; o.lostSource = 1; return o; }

/* Put a fresh reading of what happened next beside the stored one. The first reading of every finished horizon stays readable; a later change is added to ev.fix. */
export function merge(ev, now, at) {
  const was = ev.out; if (!was) { ev.out = now; return 0; } let k = 0; const note = (what, from, to) => { (ev.fix = ev.fix || []).push({ at, what, from, to }); k++; };
  for (const h of HZ) { const a = was.h && was.h[h], b = now.h && now.h[h]; if (!a || !b || a.st === 'pending') continue; if (a.st !== b.st) note(`after ${h} sessions`, a, b); else if (a.st === 'ok' && Math.abs(a.r - b.r) > SAME) note(`after ${h} sessions`, a, b); }
  if (was.fail && (!now.fail || now.fail.d !== was.fail.d)) note('close below the original last low', was.fail, now.fail || null);
  if (was.conv && was.conv.st !== 'pending' && (was.conv.st !== now.conv.st || was.conv.d !== now.conv.d)) note('near the pivot', was.conv, now.conv);
  ev.out = now; return k;
}

/* The provider may restate the close of the record day itself. The first close stays in ev.c and decides; the later one is written beside it, with a mark when it would no longer be a breakout. */
export function restated(ev, bars, at) { const x = (bars || []).find((q) => dayOf(q.t) === ev.d); if (!x || !(x.c > 0) || !(ev.c > 0)) return 0; const f = x.c / ev.c, was = ev.rc ? ev.rc.c : ev.c; if (Math.abs(f - 1) > ADJ || Math.abs(x.c / was - 1) <= SAME) return 0;
  (ev.fix = ev.fix || []).push({ at, what: 'close of the record day', from: was, to: x.c }); ev.rc = { c: x.c, at, ...(ev.y === 'B' && x.c <= ev.pv ? { under: 1 } : {}) }; return 1; }

/* One run. rec: the last published record or a blank one. stocks: Map symbol -> candles (oldest first). sessions: settled exchange sessions, ascending, ending with the newest.
   rowOf(symbol): facts of that day from the published list, or null. Pure: the caller decides what to do with the result. */
export function run(VC, prevRec, { stocks, sessions, index, bench, rowOf, rankOf, isinOf = null, at, maxBack = 40 }) {
  const rec = prevRec && prevRec.rules ? structuredClone(prevRec) : blank(), last = sessions[sessions.length - 1], first = !rec.started, have = new Set(rec.events.map((e) => e.id)), log = { at, session: last, kind: first ? 'start' : 'daily', added: 0, late: 0, fixed: 0, observed: 0, notObserved: 0, bases: 0, eligible: 0 };
  if (!last || (rec.asOf && last < rec.asOf)) return { rec: prevRec, log: { ...log, kind: 'waiting', why: 'the newest settled session is older than the record' } };
  const lastSix = sessions.indexOf(last), pos = new Map(sessions.map((d, i) => [d, i])), ranks = new Map();
  const rankAt = (d) => { if (!ranks.has(d)) { const a = []; for (const [s, b] of stocks) { let e = b.length; while (e && dayOf(b[e - 1].t) > d) e--; const r = VC.rsScore(e === b.length ? b : b.slice(0, e)); if (r != null) a.push([s, Math.round(r * 1e4) / 1e4]); } a.sort((x, y) => x[1] - y[1]); ranks.set(d, new Map(a.map(([s], i) => [s, Math.max(1, Math.min(99, Math.round(((i + 0.5) / a.length) * 100)))]))); } return ranks.get(d); };
  // a company that only changed its symbol keeps its bases: the same ISIN under a new symbol, while the old symbol is gone
  if (isinOf && !first) { const gone = new Map(Object.entries(rec.state).filter(([s, x]) => x.i && !stocks.has(s)).map(([s, x]) => [x.i, s])); for (const s of stocks.keys()) { const i = isinOf(s), o = i && !rec.state[s] ? gone.get(i) : null; if (o) { rec.state[s] = rec.state[o]; delete rec.state[o]; (rec.renamed = rec.renamed || {})[o] = s; log.renamed = (log.renamed || 0) + 1; } } }
  const ixAt = new Map(), indexTo = (d) => { if (!index) return null; if (!ixAt.has(d)) ixAt.set(d, index.filter((x) => dayOf(x.t) <= d)); return ixAt.get(d); }, nowSym = (s) => { let k = 0; while (rec.renamed && rec.renamed[s] && !stocks.has(s) && k++ < 9) s = rec.renamed[s]; return s; };
  for (const [s, all] of stocks) {
    const had = rec.state[s], from = first || !had ? lastSix : Math.max((pos.get(had.d) ?? lastSix - 1) + 1, lastSix - maxBack + 1); if (had && had.d === last) { log.observed++; continue; } let e = all.length;
    let seen = false; for (let i = from; i <= lastSix; i++) { const d = sessions[i]; e = all.length; while (e && dayOf(all[e - 1].t) > d) e--; if (!e || dayOf(all[e - 1].t) !== d) continue; const b = e === all.length ? all : all.slice(0, e), late = d !== last, row = late ? null : rowOf && rowOf(s), rank = late ? rankAt(d).get(s) ?? null : rankOf ? rankOf(s) : rankAt(d).get(s) ?? null;
      const ix = indexTo(d); for (const ev of step(VC, rec.state, s, b, { d, prevSession: sessions[i - 1] || null, origin: first ? 'start' : late ? 'late' : 'live', at, rank, row, ix })) { if (have.has(ev.id)) continue; have.add(ev.id); rec.events.push(ev); log.added++; if (ev.o === 'late') log.late++; } if (d === last) seen = true; }
    if (rec.state[s] && isinOf && isinOf(s)) rec.state[s].i = isinOf(s); if (seen) log.observed++; else log.notObserved++;
  }
  for (const ev of rec.events) { if (ev.fin) continue; const sched = sessions.filter((d) => d > ev.d), b = stocks.get(nowSym(ev.s)); log.fixed += merge(ev, keepKnown(ev.out, follow(ev, b, sched, bench)), at) + restated(ev, b, at);
    if (ev.y === 'A') { const x = rec.state[nowSym(ev.s)], p = x && x.ep; if (p && !(ev.now && ev.now.to)) { const w = p.id !== ev.base ? { to: p.id, d: x.d } : p.ok ? (p.rev !== ev.rev ? { rev: p.rev } : null) : { lost: p.lost }; if (w) ev.now = w; else delete ev.now; } } if (sched.length >= KEEP_CHECKING) ev.fin = 1; }
  // what the run had to look at: valid bases of the day, and how many of them are Stage 2. A day with no new record can be explained from these two.
  for (const x of Object.values(rec.state)) if (x.d === last && x.ep && x.ep.ok) { log.bases++; if (x.sc) log.eligible++; }
  log.records = rec.events.length;
  if (first) rec.started = last; rec.asOf = last; rec.updated = at; rec.rules = RULES; const same = rec.runs.length && rec.runs[rec.runs.length - 1]; if (same && same.session === last) { same.again = (same.again || 0) + 1; same.lastAt = at; same.added += log.added; same.fixed += log.fixed; } else rec.runs = [...rec.runs, log].slice(-400);
  return { rec, log };
}

/* What must hold before a new record may replace the old one: nothing lost, nothing first written is altered. Returns the list of faults. */
export const FIXED = ['id', 'y', 'o', 's', 'base', 'd', 'at', 'c', 'op', 'h', 'l', 'vol', 'pc', 'pv', 'lo', 'vr', 'vst', 's2', 'rs', 'tt', 'q', 'qp', 'fp', 'mc', 'adv', 'sec', 'rules', 'det'];
export function guard(oldRec, rec) { const bad = [], m = new Map(rec.events.map((e) => [e.id, e])); if (m.size !== rec.events.length) bad.push('the same record appears twice');
  if (oldRec && oldRec.started && oldRec.started !== rec.started) bad.push('the start date changed'); for (const a of (oldRec && oldRec.events) || []) { const b = m.get(a.id); if (!b) bad.push(a.id + ' is gone'); else for (const k of FIXED) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) bad.push(`${a.id}: ${k} was changed`); if (b && a.fix && JSON.stringify((b.fix || []).slice(0, a.fix.length)) !== JSON.stringify(a.fix)) bad.push(a.id + ': an earlier correction was changed'); }
  for (const e of rec.events) if (!(e.pv > 0 && e.lo > 0 && e.c > 0 && e.lo < e.pv) || (e.y === 'B' && !(e.c > e.pv && e.pc <= e.pv))) bad.push(e.id + ': levels are not possible'); return bad; }
