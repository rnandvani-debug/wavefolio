// Leaving a page while its files are still loading: the late page must not draw over the new one or throw. Also layout movement on first load.
const { chromium } = require('playwright'); const path = require('path');
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
(async () => {
  const { buildExitResearch } = await import(path.join(__dirname, '../../scripts/exit-research.mjs'));
  const B = (d, o, h, l, c) => ({ d, o, h, l, c });
  const X = buildExitResearch([{ s: 'AAA', d: 's0', k: 'CONF', p: 100, inv: 98, t1: 125, o: 'I', tf: 'D' }], () => [B('s0', 100, 101, 99.5, 100), B('d1', 100, 100.5, 99, 99.5), B('d2', 99.5, 99.6, 96, 97.2)], '2027-01-08T10:20:00Z'); delete X.paths;
  const b = await chromium.launch();
  const slow = async (p, re, body) => p.route(re, async (r) => { await new Promise((x) => setTimeout(x, 1500)); if (body) return r.fulfill({ contentType: 'application/json', body }).catch(() => {}); return r.continue().catch(() => {}); });
  await Promise.all([390, 1024, 1440, 1700].map(async (w) => {
    const T = `w${w}: `, p = await (await b.newContext({ viewport: { width: w, height: 800 } })).newPage(), errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await slow(p, /data\/ema[^/]*\.json/); await slow(p, /data\/exit-research\.json/, JSON.stringify(X));
    await p.goto('http://localhost:8766/#/indices'); await p.waitForSelector('[data-im]');
    await p.evaluate(() => { location.hash = '#/ema'; }); await p.waitForTimeout(300);
    ok(/Loading EMA Radar/.test(await p.textContent('#app')), T + 'EMA Radar is still loading when the reader leaves (the test is real)');
    await p.evaluate(() => { location.hash = '#/indices'; }); await p.waitForSelector('[data-im]'); await p.waitForTimeout(2500);
    ok(await p.locator('[data-im]').count() > 0 && await p.locator('[data-em]').count() === 0, T + 'a late EMA Radar does not draw over Indices');
    await p.evaluate(() => { location.hash = '#/performance'; }); await p.waitForSelector('#pf-exit', { state: 'attached' }); await p.evaluate(() => { location.hash = '#/indices'; }); await p.waitForTimeout(2500);
    ok(await p.locator('[data-im]').count() > 0, T + 'Indices still shown after leaving Performance early');
    ok(errs.length === 0, T + 'no page error after leaving early: ' + errs.join(' | '));
    // the wide font stands in for a machine without the site's fonts: GitHub's own check caught the status text wrapping there
    for (const font of [null, 'DejaVu Sans', 'DejaVu Serif']) { const F = T + (font || 'site font') + ': ';
      const cx = await b.newContext({ viewport: { width: w, height: 800 } }), q = await cx.newPage(); await slow(q, /data\/ema[^/]*\.json/);
      await q.addInitScript((f) => { window.__cls = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) window.__cls += e.value; })).observe({ type: 'layout-shift', buffered: true });
        if (f) new MutationObserver((m, o) => { if (!document.head) return; const s = document.createElement('style'); s.textContent = `body, body * { font-family: "${f}" !important; }`; document.head.append(s); o.disconnect(); }).observe(document, { childList: true, subtree: true }); }, font);
      await q.goto('http://localhost:8766/#/ema'); await q.waitForSelector('[data-em]'); await q.waitForTimeout(800); const c = await q.evaluate(() => window.__cls);
      console.log(F + 'layout shift on load ' + c.toFixed(3)); ok(c <= 0.1, F + 'layout shift on load is 0.1 or less: ' + c.toFixed(3)); await cx.close(); }
  }));
  await b.close(); console.log('checks', n, 'failed', bad); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message.split('\n')[0]); process.exit(1); });
