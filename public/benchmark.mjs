// Benchmark comparison and the entry point for a licensed Nifty 500 Total Return Index file or feed.
// Nothing here fetches a source on its own. Without an authorized series the total-return comparison stays "pending": a price index is
// never renamed, a gap is never bridged and no return is invented. Pure functions, used by the build, the browser and the tests.
const ok = (v) => typeof v === 'number' && isFinite(v), pos = (v) => ok(v) && v > 0, R6 = (v) => (ok(v) ? Math.round(v * 1e6) / 1e6 : null);
export const TRI_SPEC = {
  version: 'tri-adapter v1 (28 Dec 2026)', series: 'NIFTY 500 Total Return Index', currency: 'INR', timezone: 'Asia/Kolkata', kind: 'end of day, dividends reinvested',
  needs: 'A licensed end-of-day series: a JSON or CSV with date and closing value, plus who supplies it and the permission it is used under.',
  settings: ['TRI_FEED_URL (https address of the licensed file)', 'TRI_FEED_KEY (optional, sent only as an Authorization header)', 'TRI_PROVIDER (who supplies it)', 'TRI_CURRENCY (INR, when the file does not say)', 'TRI_PERMISSION (licence or agreement reference)'],
  pending: 'No authorized Nifty 500 Total Return Index source is connected. Index data is sold by subscription by NSE Indices and its distributors, so it is not copied from their web pages.',
};
const day = (t) => { const s = String(t || '').trim(); let m; if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; if ((m = /^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ,]+(\d{4})$/.exec(s))) { const k = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase()); return k < 0 ? null : `${m[3]}-${String(k + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`; } if ((m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s))) return `${m[3]}-${m[2]}-${m[1]}`; return null; };
// CSV with a header row, or JSON { index, currency, rows: [{ date, value }] } or a plain array of rows.
export function parseTri(text) {
  const t = String(text || '').trim(); if (!t) return { error: 'empty file' };
  if (/^[[{]/.test(t)) { let j; try { j = JSON.parse(t); } catch { return { error: 'not valid JSON' }; } const a = Array.isArray(j) ? j : j.rows; if (!Array.isArray(a)) return { error: 'no rows' }; return { index: j.index || j.name || null, currency: j.currency || null, rows: a.map((r) => ({ d: day(r.date ?? r.d ?? r.Date), v: +(r.value ?? r.v ?? r.close ?? r['Total Returns Index']) })) }; }
  const L = t.split(/\r?\n/).filter((x) => x.trim()), cells = (l) => (l.match(/("([^"]*)"|[^,]*)(,|$)/g) || []).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').trim()), H = cells(L[0]).map((h) => h.toLowerCase()), iD = H.findIndex((h) => /date/.test(h)), iV = H.findIndex((h) => /total\s*return/.test(h)), iN = H.findIndex((h) => /index\s*name|^name$/.test(h));
  if (iD < 0) return { error: 'no date column' }; if (iV < 0) return { error: 'no column named Total Return Index: a price column is not accepted in its place' };
  const rows = L.slice(1).map(cells); return { index: iN >= 0 && rows[0] ? rows[0][iN] : null, currency: null, rows: rows.map((c) => ({ d: day(c[iD]), v: +String(c[iV]).replace(/,/g, '') })) };
}
// meta: { index, currency, provider, permission, from }. price: { date: close } of the PRICE index, for the relabel check. isSession: exchange calendar.
export function validateTri(series, meta = {}, { price = null, isSession = null } = {}) {
  const bad = [], name = String(series.index || meta.index || ''), rows = (series && series.rows) || [];
  if (series.error) return { ok: false, reasons: [series.error] };
  if (!/nifty\s*500(?!\s*(value|quality|momentum|equal|multicap|low))/i.test(name) || !/(total\s*returns?|\bTRI\b)/i.test(name)) bad.push(`the series is named "${name || 'nothing'}", not Nifty 500 Total Return Index`);
  if ((series.currency || meta.currency) !== 'INR') bad.push('currency is not stated as INR'); if (!meta.provider) bad.push('no provider named'); if (!meta.permission) bad.push('no permission or licence reference given');
  if (rows.length < 2) bad.push('fewer than two values'); const seen = new Set(); let last = '';
  for (const r of rows) { if (!r.d) { bad.push('a date could not be read'); break; } if (!pos(r.v)) { bad.push(`${r.d}: value is missing or not positive`); break; } if (seen.has(r.d)) { bad.push(`${r.d} appears twice`); break; } if (r.d < last) { bad.push('dates are not in order'); break; } seen.add(r.d); last = r.d; if (isSession && !isSession(r.d)) { bad.push(`${r.d} is not an exchange session`); break; } }
  for (let i = 1; i < rows.length; i++) if (Math.abs(rows[i].v / rows[i - 1].v - 1) > 0.2) { bad.push(`${rows[i].d}: a move of more than 20% in one session`); break; }
  if (price && !bad.length) { const c = rows.filter((r) => pos(price[r.d])); if (c.length >= 2) { const a = c[0], z = c[c.length - 1], tr = z.v / a.v - 1, pr = price[z.d] / price[a.d] - 1; if (tr < pr - 0.001) bad.push('it returned less than the price index over the same dates, which a total-return index cannot do'); else if (c.length >= 60 && c.every((r) => Math.abs((r.v / a.v) / (price[r.d] / price[a.d]) - 1) < 1e-5)) bad.push('it moves exactly like the price index: this looks like a price series under another name'); } }
  return { ok: !bad.length, reasons: bad, rows: rows.length, from: rows[0] && rows[0].d, to: last || null };
}
// Compare a daily NAV with an index. base = last session before the book starts: both are 1 there. nav: [[date, value]], start = capital.
export function compare(nav, start, index, base, { kind = 'price', name = '' } = {}) {
  const out = { name, kind, base, sessions: nav.length, status: 'ok', missing: [], stale: [] }, i0 = index ? index[base] : null;
  if (!nav.length) return { ...out, status: 'pending', why: 'the book has no session yet' }; if (!pos(i0)) return { ...out, status: 'unavailable', why: `no index value on ${base}, the session before the book starts` };
  let pN = 1, pB = 1, dN = 0, dB = 0; out.series = nav.map(([d, v]) => { const b = pos(index[d]) ? index[d] / i0 : null, n = ok(v) ? v / start : null; if (b == null) out.missing.push(d); if (n != null) { pN = Math.max(pN, n); dN = Math.min(dN, n / pN - 1); } if (b != null) { pB = Math.max(pB, b); dB = Math.min(dB, b / pB - 1); } return [d, R6(n), R6(b)]; });
  const [d, n, b] = out.series[out.series.length - 1]; out.asOf = d; out.coverage = R6((nav.length - out.missing.length) / nav.length); out.navReturn = n == null ? null : R6(n - 1); out.navDrawdown = R6(dN);
  if (b == null) return { ...out, status: 'unavailable', why: `no index value on ${d}, the last session of the book; it is not carried forward` };
  Object.assign(out, { indexReturn: R6(b - 1), excessPp: n == null ? null : R6((n - b) * 100), relativeWealth: n == null ? null : R6(n / b - 1), indexDrawdown: R6(dB) }); if (out.missing.length) { out.status = 'incomplete'; out.why = `${out.missing.length} session(s) without an index value; its drawdown may be understated`; } return out;
}
