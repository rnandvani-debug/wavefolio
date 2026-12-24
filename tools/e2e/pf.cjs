const { chromium } = require('playwright'); const fs = require('fs');
const filler = Array.from({ length: 60 }, (_, i) => ({ s: 'FILL' + i, k: 'DEV', sd: 1, r1: 0.001, r5: 0.004, r21: 0.01, rl: 0.01, mc: 9000, d: '2030-03-01', n: 6, p: 100, inv: 90, t1: 120 }));
const sig = filler.concat([
  { s: 'AAA', k: 'BEAR', sd: -1, r21: 0.101, rl: 0.12, mc: 5000, d: '2030-02-03', n: 25, p: 100, inv: 110, t1: 80, o: 'T', od: '2030-02-20' },
  { s: 'BBB', k: 'BEAR', sd: -1, r21: 0.10, rl: 0.11, mc: 8000, d: '2030-02-03', n: 25, p: 100, inv: 110, t1: 80 },
  { s: 'CCC', mq: 1, k: 'BEAR', sd: -1, r21: 0.13, rl: 0.13, mc: 4500, d: '2030-02-03', n: 25, p: 100, inv: 110, t1: 80 },
  { s: 'DDD', k: 'CONF', sd: 1, r21: 0.16, rl: 0.16, mc: 9000, d: '2030-02-03', n: 25, p: 100, inv: 90, t1: 120 },
  { s: 'EEE', k: 'BEAR', sd: -1, r21: null, rl: 0.12, mc: 9000, d: '2030-02-20', n: 4, p: 100, inv: 110, t1: 80 },
  { s: 'FFF', k: 'BEAR', sd: -1, r21: 0.20, rl: 0.20, d: '2030-02-03', n: 25, p: 100, inv: 110, t1: 80 },
  { s: 'GGG', k: 'BEAR', sd: -1, r21: 0, rl: -0.05, mc: 7000, d: '2030-02-03', n: 25, p: 100 }]);
