// Live performance ledger (public/data/signals.json).
// Every time a stock's research verdict ENTERS a tracked state (confirmed bullish, developing bullish, bearish risk)
// a signal is logged with the closing date and price. Later builds fill in what happened next from daily closes.
// Returns are signed by direction: a bearish signal "gains" when the price falls.
export const TRACK = { CONF: 1, DEV: 1, BEAR: -1 };
export const HORIZONS = [1, 5, 21]; // trading days: 1 day, 1 week, 1 month
const FINAL_AFTER = 63; // stop updating a signal about three months after it was logged

const r2 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);
const TICK = 1e-6, r6 = (v) => (v == null || !isFinite(v) ? null : +v.toPrecision(7));
const r4 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 10000) / 10000);
const istDay = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);

// Stable identity of a signal: stock, data date and verdict. Used by the change log and by scripts/ledger-diff.mjs.
export const sigId = (r) => `${r.s}|${r.d}|${r.k}`;
export function openLedger(L) {
  L = L && Array.isArray(L.sig) ? L : { v: 1, started: null, cur: {}, sig: [] };
  const first = !L.started;
  // Everything this run adds to, removes from or restates in the ledger is collected here and written to L.log by
  // closeLedger, with a reason code, so two published ledgers can always be reconciled. Nothing leaves the ledger unrecorded.
  const chg = { added: [], removed: [], closed: 0, recount: 0, rebased: [], corrected: 0, flagged: 0 };
  const b0 = new Set(L.sig);
  // One-off clean-up, repeated harmlessly on every build: a signal that was opened and closed on the same data date never
  // existed for a trading day. These came from rebuilding the wave engine several times in one day (14 to 18 Dec 2026),
  // not from price. Exact duplicates (same stock, date and verdict) are merged too. The count removed is kept for disclosure.
  const before = L.sig.length, seen = new Set();
  L.sig = L.sig.filter((r) => !(r.x && r.x === r.d)).filter((r) => { const k = r.s + '|' + r.d + '|' + r.k; if (seen.has(k)) return false; seen.add(k); return true; });
  // a setup "ended" and "restarted" with the same verdict on the same date is one continuous setup: keep the original entry
  const last = new Map(), drop = new Set();
  for (const r of L.sig) { const pv = last.get(r.s); if (pv && pv.x && pv.x === r.d && pv.k === r.k && !r.rc) { delete pv.x; drop.add(r); } else last.set(r.s, r); }
  if (drop.size) L.sig = L.sig.filter((r) => !drop.has(r));
  if (before !== L.sig.length) L.cleaned = { removed: (L.cleaned ? L.cleaned.removed : 0) + before - L.sig.length, on: new Date().toISOString().slice(0, 10) };
  { const kept = new Set(L.sig); for (const r of b0) if (!kept.has(r)) chg.removed.push({ id: sigId(r), why: r.x && r.x === r.d ? 'opened-and-closed-same-date' : drop.has(r) ? 'rejoined-to-earlier-signal' : 'exact-duplicate' }); }
  const by = new Map();
  for (const r of L.sig) { if (!by.has(r.s)) by.set(r.s, []); by.get(r.s).push(r); }
  return { L, first, by, engine: null, chg };
}

// Levels of the timeframe that drives the signal: prefer the confirmed setup, else the first chart pointing the same way.
function levels(row, side) {
  const tfs = [['D', row.wd], ['W', row.ww], ['M', row.wm]].filter(([, w]) => w && w.d === side);
  const pick = tfs.find(([, w]) => w.c === 'BUY') || tfs.find(([, w]) => w.inv != null && w.t1 != null) || tfs[0];
  if (!pick) return {};
  const [tf, w] = pick;
  const okSide = w.inv > 0 && w.t1 > 0 && (side === 1 ? (w.inv < row.p && w.t1 > row.p) : (w.inv > row.p && w.t1 < row.p)); // a level that is not a possible price is never logged
  const more = {}; if (w.dg != null) more.dg = w.dg; if (w.sl) more.sl = w.sl; // degree of the count and how many of its legs are short, as read that day
  return { tf, w: w.c, m: w.m, inv: okSide ? r2(w.inv) : null, t1: okSide ? r2(w.t1) : null, ...more };
}

// Pivots of the count behind the record's driving chart: [date, price, label] each. Written once with a new record, never back-filled.
function pivots(rec, info) { const pv = info && info.piv && rec.tf ? info.piv[rec.tf] : null; if (Array.isArray(pv) && pv.length) rec.pv = pv; }

// A new record replaces any record of the same stock already logged for the same data date (a same-day rebuild must not add signals).
function push(ctx, recs, rec) {
  const { L } = ctx;
  for (let i = recs.length - 1; i >= 0; i--) if (recs[i].d === rec.d) { const j = L.sig.indexOf(recs[i]); if (j >= 0) L.sig.splice(j, 1); if (ctx.chg) ctx.chg.removed.push({ id: sigId(recs[i]), why: 'replaced-by-same-date-record', by: sigId(rec) }); recs.splice(i, 1); }
  if (ctx.engine) rec.e = ctx.engine;
  L.sig.push(rec); recs.push(rec); if (ctx.chg) { ctx.chg.added.push(sigId(rec)); if (rec.rc) ctx.chg.recount++; }
}

