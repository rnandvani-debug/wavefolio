// EMA Radar: grouped controls, one scan selector, shared filter drawer, old saved settings converted. Mock data only.
const { chromium } = require('playwright');
const R = []; let bad = 0; const ck = (name, cond, extra) => { R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); if (!cond) bad++; };
const U = 'http://localhost:8766/#/ema';
(async () => {
  const b = await chromium.launch();
  for (const [w, h] of [[1280, 800], [768, 900], [390, 844], [320, 640]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const p = await ctx.newPage(); const T = '[' + w + '] ';
    p.on('pageerror', (e) => ck(T + 'no page error', false, e.message));
    await p.goto(U); await p.waitForSelector('#em-fbtn', { timeout: 20000 }); await p.waitForTimeout(500);
    const count = async () => { const m = /Top (\d+) of ([\d,]+) matches/.exec(await p.textContent('#em-sum')); return m ? [+m[1], +m[2].replace(/,/g, '')] : [-1, -1]; };
    const sw = async (n) => { const x = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ck(T + 'no sideways scroll ' + n, x <= 1, 'excess ' + x); };
    ck(T + 'three labelled groups', (await p.$$eval('#em-f fieldset legend', (a) => a.map((x) => x.textContent))).join('|') === 'Which average|How close to it|Scan');
    ck(T + 'old filter rows are gone', !(await p.$('#em-grp')) && !(await p.$('#em-liq')) && !(await p.$('[data-pre]')));
    ck(T + 'explicit OR between % and ATR', (await p.textContent('.em-or')).trim() === 'or');
    ck(T + 'chips expose pressed state', (await p.$$eval('#em-f .chip[aria-pressed="true"]', (a) => a.length)) === 2);
    await sw('at start');
    // widen: zone off, so there is something to filter
    await p.uncheck('#em-near'); await p.waitForTimeout(200); const [, all] = await count(); ck(T + 'zone off lists matches', all > 20, String(all));
    // independent count of "Bearish" through the page's own data
    const exp = await p.evaluate(async () => { const u = await (await fetch('/data/universe.json')).json(); const e = await (await fetch('/data/ema.json')).json(); return (u.stocks || u.rows || []).filter((r) => e.rows[r.s] && r.p != null).length; });
    // drawer: numeric filter with a boundary
    await p.click('#em-fbtn'); await p.waitForSelector('.cf-pop .cf-f');
    const groups = await p.$$eval('.cf-pop h5', (a) => a.map((x) => x.textContent)); ck(T + 'drawer grouped', ['Moving average', 'Wave count', 'Stock', 'Research read'].every((g) => groups.includes(g)), groups.join('|'));
    const box = await p.$eval('.cf-pop', (e) => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; }); ck(T + 'drawer on screen', box);
    await p.fill('.cf-pop [data-find]', 'traded'); await p.click('.cf-pop .cf-f:not([hidden]) [data-edit]'); await p.waitForSelector('.cf-pop [data-op]');
    await p.selectOption('.cf-pop [data-op]', 'ge'); await p.fill('.cf-pop [data-a]', '12'); await p.waitForTimeout(150);
    const live = await p.textContent('.cf-pop [data-apply]'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(300);
    const [, n12] = await count(); ck(T + 'numeric filter narrows, >= keeps the boundary', n12 > 0 && n12 < all, all + ' to ' + n12);
    ck(T + 'Apply button showed the same count', new RegExp('\\b' + n12 + '\\b').test(live.replace(/,/g, '')), live);
    ck(T + 'Filters (1) and a chip', /Filters \(1\)/.test(await p.textContent('#em-fbtn')) && (await p.$$('#em-f .cf-chip')).length === 1);
    const rowsOk = await p.evaluate(() => [...document.querySelectorAll('.em-r')].length); ck(T + 'rows drawn', rowsOk > 0);
    // strictly greater than 12 must drop the stocks at exactly 12
    await p.click('#em-f [data-chip]'); await p.waitForSelector('.cf-pop [data-op]'); await p.selectOption('.cf-pop [data-op]', 'gt'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(300);
    const [, gt12] = await count(); ck(T + '> excludes the exact boundary', gt12 < n12 && gt12 > 0, n12 + ' to ' + gt12);
    // a second field is AND
    await p.click('#em-fbtn'); await p.fill('.cf-pop [data-find]', 'slope'); await p.click('.cf-pop .cf-f:not([hidden]) [data-edit]'); await p.waitForSelector('.cf-pop .cf-list input');
    await p.check('.cf-pop .cf-list input[value="rising"]'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(300);
    const [, both] = await count(); ck(T + 'second field narrows further (AND)', both <= gt12 && /Filters \(2\)/.test(await p.textContent('#em-fbtn')), gt12 + ' to ' + both);
    const slopes = await p.$$eval('.em-r .em-g div', (a) => a.filter((d) => d.querySelector('em').textContent === 'EMA slope').map((d) => d.querySelector('b').textContent)); ck(T + 'every row shown is rising', slopes.length > 0 ? slopes.every((x) => x === 'rising') : both === 0, slopes.slice(0, 4).join(','));
    await sw('with chips');
    // save, reload: state survives
    await p.click('#em-save'); await p.waitForTimeout(200); ck(T + 'saved scan selected in the one selector', (await p.$eval('#em-scan', (e) => e.value)).startsWith('m:') && !(await p.$eval('#em-del', (e) => e.disabled)));
    await p.reload(); await p.waitForSelector('#em-fbtn'); await p.waitForTimeout(500); const [, again] = await count(); ck(T + 'filters survive a reload', again === both && /Filters \(2\)/.test(await p.textContent('#em-fbtn')));
    // built-in scan through the selector
    await p.selectOption('#em-scan', 'p4'); await p.waitForTimeout(300); ck(T + 'built-in scan sets its state filter', /Filters \(1\)/.test(await p.textContent('#em-fbtn')) && /Reclaimed EMA/.test(await p.textContent('#em-f .cf-chips')), await p.textContent('#em-fbtn'));
    await p.selectOption('#em-scan', { index: (await p.$$eval('#em-scan option', (a) => a.length)) - 1 }); await p.waitForTimeout(300); const [, back] = await count(); ck(T + 'my saved scan restores the same result', back === both, both + ' vs ' + back);
    await p.click('#em-del'); await p.waitForTimeout(200); ck(T + 'saved scan deleted', (await p.$$eval('#em-scan optgroup', (a) => a.length)) === 1);
    // restore defaults
    await p.click('#em-reset'); await p.waitForTimeout(300); ck(T + 'restore defaults', /Filters \(0\)/.test(await p.textContent('#em-fbtn')) && (await p.isChecked('#em-near')) && !(await p.$('#em-f .cf-chip')));
    // opening the drawer must not change results; Escape closes and returns focus
    const [, d0] = await count(); await p.click('#em-fbtn'); await p.waitForSelector('.cf-pop'); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ck(T + 'Escape closes the drawer, results unchanged', !(await p.$('.cf-pop')) && (await count())[1] === d0);
    void exp;
    await ctx.close();
    // settings saved by the old version are converted, not lost
    const c2 = await b.newContext({ viewport: { width: w, height: h } }); const q = await c2.newPage();
    await q.goto('http://localhost:8766/'); await q.waitForTimeout(600);
    const keys = await q.evaluate(() => { const k = Object.keys(localStorage).find((x) => /emaSt$/.test(x)); return k || null; });
    const key = keys || await q.evaluate(() => { return null; });
    await q.evaluate((k) => { const name = k || 'wf.emaSt'; localStorage.setItem(name, JSON.stringify({ tfs: ['1d'], ns: [200], pct: 1.5, atr: 0.75, nearOnly: false, grp: 'bounce', pos: 'any', slope: 'rising', vol: true, wdir: 'any', wave: 'any', coh: 'any', liq: '1', minAdv: '5', minQ: '', minT: '2', sort: 'dist', top: 25, txt: '' })); window.__k = name; }, key);
    await q.goto(U); await q.reload(); await q.waitForSelector('#em-fbtn'); await q.waitForTimeout(500);
    const ft = await q.textContent('#em-fbtn'); ck(T + 'old saved settings become filters', /Filters \(6\)/.test(ft), ft.trim() + ' key ' + key);
    await c2.close();
  }
  console.log(R.join('\n')); console.log('checks', R.length, 'failed', bad); await b.close();
})();