const L = { started: '2030-01-02', asOf: '2030-03-10', sig };
const R = []; let bad = 0; const ck = (name, cond, extra) => { R.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); if (!cond) bad++; };
(async () => { const b = await chromium.launch();
  for (const [w, h, th] of [[1280, 800, 'midnight'], [390, 844, 'daylight'], [1440, 900, 'paper'], [360, 740, 'midnight'], [768, 1024, 'daylight']]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, acceptDownloads: true }); const p = await ctx.newPage(); await p.addInitScript(() => { try { if (!localStorage.getItem('wf.pfView')) localStorage.setItem('wf.pfView', JSON.stringify('all')); } catch (e) { /* storage off */ } }); const T = `[${w} ${th}] `;
    p.on('pageerror', (e) => ck(T + 'no page error', false, e.message));
    await p.addInitScript((t) => localStorage.setItem('wf-theme', t), th);
    await p.route('**/data/signals.json*', (r) => r.fulfill({ json: L }));
    await p.goto('http://localhost:8766/#/performance'); await p.waitForSelector('#pf-all'); await p.click('#pf-all'); await p.waitForSelector('#pf-rows tr'); await p.waitForTimeout(700);
    const rowsNow = () => p.$$eval('#pf-rows tr[data-s]', (t) => t.map((x) => x.dataset.s));
    const desk = w >= 1000;
    if (desk) { const heads = await p.$$eval('#pf-head .cf-sort', (t) => t.map((x) => x.textContent.trim())); ck(T + 'default columns', heads.length === 7, heads.join(' | '));
      ck(T + 'real table, not cards', !(await p.$eval('#pf-wrap', (e) => e.classList.contains('stk'))));
      ck(T + 'first page lacks AAA before filtering', !(await rowsNow()).includes('AAA')); }
    const openField = async (key) => { if (desk) await p.click(`#pf-head [data-fun="${key}"]`); else { await p.click('#pf-fbtn'); await p.click(`.cf-pop [data-edit="${key}"]`); } await p.waitForSelector('.cf-pop [data-apply]'); };
    // direction = Bearish
    await openField('dir'); if (desk) { const hd = await p.$$eval('#pf-head [aria-sort]', (t) => t.filter((x) => x.getAttribute('aria-sort') !== 'none').length); ck(T + 'opening a filter does not sort', hd === 0); }
    await p.check('.cf-pop .cf-list input[value="-1"]'); const lbl = await p.textContent('.cf-pop [data-apply]'); ck(T + 'live count on Apply', /Show 6 signals/.test(lbl), lbl); await p.click('.cf-pop [data-apply]');
    // 1 month > 10
    await openField('r21'); await p.selectOption('.cf-pop [data-op]', 'gt'); await p.fill('.cf-pop [data-a]', '10'); await p.click('.cf-pop [data-apply]');
    // cap >= 5,000
    await openField('mcs'); await p.selectOption('.cf-pop [data-op]', 'ge'); await p.fill('.cf-pop [data-a]', '5,000'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(200);
    let rs = await rowsNow(); ck(T + 'bearish + 1 month > 10% + cap >= 5,000 gives only AAA', rs.join() === 'AAA', rs.join());
    ck(T + 'count line', /1<\/b> matching signals.*67 in the log/.test(await p.innerHTML('#pf-count')), await p.textContent('#pf-count'));
    const chips = await p.$$eval('.cf-chip [data-chip]', (t) => t.map((x) => x.textContent)); const more = await p.$('.cf-more');
    const phone = w <= 640; ck(T + 'chips', !phone ? chips.length === 3 && !more : chips.length === 1 && !!more, chips.join(' | ') + (more ? ' +more' : ''));
    ck(T + 'bias note shown', !(await p.$eval('#pf-bias', (e) => e.hidden)));
    ck(T + 'Filters (3)', /Filters \(3\)/.test(await p.textContent('#pf-fbtn')));
    // invalid bound, Escape leaves state alone and returns focus
    if (desk) { await p.click('#pf-head [data-fun="r21"]'); await p.fill('.cf-pop [data-a]', 'abc'); ck(T + 'invalid number explained', /Enter a number/.test(await p.textContent('.cf-err')) && await p.$eval('.cf-pop [data-apply]', (e) => e.disabled));
      await p.keyboard.press('Escape'); ck(T + 'Escape closes without change', !(await p.$('.cf-pop')) && (await rowsNow()).join() === 'AAA'); ck(T + 'focus returns to the funnel', await p.evaluate(() => document.activeElement && document.activeElement.dataset.fun === 'r21'));
      await p.click('#pf-head [data-sort="rl"]'); ck(T + 'sorting keeps filters', (await rowsNow()).join() === 'AAA' && (await p.$$('.cf-chip')).length === 3);
      await p.click('#pf-head [data-sort="rl"]'); await p.click('#pf-head [data-sort="rl"]'); ck(T + 'third click turns sort off', await p.$$eval('#pf-head [aria-sort]', (t) => t.every((x) => x.getAttribute('aria-sort') === 'none')));
      // keyboard: tab to funnel, Enter opens, change operator, Enter applies
      await p.focus('#pf-head [data-fun="r21"]'); await p.keyboard.press('Enter'); await p.waitForSelector('.cf-pop'); await p.selectOption('.cf-pop [data-op]', 'ge'); await p.focus('.cf-pop [data-a]'); await p.keyboard.press('Enter'); await p.waitForTimeout(200);
    } else { await p.click('.cf-chip [data-chip]').catch(() => {}); if (!(await p.$('.cf-pop'))) { await p.click('#pf-fbtn'); } const sheet = await p.$eval('.cf-pop', (e) => { const r = e.getBoundingClientRect(); return { bottom: Math.round(window.innerHeight - r.bottom), full: r.width >= window.innerWidth - 2, fits: r.top >= 0 }; }); ck(T + (phone ? 'bottom sheet, fully on screen' : 'menu fully on screen'), phone ? sheet.bottom === 0 && sheet.full && sheet.fits : sheet.fits && sheet.bottom >= 0, JSON.stringify(sheet)); await p.keyboard.press('Escape');
      await p.click('#pf-fbtn'); await p.click('.cf-pop [data-edit="r21"]'); await p.selectOption('.cf-pop [data-op]', 'ge'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(200); }
    rs = await rowsNow(); ck(T + '>= admits exactly 10%', rs.slice().sort().join() === 'AAA,BBB', rs.join());
    await p.screenshot({ path: require('path').join(process.env.SHOTS || require('os').tmpdir(), `pf_${w}_${th}.png`) });
    // CSV
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#pf-csv')]); const csv = fs.readFileSync(await dl.path(), 'utf8');
    ck(T + 'CSV has context and only matching rows', /Signal direction: Bearish AND 1 month return ≥ 10% AND MCap at signal ≥ 5,000 ₹ Cr/.test(csv) && /2030-03-10/.test(csv) && /"AAA"/.test(csv) && /"BBB"/.test(csv) && !/"CCC"/.test(csv) && !/FILL/.test(csv), csv.split('\n')[3]);
    // open stock and come back: scope preserved
    await p.click('#pf-rows tr[data-s]'); await p.waitForTimeout(500); await p.goBack(); await p.waitForSelector('#pf-rows tr'); await p.waitForTimeout(500);
    ck(T + 'filters kept after opening a stock and going back', (await rowsNow()).slice().sort().join() === 'AAA,BBB');
    // remove one chip, then clear all
    await p.click('.cf-chip [data-chipx]'); await p.waitForTimeout(150); ck(T + 'chip x removes one condition', /Filters \(2\)/.test(await p.textContent('#pf-fbtn')));
    await p.click('.cf-clr'); await p.waitForTimeout(150); ck(T + 'clear all', /Filters \(0\)/.test(await p.textContent('#pf-fbtn')) && (await rowsNow()).length === 50);
    // empty result explains itself
    await p.click('#pf-fbtn'); await p.click('.cf-pop [data-edit="sc"]'); await p.selectOption('.cf-pop [data-op]', 'ge'); await p.fill('.cf-pop [data-a]', '99'); await p.click('.cf-pop [data-apply]'); await p.waitForTimeout(150);
    ck(T + 'empty result explained', /No signals match these filters/.test(await p.textContent('#pf-rows')));
    await p.click('.cf-clr'); await p.check('#pf-noflag'); await p.waitForTimeout(200); ck(T + 'flagged signals can be left out of everything', /66 in the log \(flagged signals left out\)/.test(await p.textContent('#pf-count')), await p.textContent('#pf-count'));
    const sw = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ck(T + 'no page-wide sideways scroll', sw <= 1, 'excess ' + sw);
    await ctx.close(); }
  console.log(R.join('\n')); console.log('checks', R.length, 'failed', bad); await b.close(); })();
