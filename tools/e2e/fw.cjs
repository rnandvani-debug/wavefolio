// Performance page: forward record of the ranked lists. The record used here is SYNTHETIC, produced by the real stepping code from invented candles.
const { chromium } = require('playwright'); const path = require('path');
let pass = 0, bad = 0; const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m); } };
(async () => { const { stepForward, FWD_RULES } = await import(path.join(__dirname, '../../scripts/top-forward.mjs'));
  const S = ['2027-01-04', '2027-01-05', '2027-01-06'], bar = (d, o, h, l, c) => ({ d, o, h, l, c });
  const A = { days: [{ d: S[0], bull: { list: [{ s: 'AAA', rank: 1, tf: 'D', close: 100, inv: 95, t1: 110, adv: 100 }, { s: 'BBB', rank: 2, tf: 'W', close: 200, inv: 190, t1: 220, adv: 1 }, { s: 'CCC', rank: 3, tf: 'M', close: 50, inv: 45, t1: 60, adv: 50 }] } }] };
  const bars = { AAA: [bar(S[0], 99, 101, 98, 100), bar(S[1], 100, 104, 99, 103), bar(S[2], 104, 111, 103, 109)], BBB: [bar(S[0], 199, 201, 198, 200), bar(S[1], 200, 202, 189, 191)], CCC: [bar(S[0], 50, 50, 50, 50), bar(S[1], 44, 45, 43, 44)] };
  const bench = { 'Nifty 500 (price index)': { [S[0]]: 1000, [S[1]]: 1010, [S[2]]: 1005 } };
  let L = stepForward(null, A, (s) => bars[s], [S[0]], bench, 'b0'); L = stepForward(L, A, (s) => bars[s], S, bench, 'b2');
  const b = await chromium.launch();
  for (const w of [320, 390, 768, 1440]) { const p = await b.newPage({ viewport: { width: w, height: 900 } }); await p.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } }); p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
    await p.goto('http://localhost:8766/#/performance'); await p.waitForSelector('#pf-fwd-none', { timeout: 15000 });
    ok(/Insufficient evidence: no forward result exists yet/.test(await p.textContent('#pf-fwd')), `w${w}: with no record the page says insufficient evidence`);
    ok(!/simulat\w+ result|backtest shows/i.test(await p.textContent('#pf-fwd')), `w${w}: nothing is presented as a result`);
    await p.route('**/data/top-forward.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(L) })); await p.route('**/data/top-history.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(A) }));
    await p.reload(); await p.waitForSelector('#pf-fwd-t', { timeout: 15000 });
    const t = (await p.textContent('#pf-fwd')).replace(/\s+/g, ' ');
    ok(/Insufficient evidence\./.test(t) && /60 days and 100 closed positions/.test(t), `w${w}: thin history is labelled insufficient with the pre-set counts`);
    ok((await p.locator('#pf-fwd-t .tag-warn').count()) === 3, `w${w}: each book carries its own evidence label`);
    ok(/Not independently verified/.test(t) && /Forward only/.test(t), `w${w}: forward-only and not-verified wording`);
    ok(/No fill · skipped/.test(t) && /Nifty 500 \(price index\)/.test(t) && /Largest fall from a peak/.test(t) && /turnover/.test(t) && /Average share of the book invested/.test(t), `w${w}: no-fills, benchmark, drawdown, turnover and exposure are shown`);
    const cells = await p.locator('#pf-fwd-t tbody tr').nth(2).locator('td').allTextContents(); ok(/2: 1 · 1 · 0/.test(cells[1]), `w${w}: Top 10 book closed 2 positions, one target and one invalidation (${cells[1]})`); // the loss is kept
    const nf = await p.locator('#pf-fwd-t tbody tr').nth(3).locator('td').allTextContents(); ok(/^1 · 0 · 0/.test(nf[1].trim()), `w${w}: the gap through invalidation is recorded as a no-fill (${nf[1]})`);
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sw <= 1, `w${w}: no sideways page scroll (${sw})`);
    for (const f of ['"DejaVu Sans"', '"DejaVu Serif"']) { const h = await p.addStyleTag({ content: `body, body * { font-family: ${f} !important; }` }); await p.waitForTimeout(150); const x = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); const hit = await p.evaluate(() => { const o = []; for (const r of document.querySelectorAll('#p3-pt tr')) { const b = [...r.children].filter((c) => c.textContent.trim() && c.checkVisibility()).map((c) => { const g = document.createRange(); g.selectNodeContents(c); return g.getBoundingClientRect(); }); for (let i = 1; i < b.length; i++) if (b[i].top < b[i - 1].bottom - 2 && b[i].left < b[i - 1].right + 1) o.push(r.textContent.slice(0, 30)); } return o; }); ok(!hit.length, `w${w}: with ${f} no amount in the paper books touches the next (${hit.join('; ')})`); ok(x <= 1, `w${w}: a phone with wider letters (${f}) does not scroll the page sideways either (${x})`); await h.evaluate((n) => n.remove()); } // found by the automatic check, whose machine has other fonts
    await p.close(); }
  console.log('pass', pass, 'bad', bad); await b.close(); })();
