// Downloads every signal-log export of the new Performance page (strategy x direction x basis) into OUT, for tools/audit/preipo.py to compare with its own lists.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://localhost:8791', OUT = process.env.OUT || '/tmp/preipo'; fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch(), errs = []; let n = 0;
  const jobs = []; for (const s of ['nw', 'ema']) for (const dir of ['bull', 'bear']) for (const basis of ['checked', 'original']) jobs.push([s, dir, basis]);
  const one = async ([s, dir, basis]) => {
    const c = await b.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, timezoneId: 'Asia/Kolkata', locale: 'en-IN' }), p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${BASE}/#/performance?tab=log&s=${s}&o=all&d=${dir}${basis === 'original' ? '&b=original' : ''}`); const btn = p.locator(s === 'nw' ? '#pf-csv' : '#p3-csv,#pf-csv').locator('visible=true').first(); await btn.waitFor({ timeout: 40000 });
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 40000 }), btn.click()]); await d.saveAs(path.join(OUT, `${s}-${dir}-${basis}.csv`)); n++; await c.close(); };
  try { while (jobs.length) await Promise.all(jobs.splice(0, 3).map(one)); } finally { await b.close(); }
  console.log(`files ${n} page errors ${errs.length}`); process.exit(n === 8 && !errs.length ? 0 : 1);
})().catch((e) => { console.log('FAIL', e.message.split('\n')[0]); process.exit(1); });
