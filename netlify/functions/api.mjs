import { getChart, getFundamentals, qualityScore, scorecard } from '../shared/yahoo.mjs';

const json = (body, status = 200, maxAge = 900) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=60',
    'Netlify-CDN-Cache-Control': `public, s-maxage=${maxAge}, stale-while-revalidate=3600`,
  },
});

const SYM = /^[A-Z0-9&\-^.]{1,20}$/;

export default async (req) => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\/?/, '');
  const s = (url.searchParams.get('s') || '').toUpperCase();
  try {
    if (route === 'chart') {
      if (!SYM.test(s)) return json({ error: 'Bad symbol' }, 400);
      const i = ['1d', '1wk', '1mo'].includes(url.searchParams.get('i')) ? url.searchParams.get('i') : '1d';
      return json(await getChart(s, i), 200, i === '1d' ? 600 : 3600);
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
