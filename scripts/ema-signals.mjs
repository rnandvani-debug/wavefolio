// EMA setup ledger (public/data/ema-signals.json). Separate from the wave-verdict ledger.
// A record is written when a stock ENTERS one of five interaction states against one average on one timeframe:
//   bullish: bounced from EMA (BO), reclaimed EMA after breakdown (RB), reclaimed EMA from below (RU)
//   bearish: breaking below EMA (BK), below EMA and rejecting (BR)
// The record keeps what was known on that day (price, average, distance, slope, volume, wave stage, fundamentals score,
// market cap, traded value, market regime). It is never rewritten; later builds only add what happened next.
// Levels are stored as ratios of the entry price so splits and bonuses cannot distort them.
//   bullish: invalidation = 1 ATR below the average; target = entry + 2 x (entry - invalidation)   (bearish: mirrored)
// Outcome: T = target reached first, I = invalidation reached first (both on one day counts as I),
//          N = neither within 126 trading days (no follow-through). Until then the record is pending.
export const E_HORIZONS = [1, 5, 21, 63, 126];
const FINAL = 126;
const r2 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);
const r4 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 10000) / 10000);
const istDay = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
const TFK = { '1d': 'D', '1wk': 'W', '1mo': 'M' };

export function openEmaLedger(L) {
  L = L && Array.isArray(L.sig) ? L : { v: 1, started: null, cur: {}, sig: [] };
  const by = new Map();
  for (const r of L.sig) { if (!by.has(r.s)) by.set(r.s, []); by.get(r.s).push(r); }
  return { L, by, first: !L.started, added: 0 };
}

// E = EMA module, em = E.all(...) result for the stock, row = universe row, bars = daily candles, ctx2 = { regime, engine }
export function updateEma(ctx, E, s, row, em, bars, ctx2) {
  const { L, by } = ctx; if (!row || !row.d || !bars || !bars.length) return;
  const recs = by.get(s) || [], cur = L.cur[s] || (L.cur[s] = {});
  const conf = E.confluence(em);
  // monthly setups written while months were still weekly candles are marked like the wave signals of that time (MONTHLY_FIX_DATE in signals.mjs); nothing else of them changes
  if (ctx2.coarseMonthly) for (const r of recs) if (r.tf === 'M' && !r.mq && r.d <= '2026-12-22') r.mq = 1;
  for (const tf of E.TFS) if (!(ctx2.hold && tf === '1mo')) em[tf].forEach((x, pi) => { // unverified months: the monthly states of the last good run are kept and nothing new is written
    const key = TFK[tf] + E.PERIODS[pi], st = x.ok ? x.st : 'INS', was = cur[key];
    cur[key] = st;
    const side = E.EVENTS[st];
    if (!side || was === st || was === undefined || was === 'INS') return; // only a CHANGE into an event state is a new setup; the first sighting of a stock sets the baseline, and so does its return after a refresh without enough history (INS): from unknown to known is not a change
    if (recs.some((r) => r.tf === TFK[tf] && r.n === x.n && !r.o && !r.f && (r.sd === side || r.d === row.d))) return; // one open setup per average and direction
    const p = bars.at(-1).c, inv = side === 1 ? x.ema - x.atr : x.ema + x.atr;
    if (!(side === 1 ? inv < p : inv > p)) return; // price already beyond the invalidation level: no setup
    const w = row[{ '1d': 'wd', '1wk': 'ww', '1mo': 'wm' }[tf]];
    const rec = { s, tf: TFK[tf], n: x.n, k: st, sd: side, d: row.d, p: r2(p), e: r2(x.ema), ds: r2(x.dist), ad: r2(x.atrd), sl: x.sl, vr: r2(x.vr),
      ir: r4(inv / p), tr: r4((p + 2 * (p - inv)) / p), w: w && w.c ? w.c + (w.d > 0 ? '+' : w.d < 0 ? '-' : '') : null, wc: w && w.cf ? w.cf : null,
      q: row.q ?? null, mc: row.mc ?? null, adv: row.adv ?? null, rg: ctx2.regime || null, cf: conf.n, ct: conf.tfs, ev: ctx2.engine || null };
    L.sig.push(rec); recs.push(rec); ctx.added++;
  });
  by.set(s, recs);
  for (const rec of recs) {
    if (rec.f) continue;
    let idx = -1;
    for (let i = bars.length - 1; i >= 0; i--) { const d = istDay(bars[i].t); if (d === rec.d) { idx = i; break; } if (d < rec.d) break; }
    if (idx < 0) { if (rec.nx == null && istDay(bars.at(-1).t) > rec.d) rec.nx = istDay(bars.at(-1).t); continue; } // nx = first refresh on which the source no longer sent the signal day
    delete rec.nx;
    const p0 = bars[idx].c; if (rec.p != null && rec.p !== r2(p0) && rec.p1 == null) rec.p1 = rec.p; rec.p = r2(p0); // p1 = the close first recorded, kept when the source later corrects or adjusts it
    for (const h of E_HORIZONS) if (bars[idx + h]) rec['r' + h] = r4(rec.sd * (bars[idx + h].c / p0 - 1));
    rec.nb = bars.length - 1 - idx; rec.ld = istDay(bars.at(-1).t); rec.lc = +bars.at(-1).c.toPrecision(7); rec.rl = r4(rec.sd * (bars.at(-1).c / p0 - 1));
    // worst move against the setup so far (drawdown), from daily lows / highs
    let worst = 0; for (let i = idx + 1; i < bars.length; i++) { const a = rec.sd === 1 ? bars[i].l / p0 - 1 : 1 - bars[i].h / p0; if (a < worst) worst = a; } rec.dd = r4(worst);
    if (!rec.o) {
      const inv = p0 * rec.ir, tg = p0 * rec.tr;
      for (let i = idx + 1; i < bars.length && i <= idx + FINAL; i++) {
        const hitI = rec.sd === 1 ? bars[i].l <= inv : bars[i].h >= inv, hitT = rec.sd === 1 ? bars[i].h >= tg : bars[i].l <= tg;
        if (hitI || hitT) { rec.o = hitI ? 'I' : 'T'; rec.od = istDay(bars[i].t); rec.ob = i - idx; break; }
      }
      if (!rec.o && rec.nb >= FINAL) rec.o = 'N';
    }
    if (rec.nb >= FINAL) rec.f = 1;
  }
}

export function closeEmaLedger(ctx, dataDate) {
  const { L } = ctx;
  if (!L.started) L.started = dataDate || new Date().toISOString().slice(0, 10);
  L.updated = new Date().toISOString(); L.asOf = dataDate || L.asOf || null; L.added = ctx.added;
  return L;
}
