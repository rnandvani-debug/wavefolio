// The checks after the 3:45 PM refresh, at 4:30, 5:15, 6:30 and 7:15 PM IST. Each look starts at most one build, and only while something is missing, so a finished day costs nothing more.
// 1. VCP record: at 4:30 and 5:15 only, if the record does not cover the latest session, the full refresh is asked for once more (the same call as the daily one). At most two a day.
// 2. Chart structure: a quick build that scans chart structure only. The word in the body tells the build so (Netlify passes it on as INCOMING_HOOK_BODY).
// Each part is off when its own switch in public/switches.js is off or on hold.
import '../shared/site-login.mjs';
import '../../public/switches.js';
import '../../public/calendar.js';

const wanted = (now, Cal) => { const d = new Date(now + 198e5).toISOString().slice(0, 10); return Cal.isSession(d) ? d : Cal.prev(d); };
export const due = (man, now, Cal) => !(man && man.complete && man.asOf >= wanted(now, Cal));
/* st: data/vcp/status.json, null when it cannot be read. A status that cannot be read is no reason to start a build. */
export function vcpDue(st, now, Cal, on) {
  return !!st && vcpTime(now, Cal, on) && (st.ok === false || !(st.session >= new Date(now + 198e5).toISOString().slice(0, 10)));
}
function vcpTime(now, Cal, on) { const [d, t] = new Date(now + 198e5).toISOString().split('T'); return on === true && Cal.isSession(d) && t >= '16:15' && t < '18:00'; }
export default async (_req, _context, now = Date.now()) => {
  const url = process.env.BUILD_HOOK_URL, site = process.env.URL, record = globalThis.WFSwitch.vcpRecord, Cal = globalThis.WFCal; if (!url) return new Response('BUILD_HOOK_URL not set');
  const read = async (f) => { try { const r = await fetch(site + f + '?t=' + now); return r.ok ? await r.json() : null; } catch { return null; } };
  if (vcpTime(now, Cal, record) && vcpDue(await read('/data/vcp/status.json'), now, Cal, record)) { const r = await fetch(url, { method: 'POST' }); console.warn('VCP record is behind the latest session: full refresh asked for again.'); return new Response('Full refresh asked for again: ' + r.status); }
  if (!globalThis.WFSwitch.structure) return new Response('Chart structure is off'); const man = await read('/data/structure/manifest.json');
  if (!due(man, now, Cal)) return new Response('Already done for ' + man.asOf);
  const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'trigger_title=Chart+structure+scan', { method: 'POST', body: 'structure' }); return new Response('Structure hook: ' + r.status);
};
export const config = { schedule: '0,45 11,13 * * 1-5' };
