// Optional password gate (free alternative to Netlify's paid password protection).
// Set SITE_PASSWORD (and optionally SITE_USER, default "me") in Site settings > Environment variables.
// If SITE_PASSWORD is not set, the site is open.
export default async (request, context) => {
  const pass = Netlify.env.get('SITE_PASSWORD');
  if (!pass) return context.next();
  const user = Netlify.env.get('SITE_USER') || 'me';
  const h = request.headers.get('authorization') || '';
  if (h.startsWith('Basic ')) {
    try {
      const [u, ...rest] = atob(h.slice(6)).split(':');
      if (u === user && rest.join(':') === pass) return context.next();
    } catch { /* fall through */ }
  }
  return new Response('Password required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="WaveFolio", charset="UTF-8"' } });
};

export const config = { path: '/*' };