// What the engine thought of the setup on the signal day: count confidence of the driving chart (H/M/L), the 0-100 setup
// score and its parts, and the fundamentals score. Written once, on the data date of the signal, and never recalculated.
function snapshot(row) {
  const S = globalThis.WFScore, x = S ? S.setup(row) : null;
  const pf = row.pfc ? { pf: row.pfc } : {}; if (row.tt) pf.s2 = row.tt.a ? 1 : 0; // s2: passed the Stage 2 trend template that day (for pre-registered test D) // company earnings category on the day the signal is logged (never back-filled)
  // stored from 29 Dec 2026 on, never back-filled: sector, market regime, and the versions of the score and earnings rules used that day
  if (row.sec) pf.sec = row.sec; if (row.rg) pf.rg = row.rg; if (S) pf.sv = (String(S.VERSION).match(/v([\d.]+)/) || [])[1]; if (row.pfc && globalThis.WFProfit) pf.pv = (String(globalThis.WFProfit.VERSION).match(/v(\d+)/) || [])[1];
  return x ? { cf: x.cf, sc: x.t, scp: x.c, q: row.q ?? null, al: x.n, ...pf } : { q: row.q ?? null, ...pf };
}

// Until the 22 Dec 2026 fix (engine v3.4), stocks with a short listing history were given weekly candles labelled as monthly,
// so their "monthly" wave reading was the weekly chart counted twice. Signals logged for those stocks before the fix are kept
// exactly as they were and only marked (mq: 1), so they can be shown, filtered or left out of statistics. Never deleted.
export const MONTHLY_FIX_DATE = '2026-12-22';
export function flagMonthly(recs, info) {
  if (!info || !info.coarseMonthly) return 0;
  let n = 0;
  for (const r of recs) if (!r.mq && r.d <= MONTHLY_FIX_DATE && !(r.e && /v3\.[4-9]|v[4-9]\./.test(r.e))) { r.mq = 1; n++; }
  return n;
}

