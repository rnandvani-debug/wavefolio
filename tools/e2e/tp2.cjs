const { chromium } = require('playwright');
let pass = 0, bad = 0; const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m); } };
(async () => { const b = await chromium.launch();
  for (const w of [390, 1440]) { const p = await b.newPage({ viewport: { width: w, height: 900 } }); p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
    await p.goto('http://localhost:8766/#/top'); await p.waitForSelector('#tp-count'); await p.waitForTimeout(600); if (await p.locator('#tp-tools:not([open])').count()) await p.click('#tp-tools > summary');
    const read = () => p.evaluate(() => [...document.querySelectorAll('#tp-list .tpc')].map((c) => ({ tf: c.dataset.tf, t: c.innerText.replace(/\s+/g, ' ') })));
    let cs = await read(); ok(cs.length > 0, `w${w}: default list has rows (${cs.length})`);
    const nets = cs.map((c) => +(c.t.match(/([\d.]+) net/) || [])[1]); ok(nets.every((n) => n >= 1), `w${w}: default list holds only net reward to risk of 1 or more (${nets.join(', ')})`);
    for (const k of ['D', 'W', 'M']) { await p.click(`[data-ttf="${k}"]`); await p.waitForTimeout(400); cs = await read(); ok(cs.every((c) => c.tf === k), `w${w}: ${k} leaderboard shows only ${k} setups (${cs.length})`); ok((await p.getAttribute(`[data-ttf="${k}"]`, 'aria-pressed')) === 'true', `w${w}: ${k} button marked as chosen`); }
    await p.click('[data-ttf=""]'); await p.waitForTimeout(400); cs = await read(); ok(new Set(cs.map((c) => c.tf)).size >= 1 && cs.length > 0, `w${w}: all charts restored`);
    ok(/not a probability/.test(await p.textContent('#app')), `w${w}: score described as not a probability`);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sw <= 1, `w${w}: no sideways scroll (${sw})`);
    await p.close(); }
  console.log('pass', pass, 'bad', bad); await b.close(); })();
