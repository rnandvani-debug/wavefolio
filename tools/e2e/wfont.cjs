// Fallback fonts: a phone without the theme's fonts (for example Georgia on Android) draws wider letters.
// Every section must still fit a 320px and 360px screen with a wide fallback font. Found on 24 Dec 2026 when the
// automatic check ran on a machine with different fonts and the F&O sort box pushed the page 3px sideways.
const { chromium } = require('playwright');
const B = 'http://localhost:' + (process.env.PORT || 8766) + '/';
const R = []; let bad = 0; const ck = (cond, name, extra) => { R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra != null && !cond ? ' :: ' + extra : '')); if (!cond) bad++; };
const ROUTES = ['#/', '#/top', '#/ema', '#/vcp', '#/fno', '#/indices', '#/commodities', '#/fundamentals', '#/performance', '#/watchlist', '#/alerts', '#/basket', '#/learn', '#/about', '#/sources'];
(async () => {
  const b = await chromium.launch();
  for (const font of ['DejaVu Serif', 'serif']) for (const w of [320, 360]) {
    const pg = await b.newPage({ viewport: { width: w, height: 700 } }); await pg.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } });
    await pg.addInitScript(() => { localStorage.setItem('wf-theme', 'paper'); });
    for (const r of ROUTES) {
      await pg.goto(B + r); await pg.waitForTimeout(700);
      await pg.addStyleTag({ content: `body, body * { font-family: ${font === 'serif' ? 'serif' : '"' + font + '"'} !important; }` }); await pg.waitForTimeout(250);
      const o = await pg.evaluate(() => { const W = document.documentElement.clientWidth; const sx = document.documentElement.scrollWidth - W;
        const who = sx > 1 ? [...document.querySelectorAll('#app *, header *')].filter((e) => { if (!e.checkVisibility()) return false; const q = e.getBoundingClientRect(); if (!(q.right > W + 1 && q.width > 0)) return false; for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(p).overflowX)) return false; return true; }).slice(-2).map((e) => e.tagName + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().right)) : [];
        return { sx, who }; });
      ck(o.sx <= 1, `${font} ${w}px ${r}: page does not scroll sideways`, o.sx + ' ' + o.who.join(' | '));
    }
    await pg.close();
  }
  console.log(R.join('\n')); console.log('checks', R.length, 'failed', bad); await b.close();
})();
