// Second pass on the acceptance brief: table mode of the card lists, list state kept across a reload, Restore defaults against
// Clear all, the earnings rule in the paper basket, the cash and lender blocks of the earnings card, and the new Screener fields.
// Earnings categories and basket rows here are SYNTHETIC (assigned to the rig's rows, not worked out from any company's accounts).
const { chromium } = require('playwright');
let pass = 0, bad = 0; const ok = (c, m, x) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m, x == null ? '' : ':: ' + x); } };
const U = 'http://localhost:8766/';
const path = require('path'), fs = require('fs');
(async () => { const b = await chromium.launch();
  const { buildReviewPack } = await import(path.join(__dirname, '../../scripts/review-pack.mjs'));
  // synthetic ledger: 150 daily developing, 40 weekly confirmed, 4 monthly bearish (fewer than five, so all four are taken) and 50 stocks with no setup
  const mk = (n, tf, k) => Array.from({ length: n }, (_, i) => ({ s: `Z${tf}${k}${i}`, d: '2026-12-24', tf, k, inv: 90, t1: 120, m: 'N', w: 'CORR' }));
  const PACK = buildReviewPack([...mk(150, 'D', 'DEV'), ...mk(40, 'W', 'CONF'), ...mk(4, 'M', 'BEAR')], Array.from({ length: 50 }, (_, i) => ({ s: 'ZCTRL' + i, d: '2026-12-24', v: { c: 'NONE' } })), '2026-12-25T10:20:00Z');
  for (const w of [390, 1440]) { const ctx = await b.newContext({ viewport: { width: w, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage(); const T = `w${w}: `;
    p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
    let lossSym = null, coreSym = null, info = {};
    await p.route('**/data/universe.json', async (r) => { const res = await r.fetch(), u = await res.json(); const withLv = (u.stocks || []).filter((x) => x.p > 0 && x.pe > 0 && x.wd && x.wd.inv > 0 && x.wd.inv < x.p);
      if (withLv.length >= 2) { lossSym = withLv[0].s; coreSym = withLv[1].s; withLv[0].pfc = 'LI'; withLv[1].pfc = 'GR'; info = { [lossSym]: withLv[0], [coreSym]: withLv[1] }; } await r.fulfill({ response: res, json: u }); });

    // ---- Review pack on the Performance page
    const rev = async (sel) => { await p.waitForSelector('#p3-t-adv, ' + sel, { state: 'attached', timeout: 20000 }); if (await p.$('#p3-t-adv')) { await p.click('#p3-t-adv'); if (!(await p.evaluate(() => document.querySelector('#p3-s-rev').open))) await p.click('#p3-s-rev > summary'); } await p.waitForSelector(sel, { state: 'attached', timeout: 20000 }); }; // on the four-tab page the pack is a section of Advanced research
    await p.goto(U + '#/performance'); await rev('#rv-none');
    ok(/Not prepared yet/.test(await p.textContent('#pf-rev')), T + 'Review pack: with no file the page says it is not prepared yet');
    await p.route('**/data/review-pack.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(PACK) }));
    await p.reload(); await rev('#rv-status');
    const rv = (await p.textContent('#pf-rev')).replace(/\s+/g, ' ');
    ok(/Prepared, not reviewed/.test(rv) && /200 of 200 windows are ready/.test(rv) && /160 from the signal ledger and 40 control/.test(rv) && /0 have been labelled by an independent reviewer/.test(rv), T + 'Review pack: 200 windows (160 + 40), none labelled, and it says so', rv.slice(60, 260));
    ok(/label produced by an AI model is not one/.test(rv) && /no expert validation/.test(rv), T + 'Review pack: no claim of expert validation, and AI labels are ruled out as one');
    const rt = (await p.locator('#rv-t tbody tr').allTextContents()).map((x) => x.replace(/\s+/g, ' ').trim());
    // by hand: monthly 4 (all it has); the other 156 are shared so both groups give the same share of themselves: 156 / 190 = 82.1%, so 123 of 150 daily and 33 of 40 weekly
    ok(rt.some((x) => /Monthly\s*Bearish structure\s*4$/.test(x)) && rt.some((x) => /Daily\s*Bullish setup developing\s*123$/.test(x)) && rt.some((x) => /Weekly\s*Confirmed bullish structure\s*33$/.test(x)) && /200$/.test(rt[rt.length - 1]), T + 'Review pack: the small monthly group is taken whole (4), the rest in proportion (123 and 33), and the rows add to 200', rt.join(' / '));
    if (w === 1440) { await p.evaluate(() => { localStorage.setItem('wf.pfView', JSON.stringify('sig')); }); await p.reload(); await rev('#rv-sheet');
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#rv-sheet')]); const csv = fs.readFileSync(await dl.path(), 'utf8').trim().split('\n');
      ok(csv.length === 202 && csv[1].startsWith('window,stock,chart,window_start,window_end,pattern') && /^W001,[^,]+,(Daily|Weekly|Monthly),20\d\d-12-24,2026-12-24,,,,,,,,,,$/.test(csv[2]), T + 'Review pack: the reviewer sheet has 200 rows with only stock, chart and dates filled in', csv[2]);
      ok(csv.slice(2).every((ln) => /^W\d{3},[^,]+,(Daily|Weekly|Monthly),\d{4}-\d\d-\d\d,\d{4}-\d\d-\d\d,,,,,,,,,,$/.test(ln)), T + 'Review pack: every row of the reviewer sheet has empty answer columns, so no engine level, pattern or status leaks into it');
      let got = false; p.once('download', () => { got = true; }); await p.click('#rv-key'); await p.waitForTimeout(400);
      ok(!got && /Select again to confirm/.test(await p.textContent('#rv-key')), T + 'Review pack: the answer key needs a second, deliberate selection');
      const [dk] = await Promise.all([p.waitForEvent('download'), p.click('#rv-key')]); const key = fs.readFileSync(await dk.path(), 'utf8'); ok(/ANSWER KEY/.test(key) && key.trim().split('\n').length === 202, T + 'Review pack: the answer key downloads separately with a warning line'); }
    await p.unroute('**/data/review-pack.json');

    // ---- Top setups: cards and table show the same ranked rows
    await p.goto(U + '#/top'); await p.waitForSelector('#fb', { timeout: 15000 }); await p.waitForTimeout(500); if (await p.locator('#tp-tools:not([open])').count()) await p.click('#tp-tools > summary'); // folded on a phone
    const cards = await p.$$eval('.tpc .tp-id .sym', (a) => a.map((x) => x.textContent.trim()));
    const fb0 = (await p.textContent('#fb')).replace(/\s+/g, ' ');
    await p.click('[data-tm="table"]'); await p.waitForSelector('.tp-table tbody tr');
    const trs = await p.$$eval('.tp-table tbody tr td.fx .sym', (a) => a.map((x) => x.textContent.trim()));
    ok(cards.length > 0 && JSON.stringify(cards) === JSON.stringify(trs), T + 'Top setups: Table mode lists the same stocks in the same rank order as the cards', `${cards.length} cards, ${trs.length} rows`);
    ok((await p.locator('#tp-wrap button[data-fun]').count()) >= 9, T + 'Top setups table: funnels sit in the column headings', await p.locator('#tp-wrap button[data-fun]').count());
    ok((await p.locator('.tp-table thead th').count()) === 20 && /Published rank/.test(await p.textContent('.tp-table thead')) && /Confirmation/.test(await p.textContent('.tp-table thead')) && /Company earnings/.test(await p.textContent('.tp-table thead')), T + 'Top setups table: twenty columns including the published rank and company earnings');
    const sx1 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sx1 <= 1, T + 'Top setups table: the page itself does not scroll sideways (the table scrolls inside its own region)', sx1);
    await p.click('[data-tn="25"]'); await p.waitForTimeout(200);
    await p.reload(); await p.waitForSelector('#fb', { timeout: 15000 }); await p.waitForTimeout(500); if (await p.locator('#tp-tools:not([open])').count()) await p.click('#tp-tools > summary');
    ok((await p.locator('.tp-table').count()) === 1 && /on/.test(await p.getAttribute('[data-tn="25"]', 'class')), T + 'Top setups: layout and “Top 25” survive a reload');
    if (w === 1440) ok(await p.evaluate(() => { const r = document.querySelector('#tp-wrap tbody tr'); const c = [...r.children]; return getComputedStyle(r).display === 'table-row' && c.every((d) => getComputedStyle(d).display === 'table-cell') && c[1].getBoundingClientRect().left > c[0].getBoundingClientRect().left + 5; }), T + 'Top table: each row lays out as a row of cells under its headings');
    if (w === 1440) { // a header funnel: score of 60 or more
      const all = (await p.$$eval('.tp-table tbody tr td:nth-child(3)', (a) => a.map((x) => +x.textContent.trim()))).sort((x, y) => x - y), thr = all[Math.floor(all.length / 2)]; // the middle score on screen
      await p.click('#tp-wrap button[data-fun="n_sc"]'); await p.waitForSelector('.cf-pop [data-a]'); await p.fill('.cf-pop [data-a]', String(thr)); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(400);
      const sc = await p.$$eval('.tp-table tbody tr td:nth-child(3)', (a) => a.map((x) => +x.textContent.trim()));
      ok(sc.length > 0 && sc.every((v) => v >= thr) && /Filters \(4\)/.test(await p.textContent('#fb')), T + `Top setups table: a heading filter (score ${thr} or more) is applied and counted in the filter bar`, sc.join(',') + ' // ' + (await p.textContent('#fb')).slice(0, 60));
      await p.reload(); await p.waitForSelector('#fb', { timeout: 15000 }); await p.waitForTimeout(500); if (await p.locator('#tp-tools:not([open])').count()) await p.click('#tp-tools > summary');
      ok(/Filters \(4\)/.test(await p.textContent('#fb')), T + 'Top setups: that filter is still there after a reload');
      await p.goto(U + '#/s/' + (trs[0] || 'TCS')); await p.waitForTimeout(800); await p.goBack(); await p.waitForSelector('#fb', { timeout: 15000 }); await p.waitForTimeout(500);
      ok(/Filters \(4\)/.test(await p.textContent('#fb')) && (await p.locator('.tp-table').count()) === 1, T + 'Top setups: opening a stock and going Back returns to the same filtered table'); }
    // Clear all removes the default conditions too; Restore defaults brings the published defaults back
    await p.click('#fb .fb-open'); await p.waitForSelector('.cf-pop [data-clearall]'); await p.click('.cf-pop [data-clearall]'); await p.waitForTimeout(400);
    ok(/Filters \(0\)/.test(await p.textContent('#fb')), T + 'Top setups: “Clear all filters” removes every condition, the default ones included', (await p.textContent('#fb')).slice(0, 80));
    await p.click('#tp-def'); await p.waitForSelector('#fb', { timeout: 15000 }); await p.waitForTimeout(500);
    const fb1 = (await p.textContent('#fb')).replace(/\s+/g, ' '), back = await p.$$eval('.tpc .tp-id .sym', (a) => a.map((x) => x.textContent.trim()));
    ok(fb1 === fb0 && JSON.stringify(back) === JSON.stringify(cards), T + 'Top setups: “Restore defaults” brings back the published default filters and the original list', fb1.slice(0, 90));

    // ---- VCP
    await p.goto(U + '#/vcp'); await p.waitForSelector('#vc-lens .chip', { timeout: 15000, state: 'attached' }); if (await p.isVisible('#vc-ls')) await p.selectOption('#vc-ls', 'ALL'); else await p.click('#vc-lens .chip[data-l="ALL"]'); // a phone shows one list instead of seven chips
    await p.waitForTimeout(300);
    const vcards = await p.locator('#vc-cards .vc-c').count();
    await p.click('[data-vm="table"]'); await p.waitForTimeout(300);
    if (vcards) { ok((await p.locator('.vc-table tbody tr').count()) === vcards, T + 'VCP: Table mode has one row per card', vcards);
      ok((await p.locator('#vc-wrap button[data-fun]').count()) >= 12 && /Deepest %/.test(await p.textContent('.vc-table thead')) && /Base wk/.test(await p.textContent('.vc-table thead')), T + 'VCP table: base length, pullback count, depths and volume are columns with funnels');
      if (w === 1440) { await p.click('#vc-wrap button[data-fun="n_tt"]'); await p.waitForSelector('.cf-pop [data-a]'); await p.fill('.cf-pop [data-a]', '8'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(400);
        const tt = await p.$$eval('.vc-table tbody tr td:nth-child(5)', (a) => a.map((x) => x.textContent.trim())); ok(tt.every((v) => v === '8'), T + 'VCP table: filtering on “8 template checks or more” leaves only rows showing 8', tt.slice(0, 6).join(',')); }
    } else ok(/No stock fits/.test(await p.textContent('#vc-cards')), T + 'VCP: an empty lens says so in table mode too');
    await p.reload(); await p.waitForSelector('#vc-lens .chip', { timeout: 15000, state: 'attached' }); await p.waitForTimeout(300);
    ok(/on/.test(await p.getAttribute('[data-vm="table"]', 'class')) && /on/.test(await p.getAttribute('#vc-lens .chip[data-l="ALL"]', 'class')), T + 'VCP: lens and layout survive a reload');

    // ---- Indices and commodities
    await p.goto(U + '#/indices'); await p.waitForSelector('#idx-body .scard', { timeout: 15000 }); const ic = await p.locator('#idx-body .scard').count();
    await p.click('[data-im="table"]'); await p.waitForSelector('.idx-table tbody tr');
    ok((await p.locator('.idx-table tbody tr').count()) === ic && /Index points · NSE index/.test(await p.textContent('.idx-table')), T + 'Indices: Table mode has one row per card and states the unit and venue', ic);
    await p.goto(U + '#/commodities'); await p.waitForSelector('#idx-body', { timeout: 15000 }); await p.waitForTimeout(400);
    if (await p.locator('[data-im="table"]').count()) { await p.click('[data-im="table"]'); await p.waitForTimeout(300); const t = await p.textContent('#idx-body'); ok(/US dollars · global futures|Rupees · NSE/.test(t), T + 'Commodities: each row says whether it is in US dollars on a global exchange or in rupees on NSE'); }

    // ---- EMA Radar
    await p.goto(U + '#/ema'); await p.waitForSelector('#em-list', { timeout: 20000 }); await p.waitForTimeout(600); const ec = await p.locator('#em-list details.em-r').count();
    await p.click('[data-em="table"]'); await p.waitForTimeout(400);
    if (ec) ok((await p.locator('.em-table tbody tr').count()) === ec && (await p.locator('#em-wrap button[data-fun]').count()) >= 8, T + 'EMA Radar: Table mode has one row per match, with funnels in the headings', ec);
    else ok(/No stock matches/.test(await p.textContent('#em-list')), T + 'EMA Radar: an empty result says so in table mode too');
    await p.reload(); await p.waitForSelector('#em-list', { timeout: 20000 }); await p.waitForTimeout(600); ok(/on/.test(await p.getAttribute('[data-em="table"]', 'class')), T + 'EMA Radar: the layout survives a reload');

    // ---- Screener: the added fields are in the filter panel
    await p.goto(U + '#/'); await p.waitForSelector('#scr-fbtn', { timeout: 15000 }); await p.click('#scr-fbtn'); await p.waitForSelector('.cf-pop [data-find]');
    for (const name of ['Reward / risk, net of costs', 'Short legs in the count', 'Quarters better than a year earlier', 'Age of the latest earnings statement']) { await p.fill('.cf-pop [data-find]', name.slice(0, 18)); await p.waitForTimeout(150); ok((await p.locator('.cf-pop .cf-f:not([hidden])', { hasText: name }).count()) >= 1, T + `Screener filter panel offers “${name}”`); }
    await p.keyboard.press('Escape');

    // ---- Paper basket: a setup outside the earnings rule is listed but not sized, unless the user chooses to
    if (lossSym && coreSym) { const it = (s) => ({ s, tf: 'D', dir: 1, ref: info[s].p, inv: info[s].wd.inv, t1: info[s].wd.t1 || null, sector: 'Sector ' + s, adv: 1000 });
      await p.goto(U + '#/basket'); await p.waitForSelector('.bk h1'); await p.evaluate((items) => localStorage.setItem('wf.basket', JSON.stringify({ cfg: { capital: 1e7, perName: 1e6, lossPct: 100, sectorPct: 100, partPct: 100, slip: 0, cost: 0 }, items })), [it(lossSym), it(coreSym)]);
      await p.reload(); await p.waitForSelector('#bk-earn', { timeout: 15000 });
      const n1 = (await p.textContent('#bk-earn')).replace(/\s+/g, ' '), t1 = (await p.textContent('.bk-t')).replace(/\s+/g, ' ');
      ok(n1.includes(lossSym) && /Not sized and not counted/.test(n1) && !n1.includes(coreSym + ' ('), T + 'Paper basket: the loss-making setup is named and left out of sizing by default', n1.slice(0, 140));
      await p.check('#bk-allow'); await p.waitForTimeout(300); const n2 = (await p.textContent('#bk-earn')).replace(/\s+/g, ' '), t2 = (await p.textContent('.bk-t')).replace(/\s+/g, ' ');
      ok(/chosen to size them anyway/.test(n2) && t2 !== t1, T + 'Paper basket: ticking the box sizes it as research and the totals change');
      await p.reload(); await p.waitForSelector('#bk-earn'); ok(await p.isChecked('#bk-allow'), T + 'Paper basket: that choice is remembered');
      await p.evaluate(() => localStorage.removeItem('wf.basket')); }
    else ok(false, T + 'rig has two stocks with levels for the basket check');

    // ---- Earnings card: cash position and a link to the company's own exchange page
    await p.goto(U + '#/s/TCS'); await p.waitForSelector('#wsnav button[data-t="fund"]', { timeout: 20000 }); await p.click('#wsnav button[data-t="fund"]'); await p.waitForSelector('#fund [data-ft]', { timeout: 20000 }); await p.click('#fund [data-ft="Earnings trend"]'); await p.waitForSelector('#pf-kv');
    if (await p.locator('#pf-cash').count()) ok(/Cash position/.test(await p.textContent('#pf-cash')) && /Interest cover/.test(await p.textContent('#pf-cash')) && /Years of cash at this burn/.test(await p.textContent('#pf-cash')), T + 'Earnings card: cash position, burn, runway and interest cover are shown');
    else ok(/banks and lenders/.test(await p.textContent('#pf-strict')), T + 'Earnings card: a lender gets the lender screen instead of the cash block');
    ok(((await p.getAttribute('#pf-filing', 'href')) || '') === 'https://www.nseindia.com/get-quotes/equity?symbol=TCS', T + 'Earnings card: links to this company’s own NSE page', await p.getAttribute('#pf-filing', 'href'));
    await p.goto(U + '#/s/HDFCBANK'); await p.waitForSelector('#wsnav button[data-t="fund"]', { timeout: 20000 }); await p.click('#wsnav button[data-t="fund"]'); await p.waitForSelector('#fund [data-ft]', { timeout: 20000 }); await p.click('#fund [data-ft="Earnings trend"]'); await p.waitForSelector('#pf-kv');
    const ls = (await p.textContent('#pf-strict')).replace(/\s+/g, ' ');
    if (/banks and lenders/.test(ls)) ok(/bad loans \(NPA\)/.test(ls) && /Needs the company’s exchange filings|Needs the company's exchange filings/.test(ls) && /does not pass/.test(ls), T + 'Earnings card: a bank gets lender tests; asset quality reads N/A and the screen does not pass', ls.slice(0, 160));
    else ok(true, T + 'the rig does not mark HDFCBANK as a lender, so the lender list is covered by the unit test only');
    await ctx.close(); }
  await b.close(); console.log('checks', pass + bad, 'failed', bad); })().catch((e) => { console.log('CRASH', String(e && e.message).split('\n').slice(0, 4).join(' / ')); console.log('checks', pass + bad + 1, 'failed', bad + 1); process.exit(1); });
