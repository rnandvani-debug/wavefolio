/* Colour theme. Loaded in <head> so the page never flashes the wrong colours.
   Stored on this device only (localStorage 'wf-theme'): system | midnight | daylight | paper. */
(function () {
  var KEY = 'wf-theme', mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  function get() { try { var v = localStorage.getItem(KEY); return v === 'midnight' || v === 'daylight' || v === 'paper' ? v : 'system'; } catch (e) { return 'system'; } }
  function resolve(v) { return v === 'system' ? (mq && mq.matches ? 'daylight' : 'midnight') : v; }
  function apply() { var r = resolve(get()); if (r === 'midnight') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', r); }
  function set(v) { try { if (v === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch (e) { /* private mode */ } apply(); }
  function onSystem(fn) { if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (get() === 'system') { apply(); fn(); } }); }
  apply();
  window.WFTheme = { get: get, set: set, resolve: resolve, onSystem: onSystem };
})();
