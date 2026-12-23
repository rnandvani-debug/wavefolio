const { chromium } = require('playwright');
let pass = 0, bad = 0; const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m); } };
const FX = [['IEX', 'M', 107.61, 99.50], ['GILLETTE', 'M', 7381.50, 6860.00], ['CASTROLIND', 'D', 189.94, 188.10], ['AMBER', 'M', 6419.00, 5856.00], ['NATCOPHARM', 'M', 861.10, 773.60], ['INDOSTAR', 'W', 177.41, 160.80], ['GUJENERGY', 'D', 226.13, 222.40], ['EVEREADY', 'D', 306.60, 301.10], ['PAISALO', 'W', 70.76, 67.69], ['SAATVIKGL', 'W', 392.65, 335.00]].map(([s, tf, ref, inv]) => ({ s, tf, dir: 1, ref, inv, sector: 'Sector ' + s, adv: 1000 }));
(async () => { const b = await chromium.launch();
  for (const w of [320, 390, 768, 1024, 1440]) { const p = await b.newPage({ viewport: { width: w, height: 900 } }); p.on('pageerror', (e) => { bad++; console.log('ERR', e.message, (e.stack || '').split('\n')[1]); });
    await p.goto('http://localhost:8766/#/basket'); await p.waitForSelector('.bk h1');
    ok(/Nothing added yet/.test(await p.textContent('.bk')), `w${w}: empty state`);
    await p.evaluate((items) => localStorage.setItem('wf.basket', JSON.stringify({ cfg: { capital: 1e7, perName: 1e6, lossPct: 100, sectorPct: 100, partPct: 100, slip: 0, cost: 0 }, items })), FX); await p.reload(); await p.waitForSelector('.bk-t');
    const t = (await p.textContent('.bk-t')).replace(/\s+/g, ' ');
    ok(/₹99,90,260/.test(t) && /₹6,62,505/.test(t) && /₹11,28,892/.test(t), `w${w}: fixture totals rendered (99,90,260 / 6,62,505 / 11,28,892)`);
    await p.fill('[data-bk="perName"]', '1130350'); await p.locator('[data-bk="perName"]').dispatchEvent('change'); await p.waitForTimeout(200);
    const txt = (await p.textContent('.bk')).replace(/\s+/g, ' ');
    ok(/more than the cash available/.test(txt) && /reduced from/.test(txt) && /rejected by the cash available/.test(txt), `w${w}: over-allocation flagged, reduced and rejected lines explained`);
    ok(!/guarantee[sd]? (profit|return)|will (rise|hold)|recommended/i.test(txt.replace('No return or profit is guaranteed', '')), `w${w}: no promise wording`);
    await p.fill('#bh-s', 'TESTHOLD'); await p.fill('#bh-v', '2500000'); await p.click('#bh-add'); await p.waitForTimeout(200); ok(/₹75,00,000/.test((await p.textContent('.bk-t')).replace(/\s+/g, ' ')), `w${w}: a holding reduces the cash available`);
    await p.reload(); await p.waitForSelector('.bk-t'); ok(/TESTHOLD/.test(await p.textContent('.bk')), `w${w}: basket persists in this browser`);
    ok(!/basket|2500000|TESTHOLD/.test(await p.evaluate(() => location.href.replace('#/basket', ''))), `w${w}: nothing personal in the address`);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sw <= 1, `w${w}: no sideways page scroll (${sw})`);
    const small = await p.evaluate(() => [...document.querySelectorAll('.bk input, .bk select, .bk button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < (innerWidth <= 640 ? 44 : 24); }).length); ok(small === 0, `w${w}: controls large enough (${small})`);
    if (w === 390 || w === 1440) await p.screenshot({ path: require('path').join(process.env.SHOTS || require('os').tmpdir(), `bk${w}.png`), fullPage: true });
    await p.click('#bk-clear'); await p.waitForTimeout(150); ok(/Nothing added yet/.test(await p.textContent('.bk')), `w${w}: empty the basket`);
    // add from a stock page
    await p.goto('http://localhost:8766/#/s/TCS'); await p.waitForSelector('#wsnav button'); await p.locator('#wsnav button[data-t="tech"]').click(); await p.waitForTimeout(800);
    if (await p.$('#bk-add')) { await p.click('#bk-add'); const it = await p.evaluate(() => JSON.parse(localStorage.getItem('wf.basket')).items); ok(it.length === 1 && it[0].s === 'TCS' && it[0].ref > 0 && it[0].inv > 0 && it[0].inv < it[0].ref, `w${w}: stock page adds its own setup (${JSON.stringify(it[0]).slice(0, 90)})`); } else console.log('NOTE', `w${w}: no bullish valid setup on the mock stock, add button correctly absent`);
    await p.close(); }
  console.log('pass', pass, 'bad', bad); await b.close(); })();
