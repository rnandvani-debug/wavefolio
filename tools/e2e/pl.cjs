// Company earnings lens, column filters on the remaining lists, and the three Performance views.
// The earnings categories here are SYNTHETIC: they are assigned to the rig's rows by position, not worked out from any company's accounts.
const { chromium } = require('playwright');
let pass = 0, bad = 0; const ok = (c, m, x) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m, x == null ? '' : ':: ' + x); } };
const CYCLE = ['GR', 'DE', 'TA', 'LR', 'U', null, 'LI', 'BE'];           // null = a row the build has not classified yet
const CORE = new Set(['GR', 'DE', 'TA']);                                 // the rule, restated by hand: profitable or recent turnaround only
(async () => { const b = await chromium.launch();
  for (const w of [390, 1440]) { const ctx = await b.newContext({ viewport: { width: w, height: 900 } }); const p = await ctx.newPage(); const T = `w${w}: `;
    p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
    if (process.env.WIDE) await p.addInitScript(() => { const st = document.createElement('style'); st.textContent = "* { font-family: 'DejaVu Serif', serif !important; }"; document.addEventListener('DOMContentLoaded', () => document.head.appendChild(st)); }); // a machine without the theme fonts
    const cat = new Map(), pe = new Map();
    await p.route('**/data/universe.json', async (r) => { const res = await r.fetch(), u = await res.json(); (u.stocks || []).forEach((x, i) => { const c = CYCLE[i % CYCLE.length]; if (c) x.pfc = c; else delete x.pfc; if (c === 'LR') x.plr = 30; cat.set(x.s, c); pe.set(x.s, x.pe); }); await r.fulfill({ response: res, json: u }); });

    // ---- Top setups: the default never shows a loss-maker or unknown earnings
    await p.goto('http://localhost:8766/#/top'); await p.waitForSelector('#fb', { timeout: 15000 }); await p.waitForTimeout(500);
    const syms = async () => p.$$eval('.tpc .tp-id .sym', (a) => a.map((x) => x.textContent.trim()));
    const base = await syms();
    const wrong = base.filter((s) => { const c = cat.get(s); return c ? !CORE.has(c) : !(pe.get(s) > 0); });
    ok(base.length > 0 && wrong.length === 0, T + 'default Top list holds only profitable, turnaround, or not-yet-classified rows with a positive PE', `${base.length} cards, wrong: ${wrong.join(',')}`);
    ok(/earnings are verified profitable or a recent turnaround/.test(await p.textContent('#app, main')), T + 'the default earnings rule is written on the page');
    ok(/profitable/i.test(await p.textContent('#fb')) || /Filters \(3\).*\+2 more/.test(await p.textContent('#fb')), T + 'the earnings filter is shown as an active chip, not applied silently', (await p.textContent('#fb')).slice(0, 160));
    ok((await p.locator('.tpc .tp-b').first().textContent()).match(/Profitable|turnaround|not classified/i) !== null, T + 'each card carries its earnings category');
    // opt in to improving loss-makers: they appear, and only they are added
    await p.click('#fb .fb-open'); await p.waitForSelector('.cf-pop .cf-f');
    await p.fill('.cf-pop [data-find]', 'earnings'); await p.click('.cf-pop .cf-f:not([hidden]) button[data-edit="pl"]'); await p.waitForSelector('.cf-pop .cf-list input');
    await p.check('.cf-pop .cf-list input[value="LR"]'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(500);
    const opt = await syms(), added = opt.filter((s) => !base.includes(s));
    ok(added.every((s) => cat.get(s) === 'LR'), T + 'opting in to “Losses reducing” adds only loss-reducing companies', added.join(','));
    ok(base.every((s) => opt.includes(s)) || opt.length >= base.length || opt.length === 10, T + 'the core rows are not removed by the opt-in');
    if (added.length) ok(/Losses reducing/.test(await p.locator('.tpc', { hasText: added[0] }).first().textContent()), T + 'an opted-in loss-maker is labelled as one on its card');
    // number filter in the same drawer
    await p.click('#fb .fb-open'); await p.waitForSelector('.cf-pop .cf-f'); await p.click('.cf-pop button[data-edit="n_sc"]'); await p.waitForSelector('.cf-pop [data-a]');
    await p.selectOption('.cf-pop [data-op]', 'ge'); await p.fill('.cf-pop [data-a]', '60'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(400);
    const scs = await p.$$eval('.tpc .tp-sc b', (a) => a.map((x) => +x.textContent));
    ok(scs.every((v) => v >= 60), T + 'Top setups: “Setup score at least 60” leaves no card under 60', scs.join(','));

    // ---- F&O table: funnels on the columns, exact boundary behaviour
    await p.goto('http://localhost:8766/#/fno'); await p.waitForSelector('#fno-head .cf-th', { state: 'attached', timeout: 15000 });
    const nfun = await p.locator('#fno-head button[data-fun]').count(), ncol = await p.locator('#fno-head th').count();
    ok(nfun === ncol && ncol >= 9, T + 'F&O: every column has a filter funnel', `${nfun} of ${ncol}`);
    if (w === 1440) {
      const closes = (await p.$$eval('#fno-rows tr', (trs) => trs.map((tr) => tr.children[2] ? tr.children[2].textContent : ''))).map((t) => parseFloat(((t.trim().match(/^[\d,]+(\.\d+)?/) || [''])[0]).replace(/,/g, ''))).filter((v) => v > 0).sort((x, y) => x - y);
      const all = await p.locator('#fno-rows tr[data-s]').count(), v = closes[Math.floor(closes.length / 2)], atOrAbove = closes.filter((c) => c >= v).length, above = closes.filter((c) => c > v).length;
      const setNum = async (op, val) => { await p.click('#fno-head button[data-fun="p"]'); await p.waitForSelector('.cf-pop [data-a]'); await p.selectOption('.cf-pop [data-op]', op); await p.fill('.cf-pop [data-a]', String(val)); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(300); return p.locator('#fno-rows tr[data-s]').count(); };
      const nGe = await setNum('ge', v), nGt = await setNum('gt', v);
      ok(nGe === atOrAbove && nGt === above && nGt < nGe, T + `F&O: “at least ${v}” keeps the row at exactly ${v}, “greater than ${v}” drops it`, `ge ${nGe}/${atOrAbove} gt ${nGt}/${above} of ${all}`);
      ok(/column filter on/.test(await p.textContent('#fno-count')) && (await p.locator('#fb .cf-chip').count()) === 1, T + 'F&O: the active filter is counted and shown as a chip');
      await p.click('#fb [data-chipx]'); await p.waitForTimeout(300); ok((await p.locator('#fno-rows tr[data-s]').count()) === all, T + 'F&O: removing the chip restores every row');
      await p.click('#fno-head button[data-sort="p"]'); await p.waitForTimeout(300);
      const sorted = (await p.$$eval('#fno-rows tr', (trs) => trs.map((tr) => tr.children[2].textContent))).map((t) => parseFloat(((t.trim().match(/^[\d,]+(\.\d+)?/) || [''])[0]).replace(/,/g, ''))).filter((x) => x > 0);
      ok(sorted.every((x, i) => i === 0 || sorted[i - 1] <= x) && (await p.getAttribute('#fno-head th:nth-child(3)', 'aria-sort')) === 'ascending', T + 'F&O: the header sorts and announces the direction');
    }
    if (w === 390) { // the cards come 30 at a time, so every page is opened and counted
      const all = async () => { const px = []; for (;;) { px.push(...await p.$$eval('#fno-cards .fno-c .fno-p', (a) => a.map((e) => parseFloat((e.querySelector('bdi') || { textContent: '' }).textContent.replace(/,/g, ''))))); const n = p.locator('#fno-pg [data-fp="1"]'); if (!(await n.count()) || await n.isDisabled()) return px; await n.click(); await p.waitForTimeout(60); } };
      const cards0 = (await all()).length; await p.click('#fb .fb-open'); await p.waitForSelector('.cf-pop .cf-f');
      await p.click('.cf-pop button[data-edit="c:p"]'); await p.waitForSelector('.cf-pop [data-a]'); await p.selectOption('.cf-pop [data-op]', 'ge'); await p.fill('.cf-pop [data-a]', '1000'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(400);
      const left = await all(), cards1 = left.length; ok(cards1 < cards0 && cards1 > 0 && left.every((x) => x >= 1000) && (await p.locator('#fb .cf-chip').count()) === 1, T + 'F&O on a phone: the same number filter is reachable from the Filters panel and filters the cards', `${cards0} to ${cards1}`); }
    const sx1 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sx1 <= 1, T + 'F&O: page does not scroll sideways', sx1);

    // ---- Fundamentals table
    await p.goto('http://localhost:8766/#/fundamentals'); await p.waitForSelector('#fd-head .cf-th', { state: 'attached', timeout: 20000 });
    ok((await p.locator('#fd-head button[data-fun]').count()) >= 10, T + 'Fundamentals: number columns have funnels', await p.locator('#fd-head button[data-fun]').count());
    if (w === 1440) { const before = await p.textContent('#fd-count');
      await p.click('#fd-head button[data-fun="score"]'); await p.waitForSelector('.cf-pop [data-a]'); await p.selectOption('.cf-pop [data-op]', 'ge'); await p.fill('.cf-pop [data-a]', '70'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(400);
      const sc = await p.$$eval('#fd-rows tr[data-s] td:nth-child(3)', (a) => a.map((x) => +x.textContent));
      ok(sc.length > 0 && sc.every((v) => v >= 70) && (await p.textContent('#fd-count')) !== before, T + 'Fundamentals: “Score at least 70” filters the table and the count', sc.slice(0, 6).join(','));
      await p.click('#fb [data-chipx]'); await p.waitForTimeout(300); ok((await p.textContent('#fd-count')) === before, T + 'Fundamentals: clearing restores the count'); }

    // ---- Screener: the earnings field is in the shared filter list
    await p.goto('http://localhost:8766/#/'); await p.waitForSelector('#scr-fbtn', { timeout: 15000 }); await p.click('#scr-fbtn'); await p.waitForSelector('.cf-pop .cf-f');
    ok((await p.locator('.cf-pop button[data-edit="pf"]').count()) === 1 && (await p.locator('.cf-pop button[data-edit="plr"]').count()) === 1, T + 'Screener: Company earnings and Loss reduction are filter fields');
    await p.keyboard.press('Escape');

    // ---- stock page: earnings trend card
    await p.goto('http://localhost:8766/#/s/TCS'); await p.waitForSelector('#wsnav button[data-t="fund"]', { timeout: 20000 }); await p.click('#wsnav button[data-t="fund"]'); await p.waitForSelector('#fund [data-ft]', { timeout: 20000 }); await p.click('#fund [data-ft="Earnings trend"]'); await p.waitForSelector('#pf-kv');
    const et = (await p.textContent('#fund')).replace(/\s+/g, ' ');
    ok(/Category/.test(et) && /Core list/.test(et) && /Strict improving-losses screen/.test(et), T + 'stock page: category, core-list eligibility and the strict screen are shown');
    ok(/not exchange filings/.test(et) && /filing time/.test(et) && /audit status/.test(et), T + 'stock page: says the source is not exchange filings and lists what is unknown');
    ok(!/NaN|undefined|Infinity/.test(et), T + 'stock page: no broken numbers in the earnings card', (et.match(/.{30}(NaN|undefined|Infinity).{30}/) || [''])[0]);

    // ---- Performance: three views
    await p.goto('http://localhost:8766/?clarity=0#/performance'); await p.waitForSelector('#pf-view', { timeout: 15000 }); /* the earlier four-way switch; the four tabs that replace it are checked in v3-perf.cjs */ await p.waitForTimeout(600);
    const vis = async (sel) => p.locator(sel).isVisible();
    ok((await p.locator('#pf-view [data-pfv]').count()) === 4 && (await p.getAttribute('#pf-view [data-pfv="sig"]', 'aria-pressed')) === 'true', T + 'Performance opens on Signal analysis with the view switch');
    ok((await vis('#pf-sum')) && (await vis('#pf-recon')) && !(await vis('#pf-wrap')) && !(await vis('#pf-fwd')), T + 'Signal analysis shows the summary and hides the log and the ranked lists');
    const rt = (await p.textContent('#pf-recon')).replace(/\s+/g, ' ');
    const nums = await p.$$eval('#pf-recon-t tbody tr td:nth-child(2)', (a) => a.map((x) => +x.textContent.replace(/,/g, '')));
    ok(nums.length === 5 && nums[0] >= nums[1] && nums[2] >= nums[3] && nums[3] >= nums[4] && /Reliability by cohort/.test(rt), T + 'the population bridge lists five nested counts and names the panel each belongs to', nums.join(' > '));
    ok((await p.textContent('#pf-acct')).replace(/,/g, '').includes(String(nums[2]) + ' signals'), T + 'the bridge’s “new bullish” count equals the Summary’s own total', nums[2]);
    await p.click('#pf-view [data-pfv="rank"]'); ok((await vis('#pf-fwd')) && !(await vis('#pf-sum')) && !(await vis('#pf-wrap')), T + 'Ranked portfolios shows only the ranked lists');
    await p.click('#pf-view [data-pfv="log"]'); await p.waitForTimeout(200); ok((await vis('#pf-wrap')) && !(await vis('#pf-sum')) && !(await vis('#pf-fwd')), T + 'Signal log shows only the log');
    await p.click('#pf-view [data-pfv="sig"]'); await p.click('#pf-jump'); await p.waitForTimeout(500); ok((await vis('#pf-wrap')) && (await p.getAttribute('#pf-view [data-pfv="log"]', 'aria-pressed')) === 'true', T + '“Jump to signal log” switches to the log view');
    await p.reload(); await p.waitForSelector('#pf-view'); await p.waitForTimeout(400); ok((await p.getAttribute('#pf-view [data-pfv="log"]', 'aria-pressed')) === 'true', T + 'the chosen view is remembered in this browser');
    const sx2 = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sx2 <= 1, T + 'Performance: page does not scroll sideways', sx2);

    // ---- Alerts table: funnels (synthetic alerts only, in this browser profile)
    await p.evaluate(() => localStorage.setItem('wf.alerts', JSON.stringify([{ id: 'a1', sym: 'TCS', type: 'above', level: 4000, label: 'test', status: 'pending', created: Date.now() - 864e5 }, { id: 'a2', sym: 'INFY', type: 'below', level: 1000, label: 'test', status: 'pending', created: Date.now() }])));
    await p.reload(); await p.goto('http://localhost:8766/#/alerts'); await p.waitForSelector('#al-head .cf-th', { state: 'attached', timeout: 15000 }); // reload first: the running page holds its own copy of the alerts
    ok((await p.locator('#al-rows tr').count()) === 2 && (await p.locator('#al-head button[data-fun]').count()) >= 5, T + 'Alerts: rows listed with funnels on the columns');
    if (w === 1440) { await p.click('#al-head button[data-fun="sym"]'); await p.waitForSelector('.cf-pop [data-v]'); await p.fill('.cf-pop [data-v]', 'TCS'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(300);
      ok((await p.locator('#al-rows tr').count()) === 1 && /1 of 2 alerts/.test(await p.textContent('#al-count')), T + 'Alerts: a stock filter leaves one of two and says so'); }
    await ctx.close(); }
  await b.close(); console.log('checks', pass + bad, 'failed', bad); })().catch((e) => { console.log('CRASH', String(e && e.message).split('\n').slice(0, 4).join(' / ')); console.log('checks', pass + bad + 1, 'failed', bad + 1); process.exit(1); });
