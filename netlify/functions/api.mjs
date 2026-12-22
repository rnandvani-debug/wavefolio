import { getChart, getFundamentals, getQuotes, getProfile, getNews, inSession, qualityScore, scorecard, getLive } from '../shared/yahoo.mjs';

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
    if (route === 'live') { // recent quotes for the symbols a list page is showing
      const list = [...new Set((url.searchParams.get('s') || '').toUpperCase().split(',').filter((x) => SYM.test(x)))].slice(0, 60);
      if (!list.length) return json({ error: 'No symbols' }, 400);
      const live = inSession(); return json({ ...(await getLive(list)), session: live }, 200, live ? 20 : 300, live ? 20 : 300); }
    if (route === 'quotes') { const live = inSession(); return json({ ...(await getQuotes()), session: live }, 200, live ? 20 : 300, live ? 20 : 300); }
    if (route === 'profile') { if (!SYM.test(s)) return json({ error: 'Bad symbol' }, 400); return json(await getProfile(s), 200, 7 * 86400); }
    if (route === 'news') { if (!SYM.test(s)) return json({ error: 'Bad symbol' }, 400); const n = (url.searchParams.get('n') || '').slice(0, 80); return json(await getNews(s, n), 200, 1800, 1800); }
    if (route === 'summary') { // whole-universe check of verdicts and the signal log
      const [U, L] = await Promise.all(['/data/universe.json', '/data/signals.json'].map(async (f) => (await fetch(new URL(f, url.origin))).json()));
      const st = U.stocks || [], cnt = (a, f) => a.reduce((m, x) => { const k = f(x); if (k != null) m[k] = (m[k] || 0) + 1; return m; }, {});
      const open = (L.sig || []).filter((r) => !r.x), sig = L.sig || [];
      const tfDir = (r) => [r.wd, r.ww, r.wm].map((w) => (w ? w.c + (w.d > 0 ? '+' : w.d < 0 ? '-' : '') : '')).join('/');
      const bearUp = st.filter((r) => r.v && r.v.c === 'BEAR' && r.wd && r.wd.d === 1).map((r) => r.s);
      const bullDn = st.filter((r) => r.v && ['CONF', 'DEV'].includes(r.v.c) && r.wd && r.wd.d === -1).map((r) => r.s);
      const ex = (lab) => st.filter((r) => r.v && r.v.l === lab).slice(0, 8).map((r) => r.s);
      return json({ regime: U.regime || null, advKnown: st.filter((r) => r.adv != null).length, vcp: U.vcp || null, vcpEx: { align: st.filter((r) => r.vw && r.vw.c === 'ALIGN').slice(0, 12).map((r) => r.s + ' ' + r.vc.fp + ' ' + r.vc.st), late: st.filter((r) => r.vw && r.vw.c === 'LATE').slice(0, 6).map((r) => r.s), conflict: st.filter((r) => r.vw && r.vw.c === 'CONF').slice(0, 6).map((r) => r.s) }, audit: U.audit || null, updatedStocks: U.stats && U.stats.updated, keptStocks: U.stats && U.stats.skipped, lineAudit: U.lineAudit || null, built: U.built, asOf: L.asOf, updated: L.updated, engine: U.engine || null, stocks: st.length,
        verdicts: cnt(st, (r) => (r.v ? r.v.l : 'none')), methods: Object.fromEntries(['wd', 'ww', 'wm'].map((k) => [k, cnt(st, (r) => (r[k] && r[k].c !== 'NONE' ? r[k].m || 'N' : null))])), verdictMethod: cnt(st, (r) => (r.v ? r.v.m || 'none' : null)), impulseAlt: { d: st.filter((r) => r.wd && r.wd.ia).length, w: st.filter((r) => r.ww && r.ww.ia).length, m: st.filter((r) => r.wm && r.wm.ia).length }, withCount: { d: st.filter((r) => r.wd && r.wd.c !== 'NONE').length, w: st.filter((r) => r.ww && r.ww.c !== 'NONE').length, m: st.filter((r) => r.wm && r.wm.c !== 'NONE').length, any: st.filter((r) => [r.wd, r.ww, r.wm].some((w) => w && w.c !== 'NONE')).length }, noLevelsT1: st.filter((r) => r.wd && r.wd.inv != null && r.wd.t1 == null).length,
        bearishButDailyUp: bearUp.length, bearishButDailyUpEx: bearUp.slice(0, 10), bullishButDailyDown: bullDn.length, bullishButDailyDownEx: bullDn.slice(0, 10),
        bounceEx: ex('Bounce inside a downtrend'), pullbackEx: ex('Pullback inside an uptrend'),
        fno: U.fno ? { asOf: U.fno.asOf, months: U.fno.months, source: U.fno.source, stocks: U.fno.rows.length, indices: (U.fno.idx || []).length, seed: !!U.fno.seed, stale: !!U.fno.stale, sample: U.fno.rows.slice(0, 3) } : null, signals: sig.length, open: open.length, byKind: cnt(sig, (r) => r.k), outcomes: cnt(sig, (r) => r.o || 'pending'), recounts: sig.filter((r) => r.rc).length,
        openInvalidated: open.filter((r) => r.o === 'I').length, closed: sig.filter((r) => r.x).length,
        winRate1d: (() => { const v = sig.filter((r) => r.r1 != null); return { n: v.length, win: v.length ? +(v.filter((r) => r.r1 > 0).length / v.length).toFixed(3) : null, byKind: Object.fromEntries(['CONF', 'DEV', 'BEAR'].map((k) => { const w = v.filter((r) => r.k === k); return [k, { n: w.length, win: w.length ? +(w.filter((r) => r.r1 > 0).length / w.length).toFixed(3) : null }]; })) }; })(),
        patterns: cnt(st, (r) => (r.v && r.v.c === 'BEAR' ? tfDir(r) : null)) }, 200, 300);
    }
    if (route === 'signals') { // one stock's entries from the live signal log (the full file is large)
      const want = s.split(',').filter((x) => SYM.test(x)).slice(0, 10); if (!want.length) return json({ error: 'Bad symbol' }, 400);
      const L = await (await fetch(new URL('/data/signals.json', url.origin))).json();
      let rows = null;
      if (url.searchParams.get('row')) { try { const U = await (await fetch(new URL('/data/universe.json', url.origin))).json(); rows = (U.rows || U.stocks || []).filter((r) => want.includes(r.s)); } catch (e) { rows = { error: e.message }; } }
      let ema = null; try { const EL = await (await fetch(new URL('/data/ema-signals.json', url.origin))).json(); ema = { started: EL.started, sig: (EL.sig || []).filter((r) => want.includes(r.s)) }; } catch { ema = null; }
      return json({ ema, started: L.started, sig: (L.sig || []).filter((r) => want.includes(r.s)), cur: Object.fromEntries(want.map((x) => [x, (L.cur || {})[x] ?? null])), rows }, 200, 600);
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
