/* Bars for the structure module. Takes the candles the site already has and hands over completed periods only, labelled by the
   last trading session of each period. A week or month is final only when the exchange calendar has no session left in it. */
const DAY = 864e5, IST = 198e5, num = (d) => Math.floor(Date.parse(d + 'T00:00:00Z') / DAY), iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const istDate = (t) => new Date(t + IST).toISOString().slice(0, 10);
export function period(date, tf) { if (tf === 'D') return date; if (tf === 'M') return date.slice(0, 7); const n = num(date); return iso(n - ((((n + 3) % 7) + 7) % 7)); }
export function periodEnd(date, tf) { if (tf === 'D') return date; if (tf === 'W') return iso(num(period(date, 'W')) + 6); const y = +date.slice(0, 4), m = +date.slice(5, 7); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }
// sessions still to come in this period after `last` (a settled daily close)
export function sessionsLeft(last, tf, Cal) { const end = periodEnd(last, tf), out = []; for (let n = num(last) + 1; n <= num(end); n++) if (Cal.isSession(iso(n))) out.push(iso(n)); return out; }
export const isFinal = (last, tf, Cal) => sessionsLeft(last, tf, Cal).length === 0;
/* Own aggregation from settled daily candles: first open, highest high, lowest low, last close; volume only when every day has one.
   Days missing against the calendar are listed, never filled. */
export function aggregate(daily, tf, Cal) {
  const out = []; let cur = null;
  for (const b of daily) { const k = period(b.date, tf);
    if (!cur || cur.key !== k) { cur = { key: k, date: b.date, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, n: 1, complete: true }; out.push(cur); }
    else { cur.date = b.date; cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v = Number.isFinite(cur.v) && Number.isFinite(b.v) ? cur.v + b.v : null; cur.n++; } }
  if (cur && !isFinal(cur.date, tf, Cal)) out.pop(); return out;
}
/* chart: { bars:[{t,o,h,l,c,v}] } as the site serves it. Returns { bars, dropped, index } where index[i] is the position of bar i in the chart. */
export function adapt(chartBars, tf, { lastDaily, dailyDates, Cal }) {
  const ends = new Map(); if (tf !== 'D' && dailyDates) for (const d of dailyDates) ends.set(period(d, tf), d); const firstKey = dailyDates && dailyDates.length ? period(dailyDates[0], tf) : null;
  const bars = [], index = [], issues = []; let dropped = null;
  chartBars.forEach((b, i) => { const d0 = istDate(b.t); let date = d0, nominal = false;
    if (tf !== 'D') { const k = period(d0, tf); if (ends.has(k) && k !== firstKey) date = ends.get(k); else { let n = num(periodEnd(d0, tf)); while (!Cal.isSession(iso(n))) n--; date = iso(n); nominal = true; }
      if (lastDaily && k === period(lastDaily, tf)) { if (!isFinal(lastDaily, tf, Cal)) { dropped = { period: k, left: sessionsLeft(lastDaily, tf, Cal).length }; return; } date = lastDaily; } else if (lastDaily && k > period(lastDaily, tf)) { dropped = { period: k, left: null }; return; } }
    if (![b.o, b.h, b.l, b.c].every(Number.isFinite) || b.l <= 0 || b.l > Math.min(b.o, b.c) || b.h < Math.max(b.o, b.c)) { issues.push({ date, why: 'open, high, low and close do not agree' }); return; }
    if (bars.length && date <= bars[bars.length - 1].date) { issues.push({ date, why: 'repeated or out of order date' }); return; }
    bars.push({ date, o: b.o, h: b.h, l: b.l, c: b.c, v: Number.isFinite(b.v) && b.v >= 0 ? b.v : null, complete: true, ...(nominal ? { nominal: 1 } : {}) }); index.push(i); });
  return { bars, index, dropped, issues };
}
/* Quality checks before a scan. A jump that looks like an unadjusted split stops the scan of that history; the rest are flags. */
export function quality(bars, { tf = 'D', Cal, asOf } = {}) {
  const flags = []; let stop = null; const w = bars.slice(-60), last = bars[bars.length - 1]; if (!last) return { stop: 'no candles', flags };
  for (let i = Math.max(1, bars.length - 520); i < bars.length && tf === 'D'; i++) { const r = bars[i].o / bars[i - 1].c; for (const f of [2, 3, 4, 5, 10]) for (const q of [1 / f, f]) if (Math.abs(r / q - 1) < 0.03 && Math.abs(bars[i].c / bars[i - 1].c / q - 1) < 0.08) stop = `possible unadjusted split or bonus on ${bars[i].date} (open is ${r.toFixed(2)} times the earlier close)`; }
  const vals = w.map((b) => (Number.isFinite(b.v) ? b.v * b.c : null)).filter((x) => x != null).sort((a, b) => a - b), med = vals.length ? vals[vals.length >> 1] : null;
  if (tf === 'D') { const locked = w.filter((b) => b.h === b.l).length, zero = w.filter((b) => b.v === 0).length; if (locked > 5) flags.push(`${locked} of the last ${w.length} sessions had one price only (possible price-band lock)`); if (zero > 5) flags.push(`${zero} of the last ${w.length} sessions show no volume`); if (med != null && med < 25e5) flags.push('thinly traded: median daily value under ₹25 lakh'); if (w.length && w.every((b) => b.v == null)) flags.push('no volume data');
    if (asOf && last.date < asOf) flags.push(`stale: last candle ${last.date}, latest session ${asOf}`); if (Cal && bars.length > 30) { const have = new Set(bars.map((b) => b.date)), miss = Cal.between(bars[bars.length - 30].date, last.date).filter((d) => Cal.known(d) && !have.has(d)); if (miss.length) flags.push(`no candle for ${miss.length} session${miss.length > 1 ? 's' : ''} in the last 30: ${miss.slice(0, 3).join(', ')}`); } }
  return { stop, flags, medianValue: med };
}
