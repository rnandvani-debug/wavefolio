import { getChart, getFundamentals, getQuotes, getProfile, getNews, inSession, qualityScore, scorecard } from '../shared/yahoo.mjs';

const json = (body, status = 200, maxAge = 900, swr = 3600) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': `public, max-age=${Math.min(60, maxAge)}`,
    'Netlify-CDN-Cache-Control': `public, s-maxage=${maxAge}, stale-while-revalidate=${swr}`,
  },
});

const SYM = /^[A-Z0-9&\-^._=]{1,24}$/;

export default async (req) => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\/?/, '');
  const s = (url.searchParams.get('s') || '').toUpperCase();
  try {
    if (route === 'quotes') { const live = inSession(); return json({ ...(await getQuotes()), session: live }, 200, live ? 20 : 300, live ? 20 : 300); }
    if (route === 'profile') { if (!SYM.test(s)) return json({ error: 'Bad symbol' }, 400); return json(await getProfile(s), 200, 7 * 86400); }
    if (route === 'news') { if (!SYM.test(s)) return json({ error: 'Bad symbol' }, 400); const n = (url.searchParams.get('n') || '').slice(0, 80); return json(await getNews(s, n), 200, 1800, 1800); }
    if (route === 'signals') { // one stock's entries from the live signal log (the full file is large)
      const want = s.split(',').filter((x) => SYM.test(x)).slice(0, 10); if (!want.length) return json({ error: 'Bad symbol' }, 400);
      const L = await (await fetch(new URL('/data/signals.json', url.origin))).json();
      let rows = null;
      if (url.searchParams.get('row')) { try { const U = await (await fetch(new URL('/data/universe.json', url.origin))).json(); rows = (U.rows || U.stocks || []).filter((r) => want.includes(r.s)); } catch (e) { rows = { error: e.message }; } }
      return json({ started: L.started, sig: (L.sig || []).filter((r) => want.includes(r.s)), cur: Object.fromEntries(want.map((x) => [x, (L.cur || {})[x] ?? null])), rows }, 200, 600);
    }
    if (route === 'chart') {
      if (!SYM.test(s)) return json({ error: 'Bad symbol' }, 400);
      const i = ['1d', '1wk', '1mo'].includes(url.searchParams.get('i')) ? url.searchParams.get('i') : '1d';
      return json(await getChart(s, i), 200, 300);
    }
    if (route === 'fund') {
      if (!SYM.test(s)) return json({ error: 'Bad symbol' }, 400);
      const p = url.searchParams.get('p');
      const f = await getFundamentals(s, p ? +p : undefined);
      return json({ ...f, quality: qualityScore(f), scorecard: scorecard(f) }, 200, 6 * 3600);
    }
    return json({ error: 'Unknown route' }, 404);
  } catch (e) {
    return json({ error: String(e.message || e) }, 502, 60);
  }
};

export const config = { path: '/api/*' };
