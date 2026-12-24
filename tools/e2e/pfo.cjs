const { chromium } = require('playwright');
let pass = 0, bad = 0; const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m); } };
(async () => { const b = await chromium.launch();
  for (const w of [390, 1440]) { const p = await b.newPage({ viewport: { width: w, height: 900 } }); await p.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } }); p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
    await p.goto('http://localhost:8766/#/performance'); await p.waitForSelector('#pf-origin'); await p.waitForTimeout(600);
    const L = await p.evaluate(async () => (await (await fetch('data/signals.json')).json()).sig);
    const og = (r) => (r.i ? 'start' : r.rc ? 'recount' : 'new'); // independent of the page code
    const n = { new: L.filter((r) => og(r) === 'new').length, start: L.filter((r) => og(r) === 'start').length, recount: L.filter((r) => og(r) === 'recount').length };
    ok(n.new + n.start + n.recount === L.length, `w${w}: origins partition the log (${n.new}+${n.start}+${n.recount}=${L.length})`);
    ok((await p.inputValue('#pf-origin')) === 'new' && (await p.inputValue('#pf-side')) === 'bull', `w${w}: default is new bullish signals`);
    const count = async () => +(await p.textContent('#pf-count')).replace(/,/g, '').match(/(\d+)\s*matching/)[1];
    const want = (o, s) => L.filter((r) => (!o || og(r) === o) && (!s || (s === 'bull' ? r.sd === 1 : r.sd === -1))).length;
    for (const o of ['new', 'start', 'recount', '']) for (const s of ['bull', 'bear', '']) { await p.selectOption('#pf-origin', o); await p.selectOption('#pf-side', s); await p.waitForTimeout(150);
      const c = await count(); ok(c === want(o, s), `w${w}: origin '${o || 'all'}' direction '${s || 'both'}' gives ${c}, independent count ${want(o, s)}`);
      const acct = await p.textContent('#pf-acct'); const m = acct.replace(/,/g, '').match(/^(\d+) signals/); ok(m && +m[1] === want(o, s), `w${w}: summary uses the same scope (${m && m[1]})`);
      if (o === 'new') ok(!/start cohort|re-count/i.test(await p.textContent('#pf-rows')), `w${w}: new view shows no start-cohort or re-count rows (${s || 'both'})`); }
    await p.selectOption('#pf-origin', 'new'); await p.click('#pf-all'); await p.waitForTimeout(150); ok((await count()) === L.length, `w${w}: All records shows every record`);
    ok((await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, `w${w}: no sideways page scroll`);
    await p.close(); }
  console.log('pass', pass, 'bad', bad); await b.close(); })();
