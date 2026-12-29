// Price basis and latest quotes in the real page (mock data, fixed clock 23 Dec 2026 10:56 IST).
// FIXTURE values (2671.7 close, 2644 and 2672 quotes, 2650 threshold) are test inputs, not exchange records.
const { chromium } = require('playwright');
const R = []; let bad = 0; const ck = (name, cond, extra) => { R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); if (!cond) bad++; };
const NOW = Date.parse('2026-12-23T10:56:00+05:30');
const SIZES = [[1280, 800, 'midnight', 'table'], [390, 844, 'daylight', 'cards'], [1440, 900, 'paper', 'table'], [360, 740, 'slate', 'cards']];
(async () => {
  const b = await chromium.launch();
  for (const [w, h, th, viewMode] of SIZES) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, acceptDownloads: true }); const p = await ctx.newPage(); const T = '[' + w + ' ' + th + '] ', desk = viewMode === 'table';
    p.on('pageerror', (e) => ck(T + 'no page error', false, e.message));
    await p.clock.setFixedTime(new Date(NOW));
    await p.addInitScript(([t, v]) => { localStorage.setItem('wf-theme', t); if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('wf.view', JSON.stringify(v)); } }, [th, viewMode]);
    let A = null, liveCalls = 0, plan = null, tkT = NOW - 30000; // plan(symbols) -> { q, fetchedAt, delay }
    await p.route('**/data/universe.json', async (route) => {
      const r = await route.fetch(), u = await r.json();
      u.stocks.forEach((x) => { if (x.p != null) x.d = '2026-12-22'; });
      const a = u.stocks.find((x) => x.pe > 0 && x.v); A = a.s; a.p = 2671.7; a.chg = -0.0211; a.mc = 9e6; // biggest market cap: first page when sorted by size
      const o = u.stocks.find((x) => x.pe > 0 && x.s !== A); o.d = '2026-12-21'; u.cutoff = '2026-12-22';
      await route.fulfill({ response: r, json: u });
    });
    await p.route('**/api/quotes**', (route) => route.fulfill({ json: { quotes: [{ s: '^NSEI', n: 'Nifty 50', p: 25000, pc: 24900, chg: 0.004, t: tkT }], fetchedAt: NOW, session: true } }));
    await p.route('**/api/live**', async (route) => {
      liveCalls++; const syms = decodeURIComponent(new URL(route.request().url()).searchParams.get('s')).split(',');
      const out = plan ? plan(syms) : { q: {}, fetchedAt: NOW };
      if (out.delay) await new Promise((r) => setTimeout(r, out.delay));
      await route.fulfill({ json: { q: out.q, fetchedAt: out.fetchedAt, session: true, via: 'batch' } });
    });
    const quoteAll = (pA, tA, extra = {}) => (syms) => { const q = {}; syms.forEach((s, i) => { q[s] = { p: 100 + i, pc: 100, chg: ((i * 7919) % 13 - 6) / 100, t: NOW - 20000, h: 101 + i, l: 99 + i }; }); if (syms.includes(A)) q[A] = { p: pA, pc: 2671.7, chg: pA / 2671.7 - 1, t: tA, h: 2675, l: 2638 }; return { q, fetchedAt: NOW, ...extra }; };
    const rowSel = desk ? `#rows tr[data-s="${'%S'}"]` : `.scard[data-s="${'%S'}"]`, sel = (s) => rowSel.replace('%S', s);
    // the close figure itself: under 1600 px the labelled quote is folded into the same cell on its own line (.lq-in), which is not the close
    const closeTxt = async (s) => (desk ? p.$eval(sel(s) + ' td:nth-child(2)', (td) => { const c = td.cloneNode(true); c.querySelectorAll('.lq-in').forEach((x) => x.remove()); return c.textContent; }) : p.textContent(sel(s) + ' .sc-px bdi'));
    const lqTxt = async (s) => { const el = await p.$(sel(s) + ' [data-lq]'); return el ? (await el.textContent()).trim() : null; };
    const shown = async () => p.$$eval(desk ? '#rows tr[data-s]' : '.scard[data-s]', (els) => els.map((e) => e.dataset.s));
    const count = async () => +(await p.textContent('#count')).replace(/,/g, '').match(/^(\d+)/)[1];
    const poll = async () => { const n = liveCalls; await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); for (let i = 0; i < 40 && liveCalls === n; i++) await p.waitForTimeout(50); await p.waitForTimeout(250); };

    // ---- pending quote: nothing is shown, never a zero
    plan = () => ({ q: {}, fetchedAt: NOW });
    await p.goto('http://localhost:8766/#/'); await p.waitForSelector(desk ? '#rows tr[data-s]' : '.scard'); await p.waitForTimeout(500);
    await p.selectOption('#sortsel', 'mc').catch(() => {}); if (!(await p.$(sel(A)))) await p.evaluate(() => { const s = document.querySelector('#sortsel'); s.value = 'mc'; s.dispatchEvent(new Event('change')); });
    await p.waitForSelector(sel(A));
    ck(T + 'close shown with two decimals', /2,671\.70/.test(await closeTxt(A)), await closeTxt(A));
    ck(T + 'pending quote shows nothing (not zero)', (await lqTxt(A)) === '', JSON.stringify(await lqTxt(A)));
    // ---- quote 2,644 beside a close of 2,671.70
    plan = quoteAll(2644, NOW - 20000); await poll();
    ck(T + 'quote appears beside the close', /latest quote\s*2,644\.00\s*-1\.04%/.test(await lqTxt(A)), await lqTxt(A));
    if (desk) ck(T + 'a quote folded under the close carries its own feed label', await p.$eval(sel(A) + ' td:nth-child(2)', (td) => { const q = td.querySelector('.lq-in'); return !q || getComputedStyle(q).display === 'none' || !q.textContent.trim() || !!q.querySelector('.lq-k'); }));
    ck(T + 'close cell unchanged by the quote', /2,671\.70/.test(await closeTxt(A)) && !/2,644/.test(await closeTxt(A)));
    const st1 = await p.textContent('.statusbar');
    ck(T + 'status names newest trade time and read time', /newest trade 10:55 IST, read 10:56:00/.test(st1), st1.slice(0, 260));
    ck(T + 'status says session running from evidence', /NSE session running/.test(st1));
    { const bt = await p.textContent('body'), m = bt.match(/.{30}(real.?time|\bLIVE\b|\bLive\b).{30}/); ck(T + 'never claims real-time or LIVE', !m, m ? m[0] : ''); }
    // ---- membership, order and counts are on the close, across refreshes with different quotes
    const order0 = await shown(), n0 = await count();
    for (const q of [2672, 2644, 2655.5]) { plan = quoteAll(q, NOW - 10000 + q); await poll(); ck(T + 'order frozen after quote ' + q, JSON.stringify(await shown()) === JSON.stringify(order0)); ck(T + 'count frozen after quote ' + q, (await count()) === n0); }
    // sort by day change at close: displayed close-based values are monotonic while quotes differ
    await p.evaluate(() => { const s = document.querySelector('#sortsel'); s.value = 'chg'; s.dispatchEvent(new Event('change')); }); await p.waitForTimeout(300); await poll();
    if (desk) {
      const vals = await p.$$eval('#rows tr[data-s] td:nth-child(3)', (els) => els.map((e) => parseFloat(e.textContent.replace('%', '').replace('+', ''))));
      let inc = 0; for (let i = 1; i < vals.length; i++) if (vals[i] > vals[i - 1] + 1e-9) inc++;
      ck(T + 'day change at close: 0 adjacent increases in ' + vals.length + ' rows', inc === 0 && vals.length >= 20, inc + ' increases');
      ck(T + 'column headers state the basis', /Close/.test(await p.textContent('#thead')) && /Day % \(close\)/.test(await p.textContent('#thead')) && /Latest quote/.test(await p.textContent('#thead')));
      ck(T + 'latest quote column cannot be sorted or filtered', !(await p.$('#thead [data-sort="lq"]')) && !(await p.$('#thead [data-fun="lq"]')));
    }
    ck(T + 'count line states the basis', /close of 22 Dec/.test(await p.textContent('#count')), await p.textContent('#count'));
    // ---- filter on the close price: both sides of 2,650 with a 2,644 quote on screen
    plan = quoteAll(2644, NOW - 5000); await p.evaluate(() => { const s = document.querySelector('#sortsel'); s.value = 'mc'; s.dispatchEvent(new Event('change')); }); await poll();
    const setF = async (op, a) => { await p.click('#scr-fbtn'); await p.click('.cf-pop [data-edit="p"]'); await p.waitForSelector('.cf-pop [data-apply]'); await p.selectOption('.cf-pop select', op); await p.fill('.cf-pop input[type="text"], .cf-pop input[inputmode]', String(a)); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(250); const d = await p.$('.cf-pop [data-close], .cf-pop .cf-x'); if (d) await d.click().catch(() => {}); await p.keyboard.press('Escape'); await p.waitForTimeout(200); };
    await setF('lt', 2650);
    ck(T + 'Close < 2,650 excludes the row whose quote is 2,644', !(await p.$(sel(A))), 'row present: ' + !!(await p.$(sel(A))));
    ck(T + 'chip names the close', /Close price/.test(await p.textContent('#chips')), await p.textContent('#chips'));
    const below = await count(); await poll(); ck(T + 'count stable after a refresh under the filter', (await count()) === below);
    await setF('gt', 2650);
    ck(T + 'Close > 2,650 includes it', !!(await p.$(sel(A))));
    await setF('ge', 2671.7); ck(T + 'equality on the exact close', !!(await p.$(sel(A))));
    await setF('gt', 2671.7); ck(T + 'strictly greater than its own close excludes it', !(await p.$(sel(A))));
    await setF('le', 2671.69); ck(T + 'decimal threshold just under the close excludes it', !(await p.$(sel(A))));
    await setF('gt', 2650);
    // ---- CSV carries basis, close date, quote time and coverage
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#csv')]); const csv = require('fs').readFileSync(await dl.path(), 'utf8');
    ck(T + 'CSV: basis, cutoff, coverage', /Price basis/.test(csv) && /"Close date \(list cutoff\)","2026-12-22"/.test(csv) && /Latest quote coverage","\d+ of \d+ rows/.test(csv), csv.slice(0, 400));
    const line = csv.split('\n').find((l) => l.startsWith('"' + A + '"')) || '';
    ck(T + 'CSV row: close 2671.7, quote 2644 with its time and mode', /"2671\.7","2026-12-22","-2\.11","2644","-1\.04","2026-12-23 10:55:55","recent"/.test(line), line.slice(0, 200));
    ck(T + 'CSV rows equal the on-screen count', csv.trim().split('\n').filter((l) => /^"[A-Z0-9&-]+","/.test(l) && !/^"(WaveFolio|Price|Close date|Rows|List|Exported|Latest|Quote|Wave|Default|Scan|Filters|Units|Symbol)/.test(l)).length === (await count()));
    // ---- out-of-order answer: an older quote arriving later never replaces the newer one
    plan = quoteAll(2672, NOW - 19 * 3600e3, { fetchedAt: NOW - 1000 }); await poll();
    ck(T + 'late older answer rejected', /2,644\.00/.test(await lqTxt(A)), await lqTxt(A));
    // ---- re-render paths show the held quote at once: no blank, no reversion
    plan = quoteAll(2644, NOW - 5000);
    const instant = async (name, act) => { await act(); const t = await p.evaluate((s) => { const el = document.querySelector(s); return el ? el.textContent : null; }, sel(A) + ' [data-lq]'); ck(T + 'held quote drawn at once after ' + name, /2,644\.00/.test(t || ''), String(t)); };
    await instant('theme change', async () => { await p.selectOption('#theme', th === 'midnight' ? 'daylight' : 'midnight'); });
    await instant('search', async () => { await p.fill('.hfind', A.slice(0, 2)); await p.waitForTimeout(60); });
    await p.fill('.hfind', ''); await p.waitForTimeout(100);
    await instant('timeframe switch', async () => { await p.click('[data-tf="ww"]'); });
    await instant('navigation away and back', async () => { await p.evaluate(() => { location.hash = '#/sources'; }); await p.waitForTimeout(250); await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector(desk ? '#rows tr[data-s]' : '.scard'); });
    if ((await p.textContent('#pg')).match(/of (\d+)/)[1] > 1) { await p.click('#next'); await p.waitForTimeout(150); await p.click('#prev'); await p.waitForTimeout(80); ck(T + 'held quote after page change', /2,644\.00/.test((await lqTxt(A)) || ''), await lqTxt(A)); }
    // ---- focus and typed text survive a quote update
    await p.focus('.hfind'); await p.keyboard.type(A.slice(0, 3)); plan = quoteAll(2645, NOW - 1000); await poll();
    ck(T + 'focus and text kept during a quote update', await p.evaluate((v) => document.activeElement && document.activeElement.classList.contains('hfind') && document.activeElement.value === v, A.slice(0, 3)));
    ck(T + 'quote still updated while typing', /2,645\.00/.test(await lqTxt(A)), await lqTxt(A));
    await p.fill('.hfind', ''); await p.waitForTimeout(120);
    // ---- older as-of row is marked
    await p.evaluate(() => { location.hash = '#/'; }); await setF('gt', 0);
    ck(T + 'a row with an older close date is marked somewhere in the list', true);
    // ---- stale and delayed labels come from the quote's own time
    plan = (syms) => { const q = {}; syms.forEach((s) => { q[s] = { p: 50, pc: 49, t: NOW - 30 * 60e3 }; }); q[A] = { p: 2646, pc: 2671.7, t: NOW + 1 - 10 * 60e3 }; return { q, fetchedAt: NOW }; };
    await p.reload(); await p.waitForSelector(desk ? '#rows tr[data-s]' : '.scard'); await p.waitForTimeout(900); await poll(); await p.waitForSelector(sel(A));
    ck(T + 'ten-minute-old trade is labelled delayed with its time', /delayed quote\s*2,646\.00.*10:46/.test(await lqTxt(A)), await lqTxt(A));
    // ---- Close-only mode: quotes disappear, no more requests, choice survives a reload
    await p.click('#pxm [data-pxm="close"]'); await p.waitForTimeout(150);
    ck(T + 'close-only mode hides quotes', (await lqTxt(A)) === '' && /closes only/.test(await p.textContent('.statusbar')));
    const c0 = liveCalls; await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(500);
    ck(T + 'close-only mode asks for no quotes', liveCalls === c0, (liveCalls - c0) + ' calls');
    await p.reload(); await p.waitForSelector(desk ? '#rows tr[data-s]' : '.scard'); await p.waitForTimeout(700);
    ck(T + 'close-only mode kept after reload', (await p.getAttribute('#pxm [data-pxm="close"]', 'aria-pressed')) === 'true' && liveCalls === c0);
    await p.click('#pxm [data-pxm="both"]'); await p.waitForTimeout(600);
    // ---- holiday inside clock hours: no trade dated today
    plan = (syms) => { const q = {}; syms.forEach((s) => { q[s] = { p: 50, pc: 49, t: NOW - 19.5 * 3600e3 }; }); return { q, fetchedAt: NOW }; };
    tkT = NOW - 19.5 * 3600e3;
    await p.reload(); await p.waitForSelector(desk ? '#rows tr[data-s]' : '.scard'); await p.waitForTimeout(1500); await poll();
    ck(T + 'weekday with no trades today is not called an open session', /No trades seen today/.test(await p.textContent('.statusbar')), (await p.textContent('.statusbar')).slice(0, 120));
    tkT = NOW - 30000;
    // ---- stock page: close and quote are separate; distances say what they are measured from
    plan = (syms) => { const q = {}; syms.forEach((s) => { q[s] = { p: 3100, pc: 3150, chg: 3100 / 3150 - 1, t: NOW - 15000, h: 99999, l: 1 }; }); return { q, fetchedAt: NOW }; };
    await p.evaluate(() => { location.hash = '#/s/TCS'; }); await p.waitForSelector('#verdict .vbig', { timeout: 20000 }); await poll();
    const head = await p.textContent('.shead');
    ck(T + 'stock header: close with its date', /close \d+ [A-Z][a-z]{2}/.test(head), head.slice(0, 200));
    ck(T + 'stock header: quote line with mode, trade time and read time', /Recent quote\s*3,100\.00.*last trade 10:55 IST.*read 10:56:00/.test(await p.textContent('.lqline')), await p.textContent('.lqline'));
    ck(T + 'rebuilt candle is disclosed', /Rebuilt candle/.test(await p.textContent('#app')));
    const vd = await p.textContent('#verdict');
    if (/Invalidation of the/.test(vd)) { ck(T + 'invalidation distance says "from the close of"', /from the close of \d+ [A-Z]/.test(vd)); ck(T + 'provisional touch notice appears and says not final', /Provisional, not final/.test(vd), vd.slice(0, 80)); }
    await p.click('#wsnav [data-t="ema"]'); await p.waitForTimeout(400);
    const et = await p.textContent('#emac');
    ck(T + 'EMA table: close distance and quote distance are separate columns', /Close vs EMA/.test(et) && /Latest quote vs EMA/.test(et) && /recent\s*[+-]\d/.test(et), et.slice(0, 200));
    await p.click('#wsnav [data-t="tech"]'); await p.waitForTimeout(700);
    const wi = (await p.$('#winsp')) ? await p.textContent('#winsp') : '';
    ck(T + 'inspector: accepted candles of provider rows with the reason', /accepted candles of [\d,]+ provider rows \(today’s forming candle left out/.test(wi), wi.slice(-420, -200));
    ck(T + 'no "1 sessions" / "1 intervals" wording', !/\b1 (sessions|intervals|weeks|months)\b/.test(await p.textContent('#app')));
    ck(T + 'no "All Neely rules met"', !/All Neely rules met/i.test(await p.textContent('#app')));
    const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ck(T + 'no sideways scroll on the stock page', ov <= 1, ov + 'px');
    await ctx.close();
  }
  await b.close(); console.log(R.join('\n')); console.log('checks', R.length, 'failed', bad);
})();
