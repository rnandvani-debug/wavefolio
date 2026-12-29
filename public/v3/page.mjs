/* Window listeners that live as long as the page they belong to. A page that is left would otherwise stay in memory, with its tables, for every visit. */
export function whileOpen(open) {
  const c = new AbortController(), on = (type, f) => window.addEventListener(type, f, { signal: c.signal });
  on('hashchange', () => setTimeout(() => { if (!open()) c.abort(); }, 0));
  return on;
}
