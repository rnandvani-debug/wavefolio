const { chromium } = require('playwright'); const fs = require('fs');
const R = []; let bad = 0; const ck = (name, cond, extra) => { R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); if (!cond) bad++; };
const SIZES = [[1280, 800, 'midnight'], [390, 844, 'daylight'], [1440, 900, 'paper'], [360, 740, 'midnight'], [768, 1024, 'daylight']];
(async () => {
  const b = await chromium.launch();
  for (const [w, h, th] of SIZES) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, acceptDownloads: true }); const p = await ctx.newPage(); const T = '[' + w + ' ' + th + '] '; const desk = w >= 1000;
    p.on('pageerror', (e) => ck(T + 'no page error', false, e.message));
    await p.addInitScript((t) => {
      localStorage.setItem('wf-theme', t);
      if (!localStorage.getItem('wf.filters')) localStorage.setItem('wf.filters', JSON.stringify({ old: { f: { txt: '', mcMin: '20000', peMax: '30', status: '', dir: 'bullish', tf: 'ww', pe0: true, preset: '' }, sort: 'mc', asc: false } }));
      if (!localStorage.getItem('wf.view')) localStorage.setItem('wf.view', JSON.stringify(innerWidth >= 1000 ? 'table' : 'cards'));
    }, th);
    await p.goto('http://localhost:8766/#/'); await p.waitForSelector(desk ? '#rows tr[data-s]' : '.scard'); await p.waitForTimeout(600);
    const U = await p.evaluate(async () => (await (await fetch('/data/universe.json')).json()).stocks);
    const elig = U.filter((x) => x.pe > 0), cnt = () => p.textContent('#count');
    const num = async () => +(await cnt()).replace(/,/g, '').match(/^(\d+)/)[1];
    ck(T + 'eligible count', (await num()) === elig.length, await cnt());
    const openField = async (key) => {
      const sel = '#thead [data-fun="' + key + '"]';
      if (desk && await p.$(sel) && await p.isVisible(sel)) await p.click(sel); else { await p.click('#scr-fbtn'); await p.click('.cf-pop [data-edit="' + key + '"]'); }
      await p.waitForSelector('.cf-pop [data-apply]');
    };
    if (desk) ck(T + 'table keeps shared headers', await p.$eval('#twrap', (e) => !e.classList.contains('stk') && e.querySelectorAll('thead .cf-fun').length >= 6));
    await openField('mc'); await p.selectOption('.cf-pop [data-op]', 'ge'); await p.fill('.cf-pop [data-a]', '20,000'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(200);
    const e1 = elig.filter((x) => x.mc >= 20000).length; ck(T + 'market cap >= 20,000', (await num()) === e1, (await num()) + ' vs ' + e1);
    await openField('ww'); await p.check('.cf-pop .cf-list input[value="bullish"]'); await p.check('.cf-pop .cf-list input[value="transitional"]'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(200);
    const m2 = (x) => x.mc >= 20000 && x.ww && ['bullish', 'transitional'].includes(x.ww.dr);
    const e2 = elig.filter(m2).length; ck(T + 'weekly direction OR inside, AND across', (await num()) === e2 && e2 > 0, (await num()) + ' vs ' + e2);
    await p.click('[data-view="cards"]'); await p.waitForTimeout(250); const nc = await num(); await p.click('[data-view="table"]'); await p.waitForTimeout(250);
    ck(T + 'cards and table share the criteria', nc === e2 && (await num()) === e2);
    ck(T + 'Filters (2) and chips', /Filters \(2\)/.test(await p.textContent('#scr-fn')) && (await p.$$('#chips .cf-chip')).length >= 1);
    if (desk) {
      await p.click('#thead [data-sort="q"]'); await p.waitForTimeout(200); ck(T + 'sort keeps filters', (await num()) === e2);
      const first = await p.$eval('#rows tr[data-s]', (r) => r.dataset.s); const exp = elig.filter(m2).filter((x) => typeof x.q === 'number').sort((a, c) => a.q - c.q)[0];
      ck(T + 'sorted by quality ascending over all matches', U.find((x) => x.s === first).q === exp.q, first + ' vs ' + exp.s);
      await p.click('#thead [data-sort="q"]'); await p.click('#thead [data-sort="q"]');
    }
    await p.click('#dd-saved > summary'); await p.fill('#sv-name', 'mine'); await p.click('#sv-save'); await p.waitForTimeout(500);
    await p.click('#dd-saved > summary'); await p.click('#reset'); await p.waitForTimeout(500);
    ck(T + 'restore defaults', (await num()) === elig.length && /Filters \(0\)/.test(await p.textContent('#scr-fn')));
    await p.click('#dd-saved > summary'); await p.selectOption('#sv-load', 'mine'); await p.waitForTimeout(600);
    ck(T + 'saved view restores filters', (await num()) === e2, (await num()) + ' vs ' + e2);
    await p.click('#dd-saved > summary'); await p.selectOption('#sv-load', 'old'); await p.waitForTimeout(600);
    const e3 = elig.filter((x) => x.mc >= 20000 && x.pe <= 30 && x.ww && x.ww.dr === 'bullish').length;
    ck(T + 'old saved filter still means the same', (await num()) === e3, (await num()) + ' vs ' + e3);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]); const csv = fs.readFileSync(await dl.path(), 'utf8');
    ck(T + 'CSV context and all matching rows', /Market cap ≥ 20,000 ₹ Cr/.test(csv) && /PE ≤ 30/.test(csv) && /Price basis/.test(csv) && csv.trim().split("\n").length === e3 + 17, csv.trim().split('\n').length + ' lines for ' + e3);
    if (e3) { await p.click('#rows tr[data-s]'); await p.waitForTimeout(600); await p.goBack(); await p.waitForTimeout(1000); ck(T + 'scope kept after opening a stock', (await num()) === e3, await cnt()); }
    await openField('q'); await p.selectOption('.cf-pop [data-op]', 'gt'); await p.fill('.cf-pop [data-a]', '1000'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(200);
    ck(T + 'no results', (await num()) === 0);
    await p.click('#chips .cf-clr'); await p.waitForTimeout(200); ck(T + 'clear filters keeps the profitable-only default', (await num()) === elig.length);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ck(T + 'no page-wide sideways scroll', sw <= 1, 'excess ' + sw);
    await p.screenshot({ path: require('os').tmpdir() + '/sc_' + w + '_' + th + '.png' });
    await ctx.close();
  }
  console.log(R.join('\n')); console.log('checks', R.length, 'failed', bad); await b.close();
})();
