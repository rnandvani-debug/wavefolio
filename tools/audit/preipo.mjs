/* npm run audit:preipo -- FROZEN_DIR [OUT_DIR]     Independent audit of the second reading, the downloads and the pages. OLD_SITE = public folder of 563c7d4 (else that comparison is NOT RUN). No network. */
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'), FZ = path.resolve(process.argv[2] || 'frozen'), OUT = path.resolve(process.argv[3] || '/tmp/wavefolio-audit-preipo'), OLD = process.env.OLD_SITE;
if (!fs.existsSync(FZ + '/data/signals.json')) { console.log('BLOCKED no frozen data at ' + FZ); process.exit(3); } fs.mkdirSync(OUT, { recursive: true });
const run = (name, cmd, args, env = {}) => new Promise((ok) => { const p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env } }); let t = ''; p.stdout.on('data', (d) => t += d); p.stderr.on('data', (d) => t += d); p.on('close', (code) => { fs.writeFileSync(`${OUT}/${name}.log`, t); console.log(code === 0 ? 'PASS' : 'FAIL', name, '·', t.trim().split('\n').pop().slice(0, 160)); ok(code === 0); }); });
const srv = [[ROOT + '/public', 9191], ...(OLD ? [[path.resolve(OLD), 9194]] : [])].map(([d, p]) => spawn(process.execPath, ['tools/e2e/frozen.mjs'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, SITE_DIR: d, PORT: p, FROZEN_DIR: FZ } })), all = [], B = { BASE: 'http://localhost:9191', OLD: 'http://localhost:9194', AUDIT: OUT + '/audit.json' };
try { await new Promise((r) => setTimeout(r, 1500));
  all.push(...await Promise.all([run('unit', process.execPath, ['--test', 'tests/assess.test.mjs', 'tests/sitelogin.test.mjs', 'tests/ledger.test.mjs']), run('downloads', process.execPath, ['tools/e2e/pi-files.cjs'], { ...B, OUT: OUT + '/csv' })]));
  all.push(await run('records', 'python3', ['-I', 'tools/audit/preipo.py', FZ, OUT + '/csv', OUT + '/audit.json']));
  all.push(...await Promise.all([run('pages', process.execPath, ['tools/e2e/pi-pages.cjs'], { ...B, PART: 'K1,K2,K3,K6,K7', RESULTS: OUT + '/pages.json' }), run('themes', process.execPath, ['tools/e2e/pi-pages.cjs'], { ...B, PART: 'K5', RESULTS: OUT + '/themes.json' })]));
  if (OLD) all.push(await run('switch-off', process.execPath, ['tools/e2e/pi-pages.cjs'], { ...B, PART: 'K4', LANES: '4', RESULTS: OUT + '/switch-off.json' })); else console.log('NOT RUN switch-off · no OLD_SITE');
} finally { srv.forEach((s) => s.kill()); }
console.log(all.every(Boolean) ? 'audit: no failure' + (OLD ? '' : ', one part not run') : 'audit: FAILED'); process.exit(all.every(Boolean) ? 0 : 1);
