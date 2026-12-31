/* Extra fields of a stock row for Value Radar, taken from the candles and accounts the refresh has already fetched. It makes no request of its own. */
const ok = (v) => typeof v === 'number' && isFinite(v), day = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
export function valueFields(ch, f, isin) { const o = { isin: isin || null, eps: null, cfo: ok(f && f.cfo) ? f.cfo : null, hx: null, hxd: null, hxn: 0 };
  if (f && ok(f.pe) && f.pe !== 0 && ok(ch.price)) o.eps = ch.price / f.pe; else if (f && f.eps === 0) o.eps = 0;
  const B = (ch.bars || []).filter((b) => ok(b.h) && b.h > 0), last = B[B.length - 1]; if (!last) return o; const from = day(Date.parse(day(last.t) + 'T00:00:00Z') - 364 * 864e5 - 19800e3);
  for (const b of B) if (day(b.t) >= from) { o.hxn++; if (o.hx == null || b.h > o.hx) { o.hx = b.h; o.hxd = day(b.t); } } return o; }
