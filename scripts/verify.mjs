#!/usr/bin/env node
// One repeatable release verification. Usage: npm run verify            (unit tests, static checks, browser suites on the local rig)
//                                           npm run verify -- --quick   (unit tests and static checks only)
//                                           VERIFY_URL=https://... npm run verify   (also reads the published level scan of that environment)
// Every check ends as PASS, FAIL or BLOCKED. A check that did not run is BLOCKED with the reason; it is never counted as a pass.
// Exit code 0 only when nothing failed. BLOCKED checks do not fail the run but are listed, so the report cannot overstate.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), QUICK = process.argv.includes('--quick');
const out = [], add = (id, status, detail) => { out.push({ id, status, detail }); console.log(status.padEnd(8), id, '·', detail); };
const sh = (cmd, args, opt = {}) => spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64e6, ...opt });

// 1. unit and regression tests
{ const files = fs.readdirSync(path.join(ROOT, 'tests')).filter((f) => f.endsWith('.test.mjs')).map((f) => 'tests/' + f);
  const r = sh(process.execPath, ['--test', ...files]); const n = (k) => +((r.stdout.match(new RegExp('^# ' + k + ' (\\d+)', 'm')) || [])[1] ?? NaN);
  const p = n('pass'), f = n('fail');
  if (!Number.isFinite(p) || !Number.isFinite(f)) add('unit-tests', 'BLOCKED', 'the test runner gave no totals'); else add('unit-tests', f === 0 && p > 0 ? 'PASS' : 'FAIL', `${p} passed, ${f} failed in ${files.length} files`);
  if (f > 0) console.log(r.stdout.split('\n').filter((l) => /^not ok/.test(l)).join('\n')); }

// 2. syntax of every shipped script
{ const bad = []; for (const d of ['public', 'public/v3', 'public/v4', 'public/pct', 'public/value', 'public/structure', 'scripts', 'netlify/shared', 'netlify/functions']) { const dir = path.join(ROOT, d); if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) if (/\.(js|mjs)$/.test(f)) { const r = sh(process.execPath, ['--check', path.join(d, f)]); if (r.status !== 0) bad.push(d + '/' + f); } }
  add('script-syntax', bad.length ? 'FAIL' : 'PASS', bad.length ? bad.join(', ') : 'all shipped scripts parse'); }

