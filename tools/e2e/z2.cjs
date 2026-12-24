// 200% zoom: a browser at 200% lays the page out at half the CSS width. 1440, 1024 and 768 at 200% are 720, 512 and 384 CSS px.
const { chromium } = require('playwright');
let pass = 0, bad = 0; const ok = (c, m) => { if (c) { pass++; } else { bad++; console.log('FAIL', m); } };
const ROUTES = ['', 'top', 'ema', 'vcp', 'fno', 'fundamentals', 'performance', 'watchlist', 'alerts', 'basket', 'learn', 'about', 'sources', 'indices', 's/TCS'];
(async () => { const b = await chromium.launch();
  for (const [w, name] of [[720, '1440 at 200%'], [512, '1024 at 200%'], [384, '768 at 200%']]) { const ctx = await b.newContext({ viewport: { width: w, height: 450 }, deviceScaleFactor: 2 }); const p = await ctx.newPage(); await p.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    for (const r of ROUTES) { await p.goto('http://localhost:8766/#/' + r); await p.waitForTimeout(r.startsWith('s/') ? 1800 : 900);
      const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth - document.documentElement.clientWidth, h1: !!document.querySelector('#app h1, #app .sym, #app h2'), len: document.querySelector('#app').innerText.length,
        clip: [...document.querySelectorAll('#app button, #app .tag, #app h1')].filter((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && (!e.checkVisibility || e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true, contentVisibilityAuto: true })) && (q.right > innerWidth + 2 || q.left < -2) && !e.closest('.tablewrap, .seg, [role="region"], .chips, #wsnav, .tabs, #tabs'); }).length }));
      ok(m.sw <= 1, `${name} /${r}: sideways page scroll ${m.sw}px`); ok(m.len > 80, `${name} /${r}: page has content`); ok(m.clip === 0, `${name} /${r}: ${m.clip} controls cut off at the edge`); }
    await p.goto('http://localhost:8766/#/'); await p.waitForTimeout(900);
    for (const id of ['dd-scan', 'dd-filter']) { const t = p.locator('#' + id + ' > summary, #' + id + ' > button').first(); if (!(await t.count())) continue; await t.click(); await p.waitForTimeout(300);
      const r = await p.evaluate((i) => { const d = document.querySelector('#' + i + ' .ddp'); if (!d) return null; const q = d.getBoundingClientRect(); return { l: q.left, r: q.right, w: innerWidth, vis: d.checkVisibility ? d.checkVisibility() : true }; }, id);
      ok(r && r.vis && r.l >= -1 && r.r <= r.w + 1, `${name}: ${id} opened panel fits the screen ${JSON.stringify(r)}`); await p.keyboard.press('Escape'); await t.click().catch(() => {}); await p.waitForTimeout(150); }
    ok(errs.length === 0, `${name}: script errors ${errs.slice(0, 3).join(' | ')}`); await ctx.close(); }
  console.log('pass', pass, 'bad', bad); await b.close(); })();
