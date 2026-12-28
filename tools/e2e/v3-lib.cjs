// Shared parts of the V3 audit suites. They read a new copy (BASE) and the old copy (OLD) of the site on the same frozen files, and expected
// values from tools/audit/oracle.py (EXPECTED). Without those the suite says BLOCKED and claims nothing.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const BASE = process.env.BASE || 'http://localhost:8791', OLD = process.env.OLD || 'http://localhost:8790', OUT = process.env.SHOTS || '/tmp/v3/shots'; fs.mkdirSync(OUT, { recursive: true });
exports.BASE = BASE; exports.OLD = OLD; exports.OUT = OUT;
exports.digest = (ids) => crypto.createHash('sha256').update(ids.slice().sort().join('\n')).digest('hex').slice(0, 16);
exports.csv = (t) => t.replace(/^\ufeff/, '').split('\n').map((l) => [...l.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map((m) => m[1].replace(/""/g, '"')));
exports.suite = async (name, fn) => {
  if (!process.env.EXPECTED || !fs.existsSync(process.env.EXPECTED)) { console.log('BLOCKED no frozen data: set EXPECTED to the output of tools/audit/oracle.py'); process.exit(3); }
  const res = [], errs = [], browser = await chromium.launch(), E = JSON.parse(fs.readFileSync(process.env.EXPECTED, 'utf8'));
  const check = (id, ok, what, got) => { res.push({ id, ok: !!ok, what, got: got === undefined ? undefined : String(got).slice(0, 300) }); if (!ok) console.log(`FAIL ${id} ${what}${got === undefined ? '' : ' | got: ' + String(got).slice(0, 260)}`); return ok; };
  const open = async (o = {}) => { const phone = o.phone, c = await browser.newContext({ viewport: o.vp || (phone ? { width: 390, height: 844 } : { width: 1280, height: 720 }), colorScheme: o.dark ? 'dark' : 'light', deviceScaleFactor: o.dpr || 1, timezoneId: 'Asia/Kolkata', locale: 'en-IN', isMobile: !!phone, hasTouch: !!phone, acceptDownloads: true }); const p = await c.newPage(); p.on('pageerror', (e) => { errs.push(e.message); if (!o.quietErrors) check('ERR', false, 'page error', e.message); }); await p.clock.setFixedTime(new Date(E.asOf + 'T17:35:00Z')); if (o.seed) await p.addInitScript((s) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); for (const k in s) localStorage.setItem(k, k === 'wf-theme' ? s[k] : JSON.stringify(s[k])); }, o.seed); p.base = o.base || BASE; p.to = async (h, sel, t = 20000) => { await p.goto(p.base + '/' + h); if (sel) await p.waitForSelector(sel, { timeout: t }); }; return p; };
  const part = async (ids, f) => { try { await f(); } catch (e) { for (const id of [].concat(ids)) check(id, false, 'the check stopped', e.message.split('\n').slice(0, 2).join(' ')); } };
  try { await fn({ check, open, part, E, browser, errs }); } finally { await browser.close(); }
  const bad = res.filter((r) => !r.ok).length; if (process.env.RESULTS) fs.writeFileSync(path.join(process.env.RESULTS, name + '.json'), JSON.stringify(res)); console.log(`checks ${res.length} failed ${bad}`); process.exit(bad ? 1 : 0); };
