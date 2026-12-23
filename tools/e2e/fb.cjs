const { chromium } = require('playwright');
const R = []; let bad = 0; const ck = (name, cond, extra) => { R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); if (!cond) bad++; };
const PAGES = [['top', '#/top', '.card'], ['vcp', '#/vcp', '.card, .vc-cards'], ['fno', '#/fno', 'table, .card'], ['fundamentals', '#/fundamentals', 'table, .card'], ['indices', '#/indices', '.scard'], ['commodities', '#/commodities', '.scard']];
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of [[1280, 800], [390, 844], [320, 640]]) {
    const p = await b.newPage({ viewport: { width: w, height: h } }); const T = '[' + w + '] ';
    p.on('pageerror', (e) => ck(T + 'no page error', false, e.message));
    for (const [name, url, sel] of PAGES) {
      await p.goto('http://localhost:8766/' + url); await p.waitForSelector('#fb .fb-open', { timeout: 20000 }); await p.waitForTimeout(700);
      const before = await p.evaluate(() => document.querySelector('#app').innerText.length);
      await p.click('#fb .fb-open'); await p.waitForSelector('.cf-pop .cf-f');
      const nf = (await p.$$('.cf-pop .cf-f')).length;
      const box = await p.$eval('.cf-pop', (e) => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1; });
      ck(T + name + ' drawer on screen with fields', box && nf >= 2, nf + ' fields');
      await p.click('.cf-pop .cf-f button[data-edit]'); await p.waitForSelector('.cf-pop .cf-list input');
      const boxes = await p.$$('.cf-pop .cf-list input'); await boxes[0].check(); if (boxes[1]) await boxes[1].check();
      await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(400);
      const chips = (await p.$$('#fb .cf-chip')).length; const txt = await p.textContent('#fb .fb-open');
      ck(T + name + ' filter applied, chip shown', chips >= 1 && /Filters \([1-9]/.test(txt), txt.trim() + ' chips ' + chips);
      const chipText = await p.textContent('#fb .cf-chip [data-chip]'); ck(T + name + ' two values read as OR', !boxes[1] || / or /.test(chipText) || chips > 1, chipText);
      await p.click('#fb .cf-clr'); await p.waitForTimeout(300);
      ck(T + name + ' clear filters', /Filters \(0\)/.test(await p.textContent('#fb .fb-open')));
      const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ck(T + name + ' no sideways scroll', sw <= 1, 'excess ' + sw);
      void before;
    }
    await p.close();
  }
  console.log(R.join('\n')); console.log('checks', R.length, 'failed', bad); await b.close();
})();
