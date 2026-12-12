// Triggers a fresh build (which refreshes data/universe.json) every weekday at 19:00 IST.
// Create a build hook (Site configuration > Build & deploy > Build hooks) and save its URL as BUILD_HOOK_URL.
export default async () => {
  const url = process.env.BUILD_HOOK_URL;
  if (!url) return new Response('BUILD_HOOK_URL not set', { status: 200 });
  const r = await fetch(url, { method: 'POST' });
  return new Response('Build hook: ' + r.status);
};

export const config = { schedule: '30 13 * * 1-5' };
