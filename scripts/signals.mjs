// Live performance ledger (public/data/signals.json).
// Every time a stock's research verdict ENTERS a tracked state (confirmed bullish, developing bullish, bearish risk)
// a signal is logged with the closing date and price. Later builds fill in what happened next from daily closes.
// Returns are signed by direction: a bearish signal "gains" when the price falls.
export const TRACK = { CONF: 1, DEV: 1, BEAR: -1 };
export const HORIZONS = [1, 5, 21]; // trading days: 1 day, 1 week, 1 month
const FINAL_AFTER = 63; // stop updating a signal about three months after it was logged

const r2 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);
const r4 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 10000) / 10000);
const istDay = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);

export function openLedger(L) {
  L = L && Array.isArray(L.sig) ? L : { v: 1, started: null, cur: {}, sig: [] };
  const first = !L.started;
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
  const by = new Map();
  for (const r of L.sig) { if (!by.has(r.s)) by.set(r.s, []); by.get(r.s).push(r); }
  return { L, first, by, engine: null };
}

// Levels of the timeframe that drives the signal: prefer the confirmed setup, else the first chart pointing the same way.
function levels(row, side) {
  const tfs = [['D', row.wd], ['W', row.ww], ['M', row.wm]].filter(([, w]) => w && w.d === side);
  const pick = tfs.find(([, w]) => w.c === 'BUY') || tfs.find(([, w]) => w.inv != null && w.t1 != null) || tfs[0];
  if (!pick) return {};
  const [tf, w] = pick;
  const okSide = side === 1 ? (w.inv < row.p && w.t1 > row.p) : (w.inv > row.p && w.t1 < row.p);
  return { tf, w: w.c, m: w.m, inv: okSide ? r2(w.inv) : null, t1: okSide ? r2(w.t1) : null };
}

// A new record replaces any record of the same stock already logged for the same data date (a same-day rebuild must not add signals).
function push(ctx, recs, rec) {
  const { L } = ctx;
  for (let i = recs.length - 1; i >= 0; i--) if (recs[i].d === rec.d) { const j = L.sig.indexOf(recs[i]); if (j >= 0) L.sig.splice(j, 1); recs.splice(i, 1); }
  if (ctx.engine) rec.e = ctx.engine;
  L.sig.push(rec); recs.push(rec);
}

// What the engine thought of the setup on the signal day: count confidence of the driving chart (H/M/L), the 0-100 setup
// score and its parts, and the fundamentals score. Written once, on the data date of the signal, and never recalculated.
function snapshot(row) {
  const S = globalThis.WFScore, x = S ? S.setup(row) : null;
  return x ? { cf: x.cf, sc: x.t, scp: x.c, q: row.q ?? null, al: x.n } : { q: row.q ?? null };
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

export function updateStock(ctx, s, row, bars, info) {
  const { L, first, by } = ctx;
  if (!row || !row.d || !row.v || !bars || !bars.length) return;
  const code = row.v.c, prev = L.cur[s], recs = by.get(s) || [];
  flagMonthly(recs, info);
  // same verdict, but its levels were broken: the old count is dead, so close it and log the fresh count with its new levels
  const live = recs.filter((r) => !r.x).at(-1);
  if (code === prev && TRACK[code] && live && live.o === 'I' && live.od < row.d) {
    live.x = row.d;
    const rec = { s, k: code, sd: TRACK[code], d: row.d, p: r2(bars.at(-1).c), ...levels(row, TRACK[code]), rc: 1, mc: row.mc ?? null, adv: row.adv ?? null, ...snapshot(row) };
    push(ctx, recs, rec); by.set(s, recs);
  }
  if (code !== prev) {
    const open = recs.filter((r) => !r.x).at(-1);
    if (open && TRACK[prev] && open.d !== row.d) open.x = row.d; // the verdict moved on: note when
    if (TRACK[code]) {
      const side = TRACK[code];
      const rec = { s, k: code, sd: side, d: row.d, p: r2(bars.at(-1).c), ...levels(row, side), mc: row.mc ?? null, adv: row.adv ?? null, ...snapshot(row) };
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
    if (idx < 0) continue;
    const p0 = bars[idx].c; rec.p = r2(p0); // re-read so splits and bonuses do not distort returns
    for (const h of HORIZONS) if (bars[idx + h]) rec['r' + h] = r4(rec.sd * (bars[idx + h].c / p0 - 1));
    rec.n = bars.length - 1 - idx; rec.ld = istDay(bars.at(-1).t); rec.rl = r4(rec.sd * (bars.at(-1).c / p0 - 1));
    if (!rec.o && rec.inv != null && rec.t1 != null) {
      for (let i = idx + 1; i < bars.length; i++) {
        const hitInv = rec.sd === 1 ? bars[i].l <= rec.inv : bars[i].h >= rec.inv;
        const hitT1 = rec.sd === 1 ? bars[i].h >= rec.t1 : bars[i].l <= rec.t1;
        if (hitInv || hitT1) { rec.o = hitInv ? 'I' : 'T'; rec.od = istDay(bars[i].t); break; } // both on one day counts as invalidated
      }
    }
    if (rec.n >= FINAL_AFTER) rec.f = 1;
  }
}

export function closeLedger(ctx, dataDate) {
  const { L } = ctx;
  if (!L.started) L.started = dataDate || new Date().toISOString().slice(0, 10);
  L.updated = new Date().toISOString(); L.asOf = dataDate || L.asOf || null;
  return L;
}
