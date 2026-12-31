import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { withLogin } from '../netlify/shared/site-login.mjs';
const seen = [], fake = async (u, i = {}) => { seen.push([String(u), new Headers(i.headers).get('authorization')]); return { ok: true }; };
test('the jobs can read the site behind its password, and the login goes nowhere else', async () => {
  const f = withLogin(fake, { URL: 'https://site.example', SITE_PASSWORD: 'p:w', SITE_USER: '' });
  await f('https://site.example/data/signals.json', { headers: { 'Cache-Control': 'no-cache' } }); await f('https://query1.finance.yahoo.com/x'); await f('https://site.example.evil.test/data'); await f('http://site.example/data');
  assert.equal(Buffer.from(seen[0][1].slice(6), 'base64').toString(), 'me:p:w'); assert.deepEqual(seen.slice(1).map((x) => x[1]), [null, null, null]); });
test('without a password nothing is changed', () => { assert.equal(withLogin(fake, { URL: 'https://site.example' }), fake); assert.equal(withLogin(fake, { SITE_PASSWORD: 'x' }), fake); assert.equal(withLogin(fake, { SITE_PASSWORD: 'x', URL: 'http://site.example' }), fake); });
test('the gate opens for the login the jobs send, and stays shut without it', async () => {
  const code = fs.readFileSync(new URL('../netlify/edge-functions/auth.js', import.meta.url), 'utf8').replace('export default', 'return').replace(/export const config[^\n]*/, ''), at = code.indexOf('return async'); const gate = new Function('Netlify', code.slice(0, at) + code.slice(at))({ env: { get: (k) => ({ SITE_PASSWORD: 'p:w' }[k]) } }), ask = (a) => gate({ headers: new Headers(a ? { authorization: a } : {}) }, { next: () => 'open' });
  assert.equal(await ask(seen[0][1]), 'open'); assert.equal((await ask(null)).status, 401); assert.equal((await ask('Basic ' + btoa('me:wrong'))).status, 401); });
test('every job that reads the site loads the login first', () => { for (const f of ['scripts/build-universe.mjs', 'scripts/vcp-worker.mjs', 'scripts/structure-worker.mjs', 'scripts/last-check.mjs', 'netlify/functions/structure-rebuild.mjs']) assert.match(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').match(/^import .*$/m)[0], /site-login/); });
