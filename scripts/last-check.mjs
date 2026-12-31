/* The last step of a production build, read-only: a version that is older than what is live must not replace it. A quick build copies the published VCP record at its start;
   if a full refresh was published in the meantime, putting this copy live would take back a finished day. Then the build stops, the live site stays, and the next build starts from the newer files.
   Previews and local builds are never stopped, and a site that cannot be reached is no reason to stop. */
import '../netlify/shared/site-login.mjs';
import fs from 'node:fs/promises'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export function older(live, mine) { if (!live) return null; if (!mine) return 'the live record would disappear'; if ((live.asOf || '') > (mine.asOf || '')) return `the live record runs to ${live.asOf}, this copy to ${mine.asOf}`; const have = new Set((mine.events || []).map((e) => e.id)), gone = (live.events || []).filter((e) => !have.has(e.id)); return gone.length ? `${gone.length} published records are not in this copy` : null; }
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await import('../public/switches.js'); const env = process.env, root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  if (env.CONTEXT !== 'production' || !env.URL || globalThis.WFSwitch.vcpRecord === false) console.log('Last check: nothing to compare.');
  else { let live = null, mine = null; try { const r = await fetch(env.URL + '/data/vcp/record.json', { headers: { 'Cache-Control': 'no-cache' } }); if (r.ok) live = await r.json(); } catch (e) { console.warn('Last check: the live site could not be read:', e.message); } try { mine = JSON.parse(await fs.readFile(path.join(root, 'public/data/vcp/record.json'), 'utf8')); } catch { /* none here */ }
    const bad = older(live, mine); if (bad) { console.error(`Last check: ${bad}. This build is not published. Start it again.`); process.exitCode = 1; } else console.log('Last check: nothing published would be lost.'); } }
