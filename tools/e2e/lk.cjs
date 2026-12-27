const { chromium } = require('playwright');
let pass = 0, bad = 0; const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m); } };
(async () => { const b = await chromium.launch();
  for (const w of [390, 1440]) for (const pref of ['1d', '1mo', null]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 900 } }); const p = await ctx.newPage(); await p.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } }); p.on('pageerror', (e) => { bad++; console.log('ERR', e.message, (e.stack || '').split('\n')[1]); });
    // one bearish row is given an impossible target in the served file, to prove the browser refuses it too
    await p.route('**/data/universe.json', async (r) => { const res = await r.fetch(); const j = await res.json(); const x = j.stocks.find((s) => s.v && s.v.c === 'BEAR' && s.ww && s.ww.d === -1) || j.stocks.find((s) => s.ww && s.ww.d === -1); if (x) { x.ww.t1 = -20.28; x.ww.rr = 6.8; x.ww.inv = x.p * 1.1; j.__bad = x.s; } await r.fulfill({ response: res, json: j }); });
    await p.goto('http://localhost:8766/#/top'); if (pref) await p.evaluate((t) => localStorage.setItem('wf.prefs', JSON.stringify({ tf: t })), pref); await p.reload(); await p.waitForSelector('#tp-list .tpc');
    const T = `w${w} pref ${pref || 'clean'}`;
    const neg = await p.evaluate(async () => { const u = await (await fetch('data/universe.json')).json(); return u.__bad; });
    for (const dir of [1, -1]) {
      await p.locator(`[data-td="${dir}"]`).click(); await p.waitForTimeout(300);
      const cards = await p.$$eval('#tp-list .tpc', (els) => els.map((e) => ({ s: e.dataset.s, tf: e.dataset.tf, dir: e.dataset.dir, txt: e.innerText })));
      ok(cards.every((c) => !/Target 1\s*-|₹\s*-\d|−\d[\d,.]*\s*from close.*Target/.test(c.txt.split('Reward')[0]) && !/Target 1\n-/.test(c.txt)), `${T} dir ${dir}: no negative target on ${cards.length} cards`);
      ok(cards.every((c) => !/gross/.test(c.txt) || /net/.test(c.txt)), `${T} dir ${dir}: gross and net shown together`);
      const n = Math.min(cards.length, 4);
      for (let i = 0; i < n; i++) { const c = cards[i]; await p.locator('#tp-list .tpc').nth(i).click(); await p.waitForSelector('#setupbar:not([hidden])', { timeout: 15000 }).catch(() => {});
        const st = await p.evaluate(() => ({ hash: location.hash, on: (document.querySelector('#tabs button.on') || {}).dataset?.t, bar: (document.querySelector('#setupbar') || {}).innerText, sec: (document.querySelector('#wsnav button.on') || {}).dataset?.t, insp: (document.querySelector('#winsp h3') || {}).innerText || '' }));
        const want = { D: '1d', W: '1wk', M: '1mo' }[c.tf], nm = { D: 'Daily', W: 'Weekly', M: 'Monthly' }[c.tf];
        ok(st.hash.includes('tf=' + c.tf) && st.on === want, `${T} ${c.s}: opens the ${nm} chart it was ranked on (tab ${st.on})`);
        ok(new RegExp(nm).test(st.bar || '') && /Top setups, rank/.test(st.bar || ''), `${T} ${c.s}: banner names the setup`);
        ok(st.insp.toLowerCase().includes(nm.toLowerCase()), `${T} ${c.s}: inspector is on ${nm}`);
        if (i === 0) { const other = want === '1d' ? '1wk' : '1d'; const btn = p.locator(`#tabs button[data-t="${other}"]`); if (await btn.isEnabled()) { await btn.click(); await p.waitForTimeout(400); ok(/different setup/.test(await p.textContent('#setupbar')), `${T} ${c.s}: tab change is flagged as a different setup`);
            const vk = { '1d': 'D', '1wk': 'W', '1mo': 'M' }[other], h1 = await p.evaluate(() => location.hash); ok(h1.includes('v=' + vk) && h1.includes('tf=' + c.tf) && h1.includes('rank='), `${T} ${c.s}: address carries the chart on screen and still the ranked setup (${h1})`);
            await p.reload(); await p.waitForSelector('#setupbar:not([hidden])', { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(300);
            ok((await p.evaluate(() => document.querySelector('#tabs button.on').dataset.t)) === other && /different setup/.test(await p.textContent('#setupbar')) && !!(await p.$('#sb-back')), `${T} ${c.s}: the shared address reopens the same chart, flagged, with the way back`);
            await p.locator('#sb-back').click(); await p.waitForTimeout(400); ok((await p.evaluate(() => document.querySelector('#tabs button.on').dataset.t)) === want, `${T} ${c.s}: return link restores the setup`); ok(!/[?&]v=/.test(await p.evaluate(() => location.hash)), `${T} ${c.s}: returning clears the viewed-chart marker`); }
          await p.reload(); await p.waitForSelector('#setupbar:not([hidden])', { timeout: 15000 }).catch(() => {}); ok((await p.evaluate(() => (document.querySelector('#tabs button.on') || {}).dataset?.t)) === want, `${T} ${c.s}: refresh keeps the setup`); }
        await p.goBack(); await p.waitForSelector('#tp-list .tpc'); ok((await p.evaluate(() => location.hash)) === '#/top', `${T} ${c.s}: Back returns to the list`);
        if (dir === -1) { await p.locator('[data-td="-1"]').click(); await p.waitForTimeout(200); } }
    }
    ok((await p.evaluate(() => JSON.parse(localStorage.getItem('wf.prefs') || '{}').tf || null)) === pref, `${T}: stored chart preference untouched`);
    if (neg) { await p.goto('http://localhost:8766/#/s/' + neg); await p.waitForSelector('#wsnav button'); const u = await p.evaluate(async (s) => { const r = await (await fetch('data/universe.json')).json(); return r.stocks.find((x) => x.s === s).ww; }, neg); ok(u.t1 === -20.28, `${T}: test file really served the bad row`);
      await p.goto('http://localhost:8766/#/'); await p.waitForTimeout(1200); const body = await p.evaluate(() => document.body.innerText); ok(!/-20\.28/.test(body), `${T}: screener shows no trace of the bad target`); }
    await ctx.close(); }
  console.log('pass', pass, 'bad', bad); await b.close(); })();
