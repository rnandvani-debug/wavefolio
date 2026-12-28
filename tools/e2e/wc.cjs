const { chromium } = require('playwright');
let pass = 0, bad = 0; const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m); } };
(async () => { const b = await chromium.launch();
  for (const w of [360, 390, 768, 1440]) for (const sym of ['TCS', 'RELIANCE', 'HDFCBANK']) {
    const p = await b.newPage({ viewport: { width: w, height: 900 } }); p.on('pageerror', (e) => { bad++; console.log('ERR', sym, w, e.message, (e.stack || '').split('\n')[1]); });
    const T = `${sym}@${w}`;
    await p.goto('http://localhost:8766/#/s/' + sym); await p.waitForSelector('#wsnav button'); await p.waitForTimeout(700);
    await p.locator('#wsnav button[data-t="ov"]').click(); await p.waitForTimeout(200);
    const ovt = await p.textContent('#wc-ov'); ok(/Wave checks/.test(ovt), T + ' overview summary present'); ok(!/probab(?!ility of profit|ility\b)/i.test(ovt) || /not a probability/.test(ovt), T + ' overview makes no probability claim');
    const verdict0 = await p.evaluate(() => (document.querySelector('#verdict') || document.querySelector('.verdict') || { innerText: '' }).innerText);
    await p.locator('#wsnav button[data-t="tech"]').click(); await p.waitForSelector('#winsp h3'); await p.waitForTimeout(700);
    const has = await p.$('#wcourse');
    const pv = await p.evaluate(() => [...document.querySelectorAll('#pivots tr')].slice(1).map((r) => r.innerText).join('|'));
    if (!has) { ok(/Unavailable|no count/i.test(await p.textContent('#wc-ov')), T + ' no count: stated as unavailable'); await p.close(); continue; }
    const t0 = await p.textContent('#wcourse');
    ok(/Filter this count/.test(t0) && /Find alternatives/.test(t0), T + ' two separate actions');
    ok(/No minimum applied/.test(t0), T + ' default is no minimum');
    ok(/Research tool only\. Not investment advice\./.test(t0), T + ' disclaimer');
    ok(!/win probability|will hold|guaranteed (?!\.)/i.test(t0.replace('No return or profit is guaranteed', '')), T + ' no promise wording');
    const pins0 = await p.evaluate(() => [...document.querySelectorAll('#wcourse table')][0].innerText);
    await p.selectOption('#wc-min', '3'); await p.waitForTimeout(200);
    const t3 = await p.textContent('#wc-fres'); ok(/positional filter|preview filter: (yes|no)/.test(t3), T + ' minimum 3 gives a duration match line: ' + t3.slice(0, 60));
    ok(pins0 === await p.evaluate(() => [...document.querySelectorAll('#wcourse table')][0].innerText), T + ' filter leaves pivots unchanged');
    ok(pv === await p.evaluate(() => [...document.querySelectorAll('#pivots tr')].slice(1).map((r) => r.innerText).join('|')), T + ' chart count unchanged by filter');
    await p.selectOption('#wc-min', '-1'); await p.waitForTimeout(150); ok(!!(await p.$('#wc-cus')), T + ' custom box appears');
    await p.fill('#wc-cus', '7'); await p.locator('#wc-cus').dispatchEvent('change'); await p.waitForTimeout(150); ok(/7 sessions|positional filter|preview filter/.test(await p.textContent('#wc-fres')), T + ' custom minimum applied');
    await p.locator('#wsnav button[data-t="ov"]').click(); await p.waitForTimeout(150); ok(/Preview minimum 7/.test(await p.textContent('#wc-ov')), T + ' overview shows the preview minimum'); await p.locator('#wsnav button[data-t="tech"]').click(); await p.waitForSelector('#wcourse'); await p.waitForTimeout(500);
    const cfg0 = await p.evaluate(() => window.NeoWave.config().duration);
    await p.locator('#wc-find').click(); await p.waitForSelector('#wc-alts', { timeout: 20000 });
    const al = await p.evaluate(() => ({ n: document.querySelectorAll('#wc-alts tbody tr').length, first: document.querySelector('#wc-alts tbody tr').innerText, cfg: window.NeoWave.config().duration }));
    ok(al.n >= 1 && /Selected count/.test(al.first), T + ' alternatives list starts with the selected count (' + al.n + ' rows)'); ok(al.cfg === cfg0, T + ' engine setting restored after search');
    ok(pv === await p.evaluate(() => [...document.querySelectorAll('#pivots tr')].slice(1).map((r) => r.innerText).join('|')), T + ' search does not replace the selected count');
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sw <= 1, T + ' no sideways page scroll (' + sw + ')');
    const clip = await p.evaluate(() => [...document.querySelectorAll('#wcourse *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > document.documentElement.clientWidth + 1 && !e.closest('.tablewrap'); }).length); ok(clip === 0, T + ' nothing spills outside the page (' + clip + ')');
    const small = await p.evaluate(() => [...document.querySelectorAll('#wcourse select, #wcourse button, #wcourse input[type=number]')].filter((e) => Math.round(e.getBoundingClientRect().height * 100) / 100 < (innerWidth <= 640 ? 44 : 30)).length); ok(small === 0, T + ' controls large enough (' + small + ')');
    // weekly: preview is not applied automatically
    await p.locator('#tabs button[data-t="1wk"]').click(); await p.waitForTimeout(700);
    if (await p.$('#wcourse')) { ok(/No minimum applied/.test(await p.textContent('#wc-fres')), T + ' weekly: minimum not applied automatically'); ok(!!(await p.$('#wc-wk')), T + ' weekly: separate opt-in shown'); }
    await p.locator('#tabs button[data-t="1d"]').click(); await p.waitForTimeout(500);
    if (sym === 'TCS') { await p.locator('#wcourse').scrollIntoViewIfNeeded(); await p.screenshot({ path: require('path').join(process.env.SHOTS || require('os').tmpdir(), `wc${w}.png`), fullPage: false }); const h = await p.$('#wcourse'); await h.screenshot({ path: require('path').join(process.env.SHOTS || require('os').tmpdir(), `wc${w}-full.png`) }); }
    await p.close(); }
  console.log('pass', pass, 'bad', bad); await b.close(); })();