// Correction of 23 Dec 2026: records logged with a first target or invalidation that is not a possible price (engine 3.4 and earlier).
// The record is kept exactly as published; lq marks it so outcome statistics leave it out and say how many were left out.
export function flagLevels(recs) {
  let n = 0;
  for (const r of recs) if (!r.lq && ((r.t1 != null && !(r.t1 > 0)) || (r.inv != null && !(r.inv > 0)))) { r.lq = r.t1 != null && !(r.t1 > 0) ? 'target1_non_positive' : 'invalidation_non_positive'; n++; }
  return n;
}
export function updateStock(ctx, s, row, bars, info) {
  const { L, first, by } = ctx;
  if (!row || !row.d || !row.v || !bars || !bars.length) return;
  const code = row.v.c, prev = L.cur[s], recs = by.get(s) || [];
  { const nf = flagMonthly(recs, info); if (nf && ctx.chg) ctx.chg.flagged += nf; }
  { const nl = flagLevels(recs); if (nl && ctx.chg) ctx.chg.levelFlagged = (ctx.chg.levelFlagged || 0) + nl; }
  // The monthly history could not be verified on this run: the verdict may have changed only because an input is missing. Nothing new is written and
  // the last known state is kept; signals already in the log are still followed on daily prices below.
  const hold = !!(info && info.hold);
  // same verdict, but its levels were broken: the old count is dead, so close it and log the fresh count with its new levels
  const live = recs.filter((r) => !r.x).at(-1);
  if (!hold && code === prev && TRACK[code] && live && live.o === 'I' && live.od < row.d) {
    live.x = row.d;
    const rec = { s, k: code, sd: TRACK[code], d: row.d, p: r2(bars.at(-1).c), ...levels(row, TRACK[code]), rc: 1, mc: row.mc ?? null, adv: row.adv ?? null, ...snapshot(row) };
    pivots(rec, info);
    push(ctx, recs, rec); by.set(s, recs);
  }
  if (!hold && code !== prev) {
    const open = recs.filter((r) => !r.x).at(-1);
    if (open && TRACK[prev] && open.d !== row.d) { open.x = row.d; if (ctx.chg) ctx.chg.closed++; } // the verdict moved on: note when
    if (TRACK[code]) {
      const side = TRACK[code];
      const rec = { s, k: code, sd: side, d: row.d, p: r2(bars.at(-1).c), ...levels(row, side), mc: row.mc ?? null, adv: row.adv ?? null, ...snapshot(row) };
      pivots(rec, info);
      if (first) rec.i = 1; // already in this state when tracking began, so the true start date is unknown
      push(ctx, recs, rec); by.set(s, recs);
    }
    L.cur[s] = code;
  }
  // a signal logged on this same data date before the score existed: the inputs are still that day's, so it can be filled in
  for (const rec of recs) if (rec.sc == null && rec.d === row.d && !rec.x && rec.k === code) Object.assign(rec, snapshot(row));
  for (const rec of recs) {
    if (rec.f) continue;
    let idx = -1;
    for (let i = bars.length - 1; i >= 0; i--) { const d = istDay(bars[i].t); if (d === rec.d) { idx = i; break; } if (d < rec.d) break; }
    if (idx < 0) { if (rec.nx == null && istDay(bars.at(-1).t) > rec.d) rec.nx = istDay(bars.at(-1).t); continue; } // nx = first refresh on which the source no longer sent the signal day
    delete rec.nx; const p0 = bars[idx].c;
    // The entry price is re-read from the candle of the signal date. Two different things can make it differ from what was logged:
    // (1) a split or bonus: the provider rebases the whole history, so the signal's levels are rebased by the same factor
    //     (otherwise a rebased price would instantly "hit" an un-rebased level); (2) a late correction of that day's close.
    // The price first logged is kept in po, the cumulative rebasing factor in adj. Returns always use one consistent series.
    if (rec.p != null && rec.p > 0 && p0 > 0 && Math.abs(p0 / rec.p - 1) > 0.0005) {
      const k = p0 / rec.p;
      if (rec.po == null) rec.po = rec.p;
      if (Math.abs(k - 1) > 0.15) {
        if (rec.inv != null) rec.inv = r2(rec.inv * k); if (rec.t1 != null) rec.t1 = r2(rec.t1 * k);
        rec.adj = r4((rec.adj || 1) * k);
        if (ctx.chg) ctx.chg.rebased.push({ id: sigId(rec), factor: r4(k) });
      } else if (ctx.chg) ctx.chg.corrected++;
    }
    rec.p = r2(p0);
    for (const h of HORIZONS) if (bars[idx + h]) rec['r' + h] = r4(rec.sd * (bars[idx + h].c / p0 - 1));
    rec.n = bars.length - 1 - idx; rec.ld = istDay(bars.at(-1).t); rec.lc = r6(bars.at(-1).c); rec.rl = r4(rec.sd * (bars.at(-1).c / p0 - 1)); // ld and lc = the date and close this return was worked out from
    if (!rec.o && !rec.lq && rec.inv != null && rec.t1 != null) {
      for (let i = idx + 1; i < bars.length; i++) {
        // touching a level counts, as it always has. The provider's prices carry binary noise (0.40000001 for 0.40), so a price within a millionth of the level is that level
        const hitInv = rec.sd === 1 ? bars[i].l <= rec.inv * (1 + TICK) : bars[i].h >= rec.inv * (1 - TICK);
        const hitT1 = rec.sd === 1 ? bars[i].h >= rec.t1 * (1 - TICK) : bars[i].l <= rec.t1 * (1 + TICK);
        if (hitInv || hitT1) { const lv = hitInv ? rec.inv : rec.t1, down = (rec.sd === 1) === hitInv; if (down ? bars[i].l > lv : bars[i].h < lv) rec.tt = 1; // tt = an exact touch that only the noise had hidden
          rec.o = hitInv ? 'I' : 'T'; rec.od = istDay(bars[i].t); break; } // both on one day counts as invalidated
      }
    }
    if (rec.n >= FINAL_AFTER) rec.f = 1;
  }
}

export function closeLedger(ctx, dataDate) {
  const { L } = ctx;
  if (!L.started) L.started = dataDate || new Date().toISOString().slice(0, 10);
  L.updated = new Date().toISOString(); L.asOf = dataDate || L.asOf || null;
  // Change log of this run (last 120 runs are kept). added/removed carry signal ids; a removed id always has a reason code.
  const c = ctx.chg;
  if (c) {
    const by = L.sig.reduce((m, r) => { m[r.k] = (m[r.k] || 0) + 1; return m; }, {});
    const entry = { at: L.updated, asOf: L.asOf, engine: ctx.engine || null, total: L.sig.length, byKind: by, added: c.added.length, removed: c.removed.length, closed: c.closed, recount: c.recount, flagged: c.flagged, corrected: c.corrected, rebased: c.rebased.length,
      addedIds: c.added.slice(0, 400), removedIds: c.removed.slice(0, 400), rebasedIds: c.rebased.slice(0, 50) };
    // a second run on the same data that changes nothing is recorded as a re-run, not as a new restatement
    const last = (L.log || []).at(-1);
    if (last && last.asOf === entry.asOf && !entry.added && !entry.removed && !entry.rebased && !entry.flagged) { last.reruns = (last.reruns || 0) + 1; last.lastRerun = L.updated; }
    else L.log = [...(L.log || []), entry].slice(-120);
  }
  return L;
}
