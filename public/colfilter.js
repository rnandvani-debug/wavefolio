/* Column filters: one filter state per table, edited from the column header, a chip row or the Filters drawer.
   CF.core is pure logic (also used by the automated tests); CF.ui draws the menus.
   Rules: OR inside one field, AND across fields. Numbers compare raw values, never rounded text.
   A value that is missing (pending, not recorded, unavailable) never passes a numeric or date test; it only matches "missing". */
(function (root) {
  'use strict';
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const NUM_OPS = [['gt', '>', 'greater than'], ['ge', '≥', 'at least'], ['lt', '<', 'less than'], ['le', '≤', 'at most'], ['eq', '=', 'equal to'], ['between', 'between', 'between (inclusive)'], ['available', 'has a value', 'has a value'], ['missing', 'is missing', 'is missing']];
  const TXT_OPS = [['contains', 'contains'], ['exact', 'is exactly'], ['starts', 'starts with'], ['list', 'is one of (paste symbols)']];
  const DATE_OPS = [['on', 'on'], ['range', 'between'], ['lastN', 'in the last N trading sessions']];

  // "5,000" or "1,25,000.5" or "-12" -> number. Anything else -> null.
  function parseNum(t) {
    if (isNum(t)) return t;
    const s = String(t == null ? '' : t).trim().replace(/[₹%\s]/g, '').replace(/,/g, '').replace(/^\u2212/, '-');
    if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
    return parseFloat(s);
  }
  // Returns { cond } or { error }.
  function build(field, raw) {
    const t = field.type;
    if (t === 'num') {
      const op = raw.op || 'gt';
      if (op === 'missing' || op === 'available') return { cond: { op } };
      const a = parseNum(raw.a);
      if (a == null) return { error: 'Enter a number, for example ' + (field.eg || '10') + '.' };
      if (op !== 'between') return { cond: { op, a } };
      const b = parseNum(raw.b);
      if (b == null) return { error: 'Enter the upper bound as a number.' };
      if (a > b) return { error: 'The lower bound (' + a + ') is above the upper bound (' + b + '). Swap them.' };
      return { cond: { op, a, b } };
    }
    if (t === 'cat') { const vals = (raw.vals || []).map(String); return vals.length ? { cond: { vals } } : { error: 'Select at least one value, or clear this filter.' }; }
    if (t === 'text') {
      const op = raw.op || 'contains', v = String(raw.v || '').trim();
      if (!v) return { error: 'Type some text, or clear this filter.' };
      if (op === 'list') { const list = v.toUpperCase().split(/[\s,;]+/).filter(Boolean); return { cond: { op, list } }; }
      return { cond: { op, v } };
    }
    if (t === 'date') {
      const op = raw.op || 'on', D = /^\d{4}-\d{2}-\d{2}$/;
      if (op === 'lastN') { const n = parseNum(raw.a); if (n == null || n < 1 || n % 1) return { error: 'Enter a whole number of trading sessions, for example 5.' }; return { cond: { op, a: n } }; }
      if (!D.test(raw.a || '')) return { error: 'Pick a date.' };
      if (op === 'on') return { cond: { op, a: raw.a } };
      if (!D.test(raw.b || '')) return { error: 'Pick the end date.' };
      if (raw.a > raw.b) return { error: 'The start date is after the end date.' };
      return { cond: { op, a: raw.a, b: raw.b } };
    }
    return { error: 'Unknown field type.' };
  }
  function test(field, cond, row) {
    const t = field.type;
    if (t === 'cat' && field.match) return cond.vals.some((x) => field.match(row, x)); // option tested by a rule, not by one stored value
    const v = field.get(row);
    if (t === 'num') {
      const has = isNum(v);
      if (cond.op === 'missing') return !has;
      if (cond.op === 'available') return has;
      if (!has) return false; // pending / not recorded never passes a numeric test
      switch (cond.op) { case 'gt': return v > cond.a; case 'ge': return v >= cond.a; case 'lt': return v < cond.a; case 'le': return v <= cond.a; case 'eq': return v === cond.a; case 'between': return v >= cond.a && v <= cond.b; default: return false; }
    }
    if (t === 'cat') return cond.vals.includes(String(v));
    if (t === 'text') {
      const s = String(v == null ? '' : v).toUpperCase(), alt = field.alt ? String(field.alt(row) || '').toUpperCase() : '';
      if (cond.op === 'list') return cond.list.includes(s);
      const q = cond.v.toUpperCase();
      if (cond.op === 'exact') return s === q;
      if (cond.op === 'starts') return s.startsWith(q) || alt.startsWith(q);
      return s.includes(q) || alt.includes(q);
    }
    if (t === 'date') {
      if (cond.op === 'lastN') { const n = field.sessions ? field.sessions(row) : null; return isNum(n) && n < cond.a; }
      if (!v) return false;
      return cond.op === 'on' ? v === cond.a : v >= cond.a && v <= cond.b;
    }
    return true;
  }
  // AND across fields. `skip` leaves one field out (for counts inside that field's own menu).
  function apply(rows, fields, state, skip) {
    const act = Object.keys(state).filter((k) => state[k] && fields[k] && k !== skip);
    return act.length ? rows.filter((r) => act.every((k) => test(fields[k], state[k], r))) : rows.slice();
  }
  const nf = (x, u) => (u === '₹ Cr' ? x.toLocaleString('en-IN') : String(x));
  function describe(field, cond) {
    const u = field.unit ? (field.unit === '%' ? '%' : ' ' + field.unit) : '', L = field.label, t = field.type;
    if (t === 'num') {
      if (cond.op === 'missing') return L + ': ' + (field.missing || 'missing');
      if (cond.op === 'available') return L + ': has a value';
      if (cond.op === 'between') return L + ' ' + nf(cond.a, field.unit) + ' to ' + nf(cond.b, field.unit) + u;
      return L + ' ' + NUM_OPS.find((o) => o[0] === cond.op)[1] + ' ' + nf(cond.a, field.unit) + u;
    }
    if (t === 'cat') { const names = cond.vals.map((v) => { const o = (field.options || []).find((x) => String(x[0]) === v); return o ? o[1] : v; }); return L + ': ' + (names.length > 2 ? names.slice(0, 2).join(' or ') + ' +' + (names.length - 2) : names.join(' or ')); }
    if (t === 'text') return cond.op === 'list' ? L + ': one of ' + cond.list.length + ' symbols' : L + ' ' + TXT_OPS.find((o) => o[0] === cond.op)[1] + ' “' + cond.v + '”';
    if (t === 'date') return cond.op === 'lastN' ? L + ': last ' + cond.a + ' trading sessions' : cond.op === 'on' ? L + ' on ' + cond.a : L + ' ' + cond.a + ' to ' + cond.b;
    return L;
  }
  const core = { parseNum, build, test, apply, describe, NUM_OPS, TXT_OPS, DATE_OPS };

  /* ------------------------------ menus ------------------------------ */
  const ICON = {
    funnel: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 3h12l-4.6 5.4v4.2l-2.8 1.4V8.4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    funnelOn: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 3h12l-4.6 5.4v4.2l-2.8 1.4V8.4z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    x: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    up: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 3v10M4 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    down: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 13V3M4 9l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let open = null; // { el, trigger }
  function close(restore) {
    if (!open) return; const o = open; open = null; o.el.remove(); if (o.back) o.back.remove();
    document.removeEventListener('keydown', onKey, true); document.removeEventListener('mousedown', onOut, true);
    if (o.trigger) o.trigger.setAttribute('aria-expanded', 'false');
    if (restore !== false && o.trigger && document.contains(o.trigger)) o.trigger.focus();
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
  function onOut(e) { if (open && !open.el.contains(e.target) && e.target !== open.trigger && !(open.trigger && open.trigger.contains(e.target))) close(false); }
  function place(el, trigger) {
    const sheet = window.innerWidth <= 640;
    el.classList.toggle('cf-sheet', sheet);
    if (sheet) { el.style.left = el.style.top = ''; return; }
    const r = trigger.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let x = Math.min(Math.max(8, r.left), vw - w - 8), y = r.bottom + 6;
    if (y + h > vh - 8) y = Math.max(8, vh - h - 8);
    el.style.left = x + 'px'; el.style.top = y + 'px';
  }
  function show(el, trigger, sheetAlways) {
    close(false);
    let back = null;
    if (window.innerWidth <= 640 || sheetAlways) { back = document.createElement('div'); back.className = 'cf-back'; document.body.appendChild(back); }
    document.body.appendChild(el); open = { el, trigger, back };
    if (sheetAlways) el.classList.add('cf-drawer'); else place(el, trigger);
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onKey, true); document.addEventListener('mousedown', onOut, true);
    const f = el.querySelector('[data-first]') || el.querySelector('select, input, button'); if (f) f.focus();
  }
  /* cfg: { fields, state, rows(): all eligible rows, onChange(), noun } */
  function editor(cfg, key, trigger) {
    const f = cfg.fields[key], cur = cfg.state[key] || null, el = document.createElement('div');
    el.className = 'cf-pop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Filter: ' + f.label);
    const others = () => core.apply(cfg.rows(), cfg.fields, cfg.state, key);
    let body = '';
    if (f.type === 'num') {
      const op = cur ? cur.op : (f.defOp || 'gt');
      body = `<select data-op data-first aria-label="Comparison">${NUM_OPS.map(([k, s, l]) => `<option value="${k}" ${k === op ? 'selected' : ''}>${k === 'missing' && f.missing ? esc(f.missing) : s === l ? l : s + '  ' + l}</option>`).join('')}</select>
        <div class="cf-vals"><input data-a inputmode="decimal" aria-label="Value" placeholder="${esc(f.eg || '10')}" value="${cur && cur.a != null ? cur.a : ''}"><span data-and>and</span><input data-b inputmode="decimal" aria-label="Upper bound" value="${cur && cur.b != null ? cur.b : ''}"><em>${esc(f.unit || '')}</em></div>
        ${f.presets ? `<div class="cf-pre">${f.presets.map((p, i) => `<button type="button" data-pre="${i}">${esc(p[0])}</button>`).join('')}</div>` : ''}`;
    } else if (f.type === 'cat') {
      const pool = cfg.rows ? others() : null, cnt = {}; if (pool) f.options.forEach(([v]) => { cnt[String(v)] = f.match ? pool.filter((r) => f.match(r, String(v))).length : 0; }); if (pool && !f.match) pool.forEach((r) => { const v = String(f.get(r)); cnt[v] = (cnt[v] || 0) + 1; });
      const sel = new Set(cur ? cur.vals : []);
      body = `${f.options.length > 7 ? '<input data-find data-first type="search" placeholder="Find a value" aria-label="Find a value">' : ''}
        <div class="cf-all"><button type="button" data-all>Select all</button><button type="button" data-none>Clear</button></div>
        <div class="cf-list">${f.options.map(([v, n]) => `<label><input type="checkbox" value="${esc(v)}" ${sel.has(String(v)) ? 'checked' : ''}> <span>${esc(n)}</span>${pool ? `<i>${(cnt[String(v)] || 0).toLocaleString('en-IN')}</i>` : ''}</label>`).join('')}</div>`;
    } else if (f.type === 'text') {
      const op = cur ? cur.op : 'contains';
      body = `<select data-op aria-label="Match">${TXT_OPS.map(([k, l]) => `<option value="${k}" ${k === op ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <textarea data-v data-first rows="2" aria-label="Text" placeholder="${esc(f.eg || 'TCS')}">${esc(cur ? (cur.op === 'list' ? cur.list.join(' ') : cur.v) : '')}</textarea>`;
    } else {
      const op = cur ? cur.op : 'lastN';
      body = `<select data-op data-first aria-label="Date test">${DATE_OPS.map(([k, l]) => `<option value="${k}" ${k === op ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <div class="cf-vals"><input data-n inputmode="numeric" aria-label="Trading sessions" placeholder="5" value="${cur && cur.op === 'lastN' ? cur.a : ''}"><input data-a type="date" aria-label="Date" value="${cur && cur.op !== 'lastN' ? cur.a : ''}"><span data-and>to</span><input data-b type="date" aria-label="End date" value="${cur && cur.b ? cur.b : ''}"></div>`;
    }
    el.innerHTML = `<div class="cf-h"><b>${esc(f.label)}${f.unit ? ' <small>(' + esc(f.unit) + ')</small>' : ''}</b></div>
      ${f.help ? `<p class="cf-help">${esc(f.help)}</p>` : ''}${body}
      <p class="cf-err" role="alert" hidden></p>
      <div class="cf-foot"><button type="button" class="cf-clear" data-clear ${cur ? '' : 'disabled'}>Clear this filter</button><span></span><button type="button" data-cancel>Cancel</button><button type="button" class="cf-apply" data-apply>Apply</button></div>`;
    const q = (s) => el.querySelector(s), qa = (s) => [...el.querySelectorAll(s)];
    const read = () => {
      if (f.type === 'num') return { op: q('[data-op]').value, a: q('[data-a]').value, b: q('[data-b]').value };
      if (f.type === 'cat') return { vals: qa('.cf-list input:checked').map((i) => i.value) };
      if (f.type === 'text') return { op: q('[data-op]').value, v: q('[data-v]').value };
      const op = q('[data-op]').value; return { op, a: op === 'lastN' ? q('[data-n]').value : q('[data-a]').value, b: q('[data-b]').value };
    };
    const sync = () => {
      const opEl = q('[data-op]'), op = opEl ? opEl.value : '';
      if (f.type === 'num') { const none = op === 'missing' || op === 'available'; q('.cf-vals').hidden = none; q('[data-b]').hidden = q('[data-and]').hidden = op !== 'between'; }
      if (f.type === 'date') { q('[data-n]').hidden = op !== 'lastN'; q('[data-a]').hidden = op === 'lastN'; q('[data-b]').hidden = q('[data-and]').hidden = op !== 'range'; }
      const raw = read(), empty = f.type === 'cat' ? !raw.vals.length : f.type === 'text' ? !raw.v.trim() : !(op === 'missing' || op === 'available') && !String(raw.a).trim();
      const res = empty ? { cond: null } : core.build(f, raw), err = q('.cf-err'), ap = q('[data-apply]');
      err.hidden = !res.error; err.textContent = res.error || ''; ap.disabled = !!res.error;
      if (!res.error && cfg.rows) { const n = (res.cond ? others().filter((r) => core.test(f, res.cond, r)) : others()).length; ap.textContent = 'Show ' + n.toLocaleString('en-IN') + ' ' + (n === 1 ? (cfg.noun || 'rows').replace(/ches$/, 'ch').replace(/s$/, '') : cfg.noun || 'rows'); }
      return res;
    };
    el.addEventListener('input', sync); el.addEventListener('change', sync);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.pre != null) { const p = f.presets[+b.dataset.pre][1]; q('[data-op]').value = p.op; q('[data-a]').value = p.a != null ? p.a : ''; q('[data-b]').value = p.b != null ? p.b : ''; sync(); }
      else if (b.dataset.all != null) { qa('.cf-list label:not([hidden]) input').forEach((i) => { i.checked = true; }); sync(); }
      else if (b.dataset.none != null) { qa('.cf-list input').forEach((i) => { i.checked = false; }); sync(); }
      else if (b.dataset.cancel != null) close();
      else if (b.dataset.clear != null) { delete cfg.state[key]; close(); cfg.onChange(); }
      else if (b.dataset.apply != null) { const res = sync(); if (res.error) return; if (res.cond) cfg.state[key] = res.cond; else delete cfg.state[key]; close(); cfg.onChange(); }
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') { e.preventDefault(); q('[data-apply]').click(); } });
    const find = q('[data-find]'); if (find) find.addEventListener('input', () => { const t = find.value.toLowerCase(); qa('.cf-list label').forEach((l) => { l.hidden = !!t && !l.textContent.toLowerCase().includes(t); }); });
    show(el, trigger); sync();
  }
  // Drawer: every field, active ones first, searchable. For keyboard users, cards, phones and hidden columns.
  function drawer(cfg, trigger) {
    const el = document.createElement('div'); el.className = 'cf-pop'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'All filters');
    const keys = Object.keys(cfg.fields).sort((a, b) => (cfg.state[b] ? 1 : 0) - (cfg.state[a] ? 1 : 0));
    let g = null;
    el.innerHTML = `<div class="cf-h"><b>Filters</b><button type="button" data-cancel aria-label="Close filters">${ICON.x}</button></div>
      <input data-find data-first type="search" placeholder="Find a field" aria-label="Find a field">
      <div class="cf-fields">${keys.map((k) => { const f = cfg.fields[k], c = cfg.state[k], head = !c && f.group !== g ? `<h5>${esc(f.group || 'Other')}</h5>` : ''; if (!c) g = f.group; return `${head}<div class="cf-f ${c ? 'on' : ''}" data-name="${esc(f.label.toLowerCase())}"><button type="button" data-edit="${k}"><b>${esc(f.label)}</b><span>${c ? esc(core.describe(f, c)) : 'Any'}</span></button>${c ? `<button type="button" data-rm="${k}" aria-label="Remove filter: ${esc(core.describe(f, c))}">${ICON.x}</button>` : ''}</div>`; }).join('')}</div>
      <div class="cf-foot"><button type="button" class="cf-clear" data-clearall ${Object.keys(cfg.state).length ? '' : 'disabled'}>Clear all filters</button><span></span><button type="button" class="cf-apply" data-cancel>Done</button></div>`;
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.edit) { close(false); editor(cfg, b.dataset.edit, trigger); }
      else if (b.dataset.rm) { delete cfg.state[b.dataset.rm]; close(); cfg.onChange(); }
      else if (b.dataset.clearall != null) { Object.keys(cfg.state).forEach((k) => delete cfg.state[k]); close(); cfg.onChange(); }
      else if (b.dataset.cancel != null) close(); });
    const find = el.querySelector('[data-find]'); find.addEventListener('input', () => { const t = find.value.toLowerCase(); el.querySelectorAll('.cf-f').forEach((d) => { d.hidden = !!t && !d.dataset.name.includes(t); }); });
    show(el, trigger, true);
  }
  // Header cell: label button cycles the sort (ascending, descending, off); the funnel only opens the menu.
  // one unit per heading: nothing is added when the label already carries it ("Close ₹", "Day % (close)", "Base wk")
  function unitFor(label, unit) {
    if (!unit) return ''; const n = (x) => String(x).toLowerCase().replace(/\s+/g, ''), l = n(label), u = n(unit);
    if (l.includes(u) || (u === 'weeks' && /\bwks?\b|week/i.test(label)) || (u === 'months' && /\bmo\b|month/i.test(label)) || (u === '₹cr/day' && l.includes('₹cr'))) return '';
    return unit;
  }
  function th(cfg, key, label, o) {
    o = o || {}; const f = cfg.fields[key], on = !!cfg.state[key], s = cfg.sort && cfg.sort.key === key ? (cfg.sort.asc ? 'ascending' : 'descending') : 'none';
    return `<th scope="col" class="cf-th ${o.num ? 'n' : ''} ${o.fx ? 'fx' : ''}" aria-sort="${s}"><span class="cf-thi"><button type="button" class="cf-sort" data-sort="${key}" title="Sort by ${esc(label)}">${esc(label)}${f && unitFor(label, f.unit) ? ` <small>${esc(unitFor(label, f.unit))}</small>` : ''}${s === 'ascending' ? ICON.up : s === 'descending' ? ICON.down : ''}</button>${f ? `<button type="button" class="cf-fun ${on ? 'on' : ''}" data-fun="${key}" aria-haspopup="dialog" aria-expanded="false" aria-label="${on ? 'Edit filter: ' + esc(core.describe(f, cfg.state[key])) : 'Filter ' + esc(f.label)}">${on ? ICON.funnelOn : ICON.funnel}</button>` : ''}</span></th>`;
  }
  function chips(cfg, max) {
    const keys = Object.keys(cfg.state).filter((k) => cfg.state[k] && cfg.fields[k]); if (!keys.length) return '';
    const lim = max || (window.innerWidth <= 640 ? 1 : 3);
    return `<div class="cf-chips" role="group" aria-label="Active filters">${keys.slice(0, lim).map((k) => { const d = esc(core.describe(cfg.fields[k], cfg.state[k])); return `<span class="cf-chip">${ICON.funnelOn}<button type="button" data-chip="${k}" title="Edit this filter">${d}</button><button type="button" data-chipx="${k}" aria-label="Remove filter: ${d}">${ICON.x}</button></span>`; }).join('')}${keys.length > lim ? `<button type="button" class="cf-more" data-drawer>+${keys.length - lim} more</button>` : ''}<button type="button" class="cf-clr" data-clearall>Clear filters</button></div>`;
  }
  // One listener for a container that holds the header, the chip row and the Filters button.
  function bind(host, cfg) {
    host.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || !host.contains(b)) return;
      if (b.dataset.fun) { e.stopPropagation(); if (open && open.trigger === b) close(); else editor(cfg, b.dataset.fun, b); }
      else if (b.dataset.sort) { const k = b.dataset.sort, s = cfg.sort; if (!s || s.key !== k) cfg.sort = { key: k, asc: true }; else if (s.asc) cfg.sort = { key: k, asc: false }; else cfg.sort = null; cfg.onSort(); }
      else if (b.dataset.chip) editor(cfg, b.dataset.chip, b);
      else if (b.dataset.chipx) { delete cfg.state[b.dataset.chipx]; cfg.onChange(); }
      else if (b.dataset.drawer != null) drawer(cfg, b);
      else if (b.dataset.clearall != null) { Object.keys(cfg.state).forEach((k) => delete cfg.state[k]); cfg.onChange(); }
    });
  }
  const api = { core, unitFor, th, chips, bind, drawer, editor, close, ICON };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CF = api;
})(typeof window !== 'undefined' ? window : globalThis);
