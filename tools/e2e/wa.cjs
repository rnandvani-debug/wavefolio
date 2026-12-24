// Watchlist and alerts, as functions rather than layout: a starred stock appears on the watchlist and survives a reload;
// an alert fires only when the checked close has reached its level, never otherwise; nothing claims to be sent.
const { chromium } = require('playwright');
const B = 'http://localhost:' + (process.env.PORT || 8766) + '/';
const R = []; let bad = 0; const ck = (cond, name, extra) => { R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra != null && !cond ? ' :: ' + extra : '')); if (!cond) bad++; };
(async () => {
  const b = await chromium.launch();
  for (const w of [390, 1280]) {
    const pg = await b.newPage({ viewport: { width: w, height: 800 } }); const T = `[${w}]`;
    await pg.goto(B + '#/'); await pg.waitForSelector('[data-star]');
    const sym = await pg.getAttribute('[data-star]', 'data-star');
    await pg.goto(B + '#/watchlist'); await pg.waitForTimeout(700);
    ck(!(await pg.innerText('#app')).includes(sym), `${T} watchlist starts without the stock`);
    await pg.goto(B + '#/'); await pg.waitForSelector(`[data-star="${sym}"]`); await pg.click(`[data-star="${sym}"]`); await pg.waitForTimeout(300);
    ck((await pg.getAttribute(`[data-star="${sym}"]`, 'aria-pressed')) === 'true', `${T} star reads as pressed after adding`);
    await pg.goto(B + '#/watchlist'); await pg.waitForTimeout(700);
    ck((await pg.innerText('#app')).includes(sym), `${T} starred stock is listed on the watchlist`);
    await pg.reload(); await pg.waitForTimeout(900);
    ck((await pg.innerText('#app')).includes(sym), `${T} watchlist survives a reload`);
    ck(JSON.stringify(await pg.evaluate(() => JSON.parse(localStorage.getItem('wf.watch')))) === JSON.stringify([sym]), `${T} watchlist holds exactly the one stock`);
    await pg.click(`[data-star="${sym}"]`); await pg.waitForTimeout(400);
    ck((await pg.evaluate(() => JSON.parse(localStorage.getItem('wf.watch')))).length === 0, `${T} removing the star empties the watchlist`);
    // alerts: levels set relative to the list close of that stock
    const px = await pg.evaluate(async (s) => (await (await fetch('/data/universe.json')).json()).stocks.find((x) => x.s === s).p, sym);
    ck(px > 0, `${T} list close is a positive price`, px);
    const mk = (id, type, level) => ({ id, sym, type, level, label: 'test', status: 'pending', created: Date.now() - 1000 });
    await pg.evaluate((a) => localStorage.setItem('wf.alerts', JSON.stringify(a)), [mk('a1', 'above', +(px * 0.9).toFixed(2)), mk('a2', 'above', +(px * 1.2).toFixed(2)), mk('a3', 'below', +(px * 1.1).toFixed(2)), mk('a4', 'below', +(px * 0.8).toFixed(2))]);
    await pg.reload(); await pg.goto(B + '#/alerts'); await pg.waitForSelector('#al-honest'); // reload first: the running page holds its own copy await pg.waitForTimeout(400);
    const st = await pg.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem('wf.alerts')).map((a) => [a.id, [a.status, a.firedPrice, a.lastPrice]])));
    ck(st.a1[0] === 'fired' && st.a1[1] === px, `${T} "above" alert below the close fires at the close`, JSON.stringify(st.a1));
    ck(st.a2[0] === 'pending', `${T} "above" alert over the close stays pending`, JSON.stringify(st.a2));
    ck(st.a3[0] === 'fired', `${T} "below" alert over the close fires`, JSON.stringify(st.a3));
    ck(st.a4[0] === 'pending', `${T} "below" alert under the close stays pending`, JSON.stringify(st.a4));
    ck(Object.values(st).every((v) => v[2] === px), `${T} every alert records the price it was checked against`);
    const txt = await pg.innerText('#app');
    ck(/Nothing is sent/i.test(txt) && /can be missed/i.test(txt), `${T} page says nothing is sent and a touch can be missed`);
    ck((txt.match(/Fired/g) || []).length >= 2 && (txt.match(/Pending/g) || []).length >= 2, `${T} table shows two fired and two pending`);
    await pg.click('[data-del="a1"]'); await pg.waitForTimeout(400);
    const left = await pg.evaluate(() => JSON.parse(localStorage.getItem('wf.alerts')).map((a) => a.id));
    ck(left.length === 3 && !left.includes('a1'), `${T} deleting an alert removes only that alert`, left.join());
    await pg.close();
  }
  console.log(R.join('\n')); console.log('checks', R.length, 'failed', bad); await b.close();
})();
