// Performance page: exit comparison and recovery after invalidation. The data is SYNTHETIC, produced by the real research code from invented candles.
const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
let pass = 0, bad = 0; const ok = (c, m, x) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m, x == null ? '' : ':: ' + x); } };
(async () => { const { buildExitResearch } = await import(path.join(__dirname, '../../scripts/exit-research.mjs'));
  const B = (d, o, h, l, c) => ({ d, o, h, l, c });
  const AAA = [B('s0', 100, 101, 99.5, 100), B('d1', 100, 100.5, 99, 99.5), B('d2', 99.5, 99.6, 96, 97.2), B('d3', 97.5, 101, 97, 100.5), B('d4', 100.5, 103, 100, 102.8), B('d5', 103, 126, 102.5, 125.5), B('d6', 125, 127, 124, 126), B('d7', 126, 128, 125, 127)];
  const BBB = [B('s0', 50, 50.5, 49.5, 50), B('d1', 50, 56, 49.9, 55)];
  const EEE = [B('s0', 100, 101, 99.5, 100), B('d1', 100, 100.5, 99, 99.5), B('d2', 99.5, 99.6, 97, 97.5), B('d3', 97.5, 99.5, 97.2, 99)]; // breaches 98 on d2, never reaches 95 or 125: open under the 5% stop after the count failed
  const SIG = [{ s: 'AAA', d: 's0', k: 'CONF', p: 100, inv: 98, t1: 125, o: 'I', tf: 'D' }, { s: 'BBB', d: 's0', k: 'DEV', p: 50, inv: 48, t1: 55, o: 'T', tf: 'W' }, { s: 'CCC', d: 's0', k: 'DEV', p: 10 }, { s: 'DDD', d: 'd7', k: 'DEV', p: 127, inv: 120, t1: 140 }, { s: 'EEE', d: 's0', k: 'DEV', p: 100, inv: 98, t1: 125, o: 'I', tf: 'D' }];
  const X = buildExitResearch(SIG, (s) => ({ AAA, BBB, DDD: AAA, EEE }[s] || null), '2027-01-08T10:20:00Z');
  const b = await chromium.launch();
  for (const w of [320, 390, 768, 1440]) { const ctx = await b.newContext({ viewport: { width: w, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage(); await p.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } }); p.on('pageerror', (e) => { bad++; console.log('ERR', e.message); });
    await p.goto('http://localhost:8766/#/performance'); await p.waitForSelector('#px-none', { timeout: 15000 });
    ok(/Not worked out yet/.test(await p.textContent('#pf-exit')), `w${w}: with no file the section says it is not worked out yet`);
    await p.route('**/data/exit-research.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(X) }));
    await p.reload(); await p.waitForSelector('#px-t', { timeout: 15000 });
    const t = (await p.textContent('#pf-exit')).replace(/\s+/g, ' ');
    ok(/Simulation, not a result/.test(t) && /no policy can be called better than another/.test(t), `w${w}: labelled a simulation; no policy is called better on a thin sample`);
    ok(/1 without usable levels \+ 1 awaiting their first session \+ 0 without candles \+ 3 studied/.test(t), `w${w}: every record is accounted for`, t.slice(300, 520));
    ok(/1 target first \+ 2 invalidated first \+ 0 open = 3/.test(t) && /agrees with the signal log on every record/.test(t), `w${w}: the wave's own result is stated separately and reconciles`);
    ok((await p.locator('#px-t tbody tr').count()) === 12, `w${w}: twelve exit policies side by side`);
    const cell = async (pol, i) => (await p.locator(`#px-t tr[data-pol="${pol}"] td`).nth(i).textContent()).trim();
    ok((await cell('wave', 6)) === '2' && (await cell('wave', 7)) === '1' && (await cell('fixed-3', 6)) === '2' && (await cell('fixed-5', 7)) === '2' && (await cell('fixed-5', 5)) === '1', `w${w}: wave and 3% stop out, 5% reaches the target`);
    ok((await cell('fixed-5', 13)) === 'undefined', `w${w}: profit factor is undefined without a losing trade`, await cell('fixed-5', 13));
    ok((await cell('atr-2', 3)) === '3' && (await cell('atr-2', 9)) === '—', `w${w}: a policy that could not run shows not run, not zero`);
    ok(/−/.test(await cell('wave', 14)) || (await cell('wave', 14)) === '0.00%', `w${w}: worst dip keeps its sign`, await cell('wave', 14));
    await p.selectOption('#px-grp', 'confirmed'); ok((await cell('wave', 1)) === '1' && (await cell('wave', 7)) === '0', `w${w}: confirmed-only view has its own denominator`);
    await p.selectOption('#px-grp', 'all');
    const r5 = (await p.locator('#px-r tr[data-hz="5"] td').allTextContents()).map((x) => x.trim());
    ok(r5[1] === '2' && r5[2] === '1' && r5[3] === '1' && /^1 of 1/.test(r5[5]) && /^1 of 1/.test(r5[8]), `w${w}: 5-session window is mature and counted with its denominator`, r5.join('|'));
    const r10 = (await p.locator('#px-r tr[data-hz="10"] td').allTextContents()).map((x) => x.trim());
    ok(r10[2] === '0' && r10[3] === '2' && r10[5] === 'pending', `w${w}: an immature window reads pending, never zero recovered`, r10.join('|'));
    ok(/stays failed in every row/.test(t) && /never a profit/.test(t), `w${w}: a recovery never re-validates the count or counts as profit`);
    // drill-down: a policy row lists its trades, Back returns to the comparison
    await p.click('#px-t tr[data-pol="fixed-5"]'); await p.waitForSelector('#px-d');
    ok((await p.locator('#px-dt tbody tr').count()) === 3 && /3 trades/.test(await p.textContent('#px-dn')), `w${w}: tapping a policy lists its three simulated trades`);
    ok(/Original count invalidated · simulated trade still open/.test(await p.textContent('#px-d')) && /Invalidated d2/.test(await p.textContent('#px-d')), `w${w}: a trade that outlived the failed count carries the exact label, and the wave stays invalidated`);
    await p.selectOption('#px-pst', 'O'); ok((await p.locator('#px-dt tbody tr').count()) === 1 && /EEE/.test(await p.textContent('#px-dt')), `w${w}: the state filter narrows to the one open trade`); await p.selectOption('#px-pst', 'S'); ok((await p.locator('#px-dt tbody tr').count()) === 1 && /No trade in this state/.test(await p.textContent('#px-dt')), `w${w}: the state filter can come up empty without breaking`);
    await p.click('#px-back'); ok((await p.locator('#px-d').count()) === 0 && (await p.locator('#px-t tbody tr').count()) === 12, `w${w}: Back returns to the comparison`);
    const sel = (await p.textContent('#px-sel')).replace(/\s+/g, ' ');
    ok(/\+12(\.00?)?%/.test(sel) && /Unavailable/.test(sel) && /cannot be answered yet/.test(sel), `w${w}: selection is (127/100 - 1 + 55/50 - 1 + 99/100 - 1) / 3 = +12%, and the market comparison is unavailable, not invented`, sel.slice(0, 260));
    ok((await p.locator('#px-q tbody tr').count()) === 12 && /R/.test(await cell('wave', 16)), `w${w}: excursion spread per policy and the equal-risk (R) column are present`, await cell('wave', 16));
    const sx = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(sx <= 1, `w${w}: page does not scroll sideways`, sx);
    if (w === 1440) { const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#px-csv')]); const csv = fs.readFileSync(await dl.path(), 'utf8'), ln = csv.trim().split('\n');
      ok(ln.length === 2 + 5 && /simulation, not a result/.test(ln[0]) && /wave_state/.test(ln[1]), `CSV has context, a header and all five records`, ln.length);
      const a = ln.find((x) => x.startsWith('AAA|s0|CONF')).split(','); ok(a[8] === 'I' && a[9] === 'd2' && a[10] === '98' && a[13] === 'd1' && a[16] === 'S' && a[17] === '-2.64', `CSV row carries wave result, breach, entry and each policy (98 x 0.998 / (100 x 1.002) - 1 - 0.25% = -2.64%)`, a.slice(8, 18).join('|')); }
    await ctx.close(); }
  await b.close(); console.log('checks', pass + bad, 'failed', bad); })();
