/* V5: do the tests notice a broken rule? The same as v4-mutants, for the rules added or changed in V5: selection, daily job, health summary, last check.
   Every broken copy must fail. The repository itself is not touched.   node tools/audit/v5-mutants.mjs [OUT.json] */
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..'), T = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-mutants5-'));
const R = 'scripts/vcp-record.mjs', S = 'public/v4/vcp-stats.mjs', P = 'public/v3/population.mjs', V = 'public/v4/vcp-results.mjs', B = 'public/v3/bridge.mjs', Q = 'public/v3/radar.mjs', F = 'scripts/signal-facts.mjs';
const W = 'scripts/vcp-worker.mjs', L = 'scripts/last-check.mjs', N = 'netlify/functions/structure-rebuild.mjs', K = 'public/v3/select.mjs', X = 'scripts/ema-signals.mjs';
const M = [
  ['a link to VCP opens NeoWave', K, "if (s === 'vcp') {", "if (s === 'vpc') {"],
  ['an unknown horizon in a link is accepted', K, 'if (HZ.includes(+h))', 'if (true)'],
  ['an old choice survives a link that names another one', K, '  Object.assign(out, DEFAULTS);\n', ''],
  ['files of two versions are accepted as one', W, "if (n[k] !== b[k]) return", "if (false) return"],
  ['two runs write at the same time', W, "flag: 'wx'", "flag: 'w'"],
  ['a failed run is marked as good', W, "ok: false, at, okAt", "ok: true, at, okAt"],
  ['the mark names a session its files do not hold', W, 'session: r.session, batch', "session: '2099-01-01', batch"],
  ['a restated close replaces the first one', R, 'if (Math.abs(f - 1) > ADJ || Math.abs(x.c / was - 1) <= SAME) return 0;', 'ev.c = x.c; return 0;'],
  ['a breakout stops being followed after its first look', R, 'if (ev.fin) continue;', 'if (ev.fin || ev.out) continue;'],
  ['an older copy may replace a newer one', L, "if ((live.asOf || '') > (mine.asOf || ''))", 'if (false)'],
  ['records may disappear from the live site', L, "if (!mine) return 'the live record would disappear';", 'if (!mine) return null;'],
  ['a second refresh is asked for while tracking is on hold', N, 'return on === true &&', 'return on &&'],
  ['a second refresh is asked for on a holiday', N, 'Cal.isSession(d) && t >=', 't >='],
  ['the first recorded close of an EMA setup is lost', X, 'rec.p1 = rec.p;', ';'],
];
const run = (dir) => new Promise((ok) => { const p = spawn(process.execPath, ['--test', '--test-reporter=tap', 'tests/v5.test.mjs', 'tests/vcp-run.test.mjs', 'tests/structure-worker.test.mjs', 'tests/vcp-record.test.mjs'], { cwd: dir }); let t = ''; p.stdout.on('data', (d) => (t += d)); p.on('close', () => ok([...t.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]).concat(/# tests 0|^$/.test(t) ? ['nothing ran'] : []))); });
const make = (i) => { const d = path.join(T, 'm' + i); fs.mkdirSync(d); for (const x of ['public', 'scripts', 'tests', 'netlify']) fs.cpSync(path.join(ROOT, x), path.join(d, x), { recursive: true, filter: (f) => !/public\/(data|img|video|media)\//.test(f) }); fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(d, 'package.json')); return d; };
const out = [], jobs = [[-1, null], ...M.entries()]; const clean = make('clean'), base = await run(clean); if (base.length) { console.log('the unbroken copy fails: ' + base.join('; ')); process.exit(2); } jobs.shift();
await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) { const [i, [name, file, a, b]] = jobs.shift(), d = make(i), f = path.join(d, file), t = fs.readFileSync(f, 'utf8'), n = t.split(a).length - 1; if (n < 1) { out.push({ name, ok: false, got: 'the rule was not found in ' + file }); continue; } fs.writeFileSync(f, t.replace(a, b)); const bad = await run(d); out.push({ name, ok: bad.length > 0, got: bad.slice(0, 2).join('; ') || 'NO TEST NOTICED' }); fs.rmSync(d, { recursive: true, force: true }); } }));
fs.rmSync(T, { recursive: true, force: true }); const miss = out.filter((x) => !x.ok); if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out.map((x) => ({ id: 'M05', ok: x.ok, what: `broken on purpose: ${x.name}`, got: x.got })))); for (const x of miss) console.log('MISSED ' + x.name + ' | ' + x.got); console.log(`broken copies ${out.length} noticed ${out.length - miss.length}`); process.exit(miss.length ? 1 : 0);
