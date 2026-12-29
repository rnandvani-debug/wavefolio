// Geometry checks for the 23 Dec follow-up: info icon row, star touch size, card overhang, signal-log jump on phones.
const { chromium } = require('playwright');
const B = 'http://127.0.0.1:8766/';
let pass = 0, fail = 0;
const ck = (ok, name, extra) => { if (ok) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra || ''); } };
(async () => {
  const br = await chromium.launch({ args: ['--no-sandbox'] });
  for (const theme of ['midnight', 'daylight', 'paper']) for (const w of [320, 360, 390]) {
    const ctx = await br.newContext({ viewport: { width: w, height: 800 }, isMobile: true, hasTouch: true });
    await ctx.addInitScript((t) => { try { localStorage.setItem('wf-theme', t); } catch (e) { /* none */ } }, theme);
    const pg = await ctx.newPage(); await pg.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } }); const T = `${theme} ${w}`;
    await pg.goto(B); await pg.waitForSelector('.scard'); await pg.waitForTimeout(500);
    const g = await pg.evaluate(() => {
      const r = (el) => el.getBoundingClientRect(), bar = document.querySelector('.hbar');
      const kids = [...bar.children].filter((k) => r(k).width > 0 && !k.matches('h1, .sp'));
      const info = document.querySelector('#dd-info > summary'), ri = r(info);
      const sameRow = kids.filter((k) => Math.abs(r(k).top + r(k).height / 2 - (ri.top + ri.height / 2)) < r(k).height / 2 + 2 && k !== info.parentElement);
      const stars = [...document.querySelectorAll('.scard .star')].slice(0, 12).map((s) => { const a = r(s), c = r(s.closest('.scard')), t = r(s.closest('.sc-top')); return { w: a.width, h: a.height, outCard: Math.max(c.left - a.left, a.right - c.right, c.top - a.top, 0), outTop: Math.max(a.right - t.right, t.top - a.top, 0), pad: parseFloat(getComputedStyle(s.closest('.scard')).paddingRight) }; });
      // nothing else in the card may sit under the star's touch area
      const cover = [...document.querySelectorAll('.scard .star')].slice(0, 12).filter((s) => { const a = r(s); const el = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2); return el && !(el === s || s.contains(el)); }).length;
      return { infoAlone: sameRow.length === 0, infoW: ri.width, infoH: ri.height, stars, cover, sx: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    ck(!g.infoAlone, `${T}: info icon shares its row with another control`);
    ck(g.infoW >= 44 && g.infoH >= 40, `${T}: info icon touch size`, `${g.infoW}x${g.infoH}`);
    ck(g.stars.length > 0 && g.stars.every((s) => s.w >= 44 && s.h >= 44), `${T}: stars are at least 44px on touch`, JSON.stringify(g.stars[0]));
    ck(g.stars.every((s) => s.outCard <= 0.5), `${T}: star stays inside its card`, JSON.stringify(g.stars.find((s) => s.outCard > 0.5)));
    ck(g.stars.every((s) => s.outTop <= s.pad), `${T}: star overhang of the card header stays inside the card padding`, JSON.stringify(g.stars[0]));
    ck(g.cover === 0, `${T}: nothing covers a star's touch area`, g.cover);
    ck(g.sx <= 1, `${T}: screener does not scroll sideways`, g.sx);
    await pg.goto(B + '#/performance'); await pg.waitForSelector('#pf-jump', { state: 'attached' }); await pg.waitForTimeout(600); const JUMP = (await pg.$('#p3-t-log')) ? '#p3-t-log' : '#pf-jump'; // the four-tab page reaches the log with its own tab
    const j = await pg.evaluate((q) => { const b = document.querySelector(q), a = b.getBoundingClientRect(); return { vis: a.width > 0 && a.height > 0 && getComputedStyle(b).visibility !== 'hidden', h: a.height, top: a.top, vh: innerHeight }; }, JUMP);
    ck(j.vis && j.h >= 40, `${T}: the way to the signal log is shown and tappable`, JSON.stringify(j));
    await pg.click(JUMP); await pg.waitForTimeout(900);
    const y = await pg.evaluate(() => document.querySelector('#pf-log').getBoundingClientRect().top);
    ck(y >= -4 && y < (JUMP === '#pf-jump' ? 400 : 844), `${T}: the jump lands on the signal log`, y);
    await pg.goto(B + '#/fno'); await pg.waitForSelector('.fno-c'); await pg.waitForTimeout(400);
    const f = await pg.evaluate(() => ({ t: document.querySelector('#app').innerText, sx: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    { const m = f.t.replace(/capital required/gi, '').match(/[^\n]{0,30}\bCapital(?: for| at|:|,| 1 lot| \w+-\d\d lot)[^\n]{0,20}/); ck(!m, `${T}: F&O page no longer calls notional "Capital"`, m && m[0]); }
    ck(/Est\. notional/.test(f.t) && /margin/i.test(f.t) && /premium/i.test(f.t), `${T}: F&O says estimated notional and separates margin and premium`);
    ck(f.sx <= 1, `${T}: F&O does not scroll sideways`, f.sx);
    await pg.goto(B + '#/vcp'); await pg.waitForSelector('.vc-c'); await pg.waitForTimeout(400);
    const v = await pg.evaluate(() => ({ leg: (document.querySelector('#vc-leg') || {}).textContent || '', card: document.querySelector('.vc-c').innerText + ' ' + document.querySelector('.vc-c').textContent, sx: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    ck(/14W 22\/4 3T/.test(v.leg) && /from the pivot/i.test(v.leg.replace(/\s+/g, ' ')) , `${T}: VCP legend explains the base code and what risk is measured from`, v.leg.slice(0, 80));
    ck(/pivot to last low [\d.]+%/i.test(v.card) && /last low\s*₹[\d,.]+\s*(close [\d.]+% above|closed below it)/i.test(v.card), `${T}: VCP card labels both distances`, v.card.slice(0, 200));
    ck(v.sx <= 1, `${T}: VCP does not scroll sideways`, v.sx);
    await pg.goto(B + '#/fundamentals'); await pg.waitForSelector('#fd-count'); await pg.waitForTimeout(400);
    ck(await pg.evaluate(() => !document.querySelector('#fd-mc')), `${T}: Fundamentals has a single market-cap filter`);
    await pg.goto(B + '#/alerts'); await pg.waitForSelector('#al-honest');
    ck(/can be missed/i.test(await pg.innerText('#al-honest')), `${T}: Alerts page says a touch can be missed`);
    await ctx.close();
  }
  // 200% zoom of a 1440 desktop = 720 CSS px, no touch
  const ctx = await br.newContext({ viewport: { width: 720, height: 450 } }); const pg = await ctx.newPage(); await pg.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } });
  for (const h of ['', '#/performance', '#/fno', '#/vcp', '#/sources', '#/alerts', '#/s/TCS']) { await pg.goto(B + h); await pg.reload(); await pg.waitForTimeout(1500); const sx = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ck(sx <= 1, `200% zoom ${h || 'home'}: no sideways scroll`, sx); }
  await br.close();
  console.log('checks', pass + fail, 'failed', fail);
})();
