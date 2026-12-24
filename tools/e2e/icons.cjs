// Icon inventory and control audit: every icon-only control must have a name; every control a usable target; icons centred on their label.
const { chromium } = require('playwright');
const fs = require('fs');
const ROUTES = [['Screener', ''], ['Screener table', '#/?view=table'], ['Top setups', '#/top'], ['Fundamentals', '#/fundamentals'], ['Indices', '#/indices'], ['Commodities', '#/commodities'], ['F&O', '#/fno'], ['VCP', '#/vcp'], ['EMA Radar', '#/ema'], ['Performance', '#/performance'], ['Watchlist', '#/watchlist'], ['Alerts', '#/alerts'], ['Learn', '#/learn'], ['Lesson', '#/learn/impulse'], ['Methodology', '#/about'], ['Data sources', '#/sources'], ['Stock page', '#/s/TCS']];
const JS = () => {
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('details:not([open]) > :not(summary)'); };
  const name = (e) => (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') && (document.getElementById(e.getAttribute('aria-labelledby')) || {}).textContent) || e.innerText || e.getAttribute('title') || e.value || e.getAttribute('placeholder') || (e.id && (document.querySelector('label[for="' + e.id + '"]') || {}).textContent) || (e.closest('label') || {}).innerText || '').trim();
  const GL = /[\u2190-\u21ff\u2300-\u23ff\u25a0-\u27bf\u2b00-\u2bff\u{1F300}-\u{1FAFF}×✓✕]/u;
  const out = { icons: [], unnamed: [], small: [], off: [] };
  const ctrls = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])')].filter(vis);
  for (const e of ctrls) {
    if (e.closest('.ticker') || e.closest('#chart') || e.closest('.tv-lightweight-charts')) continue;
    const r = e.getBoundingClientRect(), n = name(e), id = (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')).slice(0, 60);
    if (!n) out.unnamed.push(id);
    const inlineLink = e.tagName === 'A' && getComputedStyle(e).display === 'inline' && e.parentElement && e.parentElement.innerText.trim().length > e.innerText.trim().length + 3;
    if (!inlineLink && e.type !== 'checkbox' && e.type !== 'radio' && (r.width < 24 || r.height < 24)) out.small.push(id + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    if ((e.type === 'checkbox' || e.type === 'radio') && !e.closest('label') && !document.querySelector('label[for="' + e.id + '"]') && (r.width < 24 || r.height < 24)) out.small.push(id + ' bare tick box ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  // icons: inline svg and symbol glyphs
  for (const s of document.querySelectorAll('svg')) {
    if (!vis(s) || s.closest('#chart') || s.closest('.tv-lightweight-charts') || s.closest('.lw-svg') || s.closest('.lmc') || s.classList.contains('lw-svg') || s.closest('.ticker')) continue;
    const r = s.getBoundingClientRect(); if (r.width > 40 || r.height > 40) continue;
    const host = s.closest('button, a, summary, label') || s.parentElement, hr = host.getBoundingClientRect(), txt = (host.innerText || '').trim();
    const key = (s.innerHTML.match(/ d="[^"]{0,24}/) || [s.innerHTML.slice(0, 24)])[0];
    const hidden = s.getAttribute('aria-hidden') === 'true' || !!s.closest('[aria-hidden=true]'), named = !!(host.getAttribute('aria-label') || txt || host.getAttribute('title') || s.querySelector('title'));
    out.icons.push({ kind: 'svg', key, size: Math.round(r.width) + 'x' + Math.round(r.height), host: host.tagName.toLowerCase() + (host.className && typeof host.className === 'string' ? '.' + host.className.trim().split(/\s+/)[0] : ''), label: (host.getAttribute('aria-label') || txt || host.getAttribute('title') || '').slice(0, 40), iconOnly: !txt, named, hidden });
    // vertical centring of the icon against its host
    const dy = Math.abs((r.top + r.height / 2) - (hr.top + hr.height / 2)); if (txt && hr.height <= 60 && dy > 2.5) out.off.push(host.tagName.toLowerCase() + '.' + String(host.className).split(/\s+/)[0] + ' icon off centre by ' + dy.toFixed(1) + 'px');
  }
  const tw = document.createTreeWalker(document.querySelector('#app') || document.body, NodeFilter.SHOW_TEXT);
  for (let t = tw.nextNode(); t; t = tw.nextNode()) {
    const m = t.nodeValue.match(GL); if (!m) continue; const p = t.parentElement; if (!p || !vis(p) || p.closest('.ticker') || p.closest('svg') || p.closest('#chart')) continue;
    if (p.closest('[aria-hidden=true]')) { const hh = p.closest('button, a, summary, span.wb, tr') || p.parentElement; out.icons.push({ kind: 'glyph', key: m[0], size: Math.round(parseFloat(getComputedStyle(p).fontSize)) + 'px', host: 'decorative', label: 'decorative, hidden from screen readers; text beside it: ' + (hh.innerText || '').replace(m[0], '').trim().slice(0, 24), iconOnly: false, named: true, hidden: true }); continue; }
    const host = p.closest('button, a, summary') || p, txt = (host.innerText || '').replace(new RegExp(GL.source, 'gu'), '').trim();
    out.icons.push({ kind: 'glyph', key: m[0], size: Math.round(parseFloat(getComputedStyle(p).fontSize)) + 'px', host: host.tagName.toLowerCase() + (host.className && typeof host.className === 'string' ? '.' + host.className.trim().split(/\s+/)[0] : ''), label: (host.getAttribute('aria-label') || host.getAttribute('title') || txt || p.getAttribute('title') || '').slice(0, 40), iconOnly: !txt, named: !!(host.getAttribute('aria-label') || host.getAttribute('title') || p.getAttribute('title') || p.getAttribute('aria-label') || txt), hidden: false });
  }
  return out;
};
(async () => {
  const b = await chromium.launch(); const inv = new Map(), rows = []; let bad = 0;
  for (const [w, h, touch] of [[1280, 800, false], [390, 844, true]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }); const p = await ctx.newPage();
    for (const [nm, url] of ROUTES) {
      if (url.includes('view=table')) { await p.goto('http://localhost:8766/'); await p.waitForTimeout(900); const tb = await p.$('[data-view="table"], #v-table, button[title*="able"]'); if (tb) await tb.click().catch(() => {}); }
      else await p.goto('http://localhost:8766/' + url);
      await p.waitForTimeout(1400);
      const o = await p.evaluate(JS);
      for (const i of o.icons) { const k = i.kind + '|' + i.key; const e = inv.get(k) || { kind: i.kind, key: i.key, sizes: new Set(), where: new Set(), labels: new Set(), unnamed: 0, n: 0 }; e.sizes.add(i.size); e.where.add(nm); if (i.label) e.labels.add(i.label.replace(/\s+/g, ' ')); if (i.iconOnly && !i.named) e.unnamed++; e.n++; inv.set(k, e); }
      const u = [...new Set(o.unnamed)], s = [...new Set(o.small)], f = [...new Set(o.off)];
      rows.push({ route: nm, width: w, controlsUnnamed: u, smallTargets: s, offCentre: f, icons: o.icons.length }); bad += u.length + s.length + f.length;
    }
    await ctx.close();
  }
  const md = ['| Icon | Type | Sizes (px) | Used on | Meaning (label read out) | Icon-only uses without a name |', '|---|---|---|---|---|---|'];
  for (const e of [...inv.values()].sort((a, b2) => b2.n - a.n)) md.push(`| ${e.kind === 'glyph' ? e.key : 'svg ' + e.key.replace(/\|/g, '/').replace(' d="', '').slice(0, 14)} | ${e.kind} | ${[...e.sizes].join(', ')} | ${[...e.where].slice(0, 6).join(', ')}${e.where.size > 6 ? ' +' + (e.where.size - 6) : ''} | ${[...e.labels].slice(0, 3).join(' / ')} | ${e.unnamed} |`);
  fs.writeFileSync(require('os').tmpdir() + '/icon-inventory.md', md.join('\n'));
  fs.writeFileSync(require('os').tmpdir() + '/route-audit.json', JSON.stringify(rows, null, 1));
  for (const r of rows) if (r.controlsUnnamed.length || r.smallTargets.length || r.offCentre.length) console.log('FAIL [' + r.width + '] ' + r.route + ' :: unnamed ' + JSON.stringify(r.controlsUnnamed.slice(0, 6)) + ' small ' + JSON.stringify(r.smallTargets.slice(0, 8)) + ' off ' + JSON.stringify(r.offCentre.slice(0, 4)));
  console.log('icons', inv.size, 'findings', bad); await b.close();
})();
