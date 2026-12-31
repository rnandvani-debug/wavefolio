/* Lets the daily jobs read the site's own files when the optional password gate (netlify/edge-functions/auth.js) is on. Without SITE_PASSWORD nothing changes.
   Before this, turning the password on would have stopped every refresh: the build could not read its own signal log and ends rather than lose it.
   The login goes only to the site's own address over https, never to another host and never along a redirect to one (fetch drops it there itself). */
export function withLogin(fetcher, env) {
  if (!env.SITE_PASSWORD || !env.URL) return fetcher; let own; try { own = new URL(env.URL).origin; } catch { return fetcher; } if (!own.startsWith('https://')) return fetcher;
  const login = 'Basic ' + Buffer.from((env.SITE_USER || 'me') + ':' + env.SITE_PASSWORD, 'latin1').toString('base64');
  return (input, init = {}) => { let to = null; if (typeof input === 'string' || input instanceof URL) { try { to = new URL(input).origin; } catch { /* fetch reports it */ } } if (to !== own) return fetcher(input, init); const h = new Headers(init.headers); if (!h.has('authorization')) h.set('authorization', login); return fetcher(input, { ...init, headers: h }); };
}
if (typeof process !== 'undefined' && process.env.SITE_PASSWORD) globalThis.fetch = withLogin(globalThis.fetch, process.env);
