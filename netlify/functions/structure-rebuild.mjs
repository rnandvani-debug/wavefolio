// Chart structure: asks for a separate quick build after the 3:45 PM refresh has finished, so that job is never slowed down.
// It uses the same build hook as the daily refresh; the word in the body makes that build scan chart structure only (Netlify passes it on as INCOMING_HOOK_BODY).
// Looks at 4:30, 5:15, 6:30 and 7:15 PM IST and starts a build only while the live list does not cover the latest session, so a finished day costs nothing more.
// Off together with everything else when `structure` is false in public/switches.js.
import '../../public/switches.js';
import '../../public/calendar.js';

export function due(man, now, Cal) {
  const d = new Date(now + 198e5).toISOString().slice(0, 10), want = Cal.isSession(d) ? d : Cal.prev(d);
  return !(man && man.complete && man.asOf >= want);
}
export default async () => {
  const url = process.env.BUILD_HOOK_URL, site = process.env.URL; if (!globalThis.WFSwitch.structure) return new Response('Chart structure is off'); if (!url) return new Response('BUILD_HOOK_URL not set');
  let man = null; try { const r = await fetch(site + '/data/structure/manifest.json?t=' + Date.now()); if (r.ok) man = await r.json(); } catch { /* unknown counts as not done */ }
  if (!due(man, Date.now(), globalThis.WFCal)) return new Response('Already done for ' + man.asOf);
  const r = await fetch(url + (url.includes('?') ? '&' : '?') + 'trigger_title=Chart+structure+scan', { method: 'POST', body: 'structure' }); return new Response('Structure hook: ' + r.status);
};
export const config = { schedule: '0,45 11,13 * * 1-5' };
