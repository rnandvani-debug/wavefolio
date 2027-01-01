const { chromium } = require('playwright');
const R = []; let bad = 0; const ck = (name, cond, extra) => { R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); if (!cond) bad++; };
// local box overflow: an element whose content is wider than its box (ignoring deliberate scroll regions)
const spill = (sel) => [...document.querySelectorAll(sel)].map((e) => e.scrollWidth - e.clientWidth).filter((d) => d > 1);
(async () => {
  const b = await chromium.launch();
  for (const w of [320, 360, 390, 430]) {
    const p = await b.newPage({ viewport: { width: w, height: 760 } }); await p.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } }); const T = '[' + w + '] ';
    p.on('pageerror', (e) => ck(T + 'no page error', false, e.message));
    await p.goto('http://localhost:8766/#/'); await p.waitForSelector('.scard'); await p.waitForTimeout(600);
    ck(T + 'menu button visible, strip hidden', await p.isVisible('#navbtn') && !(await p.isVisible('.nav a')));
    ck(T + 'menu names the current page', /Screener/.test(await p.textContent('#navcur')));
    await p.focus('#navbtn'); await p.keyboard.press('Enter'); await p.waitForTimeout(150);
    const links = await p.$$eval('.nav a', (a) => a.filter((x) => x.getBoundingClientRect().height >= 44 && x.getBoundingClientRect().right <= innerWidth).length);
    const want = 16 + (await p.evaluate(() => (window.WFSwitch.valueRadar ? 1 : 0))); ck(T + 'all ' + want + ' destinations reachable, 44px tall, on screen', links === want, String(links)); // 17 with Value Radar
    await p.keyboard.press('Escape'); ck(T + 'Escape closes the menu and returns focus', !(await p.isVisible('.nav a')) && await p.evaluate(() => document.activeElement.id === 'navbtn'));
    await p.click('#navbtn'); await p.click('.nav a[href="#/vcp"]'); await p.waitForSelector('.vc-cards', { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(700);
    ck(T + 'menu closes after choosing, active page updates', !(await p.isVisible('.nav a')) && /VCP/.test(await p.textContent('#navcur')));
    ck(T + 'VCP cards fit', (await p.evaluate(spill, '.vc-cards')).length === 0);
    const ph = await p.$eval('#q', (e) => ({ ph: e.placeholder, fits: e.scrollWidth <= e.clientWidth + 1, label: e.getAttribute('aria-label') })); ck(T + 'search hint fits, label kept', ph.fits && !!ph.label, JSON.stringify(ph));
    for (const [name, url, sel, wait] of [['performance', '#/performance', '.pf-g', '.pf-g'], ['fundamentals', '#/fundamentals', '.srcs', '.srcs']]) {
      await p.goto('http://localhost:8766/' + url); await p.waitForSelector(wait, { timeout: 20000, state: 'attached' }).catch(() => {}); await p.waitForTimeout(900);
      const sp = await p.evaluate(spill, sel); ck(T + name + ' boxes fit (' + sel + ')', sp.length === 0, sp.join(','));
      const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ck(T + name + ' no sideways scroll', sw <= 1, 'excess ' + sw);
    }
    await p.goto('http://localhost:8766/#/'); await p.waitForSelector('.scard'); await p.waitForTimeout(400);
    const mk = await p.$eval('#mkt', (e) => Math.round(e.getBoundingClientRect().width)); ck(T + 'market status line uses the full width', mk >= w - 40, String(mk));
    if (w === 320 || w === 390) { await p.click('#navbtn'); await p.screenshot({ path: require('os').tmpdir() + '/nv_' + w + '.png' }); }
    await p.close();
  }
  console.log(R.join('\n')); console.log('checks', R.length, 'failed', bad); await b.close();
})();
