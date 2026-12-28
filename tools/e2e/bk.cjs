const { chromium } = require('playwright');
let pass = 0, bad = 0; const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m); } };
const FX = [['IEX', 'M', 107.61, 99.50], ['GILLETTE', 'M', 7381.50, 6860.00], ['CASTROLIND', 'D', 189.94, 188.10], ['AMBER', 'M', 6419.00, 5856.00], ['NATCOPHARM', 'M', 861.10, 773.60], ['INDOSTAR', 'W', 177.41, 160.80], ['GUJENERGY', 'D', 226.13, 222.40], ['EVEREADY', 'D', 306.60, 301.10], ['PAISALO', 'W', 70.76, 67.69], ['SAATVIKGL', 'W', 392.65, 335.00]].map(([s, tf, ref, inv]) => ({ s, tf, dir: 1, ref, inv, sector: 'Sector ' + s, adv: 1000 }));
const ctxNew = async (b, w) => { const p = await b.newPage({ viewport: { width: w, height: 900 } }); p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); }); return p; };
(async () => { const b = await chromium.launch();
  for (const w of [320, 390, 768, 1024, 1440]) { const p = await b.newPage({ viewport: { width: w, height: 900 } }); p.on('pageerror', (e) => { bad++; console.log('ERR', e.message, (e.stack || '').split('\n')[1]); });
    await p.goto('http://localhost:8766/#/basket'); await p.waitForSelector('.bk h1');
    ok(/Nothing added yet/.test(await p.textContent('.bk')), `w${w}: empty state`);
    await p.evaluate((items) => localStorage.setItem('wf.basket', JSON.stringify({ cfg: { capital: 1e7, perName: 1e6, lossPct: 100, sectorPct: 100, partPct: 100, slip: 0, cost: 0 }, items })), FX); await p.reload(); await p.waitForSelector('.bk-t');
    const t = (await p.textContent('.bk')).replace(/\s+/g, ' ');
    ok(/₹99,90,260/.test(t) && /₹6,62,505/.test(t) && /₹11,28,892/.test(t), `w${w}: fixture totals rendered (99,90,260 / 6,62,505 / 11,28,892)`);
    await p.fill('[data-bk="perName"]', '1130350'); await p.locator('[data-bk="perName"]').dispatchEvent('change'); await p.waitForTimeout(200);
    const txt = (await p.textContent('.bk')).replace(/\s+/g, ' ');
    ok(/more than the cash available/.test(txt) && /reduced from/.test(txt) && /rejected by the cash available/.test(txt), `w${w}: over-allocation flagged, reduced and rejected lines explained`);
    ok(!/guarantee[sd]? (profit|return)|will (rise|hold)|recommended/i.test(txt.replace('No return or profit is guaranteed', '')), `w${w}: no promise wording`);
    // reported defect (24 Dec): Rs 1 crore capital, Rs 95 lakh held, nothing proposed -> every loss row showed zero
    { const q = await ctxNew(b, w); await q.goto('http://localhost:8766/#/basket'); await q.waitForSelector('.bk h1');
      await q.evaluate(() => localStorage.setItem('wf.basket', JSON.stringify({ cfg: { capital: 1e7 }, items: [], holdings: [{ s: 'HELDONLY', value: 9500000, sector: '' }] }))); await q.reload(); await q.waitForSelector('.bk-r');
      const row = async (id) => (await q.locator(id + ' td').allTextContents()).map((x) => x.replace(/\s+/g, ' ').trim());
      const inv = await row('#bk-r-inv'), bey = await row('#bk-r-bey'), nof = await row('#bk-r-nof');
      ok(/Unknown/.test(inv[1]) && /Unknown/.test(inv[3]) && /Unknown/.test(bey[1]) && /Unknown/.test(bey[3]), `w${w}: holdings without an invalidation show Unknown for existing and whole-portfolio loss (${inv[1]} | ${inv[3]})`);
      ok(!/₹0\b/.test(inv[1] + inv[3] + bey[1] + bey[3]), `w${w}: unknown risk is never shown as zero`);
      ok(/₹95,00,000/.test(nof[1]) && /₹95,00,000/.test(nof[3]), `w${w}: a total loss of the holdings is shown (${nof[1]})`);
      ok(/Existing portfolio risk unknown — assessment incomplete/.test(await q.textContent('#bk-exunk')), `w${w}: the incomplete-assessment banner is shown`);
      ok(/95(\.0)?% of capital/.test(await q.textContent('.bk-t')) && /₹5,00,000/.test(await q.textContent('.bk-t')), `w${w}: 95% exposure and Rs 5 lakh cash still shown`);
      ok(/Unknown for at least one position/.test(await q.textContent('#bk-div')), `w${w}: unknown sector is not counted as diversification`);
      // the same holding with quantity, price, invalidation and stress: 9,500 x 1,000; invalidation 900 -> 9,50,000; stress 20% -> 19,00,000
      await q.evaluate(() => localStorage.setItem('wf.basket', JSON.stringify({ cfg: { capital: 1e7, slip: 0, cost: 0 }, items: [], holdings: [{ s: 'HELDONLY', qty: 9500, price: 1000, avg: 800, inv: 900, stressPct: 20, sector: 'Test', adv: 400 }] }))); await q.reload(); await q.waitForSelector('.bk-r');
      const inv2 = await row('#bk-r-inv'), str2 = await row('#bk-r-str');
      ok(/₹9,50,000/.test(inv2[1]) && /₹9,50,000/.test(inv2[3]) && /₹0/.test(inv2[2]), `w${w}: known existing loss 9,50,000 shown in existing and whole portfolio, proposed 0 (${inv2.slice(1).join(' | ')})`);
      ok(/₹19,00,000/.test(str2[1]), `w${w}: user stress loss 19,00,000`); ok(!(await q.$('#bk-exunk')), `w${w}: banner gone once the risk is known`);
      ok(/already above your per-stock limit/.test(await q.textContent('.bk')), `w${w}: existing position over the per-stock limit is warned about`);
      // exit days: 95,00,000 / (400 crore x 5%) = 0.0475 -> shown as 0.05, never 0
      ok(/0\.05/.test(await q.textContent('.bk')), `w${w}: partial exit days shown with precision`);
      await q.evaluate(() => { const b = JSON.parse(localStorage.getItem('wf.basket')); b.holdings[0].qty = 10; b.holdings[0].adv = 4000; localStorage.setItem('wf.basket', JSON.stringify(b)); }); await q.reload(); await q.waitForSelector('.bk-r');
      ok(/under 0\.01/.test(await q.textContent('.bk')), `w${w}: a tiny positive exit time reads "under 0.01", not 0`);
      // the form: quantity + price + invalidation
      await q.fill('#bh-s', 'FORMCO'); await q.fill('#bh-q', '100'); await q.fill('#bh-p', '250'); await q.fill('#bh-i', '225'); await q.fill('#bh-st', '10'); await q.click('#bh-add'); await q.waitForTimeout(250);
      const h = await q.evaluate(() => JSON.parse(localStorage.getItem('wf.basket')).holdings[1]); ok(h && h.qty === 100 && h.price === 250 && h.inv === 225 && h.stressPct === 10, `w${w}: form stores quantity, price, invalidation and stress`);
      const sw2 = await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sw2 <= 1, `w${w}: no sideways page scroll with holdings (${sw2})`);
      if (w === 390) await q.screenshot({ path: require('path').join(process.env.SHOTS || require('os').tmpdir(), 'bkh390.png'), fullPage: true });
      await q.close(); }
    await p.fill('#bh-s', 'TESTHOLD'); await p.fill('#bh-v', '2500000'); await p.click('#bh-add'); await p.waitForTimeout(200); ok(/₹75,00,000/.test((await p.textContent('.bk-t')).replace(/\s+/g, ' ')), `w${w}: a holding reduces the cash available`);
    await p.reload(); await p.waitForSelector('.bk-t'); ok(/TESTHOLD/.test(await p.textContent('.bk')), `w${w}: basket persists in this browser`);
    ok(!/basket|2500000|TESTHOLD/.test(await p.evaluate(() => location.href.replace('#/basket', ''))), `w${w}: nothing personal in the address`);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sw <= 1, `w${w}: no sideways page scroll (${sw})`);
    // rounded to 0.01 px: the browser reports a 44 px control as 43.99994 when its row sits at a fractional position
    const small = await p.evaluate(() => [...document.querySelectorAll('.bk input, .bk select, .bk button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && Math.round(r.height * 100) / 100 < (innerWidth <= 640 ? 44 : 24); }).length); ok(small === 0, `w${w}: controls large enough (${small})`);
    if (w === 390 || w === 1440) await p.screenshot({ path: require('path').join(process.env.SHOTS || require('os').tmpdir(), `bk${w}.png`), fullPage: true });
    await p.click('#bk-clear'); await p.waitForTimeout(150); ok(/Nothing added yet/.test(await p.textContent('.bk')), `w${w}: empty the basket`);
    // add from a stock page
    await p.goto('http://localhost:8766/#/s/TCS'); await p.waitForSelector('#wsnav button'); await p.locator('#wsnav button[data-t="tech"]').click(); await p.waitForTimeout(800);
    if (await p.$('#bk-add')) { await p.click('#bk-add'); const it = await p.evaluate(() => JSON.parse(localStorage.getItem('wf.basket')).items); ok(it.length === 1 && it[0].s === 'TCS' && it[0].ref > 0 && it[0].inv > 0 && it[0].inv < it[0].ref, `w${w}: stock page adds its own setup (${JSON.stringify(it[0]).slice(0, 90)})`); } else console.log('NOTE', `w${w}: no bullish valid setup on the mock stock, add button correctly absent`);
    await p.close(); }
  console.log('pass', pass, 'bad', bad); await b.close(); })();