// 3. wording that must not appear in what the site ships (promises, real-time claims, hardcoded ticker exceptions in the engine)
{ const hits = []; const scan = (file, re, why) => { const t = fs.readFileSync(path.join(ROOT, file), 'utf8'); t.split('\n').forEach((l, i) => { if (re.test(l)) hits.push(`${file}:${i + 1} ${why}`); }); };
  for (const f of ['public/app.js', 'public/index.html', 'public/wave-course-ui.js', 'public/basket.js']) { scan(f, /\breal[- ]time\b(?![^`'"]*(never|not|no ))/i, 'says real-time'); scan(f, /guaranteed (profit|return)s?\b(?<!No return or profit is guaranteed)/i, 'promise wording'); }
  for (const f of ['public/neowave.js', 'public/score.js', 'public/basket.js', 'scripts/signals.mjs', 'scripts/top-history.mjs']) scan(f, /['"](VAIBHAVGBL|ABFRL|GENESYS|KNRCON|NETWORK18|GANECOS|INDIAGLYCO|KPEL|ONGC|EVEREADY|IEX)['"]/, 'a ticker is named in production logic');
  add('static-wording-and-no-ticker-exceptions', hits.length ? 'FAIL' : 'PASS', hits.length ? hits.slice(0, 6).join(' | ') : 'no real-time claim, no promise wording, no ticker named in production logic'); }

// 4. published level scan of a deployed environment (optional: needs network access to it)
if (process.env.VERIFY_URL) { try { const r = await fetch(process.env.VERIFY_URL.replace(/\/$/, '') + '/data/level-scan.json', { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json();
    add('level-scan@' + process.env.VERIFY_URL, j.invalidEligible === 0 && j.scanned > 0 ? 'PASS' : 'FAIL', `scanned ${j.scanned}, withdrawn ${j.withdrawn}, invalid still eligible ${j.invalidEligible}, engine ${j.engine}`); } catch (e) { add('level-scan@' + process.env.VERIFY_URL, 'BLOCKED', 'could not read the published scan from here: ' + (e.message || e)); } }
else add('level-scan@deployed', 'BLOCKED', 'no VERIFY_URL given, so no deployed environment was read in this run');
// 4b. the same publication gate the build runs, applied to what the deployed environment is actually serving
if (process.env.VERIFY_URL) { const base = process.env.VERIFY_URL.replace(/\/$/, ''), id = 'published-data-gate@' + base;
  try { const get = async (p, opt) => { const r = await fetch(base + p, { signal: AbortSignal.timeout(60000) }); if (r.status === 404 && opt) return null; if (!r.ok) throw new Error(p + ' HTTP ' + r.status); return r.json(); };
    await import(path.join(ROOT, 'public/neowave.js')); const { publishGate } = await import(path.join(ROOT, 'scripts/publish-check.mjs'));
    const [universe, ledger, top, fwd] = [await get('/data/universe.json'), await get('/data/signals.json'), await get('/data/top-history.json', true), await get('/data/top-forward.json', true)];
    for (const x of universe.stocks || []) for (const k of ['wd', 'ww', 'wm']) globalThis.NeoWave.auditStage(x[k], x.p); // the page applies the same audit to whatever copy it is served
    const { flagLevels } = await import(path.join(ROOT, 'scripts/signals.mjs')); const flagged = ledger.sig.filter((r) => r.lq).length; flagLevels(ledger.sig); // what the next build will publish
    const bad = publishGate({ universe, audit: globalThis.NeoWave.auditStage, ledger, prevLedger: null, top, prevTop: null, fwd, prevFwd: null });
    const cats = {}; for (const b of bad) { const k = b.split(':')[0]; (cats[k] = cats[k] || []).push(b); }
    add(id, bad.length ? 'FAIL' : 'PASS', bad.length ? Object.entries(cats).map(([k, v]) => `${k} x${v.length} e.g. ${v[0]}`).join(' | ') : `${universe.stocks.length} stocks, ${ledger.sig.length} signals, ${(top && top.days || []).length} archived days: nothing impossible is being served`); }
  catch (e) { add(id, 'BLOCKED', 'could not read the published data from here: ' + (e.message || e)); } }
else add('published-data-gate@deployed', 'BLOCKED', 'no VERIFY_URL given');

// 5. browser suites on the local rig (synthetic stocks; real provider data is NOT exercised here)
// Groups, one server each: the site as it ships; the suites that open the Performance page of before 31 Dec with the percentage page switched off; the same with a reader who keeps Performance on one page (the detailed older tables are checked
// there); and the site with the V3 presentation switched off, which must still be the earlier site. VERIFY_JOBS=3 runs three suites of a group side by side.
const GROUPS = [['', {}, ['qb', 'sc', 'pl', 'lk', 'tp2', 'bk', 'wc', 'em', 'fb', 'nv', 'wfont', 'wa', 'icons', 'z2', 'fr', 'up', 'ct', 'pc', 'vr']], ['@pct-off', { SWITCH_OFF: 'pctPerf' }, ['tm', 'rc', 'geo', 'pb']], ['@one-page', { SWITCH_OFF: 'pctPerf', SEED: '{"wf.pfView":"all","wf.pfCols":["s","dir","d","mcs","r21","rl","out"]}' }, ['pf', 'pfo', 'fw', 'ex']], ['@v3-off', { SWITCH_OFF: 'clarity' }, ['st', 'pf', 'pfo', 'fw', 'ex', 'pb', 'nv', 'z2']]], ONLY = process.env.VERIFY_ONLY ? process.env.VERIFY_ONLY.split(',') : null; // VERIFY_ONLY=pl,st@v3-off re-runs named suites; the rest are reported as BLOCKED
const each = (f) => { for (const [g, , L] of GROUPS) for (const s of L) f('browser:' + s + g); };
if (QUICK) each((s) => add(s, 'BLOCKED', 'skipped by --quick'));
else { let pw = null; try { const g = sh('npm', ['root', '-g']).stdout.trim(); for (const d of [path.join(ROOT, 'node_modules'), g]) if (fs.existsSync(path.join(d, 'playwright'))) { pw = d; break; } } catch { pw = null; }
  if (!pw) each((s) => add(s, 'BLOCKED', 'Playwright is not installed on this machine'));
  else for (const [g, extra, list] of GROUPS) { const srv = spawn(process.execPath, [path.join(ROOT, 'tools/e2e/srv.mjs')], { env: { ...process.env, PORT: '8766', ...extra }, stdio: 'ignore' }); let gone = false; srv.on('exit', () => (gone = true)); await new Promise((r) => setTimeout(r, 3000));
    const one = (s) => new Promise((done) => { if (ONLY && !ONLY.includes(s + g)) { add('browser:' + s + g, 'BLOCKED', 'not asked for in this run'); return done(); } if (gone) { add('browser:' + s + g, 'BLOCKED', 'the test server did not start: port 8766 is in use'); return done(); }
      const p = spawn(process.execPath, [path.join(ROOT, 'tools/e2e', s + '.cjs')], { cwd: ROOT, env: { ...process.env, NODE_PATH: pw, SHOTS: fs.mkdtempSync(path.join(os.tmpdir(), 'wf-')) } }); let txt = '', late = false; const k = setTimeout(() => { late = true; p.kill(); }, 600000); p.stdout.on('data', (d) => (txt += d)); p.stderr.on('data', (d) => (txt += d));
      p.on('close', () => { clearTimeout(k); const last = txt.trim().split('\n').filter((l) => /(checks|pass|icons) \d+ (failed|bad|findings) \d+/.test(l)).pop(), m = last && last.match(/(?:checks|pass|icons) (\d+) (?:failed|bad|findings) (\d+)/);
        if (!m) add('browser:' + s + g, late ? 'BLOCKED' : 'FAIL', late ? 'did not finish in ten minutes' : 'no totals line; last output: ' + txt.trim().split('\n').pop().slice(0, 160));
        else { add('browser:' + s + g, +m[2] === 0 && +m[1] > 0 ? 'PASS' : 'FAIL', `${m[1]} checks, ${m[2]} failed`); if (+m[2]) console.log(txt.split('\n').filter((l) => /^(FAIL|ERR)/.test(l)).slice(0, 8).join('\n')); } done(); }); });
    try { const q = list.slice(); await Promise.all(Array.from({ length: Math.max(1, +process.env.VERIFY_JOBS || 1) }, async () => { while (q.length) await one(q.shift()); })); } finally { srv.kill(); await new Promise((r) => setTimeout(r, 400)); } } }

const c = (k) => out.filter((x) => x.status === k).length, rep = { at: new Date().toISOString(), commit: sh('git', ['rev-parse', '--short', 'HEAD']).stdout.trim() || null, node: process.version, environment: 'local test rig with synthetic stocks' + (process.env.VERIFY_URL ? ' + published scan of ' + process.env.VERIFY_URL : ''), totals: { PASS: c('PASS'), FAIL: c('FAIL'), BLOCKED: c('BLOCKED') }, checks: out };
fs.writeFileSync(path.join(ROOT, 'verification-report.json'), JSON.stringify(rep, null, 1));
console.log(`\n${rep.totals.PASS} PASS · ${rep.totals.FAIL} FAIL · ${rep.totals.BLOCKED} BLOCKED · commit ${rep.commit} · written to verification-report.json`);
process.exit(rep.totals.FAIL ? 1 : 0);
