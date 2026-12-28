// Reads an AUTHORIZED Nifty 500 Total Return Index series when its owner has set one up (Netlify environment variables), checks it and
// returns { status, values }. With nothing set up the answer is 'pending' with the reason: no web page is scraped and nothing is estimated.
import { parseTri, validateTri, TRI_SPEC } from '../public/benchmark.mjs';
export async function loadTri({ env = process.env, fetchFn = fetch, price = null, isSession = null } = {}) {
  const out = { spec: TRI_SPEC, status: 'pending', reasons: [TRI_SPEC.pending], provider: env.TRI_PROVIDER || null, values: null };
  if (!env.TRI_FEED_URL) return out;
  if (!/^https:\/\//.test(env.TRI_FEED_URL)) return { ...out, status: 'rejected', reasons: ['TRI_FEED_URL is not an https address'] };
  try { const r = await fetchFn(env.TRI_FEED_URL, { headers: env.TRI_FEED_KEY ? { Authorization: 'Bearer ' + env.TRI_FEED_KEY } : {}, signal: AbortSignal.timeout(20000) }); if (!r.ok) return { ...out, status: 'unavailable', reasons: ['the feed answered HTTP ' + r.status] };
    const s = parseTri(await r.text()), v = validateTri(s, { provider: env.TRI_PROVIDER, permission: env.TRI_PERMISSION, currency: s.currency || env.TRI_CURRENCY }, { price, isSession });
    return v.ok ? { ...out, status: 'ok', reasons: [], values: Object.fromEntries(s.rows.map((x) => [x.d, x.v])) } : { ...out, status: 'rejected', reasons: v.reasons }; }
  catch (e) { return { ...out, status: 'unavailable', reasons: ['the feed could not be read (' + (e.name || 'error') + ')'] }; }
}
