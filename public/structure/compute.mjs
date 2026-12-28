/* One stock, three intervals, from the candles the site already served. Runs in a background worker in the browser and in the batch job. */
import { newState, run, startFor, context } from './episodes.mjs';
import { adapt, quality } from './bars.mjs';
import { describe } from './context.mjs';
import { swingLabels } from './view.mjs';
import { CONFIG, RULES, hash, tickOf } from './core.mjs';
export const TF = { '1d': 'D', '1wk': 'W', '1mo': 'M' };
export const revision = (bars, n = bars.length) => hash(bars.slice(0, n).map((b) => b.date + [b.o, b.h, b.l, b.c].map((x) => x.toFixed(2)).join(',')).join('|'));
export function compute({ sym, charts, Cal, tick, listing = null, prev = {}, market = {}, sector = {}, asOf = null, only = null, ctxs = null }) {
  const out = {}, dc = charts['1d'], D = dc ? adapt(dc, 'D', { Cal }) : null, lastDaily = D && D.bars.length ? D.bars[D.bars.length - 1].date : null, dates = D ? D.bars.map((b) => b.date) : null, qd = D ? quality(D.bars, { tf: 'D', Cal, asOf }) : { stop: 'no daily candles', flags: [] };
  for (const [k, tf] of Object.entries(TF)) { if (!charts[k] || (only && !only.includes(tf))) continue; const a = tf === 'D' ? D : adapt(charts[k], tf, { lastDaily, dailyDates: dates, Cal }), b = a.bars;
    if (b.length < (tf === 'D' && listing ? 16 : CONFIG.minBars)) { out[tf] = { error: `Unavailable: ${b.length} completed candles, ${CONFIG.minBars} needed`, n: b.length, dropped: a.dropped, last: b.length ? b[b.length - 1].date : null }; continue; }
    if (qd.stop) { out[tf] = { error: 'Stopped: ' + qd.stop, quarantined: true, n: b.length, last: b[b.length - 1].date }; continue; }
    let st = prev[tf] && prev[tf].rules === RULES ? prev[tf] : null; const ln = b[b.length - 1].date;
    const tk = st ? st.tick : tick || tickOf(b[b.length - 1].c), fresh = () => newState({ sym, tf, start: startFor(tf, ln), tick: tk }); let note = null; if (st) { const want = fresh().cfg; if (st.cfg !== want) { note = 'settings changed'; st = null; } else if (!b.some((x) => x.date === st.last)) { note = 'last processed candle is gone from the feed'; st = null; } else { const cut = b.findIndex((x) => x.date === st.last) + 1, m = Math.max(0, cut - 60); if (st.rh !== revision(b.slice(m, cut))) { note = 'earlier candles were revised'; st = null; } } }
    const keep = st || fresh(); const ctx = run(keep, b, { listing }); keep.rh = revision(b.slice(Math.max(0, b.length - 60)));
    const m = market[tf] ? b.map((x) => market[tf].get(x.date) ?? null) : null, s = sector[tf] ? b.map((x) => sector[tf].get(x.date) ?? null) : null, info = describe(ctx, { listing, market: m, sector: s }); info.swings = swingLabels(ctx, 'external');
    out[tf] = { state: keep, info, n: b.length, last: ln, dropped: a.dropped, issues: a.issues, flags: qd.flags, restarted: note, value: qd.medianValue }; if (ctxs) ctxs[tf] = ctx; }
  return out;
}
export const rebuild = (charts, tf, Cal, o = {}) => { const k = Object.keys(TF).find((x) => TF[x] === tf), D = adapt(charts['1d'], 'D', { Cal }), a = tf === 'D' ? D : adapt(charts[k], tf, { lastDaily: D.bars[D.bars.length - 1].date, dailyDates: D.bars.map((b) => b.date), Cal }); return { ctx: context(a.bars, tf, o), index: a.index }; };
/* Weekly bases that broke on a daily close. Only the weekly shape already frozen at an earlier weekly close is used, so a Wednesday never sees Friday's candle. */
export function dailyBreaks(weekly, wctx, daily, o = {}) { const out = [], n = daily.length, vol = o.relVol; for (const e of weekly.eps) { if (e.z || e.trig.length !== 1 || e.dir !== 1 || !(o.isBase || (() => true))(e.fam)) continue; const og = wctx.idx.get(e.og); if (og == null) continue; let i = daily.findIndex((b) => b.date > e.kn); if (i < 1) continue; for (; i < n; i++) { if (e.end && daily[i].date > e.end) break; let w = wctx.N; while (w > 0 && wctx.bars[w - 1].date >= daily[i].date) w--; const L = e.trig[0].m * (w - og) + e.trig[0].q, d = daily[i].c - L, p = daily[i - 1].c - L; if (p > e.B) break; if (d > e.B) { out.push({ id: e.id, t: daily[i].date, l: L, c: daily[i].c, v: vol(daily, i), kn: e.kn }); break; } } } return out; }
/* What a stored history needs to go on: open shapes, everything resolved in the last 200 bars (look-alikes are checked against it) and those events. */
export function trim(st, bars, keep = 200) { const cut = bars[Math.max(0, bars.length - 1 - keep)].date, eps = st.eps.filter((e) => e.st === 'live' || e.st === 'broken' || e.end >= cut), ids = new Set(eps.map((e) => e.id)); return { ...st, eps, events: st.events.filter((e) => e.t >= cut || (ids.has(e.id) && e.y !== 'wick attempt')) }; }
