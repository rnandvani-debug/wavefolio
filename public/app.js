/* WaveFolio front end v2: research dashboard (screener, stock workspace, watchlist, alerts, methodology, data sources). */
(function () {
  'use strict';
  const API = '/api';
  const NW = window.NeoWave, LW = window.LightweightCharts;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = NW.fmt;
  const ok = (v) => v != null && isFinite(v);
  const pct = (v, d = 1) => (ok(v) ? (v * 100).toFixed(d) + '%' : '—');
  const spct = (v, d = 1) => (ok(v) ? (v >= 0 ? '+' : '') + (v * 100).toFixed(d) + '%' : '—');
  const num = (v, d = 1) => (ok(v) ? (+v).toLocaleString('en-IN', { maximumFractionDigits: d }) : '—');
  const cr = (v) => (ok(v) ? Math.round(v / 1e7).toLocaleString('en-IN') : '—');
  const dt = (t, time) => (t ? new Date(t).toLocaleString('en-IN', time ? { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' } : { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }) : '—');
  const TFS = ['1d', '1wk', '1mo'], TFKEY = { '1d': 'wd', '1wk': 'ww', '1mo': 'wm' };
  const app = $('#app');
  const NA = '<span class="na">Unavailable</span>';

  // ---------- local storage ----------
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem('wf.' + k)); return v ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('wf.' + k, JSON.stringify(v)); } catch { /* full or blocked */ } },
  };
  const prefs = Object.assign({ tf: '1d' }, store.get('prefs', {}));
  const watch = new Set(store.get('watch', []));
  const saveWatch = () => store.set('watch', [...watch]);
  let alerts = store.get('alerts', []);
  const saveAlerts = () => { store.set('alerts', alerts); badge(); };

  // ---------- data ----------
  let universe = { stocks: [] }, uniMap = new Map();
  const uniReady = fetch('data/universe.json', { cache: 'no-cache' }).then((r) => r.json()).then((u) => {
    universe = u; universe.indices = u.indices || []; uniMap = new Map([...u.stocks, ...universe.indices].map((x) => [x.s, x])); evalAlerts(); headerStatus();
  }).catch(() => {});
  const cache = new Map();
  function getJSON(url) {
    if (!cache.has(url)) {
      cache.set(url, fetch(url).then(async (r) => {
        const j = await r.json().catch(() => ({ error: 'Bad response (' + r.status + ')' }));
        if (!r.ok || j.error) throw new Error(j.error || 'HTTP ' + r.status);
        return j;
      }).catch((e) => { cache.delete(url); throw e; }));
    }
    return cache.get(url);
  }
  const chart = (s, i) => getJSON(`${API}/chart?s=${encodeURIComponent(s)}&i=${i}`);
  const fund = (s, p) => getJSON(`${API}/fund?s=${encodeURIComponent(s)}${p ? '&p=' + p : ''}`);
  async function analyzeAll(sym) {
    const charts = await Promise.all(TFS.map((i) => chart(sym, i).catch((e) => ({ error: e.message, interval: i }))));
    const res = {};
    charts.forEach((c, k) => { res[TFS[k]] = c.error ? { error: c.error, name: NW.TF[TFS[k]].name, interval: TFS[k] } : NW.analyze(c.bars, TFS[k]); });
    return { charts, res, overall: NW.overall(res) };
  }

  // ---------- market status (schedule based) ----------
  function marketState() {
    const now = new Date(Date.now() + 19800e3), day = now.getUTCDay(), m = now.getUTCHours() * 60 + now.getUTCMinutes();
    const open = day >= 1 && day <= 5 && m >= 555 && m <= 930;
    return { open, text: open ? 'NSE open' : 'NSE closed' };
  }
  function headerStatus() {
    const el = $('#mkt'); if (!el) return; const ms = marketState();
    el.innerHTML = `<span class="dotc ${ms.open ? 'on' : ''}"></span>${ms.text}<span class="dim"><span class="sb-long"> · charts and wave counts use settled closes, refreshed 3:45 PM IST on trading days · list data ${universe.built ? dt(universe.built, true) : 'starter'}</span></span>`;
  }
  function freshness(c) {
    if (!c || !c.lastBar) return { k: 'Unavailable', cls: 'neutral' };
    const age = (Date.now() - (c.marketTime || c.lastBar)) / 3600e3;
    if (c.todayHeld) return { k: 'Last close · today is added after 3:45 PM', cls: 'neutral' };
    if (marketState().open && age < 1) return { k: 'Delayed (about 15 min)', cls: 'watch' };
    if (age > 24 * 5) return { k: 'Stale', cls: 'bear' };
    return { k: 'End-of-day', cls: 'neutral' };
  }

  // ---------- search ----------
  const q = $('#q'), sugg = $('#sugg');
  let sel = -1, items = [];
  const cleanSym = (t) => t.trim().toUpperCase().replace(/^(NSE|BSE)\s*:\s*/, '').replace(/\.NS$/, '').replace(/\s+/g, '');
  function search(text) {
    const t = text.trim().toUpperCase().replace(/^(NSE|BSE)\s*:\s*/, '');
    if (!t) return [];
    const out = [];
    for (const x of [...(universe.indices || []), ...universe.stocks]) {
      const s = x.s, n = (x.n || '').toUpperCase();
      const score = s === t ? 0 : s.startsWith(t) ? 1 : n.startsWith(t) ? 2 : n.includes(t) ? 3 : s.includes(t) ? 4 : 9;
      if (score < 9) out.push([score, x.idx ? -1e12 : (x.mc ? -x.mc : 0), x]);
    }
    out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return out.slice(0, 10).map((x) => x[2]);
  }
  function showSugg() {
    const raw = cleanSym(q.value);
    if (!q.value.trim()) {
      items = store.get('recent', []).map((s) => uniMap.get(s) || { s }).slice(0, 8);
      if (!items.length) { sugg.hidden = true; return; }
      sel = -1;
      sugg.innerHTML = '<li class="shead-li">Recent searches</li>' + items.map((x, k) => `<li role="option" data-k="${k}"><b>${esc(x.s)}</b><span>${esc(x.n || '')}</span></li>`).join('');
      sugg.hidden = false; return;
    }
    items = search(q.value); sel = items.length ? 0 : -1;
    if (raw && !items.some((x) => x.s === raw) && /^[A-Z0-9&\-^._=]{1,24}$/.test(raw)) items.push({ s: raw, n: 'Open this symbol as typed' });
    if (!items.length) { sugg.hidden = true; return; }
    sugg.innerHTML = items.map((x, k) => `<li role="option" data-k="${k}" class="${k === sel ? 'on' : ''}"><b>${esc(x.s)}</b><span>${esc(x.n || '')}${x.mc ? ' · ₹' + num(x.mc, 0) + ' Cr' : ''}</span></li>`).join('');
    sugg.hidden = false;
  }
  function go(sym) {
    sugg.hidden = true; q.value = ''; q.blur();
    const rec = [sym, ...store.get('recent', []).filter((s) => s !== sym)].slice(0, 8); store.set('recent', rec);
    location.hash = '#/s/' + encodeURIComponent(sym);
  }
  q.addEventListener('input', showSugg); q.addEventListener('focus', showSugg);
  q.addEventListener('keydown', (e) => {
    const lis = $$('li[data-k]', sugg);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (!items.length) return;
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      lis.forEach((li, k) => li.classList.toggle('on', k === sel));
    } else if (e.key === 'Enter') {
      const t = items[sel] || (q.value.trim() && { s: cleanSym(q.value) });
      if (t && t.s) go(t.s);
    } else if (e.key === 'Escape') { sugg.hidden = true; }
  });
  sugg.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-k]'); if (li) { e.preventDefault(); go(items[+li.dataset.k].s); } });
  q.addEventListener('blur', () => setTimeout(() => (sugg.hidden = true), 120));
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); q.focus(); } });
  const prefTf = $('#pref-tf');
  if (prefTf) { prefTf.value = prefs.tf; prefTf.addEventListener('change', () => { prefs.tf = prefTf.value; store.set('prefs', prefs); }); }

  document.addEventListener('click', (e) => { $$('details.dd[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $$('details.dd[open]').forEach((d) => (d.open = false)); });
  // ---------- router ----------
  let activeChart = null;
  function route() {
    if (activeChart) { activeChart.remove(); activeChart = null; }
    const h = location.hash.replace(/^#\/?/, '');
    window.scrollTo({ top: 0, behavior: 'instant' });
    app.classList.remove('enter'); void app.offsetWidth; app.classList.add('enter');
    $$('.nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#/' + h.split('/')[0] || (h === '' && a.getAttribute('href') === '#/')));
    if (h.startsWith('s/')) return stockPage(cleanSym(decodeURIComponent(h.slice(2))));
    document.title = 'WaveFolio: NEoWave + fundamentals for NSE stocks';
    if (h === 'indices') return indicesPage();
    if (h === 'fundamentals') return fundPage();
    if (h === 'commodities') return indicesPage(true);
    if (h === 'fno') return fnoPage();
    if (h === 'vcp') return vcpPage();
    if (h === 'learn' || h.startsWith('learn/')) return window.WFLearn ? window.WFLearn.render(app, h) : aboutPage();
    if (h === 'performance') return perfPage();
    if (h === 'about') return aboutPage();
    if (h === 'sources') return sourcesPage();
    if (h === 'alerts') return alertsPage();
    if (h === 'watchlist') return screenerPage(true);
    return screenerPage(false);
  }
  // No table may scroll sideways: a table that does not fit its box is redrawn as stacked cards, each value beside its column name.
  let fitT = 0;
  function fitTables() {
    for (const w of $$('.tablewrap')) {
      if (!w.offsetWidth) continue;
      w.classList.remove('stk');
      if (w.scrollWidth <= w.clientWidth + 2) continue;
      const heads = [...w.querySelectorAll('thead th')].map((th) => th.textContent.trim());
      w.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { if (heads[i] != null && td.colSpan === 1) td.dataset.l = heads[i]; }));
      w.classList.add('stk');
    }
  }
  const fitSoon = () => { clearTimeout(fitT); fitT = setTimeout(fitTables, 60); };
  new MutationObserver(fitSoon).observe(app, { childList: true, subtree: true });
  window.addEventListener('resize', fitSoon);
  window.addEventListener('hashchange', route);

  // ---------- shared badges ----------
  const ICON = { bullish: '▲', bearish: '▼', sideways: '◆', transitional: '◇' };
  const SHORT = { BUY: 'C✓', CORR: 'C', W2: '2', W2R: '2→3', W3: '3', W4: '4', W5: '5', IMP: '5✓', TRI: 'Tri', DIA: 'Dia', DONE: 'done', NONE: '–' };
  function waveBadge(w) {
    if (w === undefined) return '<span class="dim" title="Not calculated yet">…</span>';
    if (!w) return '<span class="na" title="No price history or fetch failed">n/a</span>';
    const dr = w.dr || (w.t === 'bear' ? 'bearish' : w.t === 'bull' || w.t === 'buy' ? 'bullish' : 'sideways');
    const title = `${w.pn || w.l} · ${dr}${w.cs ? ' · ' + w.cs : ''}${w.cf ? ' · confidence ' + ({ H: 'high', M: 'medium', L: 'low' }[w.cf]) : ''}`;
    const m = w.c === 'NONE' ? '' : w.m === 'E' ? '<b class="mth mth-e" title="Classic Elliott Wave count: no clean NEoWave count on this chart">EW</b>' : '<b class="mth mth-n" title="NEoWave count: all Neely rules and clean straight wave lines">NW</b>';
    return `<span class="wb wb-${dr}" title="${esc((w.m === 'E' ? 'Elliott Wave count · ' : w.c === 'NONE' ? '' : 'NEoWave count · ') + title)}"><i>${ICON[dr] || '◆'}</i>${esc(SHORT[w.c] || w.c)}${m}</span>`;
  }
  const toneBadge = (label, tone, extra = '') => `<span class="badge t-${tone} bg-${tone}">${esc(label)}${extra}</span>`;
  const VRANK = { CONF: 5, DEV: 4, WATCH: 3, NEUT: 2, NODATA: 1, BEAR: 0 };

  // kind of a non-company instrument: index (points), ETF on NSE (rupees) or global commodity futures (US dollars)
  const kindOf = (x, sym) => (x && x.k) || (/=F$/.test(sym || (x && x.s) || '') ? 'cmd' : null);
  const curOf = (x, sym) => { const k = kindOf(x, sym); return k === 'cmd' ? '$' : k === 'etf' || !(x && x.idx) ? '₹' : ''; };
  const kindLabel = (x) => (x.k === 'cmd' ? 'Futures price · US$ · ' : x.k === 'etf' ? 'ETF · NSE: ' : 'Index · ') + x.s;

  // ---------- screener ----------
  const COLS = [
    { k: 's', t: 'Stock', fixed: 1 },
    { k: 'p', t: 'Price', n: 1 }, { k: 'chg', t: 'Day', n: 1 }, { k: 'mc', t: 'MCap ₹Cr', n: 1 },
    { k: 'pe', t: 'PE', n: 1 }, { k: 'pb', t: 'PB', n: 1, opt: 1 }, { k: 'q', t: 'Quality', n: 1 },
    { k: 'wd', t: 'D' }, { k: 'ww', t: 'W' }, { k: 'wm', t: 'M' },
    { k: 'pn', t: 'Pattern (selected chart)' }, { k: 'v', t: 'Research status' },
    { k: 'trd', t: 'To trigger', n: 1 }, { k: 'invd', t: 'To invalidation', n: 1 }, { k: 'rr', t: 'R/R', n: 1 },
    { k: 'roe', t: 'ROE', n: 1, opt: 1 }, { k: 'roce', t: 'ROCE', n: 1, opt: 1 }, { k: 'de', t: 'D/E', n: 1, opt: 1 },
    { k: 'sg', t: 'Sales 3y', n: 1, opt: 1 }, { k: 'pg', t: 'Profit 3y', n: 1, opt: 1 }, { k: 'pos', t: '52w pos', n: 1, opt: 1 }, { k: 'd', t: 'Updated', opt: 1 },
  ];
  const F0 = { txt: '', mcMin: '', mcMax: '', peMax: '', pbMax: '', roeMin: '', roceMin: '', deMax: '', sgMin: '', pgMin: '', omMin: '', fcf: '', posMin: '', posMax: '', qMin: '',
    tf: TFKEY[prefs.tf] || 'wd', meth: '', dir: '', fam: '', wl: '', status: '', cs: '', cf: '', trMax: '', invMax: '', rrMin: '', pe0: true, preset: '' };
  const scr = { view: store.get('view', 'cards'), sort: 'rank', asc: false, page: 0, per: 48, f: { ...F0 }, cols: store.get('cols', null) };
  const FAM = { imp: ['W2', 'W2R', 'W3', 'W4', 'W5'], impdone: ['IMP'], corr: ['CORR', 'BUY'], tri: ['TRI'], dia: ['DIA'] };
  const WL = { 2: ['W2', 'W2R'], 3: ['W3'], 4: ['W4'], 5: ['W5'], afterC: ['CORR', 'BUY'], after5: ['IMP'], thrust: ['TRI'] };
  const PRESETS = [
    { id: 'w2', t: 'Wave 2 nearing completion', d: 'Daily or weekly: wave 2 pullback with enough depth and time, uptrend count', fn: (x) => [x.wd, x.ww].some((w) => w && w.c === 'W2R' && w.d === 1) },
    { id: 'w4', t: 'Wave 4 pullback in larger uptrend', d: 'Daily wave 4 dip while the weekly count is bullish', fn: (x) => x.wd && x.wd.c === 'W4' && x.wd.d === 1 && x.ww && x.ww.dr === 'bullish' },
    { id: 'w3', t: 'Wave 3 confirmation candidates', d: 'Daily: wave 3 up under way, or wave 2 ready to end', fn: (x) => x.wd && x.wd.d === 1 && (x.wd.c === 'W3' || x.wd.c === 'W2R') },
    { id: 'corr', t: 'Corrective pattern completion', d: 'Daily or weekly: zigzag or flat down complete, next move up', fn: (x) => [x.wd, x.ww].some((w) => w && (w.c === 'CORR' || w.c === 'BUY') && w.d === 1) },
    { id: 'mw', t: 'Monthly bullish + weekly confirmation', d: 'Monthly count bullish and weekly count bullish and confirmed', fn: (x) => x.wm && x.wm.dr === 'bullish' && x.ww && x.ww.dr === 'bullish' && x.ww.cs === 'confirmed' },
    { id: 'fund', t: 'Strong fundamentals + emerging setup', d: 'Quality score 70 or more, and research status confirmed, developing or watch', fn: (x) => x.q >= 70 && x.v && ['CONF', 'DEV', 'WATCH'].includes(x.v.c) },
    { id: 'bear', t: 'Bearish structure / avoid list', d: 'Two or more timeframes with bearish counts', fn: (x) => x.v && x.v.c === 'BEAR' },
  ];
  const pos52 = (x) => (ok(x.p) && x.h52 > x.l52 ? (x.p - x.l52) / (x.h52 - x.l52) : null);
  const selW = (x) => x[scr.f.tf];
  const trd = (x) => { const w = selW(x); return w && ok(w.tr) && ok(x.p) ? w.tr / x.p - 1 : null; };
  const invd = (x) => { const w = selW(x); return w && ok(w.inv) && ok(x.p) ? w.inv / x.p - 1 : null; };
  const rank = (x) => (x.v ? VRANK[x.v.c] ?? 1 : -1) * 1000 + (ok(x.q) ? x.q : 0);
  const hasF = () => universe.stocks.some((x) => x.pe != null);
  function filtered(wlOnly) {
    const f = scr.f, t = f.txt.trim().toUpperCase(), n = (v) => (v === '' || v == null ? null : +v);
    const preset = PRESETS.find((p) => p.id === f.preset);
    const lim = { mcMin: n(f.mcMin), mcMax: n(f.mcMax), peMax: n(f.peMax), pbMax: n(f.pbMax), roeMin: n(f.roeMin), roceMin: n(f.roceMin), deMax: n(f.deMax), sgMin: n(f.sgMin), pgMin: n(f.pgMin), omMin: n(f.omMin), posMin: n(f.posMin), posMax: n(f.posMax), qMin: n(f.qMin), trMax: n(f.trMax), invMax: n(f.invMax), rrMin: n(f.rrMin) };
    const useF = hasF();
    let rows = (wlOnly ? [...(universe.indices || []), ...universe.stocks] : universe.stocks).filter((x) => {
      if (f.pe0 && useF && !x.idx && !(x.pe > 0)) return false;
      if (wlOnly && !watch.has(x.s)) return false;
      if (t && !x.s.includes(t) && !(x.n || '').toUpperCase().includes(t)) return false;
      if (lim.mcMin != null && !(x.mc >= lim.mcMin)) return false;
      if (lim.mcMax != null && !(x.mc <= lim.mcMax)) return false;
      if (lim.peMax != null && !(x.pe <= lim.peMax)) return false;
      if (lim.pbMax != null && !(x.pb <= lim.pbMax)) return false;
      if (lim.roeMin != null && !(x.roe * 100 >= lim.roeMin)) return false;
      if (lim.roceMin != null && !(x.roce * 100 >= lim.roceMin)) return false;
      if (lim.deMax != null && !(x.de <= lim.deMax)) return false;
      if (lim.sgMin != null && !(x.sg * 100 >= lim.sgMin)) return false;
      if (lim.pgMin != null && !(x.pg * 100 >= lim.pgMin)) return false;
      if (lim.omMin != null && !(x.om * 100 >= lim.omMin)) return false;
      if (f.fcf === '1' && x.fcf !== 1) return false;
      if (lim.qMin != null && !(x.q >= lim.qMin)) return false;
      const p52 = pos52(x);
      if (lim.posMin != null && !(p52 * 100 >= lim.posMin)) return false;
      if (lim.posMax != null && !(p52 != null && p52 * 100 <= lim.posMax)) return false;
      if (f.status && !(x.v && x.v.c === f.status)) return false;
      const w = selW(x);
      if (f.dir && !(w && w.dr === f.dir)) return false;
      if (f.fam && !(w && FAM[f.fam].includes(w.c))) return false;
      if (f.wl && !(w && WL[f.wl].includes(w.c))) return false;
      if (f.cs && !(w && w.cs === f.cs)) return false;
      if (f.cf && !(w && w.cf === f.cf)) return false;
      if (f.meth && !(w && w.c !== 'NONE' && (w.m || 'N') === f.meth)) return false;
      if (lim.trMax != null) { const d = trd(x); if (!(d != null && Math.abs(d) * 100 <= lim.trMax)) return false; }
      if (lim.invMax != null) { const d = invd(x); if (!(d != null && Math.abs(d) * 100 <= lim.invMax)) return false; }
      if (lim.rrMin != null && !(w && w.rr >= lim.rrMin)) return false;
      if (preset && !preset.fn(x)) return false;
      return true;
    });
    const key = scr.sort, dir = scr.asc ? 1 : -1;
    const val = (x) => key === 'rank' ? rank(x) : key === 'pos' ? pos52(x) : key === 'trd' ? (trd(x) == null ? null : Math.abs(trd(x))) : key === 'invd' ? (invd(x) == null ? null : Math.abs(invd(x))) : key === 'rr' ? selW(x)?.rr ?? null
      : key === 'pn' ? selW(x)?.pn ?? null : key === 'v' ? (x.v ? VRANK[x.v.c] : null) : ['wd', 'ww', 'wm'].includes(key) ? (x[key] ? (x[key].dr === 'bullish' ? 3 : x[key].dr === 'transitional' ? 2 : x[key].dr === 'sideways' ? 1 : 0) : null) : x[key];
    rows = rows.slice().sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1;
      return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir || (b.mc || 0) - (a.mc || 0);
    });
    return rows;
  }
  const inp = (id, label, key, ph = '', w = 84) => `<label>${label}<input id="f-${id}" data-f="${key}" type="number" placeholder="${ph}" value="${esc(scr.f[key])}" style="width:${w}px"></label>`;
  const sel2 = (label, key, opts) => `<label>${label}<select data-f="${key}">${opts.map(([v, t]) => `<option value="${v}" ${String(scr.f[key]) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  async function screenerPage(wlOnly) {
    app.innerHTML = '<div class="loading">Loading stock list…</div>';
    await uniReady;
    const st = universe.stocks, useF = hasF(), stats = universe.stats || {};
    const nPE = st.filter((x) => x.pe > 0).length, noData = st.filter((x) => x.p == null).length, nonPos = st.length - nPE - noData;
    const hasWave = st.some((x) => x.v);
    const cols = scr.cols || COLS.filter((c) => !c.opt).map((c) => c.k);
    const saved = store.get('filters', {});
    const IC = {
      scan: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
      filter: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg>',
      cols: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/></svg>',
      dl: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"/></svg>',
      info: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
      cards: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>',
      table: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    };
    const curPreset = PRESETS.find((p) => p.id === scr.f.preset);
    app.innerHTML = `
      <div class="hbar">
        <h1>${wlOnly ? 'Watchlist' : 'Stocks'}</h1>
        <input class="hfind" data-f="txt" type="text" placeholder="Filter by name…" value="${esc(scr.f.txt)}" aria-label="Filter by name or symbol">
        <div class="seg" role="group" aria-label="Wave chart timeframe">${[['wd', 'Daily'], ['ww', 'Weekly'], ['wm', 'Monthly']].map(([k, t]) => `<button data-tf="${k}" class="${scr.f.tf === k ? 'on' : ''}">${t}</button>`).join('')}</div>
        ${wlOnly ? '' : `<details class="dd" id="dd-scan"><summary class="hbtn ${curPreset ? 'act' : ''}">${IC.scan}<span id="scan-l">${curPreset ? esc(curPreset.t) : 'Scans'}</span><i class="car">▾</i></summary>
          <div class="ddp"><button class="ddi" data-preset="">All stocks <span>No scan applied</span></button>${PRESETS.map((p) => `<button class="ddi ${scr.f.preset === p.id ? 'on' : ''}" data-preset="${p.id}">${p.t}<span>${esc(p.d)}</span></button>`).join('')}</div></details>`}
        <details class="dd" id="dd-filter"><summary class="hbtn">${IC.filter}<span>Filters</span><b class="fcount" id="fcount" hidden></b><i class="car">▾</i></summary>
          <div class="ddp wide">
            <div class="ddh">Wave, on the selected chart</div>
            <div class="filters">
              ${sel2('Research status', 'status', [['', 'Any'], ['CONF', 'Confirmed bullish structure'], ['DEV', 'Bullish setup developing'], ['WATCH', 'Watch for confirmation'], ['NEUT', 'Neutral / conflicting'], ['BEAR', 'Bearish risk'], ['NODATA', 'Avoid / insufficient evidence']])}
              ${sel2('Direction', 'dir', [['', 'Any'], ['bullish', '▲ Bullish'], ['bearish', '▼ Bearish'], ['transitional', '◇ Transitional'], ['sideways', '◆ Sideways']])}
              ${sel2('Current wave', 'wl', [['', 'Any'], ['2', 'Wave 2'], ['3', 'Wave 3'], ['4', 'Wave 4'], ['5', 'Wave 5'], ['afterC', 'After C (A-B-C done)'], ['after5', 'After wave 5'], ['thrust', 'Triangle thrust']])}
              ${sel2('Wave family', 'fam', [['', 'Any'], ['imp', 'Impulse in progress'], ['impdone', 'Impulse complete'], ['corr', 'Zigzag / flat complete'], ['tri', 'Triangle'], ['dia', 'Diametric']])}
              ${sel2('Confirmation', 'cs', [['', 'Any'], ['confirmed', 'Confirmed'], ['developing', 'Developing'], ['unconfirmed', 'Unconfirmed']])}
              ${sel2('Confidence', 'cf', [['', 'Any'], ['H', 'High'], ['M', 'Medium'], ['L', 'Low']])}
              ${sel2('Wave method', 'meth', [['', 'Any'], ['N', 'NEoWave'], ['E', 'Elliott Wave']])}
              ${inp('tr', 'Trigger within %', 'trMax')}${inp('inv', 'Invalidation within %', 'invMax', '', 110)}${inp('rr', 'Min R/R', 'rrMin', '', 70)}
            </div>
            <div class="ddh">Fundamentals</div>
            <div class="filters">
              ${inp('q', 'Min quality', 'qMin', '0–100', 78)}${inp('mc', 'Min MCap ₹Cr', 'mcMin', '', 96)}${inp('mcx', 'Max MCap ₹Cr', 'mcMax', '', 96)}${inp('pe', 'Max PE', 'peMax', '', 70)}${inp('pb', 'Max PB', 'pbMax', '', 70)}${inp('roe', 'Min ROE %', 'roeMin', '', 78)}${inp('roce', 'Min ROCE %', 'roceMin', '', 86)}
              ${inp('de', 'Max D/E', 'deMax', '', 70)}${inp('sg', 'Min sales 3y %', 'sgMin', '', 100)}${inp('pg', 'Min profit 3y %', 'pgMin', '', 104)}${inp('om', 'Min op. margin %', 'omMin', '', 110)}
              ${sel2('Free cash flow', 'fcf', [['', 'Any'], ['1', 'Positive']])}
              ${inp('pmin', '52w pos min %', 'posMin', '', 100)}${inp('pmax', '52w pos max %', 'posMax', '', 100)}
              <label class="chk"><input data-f="pe0" type="checkbox" ${scr.f.pe0 ? 'checked' : ''} ${useF ? '' : 'disabled'}> PE &gt; 0 only</label>
            </div>
            <div class="ddh">Saved filters</div>
            <div class="filters">
              <label>Load<select id="sv-load"><option value="">Choose…</option>${Object.keys(saved).map((k) => `<option>${esc(k)}</option>`).join('')}</select></label>
              <label>Save current as<input id="sv-name" type="text" placeholder="name" style="width:130px"></label>
              <button class="btn sm" id="sv-save">Save</button><button class="btn sm" id="sv-del">Delete selected</button><span class="sp"></span><button class="btn sm" id="reset">Reset all</button>
            </div>
            <p class="dim small" style="margin:8px 0 0">Not available as filters (no verified data source): sector, promoter and institutional holding, promoter pledge.</p>
          </div></details>
        <label class="hsort" title="Sort order">Sort<select id="sortsel">${[['rank', 'Research status'], ['mc', 'Market cap'], ['chg', 'Day change'], ['q', 'Quality score'], ['pe', 'PE (low first)'], ['rr', 'Risk / reward'], ['trd', 'Nearest to trigger'], ['pos', '52-week position'], ['s', 'Name']].map(([v, t]) => `<option value="${v}" ${scr.sort === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <span class="sp"></span>
        <div class="seg icons" role="group" aria-label="View"><button data-view="cards" class="${scr.view === 'cards' ? 'on' : ''}" title="Card view" aria-label="Card view">${IC.cards}</button><button data-view="table" class="${scr.view === 'table' ? 'on' : ''}" title="Table view" aria-label="Table view">${IC.table}</button></div>
        <details class="dd right" id="dd-cols" ${scr.view === 'table' ? '' : 'hidden'}><summary class="hbtn ico" title="Choose table columns" aria-label="Columns">${IC.cols}</summary>
          <div class="ddp"><div class="ddh">Table columns</div><div class="colpick">${COLS.filter((c) => !c.fixed).map((c) => `<label><input type="checkbox" data-col="${c.k}" ${cols.includes(c.k) ? 'checked' : ''}> ${c.t}</label>`).join('')}</div></div></details>
        <button class="hbtn ico" id="csv" title="Download this list as CSV" aria-label="Download CSV">${IC.dl}</button>
        <details class="dd right" id="dd-info"><summary class="hbtn ico" title="About this list" aria-label="About this list">${IC.info}</summary>
          <div class="ddp wide">
            <div class="ddh">This list</div>
            <ul class="ulist">
              <li><b>${st.length.toLocaleString('en-IN')}</b> NSE equities (series EQ, BE, BZ)</li>
              <li><b>${useF ? nPE.toLocaleString('en-IN') : '—'}</b> with PE &gt; 0 ${scr.f.pe0 ? '(shown)' : ''}</li>
              <li><b>${useF ? nonPos.toLocaleString('en-IN') : '—'}</b> excluded: loss-making or no earnings data</li>
              <li><b>${noData}</b> with no price data${stats.failed ? ` (${stats.failed} fetch failures in the last build)` : ''}</li>
              <li>Data as of <b>${universe.built ? dt(universe.built, true) : 'starter list'}</b>, rebuilt every weekday at 3:45 PM IST</li>
            </ul>
            <div class="ddh">Wave badges</div>
            <p class="small muted" style="margin:0">▲ bullish ▼ bearish ◇ transitional ◆ sideways · <b>2, 3, 4, 5</b> wave now running · <b>2→3</b> wave 2 ready to end · <b>C</b> A-B-C correction complete, unconfirmed · <b>C✓</b> confirmed by 0-B line break · <b>5✓</b> five waves complete · <b>Tri</b> triangle · <b>Dia</b> diametric.</p>
            <div class="ddh">How to read it</div>
            <p class="small muted" style="margin:0">Counts are generated by an algorithm (${esc(universe.engine || NW.VERSION)}) and are not reviewed by an analyst. “Confirmed bullish structure” means a completed zigzag or flat with its 0-B line broken. It describes the chart only: it is not a forecast and says nothing about the business. An earlier engine version was backtested on Nifty 50 daily charts; the current engine has not been re-tested, so judge it by the live record on the Performance tab. Research tool only. Not investment advice. No return or profit is guaranteed.</p>
          </div></details>
      </div>
      <div class="chips" id="chips"></div>
      <div class="cards" id="cards"></div>
      <div class="tablewrap" id="twrap"><table class="scr"><thead><tr id="thead"></tr></thead><tbody id="rows"></tbody></table></div>
      <div class="tbar foot2"><span id="count" class="muted"></span><span class="sp"></span>
        <button class="btn sm" id="prev">‹ Prev</button><span id="pg" class="muted"></span><button class="btn sm" id="next">Next ›</button></div>
      ${hasWave ? '' : '<div class="note">Research status and monthly counts for the whole list are calculated during the site build. They will fill in when the next build finishes.</div>'}`;
    $$('details.dd').forEach((d) => d.addEventListener('toggle', () => { if (d.open) $$('details.dd').forEach((o) => { if (o !== d) o.open = false; }); }));
    $$('[data-tf]').forEach((b) => b.addEventListener('click', () => { scr.f.tf = b.dataset.tf; $$('[data-tf]').forEach((x) => x.classList.toggle('on', x === b)); scr.page = 0; drawRows(wlOnly); }));
    $$('[data-view]').forEach((b) => b.addEventListener('click', () => { scr.view = b.dataset.view; store.set('view', scr.view); $$('[data-view]').forEach((x) => x.classList.toggle('on', x === b)); $('#dd-cols').hidden = scr.view !== 'table'; drawRows(wlOnly); }));
    $('#sortsel').addEventListener('change', (e) => { scr.sort = e.target.value; scr.asc = ['s', 'pe', 'trd'].includes(scr.sort); scr.page = 0; drawRows(wlOnly); });
    const redraw = () => { scr.page = 0; drawRows(wlOnly); };
    $$('[data-f]').forEach((el) => el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => { scr.f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; redraw(); }));
    $$('[data-preset]').forEach((b) => b.addEventListener('click', () => { scr.f.preset = b.dataset.preset; const pr = PRESETS.find((p) => p.id === scr.f.preset); $$('[data-preset]').forEach((x) => x.classList.toggle('on', !!scr.f.preset && x.dataset.preset === scr.f.preset)); $('#scan-l').textContent = pr ? pr.t : 'Scans'; $('#dd-scan > summary').classList.toggle('act', !!pr); $('#dd-scan').open = false; redraw(); }));
    $('#reset').addEventListener('click', () => { scr.f = { ...F0 }; scr.sort = 'rank'; scr.asc = false; screenerPage(wlOnly); });
    $$('[data-col]').forEach((c) => c.addEventListener('change', () => { scr.cols = $$('[data-col]').filter((x) => x.checked).map((x) => x.dataset.col); store.set('cols', scr.cols); drawRows(wlOnly); }));
    $('#sv-save').addEventListener('click', () => { const nm = $('#sv-name').value.trim(); if (!nm) return; const s = store.get('filters', {}); s[nm] = { f: scr.f, sort: scr.sort, asc: scr.asc }; store.set('filters', s); screenerPage(wlOnly); });
    $('#sv-load').addEventListener('change', (e) => { const s = store.get('filters', {})[e.target.value]; if (s) { scr.f = { ...F0, ...s.f }; scr.sort = s.sort; scr.asc = s.asc; screenerPage(wlOnly).then(() => { const l = $('#sv-load'); if (l) l.value = e.target.value; }); } });
    $('#sv-del').addEventListener('click', () => { const k = $('#sv-load').value; if (!k) return; const s = store.get('filters', {}); delete s[k]; store.set('filters', s); screenerPage(wlOnly); });
    $('#prev').addEventListener('click', () => { if (scr.page > 0) { scr.page--; drawRows(wlOnly); } });
    $('#next').addEventListener('click', () => { scr.page++; drawRows(wlOnly); });
    $('#csv').addEventListener('click', () => downloadCSV(filtered(wlOnly)));
    drawRows(wlOnly);
  }
  function cell(c, x) {
    const w = selW(x);
    switch (c.k) {
      case 's': return `<td class="fx"><button class="star ${watch.has(x.s) ? 'on' : ''}" data-star="${esc(x.s)}" title="Add to or remove from watchlist" aria-label="Watchlist">${watch.has(x.s) ? '★' : '☆'}</button><span class="sym">${esc(x.s)}</span><span class="nm">${esc((x.n || '').slice(0, 30))}</span></td>`;
      case 'p': return `<td class="n">${fmt(x.p)}</td>`;
      case 'chg': return `<td class="n ${x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : ''}">${spct(x.chg, 2)}</td>`;
      case 'mc': return `<td class="n">${num(x.mc, 0)}</td>`;
      case 'pe': return `<td class="n">${num(x.pe)}</td>`;
      case 'pb': return `<td class="n">${num(x.pb)}</td>`;
      case 'q': return `<td class="n">${ok(x.q) ? `<span class="qs q${x.q >= 75 ? 4 : x.q >= 55 ? 3 : x.q >= 35 ? 2 : 1}" title="Fundamental quality score, 0–100">${x.q}</span>` : '<span class="dim">—</span>'}</td>`;
      case 'wd': case 'ww': case 'wm': return `<td class="${scr.f.tf === c.k ? 'selcol' : ''}">${waveBadge(x[c.k])}</td>`;
      case 'pn': return `<td class="muted">${w ? esc(w.pn || w.l) + (w.wl ? ` <span class="dim">· now: ${esc(w.wl)}</span>` : '') : '<span class="dim">—</span>'}</td>`;
      case 'v': return `<td>${x.v ? toneBadge(x.v.l, x.v.t) : '<span class="dim">…</span>'}</td>`;
      case 'trd': { const d = trd(x); return `<td class="n">${d == null ? '<span class="dim">—</span>' : spct(d)}</td>`; }
      case 'invd': { const d = invd(x); return `<td class="n">${d == null ? '<span class="dim">—</span>' : spct(d)}</td>`; }
      case 'rr': return `<td class="n">${w && ok(w.rr) ? num(w.rr, 2) : '<span class="dim">—</span>'}</td>`;
      case 'roe': return `<td class="n">${pct(x.roe)}</td>`;
      case 'roce': return `<td class="n">${x.fin ? '<span class="dim">bank</span>' : pct(x.roce)}</td>`;
      case 'de': return `<td class="n">${x.fin ? '—' : num(x.de, 2)}</td>`;
      case 'sg': return `<td class="n ${x.sg > 0 ? 'pos' : x.sg < 0 ? 'neg' : ''}">${pct(x.sg)}</td>`;
      case 'pg': return `<td class="n ${x.pg > 0 ? 'pos' : x.pg < 0 ? 'neg' : ''}">${pct(x.pg)}</td>`;
      case 'pos': { const p = pos52(x); return `<td class="n">${p == null ? '—' : Math.round(p * 100) + '%'}</td>`; }
      case 'd': return `<td class="muted">${esc(x.d || (x.u ? new Date(x.u).toISOString().slice(0, 10) : '—'))}</td>`;
      default: return '<td></td>';
    }
  }
  function drawRows(wlOnly) {
    const body = $('#rows'); if (!body) return;
    const rows = filtered(wlOnly), cols = COLS.filter((c) => c.fixed || (scr.cols || COLS.filter((k) => !k.opt).map((k) => k.k)).includes(c.k));
    const pages = Math.max(1, Math.ceil(rows.length / scr.per)); scr.page = Math.min(scr.page, pages - 1);
    $('#thead').innerHTML = cols.map((c) => `<th data-k="${c.k}" class="${c.n ? 'n' : ''} ${c.fixed ? 'fx' : ''} ${scr.sort === c.k ? 'sorted' + (scr.asc ? ' asc' : '') : ''}" tabindex="0" title="Sort by ${esc(c.t)}">${c.t}</th>`).join('');
    $$('#thead th').forEach((th) => { const f = () => { const k = th.dataset.k; if (scr.sort === k) scr.asc = !scr.asc; else { scr.sort = k; scr.asc = ['s', 'pe', 'pb', 'de', 'trd', 'invd', 'pn'].includes(k); } drawRows(wlOnly); }; th.addEventListener('click', f); th.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
    body.innerHTML = rows.slice(scr.page * scr.per, (scr.page + 1) * scr.per).map((x) => `<tr data-s="${esc(x.s)}" tabindex="0">${cols.map((c) => cell(c, x)).join('')}</tr>`).join('')
      || `<tr><td colspan="${cols.length}" class="muted" style="padding:22px">${wlOnly && !watch.size ? 'Your watchlist is empty. Star a stock in the screener or on its page.' : 'No stocks match these filters.'}</td></tr>`;
    $$('tr[data-s]', body).forEach((tr) => { tr.addEventListener('click', (e) => { if (e.target.closest('[data-star]')) return; go(tr.dataset.s); }); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(tr.dataset.s); }); });
    $$('[data-star]', body).forEach((b) => b.addEventListener('click', () => { const s = b.dataset.star; watch.has(s) ? watch.delete(s) : watch.add(s); saveWatch(); drawRows(wlOnly); }));
    const cardsEl = $('#cards'), isCards = scr.view === 'cards';
    cardsEl.hidden = !isCards; $('#twrap').hidden = isCards;
    if (isCards) {
      cardsEl.innerHTML = rows.slice(scr.page * scr.per, (scr.page + 1) * scr.per).map(card).join('')
        || `<div class="muted" style="padding:22px">${wlOnly && !watch.size ? 'Your watchlist is empty. Star a stock to add it.' : 'No stocks match these filters.'}</div>`;
      $$('.scard', cardsEl).forEach((c) => { c.addEventListener('click', (e) => { if (e.target.closest('[data-star]')) return; go(c.dataset.s); }); c.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(c.dataset.s); }); });
      $$('[data-star]', cardsEl).forEach((b) => b.addEventListener('click', () => { const s = b.dataset.star; watch.has(s) ? watch.delete(s) : watch.add(s); saveWatch(); drawRows(wlOnly); }));
    }
    drawChips(wlOnly);
    $('#count').textContent = `${rows.length.toLocaleString('en-IN')} stocks match` + (scr.sort === 'rank' ? ' · ranked by research status, then quality' : '');
    $('#pg').textContent = `Page ${scr.page + 1} of ${pages}`;
    $('#prev').disabled = scr.page === 0; $('#next').disabled = scr.page >= pages - 1;
  }
  function card(x) {
    if (x.po) return `<div class="scard v-neutral" data-s="${esc(x.s)}" tabindex="0" role="link" aria-label="Open ${esc(x.n)}">
      <div class="sc-top"><div class="sc-id"><span class="sym">${esc(x.n)}</span><span class="sc-nm">${esc(kindLabel(x))}</span></div></div>
      <div class="sc-px"><b>${curOf(x)}${fmt(x.p)}</b>${ok(x.chg) ? `<span class="${x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : ''}">${spct(x.chg, 2)}</span>` : ''}</div>
      <div class="sc-note"><span class="na">Wave count unavailable.</span> The price feed gives this ${x.k ? "fund" : "index"} a value but no price history.</div>
    </div>`;
    const w = selW(x), p52 = pos52(x), t = trd(x), iv = invd(x);
    const m = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
    return `<div class="scard v-${x.v ? x.v.t : 'neutral'}" data-s="${esc(x.s)}" tabindex="0" role="link" aria-label="Open ${esc(x.s)}">
      <div class="sc-top"><div class="sc-id"><span class="sym">${esc(x.idx ? x.n : x.s)}</span><span class="sc-nm">${esc(x.idx ? kindLabel(x) : x.n || '')}</span></div>
        <button class="star ${watch.has(x.s) ? 'on' : ''}" data-star="${esc(x.s)}" title="Add to or remove from watchlist" aria-label="Watchlist">${watch.has(x.s) ? '★' : '☆'}</button></div>
      <div class="sc-px"><b>${curOf(x)}${fmt(x.p)}</b>${ok(x.chg) ? `<span class="${x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : ''}">${spct(x.chg, 2)}</span>` : ''}<span class="sp"></span>${x.v ? toneBadge(x.v.l, x.v.t) : ''}</div>
      <div class="sc-w">${[['D', 'wd'], ['W', 'ww'], ['M', 'wm']].map(([l, k]) => `<span class="${scr.f.tf === k ? 'cur' : ''}"><em>${l}</em>${waveBadge(x[k])}</span>`).join('')}</div>
      <div class="sc-pat">${w ? esc(w.pn || w.l) + (w.wl ? ` · now: <b>${esc(w.wl)}</b>` : '') : '<span class="dim">No count on this chart</span>'}</div>
      ${p52 == null ? '' : `<div class="sc-52" title="Position in the 52-week range: ${Math.round(p52 * 100)}%"><i style="left:${Math.max(0, Math.min(100, p52 * 100)).toFixed(0)}%"></i></div>`}
      <div class="sc-m">${x.idx ? m('52w low', fmt(x.l52)) + m('52w high', fmt(x.h52)) + m('Group', esc(x.g || '—')) + m(t != null ? 'Trigger' : 'Invalid.', t != null ? spct(t) : iv != null ? spct(iv) : '—') : m('Quality', ok(x.q) ? `<span class="qs q${x.q >= 75 ? 4 : x.q >= 55 ? 3 : x.q >= 35 ? 2 : 1}">${x.q}</span>` : '—') + m('PE', num(x.pe)) + m('MCap ₹Cr', num(x.mc, 0)) + m(t != null ? 'Trigger' : 'Invalid.', t != null ? spct(t) : iv != null ? spct(iv) : '—')}</div>
    </div>`;
  }
  // ---------- indices ----------
  // ---------- F&O stocks: lot size and the capital one lot represents ----------
  const fnoSt = { sort: 'cap', asc: true, txt: '' };
  async function fnoPage() {
    app.innerHTML = '<div class="loading">Loading…</div>';
    await uniReady;
    const F = universe.fno;
    if (!F || !F.rows || !F.rows.length) { app.innerHTML = `<div class="about"><h1>F&amp;O stocks</h1><div class="note warn"><b>Unavailable.</b> The NSE lot-size file has not been read yet. It is fetched at the next refresh.</div></div>`; return; }
    const IDXMAP = { NIFTY: '^NSEI', BANKNIFTY: '^NSEBANK', FINNIFTY: 'NIFTY_FIN_SERVICE', MIDCPNIFTY: 'NIFTY_MID_SELECT', NIFTYNXT50: '^NSMIDCP' };
    const mk = (r, isIdx) => { const u = uniMap.get(isIdx ? IDXMAP[r.s] || r.s : r.s) || {}; const l0 = r.lots[0], l1 = r.lots[1];
      return { s: r.s, key: u.s || null, n: u.n || r.n || r.s, isIdx, lot: l0, lot1: l1, p: u.p, chg: u.chg, d: u.d, cap: ok(u.p) && ok(l0) ? u.p * l0 : null, cap1: ok(u.p) && ok(l1) ? u.p * l1 : null,
        lchg: ok(l0) && ok(l1) && l0 !== l1 ? l1 / l0 - 1 : null, h52: u.h52, l52: u.l52, pos: u.h52 > u.l52 && ok(u.p) ? (u.p - u.l52) / (u.h52 - u.l52) : null, pe: u.pe, mc: u.mc, v: u.v, vl: u.v ? u.v.l : null }; };
    const all = [...F.rows.map((r) => mk(r, false)), ...(F.idx || []).map((r) => mk(r, true))];
    const dates = all.map((x) => x.d).filter(Boolean).sort(), pd = dates.length ? dates[dates.length - 1] : null;
    const m0 = F.months[0], m1 = F.months[1] || null, changing = all.filter((x) => x.lchg != null).length;
    const cols = [['s', 'Stock', 0], ['lot', `Lot ${m0}`, 1], ['p', 'Price ₹', 1], ['chg', 'Day', 1], ['cap', 'Capital 1 lot ₹', 1]].concat(m1 ? [['lot1', `Lot ${m1}`, 1], ['cap1', `Capital ${m1} lot ₹`, 1]] : []).concat([['pos', '52w position', 1], ['pe', 'PE', 1], ['mc', 'MCap ₹Cr', 1], ['vl', 'Research status', 0]]);
    const lakh = (v) => (ok(v) ? (v >= 1e7 ? num(v / 1e7, 2) + ' Cr' : num(v / 1e5, 2) + ' L') : '—');
    const draw = () => {
      const t = fnoSt.txt.trim().toUpperCase(), k = fnoSt.sort, dir = fnoSt.asc ? 1 : -1;
      const rows = all.filter((x) => !t || x.s.includes(t) || (x.n || '').toUpperCase().includes(t));
      rows.sort((a, b) => { const va = a[k], vb = b[k]; if (va == null && vb == null) return a.s.localeCompare(b.s); if (va == null) return 1; if (vb == null) return -1; return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir || a.s.localeCompare(b.s); });
      const lotCell = (x) => (ok(x.lot1) ? `${num(x.lot1, 0)}${x.lchg != null ? `<span class="${x.lchg > 0 ? 'neg' : 'pos'} small lotwas" title="Lot size changes from the ${esc(m1)} contract">${x.lchg > 0 ? '▲' : '▼'} was ${num(x.lot, 0)}</span>` : ''}` : '—');
      $('#fno-rows').innerHTML = rows.map((x, i) => `<tr data-s="${esc(x.key || '')}" tabindex="0"><td class="fx"><span class="sym">${esc(x.s)}</span><span class="nm">${esc((x.n || '').slice(0, 28))}${x.isIdx ? ' · index' : ''}</span></td>
        <td class="n">${num(x.lot, 0)}</td><td class="n">${ok(x.p) ? fmt(x.p) : NA}</td><td class="n ${x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : ''}">${ok(x.chg) ? spct(x.chg, 2) : '—'}</td><td class="n"><b>${ok(x.cap) ? num(x.cap, 0) : '—'}</b></td>
        ${m1 ? `<td class="n">${lotCell(x)}</td><td class="n ${x.lchg != null ? 'chgd' : ''}">${ok(x.cap1) ? num(x.cap1, 0) : '—'}</td>` : ''}
        <td class="n" title="${ok(x.pos) ? '52-week range ' + fmt(x.l52) + ' to ' + fmt(x.h52) : ''}">${ok(x.pos) ? pct(x.pos, 0) : '—'}</td><td class="n">${ok(x.pe) ? num(x.pe) : '—'}</td><td class="n">${ok(x.mc) ? num(x.mc, 0) : '—'}</td>
        <td>${x.v ? toneBadge(x.v.l, x.v.t) : '<span class="dim">—</span>'}</td></tr>`).join('') || `<tr><td colspan="${cols.length}" class="muted" style="padding:22px">No match.</td></tr>`;
      $('#fno-cards').innerHTML = rows.map((x) => `<div class="fno-c" data-s="${esc(x.key || '')}" tabindex="0">
        <div class="fno-t"><div><span class="sym">${esc(x.s)}</span><span class="nm">${esc((x.n || '').slice(0, 30))}</span></div><div class="fno-p">${ok(x.p) ? '₹' + fmt(x.p) : NA}${ok(x.chg) ? ` <small class="${x.chg >= 0 ? 'pos' : 'neg'}">${spct(x.chg, 2)}</small>` : ''}</div></div>
        <div class="fno-g"><div><em>Lot (${esc(m0)})</em><b>${num(x.lot, 0)}</b></div><div><em>Capital, 1 lot</em><b>${ok(x.cap) ? '₹' + lakh(x.cap) : '—'}</b></div>${m1 ? `<div><em>Lot (${esc(m1)})</em><b class="${x.lchg != null ? 'chgd' : ''}">${ok(x.lot1) ? num(x.lot1, 0) : '—'}</b></div><div><em>Capital, ${esc(m1)}</em><b class="${x.lchg != null ? 'chgd' : ''}">${ok(x.cap1) ? '₹' + lakh(x.cap1) : '—'}</b></div>` : ''}</div>
        ${x.v ? `<div style="margin-top:6px">${toneBadge(x.v.l, x.v.t)}</div>` : ''}</div>`).join('') || '<div class="muted">No match.</div>';
      $$('#fno-rows tr[data-s], #fno-cards .fno-c').forEach((el) => { const f = () => { if (el.dataset.s) go(el.dataset.s); }; el.addEventListener('click', f); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
      $$('#fno-head th').forEach((th) => { th.classList.toggle('sorted', th.dataset.k === k); th.setAttribute('aria-sort', th.dataset.k === k ? (fnoSt.asc ? 'ascending' : 'descending') : 'none'); });
      $('#fno-count').textContent = `${rows.length} of ${all.length} contracts`;
      fnoSt._rows = rows;
    };
    const SORTS = [['cap|1', 'Capital: low to high'], ['cap|0', 'Capital: high to low'], ['s|1', 'Name A to Z'], ['p|0', 'Price: high to low'], ['p|1', 'Price: low to high'], ['lot|0', 'Lot size: high to low'], ['chg|0', 'Day change: best first'], ['chg|1', 'Day change: worst first'], ['pos|1', 'Nearest 52-week low'], ['pos|0', 'Nearest 52-week high'], ['mc|0', 'Market cap: largest'], ['pe|1', 'PE: low to high']].concat(m1 ? [['cap1|1', `Capital at ${m1} lot: low to high`], ['lchg|0', 'Lot size changing']] : []);
    app.innerHTML = `
      <div class="hbar"><h1>F&amp;O stocks</h1>
        <input class="hfind" id="fno-txt" type="text" placeholder="Filter by name or symbol…" value="${esc(fnoSt.txt)}" aria-label="Filter">
        <label class="fno-sort">Sort<select id="fno-sort">${SORTS.map(([v, t]) => `<option value="${v}" ${v === fnoSt.sort + '|' + (fnoSt.asc ? 1 : 0) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <span class="sp"></span><button class="hbtn" id="fno-csv">Download CSV</button></div>
      <p class="muted small" style="margin:0 0 10px">${toneBadge(F.seed ? 'Stale' : F.stale ? 'Stale' : 'End of day', F.seed || F.stale ? 'bear' : 'neutral')} <span class="tag tag-fact">Observed</span> Lot sizes: ${esc(F.source)}, read ${esc(F.asOf)}${F.stale ? ' (today’s read failed, so this is the last good copy)' : ''}. Prices: closing prices of ${esc(pd || '—')} (Yahoo Finance). <span class="tag tag-calc">Calculated</span> Capital for 1 lot = lot size × closing price. Both are re-read at every daily refresh, so a lot revision or price change shows up by itself.${m1 ? ` ${changing ? `<b>${changing} contract${changing > 1 ? 's' : ''}</b> change lot size from ${esc(m1)} (highlighted).` : `No lot size changes from ${esc(m1)}.`}` : ''}</p>
      <div class="tbar"><span id="fno-count" class="muted"></span></div>
      <div class="tablewrap fno-table"><table class="scr"><thead><tr id="fno-head">${cols.map(([k, t, n], i) => `<th data-k="${k}" class="${n ? 'n' : ''} ${i === 0 ? 'fx' : ''}" tabindex="0">${esc(t)}</th>`).join('')}</tr></thead><tbody id="fno-rows"></tbody></table></div>
      <div id="fno-cards" class="fno-cards"></div>
      <div class="note">“Capital for 1 lot” is the full value of one contract. It is not the margin your broker blocks: futures margin is set daily by the exchange and your broker and is <b>unavailable here</b> (no verified source), and buying an option costs its premium × lot size. Check the margin in your broker’s calculator before trading. Stocks newly added to F&amp;O appear once NSE lists them in its lot file. Research tool only. Not investment advice. No return or profit is guaranteed. Always verify data and use your own judgment.</div>`;
    $('#fno-txt').addEventListener('input', (e) => { fnoSt.txt = e.target.value; draw(); });
    $('#fno-sort').addEventListener('change', (e) => { const [k, a] = e.target.value.split('|'); fnoSt.sort = k; fnoSt.asc = a === '1'; draw(); });
    $$('#fno-head th').forEach((th) => { const f = () => { const k = th.dataset.k; if (fnoSt.sort === k) fnoSt.asc = !fnoSt.asc; else { fnoSt.sort = k; fnoSt.asc = ['s', 'cap', 'cap1', 'vl'].includes(k); } const o = $('#fno-sort'); o.value = k + '|' + (fnoSt.asc ? 1 : 0); draw(); }; th.addEventListener('click', f); th.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
    $('#fno-csv').addEventListener('click', () => {
      const head = ['Symbol', 'Name', `Lot size ${m0}`, 'Close price', 'Day change %', 'Capital for 1 lot', m1 ? `Lot size ${m1}` : '', m1 ? `Capital at ${m1} lot` : '', '52w low', '52w high', 'PE', 'Market cap Rs Cr', 'Research status', 'Price date', 'Lot file read'];
      const lines = (fnoSt._rows || []).map((x) => [x.s, x.n, x.lot, x.p, ok(x.chg) ? (x.chg * 100).toFixed(2) : '', ok(x.cap) ? Math.round(x.cap) : '', m1 ? x.lot1 : '', m1 && ok(x.cap1) ? Math.round(x.cap1) : '', x.l52, x.h52, x.pe, x.mc, x.vl, x.d, F.asOf].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.map((h) => `"${h}"`).join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `wavefolio-fno-${F.asOf}.csv`; a.click();
    });
    draw();
  }

  // ---------- trend template + contraction base (Minervini method) and how it fits the wave count ----------
  const VC = window.VCP;
  const vcpSt = { lens: 'PIV', sort: 'q', txt: '' };
  const VCP_NOTE = 'The trend template and the volatility contraction pattern are Mark Minervini’s published method. This is WaveFolio’s own simplified, rule-based reading of it on end-of-day candles. It is not his software, it is not endorsed by him, and it has <b>not been backtested here</b>. It is kept separate from the NEoWave count: neither method changes the other’s result.';
  const vcState = { BO: 'Breakout on volume', BOW: 'Breakout without volume', EXT: 'Extended past the pivot', PIV: 'At the pivot', FORM: 'Base still forming' };
  async function vcpPage() {
    app.innerHTML = '<div class="loading">Loading…</div>';
    await uniReady;
    document.title = 'VCP · WaveFolio';
    const all = (universe.stocks || []).filter((x) => x.tt);
    if (!all.length) { app.innerHTML = `<div class="about"><h1>VCP</h1><div class="note warn"><b>Unavailable for now.</b> The trend-template and contraction-base figures are calculated at the daily refresh (3:45 PM IST) and have not been built yet.</div><div class="note">${VCP_NOTE}</div></div>`; return; }
    const S = universe.vcp || {};
    const dates = all.map((x) => x.d).filter(Boolean).sort(), pd = dates.length ? dates[dates.length - 1] : null;
    const LENS = [
      ['PIV', 'At the pivot', (x) => x.vc && x.tt.a && x.vc.st === 'PIV', 'Stage 2 confirmed (trend template 8 of 8), a tightening base, and price within 5% below the pivot.'],
      ['BO', 'Fresh breakouts', (x) => x.vc && x.tt.a && (x.vc.st === 'BO' || x.vc.st === 'BOW'), 'Stage 2 stocks that closed above the pivot within the last 10 sessions and are still within 5% of it. “On volume” means at least 1.4 times the 50-day average.'],
      ['FORM', 'Base forming', (x) => x.vc && x.tt.a && x.vc.st === 'FORM', 'Stage 2 stocks with a tightening base where price is still more than 5% below the pivot.'],
      ['EXT', 'Extended', (x) => x.vc && x.tt.a && x.vc.st === 'EXT', 'Stage 2 stocks already more than 5% past the pivot, or that broke out more than 10 sessions ago. Late for the pattern.'],
      ['S2', 'Stage 2, no base yet', (x) => x.tt.a && !x.vc, 'Trend template 8 of 8 but no tightening base to give a low-risk pivot. A watch list for the next base.'],
      ['NOS2', 'Tightening, not Stage 2', (x) => x.vc && !x.tt.a, 'Pullbacks are contracting, but the trend template does not fully pass. The method only acts on this pattern in a confirmed Stage 2 uptrend.'],
      ['ALL', 'All Stage 2 stocks', (x) => x.tt.a, 'Every stock that passes all eight trend-template checks.'],
    ];
    const SORTS = [['q', 'Base quality'], ['rs', 'Strength rank'], ['ds', 'Closest to pivot'], ['rk', 'Smallest risk to last low'], ['mc', 'Market cap'], ['chg', 'Day change'], ['s', 'Name A to Z']];
    const cmp = { q: (a, b) => ((b.vc ? b.vc.q : -1) - (a.vc ? a.vc.q : -1)) || (b.rs || 0) - (a.rs || 0), rs: (a, b) => (b.rs || 0) - (a.rs || 0), ds: (a, b) => Math.abs(a.vc ? a.vc.ds : 9) - Math.abs(b.vc ? b.vc.ds : 9),
      rk: (a, b) => (a.vc ? a.vc.rk : 9) - (b.vc ? b.vc.rk : 9), mc: (a, b) => (b.mc || 0) - (a.mc || 0), chg: (a, b) => (b.chg || -9) - (a.chg || -9), s: (a, b) => a.s.localeCompare(b.s) };
    const draw = () => {
      const L = LENS.find((l) => l[0] === vcpSt.lens) || LENS[0], t = vcpSt.txt.trim().toUpperCase();
      const rows = all.filter(L[2]).filter((x) => !t || x.s.includes(t) || (x.n || '').toUpperCase().includes(t)).sort((a, b) => cmp[vcpSt.sort](a, b) || a.s.localeCompare(b.s));
      $('#vc-lens').innerHTML = LENS.map((l) => `<button class="chip ${l[0] === vcpSt.lens ? 'on' : ''}" data-l="${l[0]}">${esc(l[1])} <span class="dim">${all.filter(l[2]).length}</span></button>`).join('');
      $$('#vc-lens .chip').forEach((b) => b.addEventListener('click', () => { vcpSt.lens = b.dataset.l; draw(); }));
      $('#vc-what').innerHTML = `<b>${esc(L[1])}.</b> ${esc(L[3])}`;
      $('#vc-count').textContent = `${rows.length} stock${rows.length === 1 ? '' : 's'}`;
      const shown = rows.slice(0, 240);
      $('#vc-cards').innerHTML = shown.map((x) => { const v = x.vc;
        return `<div class="fno-c vc-c" data-s="${esc(x.s)}" tabindex="0">
        <div class="fno-t"><div><span class="sym">${esc(x.s)}</span><span class="nm">${esc((x.n || '').slice(0, 30))}</span></div><div class="fno-p">${ok(x.p) ? '₹' + fmt(x.p) : NA}${ok(x.chg) ? ` <small class="${x.chg >= 0 ? 'pos' : 'neg'}">${spct(x.chg, 2)}</small>` : ''}</div></div>
        <div class="vc-b">${v ? toneBadge(vcState[v.st] || v.st, !x.tt.a ? 'neutral' : v.st === 'PIV' || v.st === 'BO' ? 'bull' : v.st === 'EXT' || v.st === 'BOW' ? 'watch' : 'neutral') : toneBadge('No base yet', 'neutral')}${x.tt.a ? '<span class="tag tag-calc">Stage 2</span>' : '<span class="tag tag-fact">Not Stage 2</span>'}${v ? vcFlags(v.fl) : ''}</div>
        <div class="fno-g">
          <div><em>Trend template</em><b>${x.tt.p} of ${x.tt.o}</b></div><div><em>Strength rank</em><b>${ok(x.rs) ? x.rs : '—'}</b></div>
          ${v ? `<div><em>Base</em><b title="weeks, deepest / last pullback %, number of pullbacks">${esc(v.fp)}</b></div><div><em>Pullbacks</em><b>${v.dp.map((d) => Math.round(d) + '%').join(' → ')}</b></div>
          <div><em>Pivot</em><b>₹${fmt(v.pv)} <small class="dim">${spct(v.ds, 1)}</small></b></div><div><em>Last low · risk</em><b>₹${fmt(v.sp)} <small class="${v.rk > 0.08 ? 'neg' : 'dim'}">${pct(v.rk, 1)}</small></b></div>
          <div><em>Volume, 10d vs 50d</em><b>${ok(v.dry) ? Math.round(v.dry * 100) + '%' : '—'}${ok(v.bv) ? ` <small class="dim">breakout ${num(v.bv, 1)}×</small>` : ''}</b></div><div><em>Quality</em><b>${v.q} of 5</b></div>` : ''}
        </div></div>`; }).join('') || '<div class="muted" style="padding:18px 4px">No stock fits this view today.</div>';
      if (rows.length > shown.length) $('#vc-cards').insertAdjacentHTML('beforeend', `<div class="muted small" style="padding:10px 4px">Showing the first ${shown.length} of ${rows.length}. Use the filter box to narrow the list.</div>`);
      $$('#vc-cards .vc-c').forEach((el) => { const f = () => go(el.dataset.s); el.addEventListener('click', f); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
    };
    app.innerHTML = `
      <div class="hbar"><h1>VCP</h1>
        <input class="hfind" id="vc-txt" type="text" placeholder="Filter by name or symbol…" value="${esc(vcpSt.txt)}" aria-label="Filter">
        <label class="fno-sort">Sort<select id="vc-sort">${SORTS.map(([v, t]) => `<option value="${v}" ${v === vcpSt.sort ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label></div>
      <p class="muted small" style="margin:0 0 10px">${toneBadge('End of day', 'neutral')} <span class="tag tag-calc">Calculated</span> From closing prices of ${esc(pd || '—')} (Yahoo Finance). ${num(all.length, 0)} stocks checked${S.template != null ? `, ${num(S.template, 0)} pass all eight trend-template checks, ${num(S.bases, 0)} show a tightening base` : ''}. Recalculated at every daily refresh.</p>
      <div class="lens" id="vc-lens"></div>
      <div class="note" id="vc-what" style="margin:0 0 10px"></div>
      <div class="tbar"><span id="vc-count" class="muted"></span></div>
      <div id="vc-cards" class="vc-cards"></div>
      <details class="note" style="margin-top:14px"><summary><b>How this page works</b></summary>
        <p><b>1. Trend first (Stage 2).</b> Eight checks for an established uptrend: price above its 150-day and 200-day averages; 150-day above 200-day; 200-day rising for a month or more; 50-day above both; price above the 50-day; at least 30% above the 52-week low; within 25% of the 52-week high; strength rank 70 or higher.</p>
        <p><b>2. Then the base.</b> From the highest high of the last 65 weeks, each pullback must be smaller than the one before and hold a higher low. Two to six pullbacks, the deepest between 8% and 50%, the last under 10%. One tight range of 10% or less lasting five weeks also counts. The <b>pivot</b> is the high of the last pullback; the <b>last low</b> is where the pattern fails. The base code reads weeks, deepest / last pullback, number of pullbacks: “14W 22/4 3T”.</p>
        <p><b>3. Volume.</b> Volume should shrink as the pullbacks tighten and expand on the breakout day (1.4 times the 50-day average or more here).</p>
        <p><b>4. Cautions shown on a card.</b> “Under 200-day”: price closed below its 200-day average inside the base. “Fast right side”: price came back up much faster than it fell, with little time to tighten. “Loose”: many pullbacks plus a dip under the 200-day, the look of a late-stage base. “Weaker than market”: the deepest pullback was over three times the Nifty 50’s fall in the same weeks. “Squat”: the breakout day closed in the lower half of its range. “Below 20-day”: a close under the 20-day average after the breakout.</p>
        <p><b>5. Separate from the wave count.</b> This page uses only the rules above. The NEoWave count and its research verdict are a different method and stay on the Screener and on each stock page.</p>
        <p><b>Strength rank</b> is WaveFolio’s own number: each stock’s 12-month return with the latest quarter counted double, ranked 1 to 99 against all NSE stocks here. It is not the IBD RS Rating.</p>
        <p>${VCP_NOTE}</p></details>
      <div class="note">Research tool only. Not investment advice. No return or profit is guaranteed. Always verify data and use your own judgment.</div>`;
    $('#vc-txt').addEventListener('input', (e) => { vcpSt.txt = e.target.value; draw(); });
    $('#vc-sort').addEventListener('change', (e) => { vcpSt.sort = e.target.value; draw(); });
    draw();
  }
  const vcFlags = (fl) => [['U', 'Under 200-day'], ['T', 'Fast right side'], ['L', 'Loose'], ['X', 'Weaker than market'], ['S', 'Squat'], ['V', 'Below 20-day'], ['F', 'Flat base']].filter(([k]) => (fl || '').includes(k)).map(([k, t]) => `<span class="tag ${k === 'F' ? 'tag-fact' : 'tag-warn'}">${t}</span>`).join('');
  let vcpNow = null; // pivot and last low of the stock on screen, drawn on the daily chart
  function renderVCP(sym, A, u) {
    vcpNow = null; const el = $('#vcpc'); if (!el || !VC) return;
    const c0 = A.charts[0] || {}, b = c0.error ? [] : c0.bars || [];
    const tt = VC.trendTemplate(b, ok(u.rs) ? u.rs : null);
    const head = '<h3>Trend template and contraction base <span class="dim small">(Minervini method, daily candles)</span></h3>';
    if (!tt) { el.innerHTML = `${head}<div class="na">Unavailable: needs at least 222 daily candles, this chart has ${b.length}.</div>`; return; }
    const v = VC.detect(b, renderVCP.ix || null), stg = (tf) => { try { return NW.stageOf(A.res[tf]); } catch { return null; } };
    const fit = VC.combine(tt, v, { wd: stg('1d'), ww: stg('1wk'), wm: stg('1mo') });
    if (v && v.ok) vcpNow = { pivot: v.pivot, stop: v.stop };
    const r = A.res['1d'], p = r && !r.error ? r.primary : null, lv = p && p.check && p.check.ok ? p.levels : null;
    const s2 = tt.all, failed = tt.tests.filter((t) => t.ok === false).map((t) => t.name.toLowerCase());
    const vv = !s2 ? [v && v.ok ? 'Tightening, but not Stage 2' : 'No VCP: not in Stage 2', 'neutral', `${tt.pass} of ${tt.of} trend-template checks pass. Failed: ${failed.slice(0, 3).join('; ') || 'strength rank not available'}. The method looks for this pattern only in a confirmed Stage 2 uptrend.`]
      : !(v && v.ok) ? ['Stage 2, no base yet', 'neutral', 'The trend template passes, but there is no tightening base to give a low-risk pivot.']
      : v.state === 'PIV' ? ['Valid VCP, at the pivot', 'bull', `Stage 2 and a ${v.n}-pullback base. The pattern is confirmed only if price closes above ${fmt(v.pivot)}; it fails below ${fmt(v.stop)}.`]
      : v.state === 'BO' ? ['VCP broken out on volume', 'bull', `Price closed above the pivot at ${fmt(v.pivot)} on ${num(v.boVol, 1)} times average volume. It fails if price falls back below ${fmt(v.stop)}.`]
      : v.state === 'BOW' ? ['VCP broken out, volume not confirmed', 'watch', `Price closed above the pivot at ${fmt(v.pivot)} but volume was under 1.4 times average. Volume can arrive a day or two later.`]
      : v.state === 'EXT' ? ['VCP extended', 'watch', `Price is already ${spct(v.dist, 1)} past the pivot at ${fmt(v.pivot)}. Late for this pattern.`]
      : ['VCP forming', 'neutral', `Stage 2 and a tightening base, but price is still ${pct(-v.dist, 1)} below the pivot at ${fmt(v.pivot)}.`];
    const mark = (t) => (t.ok === true ? '<span class="pos">✓</span>' : t.ok === false ? '<span class="neg">✗</span>' : '<span class="dim">?</span>');
    const base = v && v.ok ? `
      <table class="levels"><tr><td>Base</td><td>${esc(v.footprint)} <span class="dim small">(${v.base.weeks} weeks, ${v.n} pullback${v.n > 1 ? 's' : ''})</span></td></tr>
      <tr><td>Pullbacks, oldest to latest</td><td>${v.depths.map((d) => pct(d, 0)).join(' → ')}</td></tr>
      <tr><td>State</td><td>${esc(v.label)}</td></tr>
      <tr><td>Pivot (high of the last pullback)</td><td>${fmt(v.pivot)} <span class="dim small">price is ${spct(v.dist, 1)} from it</span></td></tr>
      <tr><td>Last low (pattern fails below)</td><td>${fmt(v.stop)}</td></tr>
      <tr><td>Pivot to last low</td><td class="${v.risk > 0.08 ? 'neg' : ''}">${pct(v.risk, 1)}</td></tr>
      ${ok(v.boVol) ? `<tr><td>Breakout-day volume</td><td>${num(v.boVol, 1)} × the 50-day average</td></tr>` : ''}
      </table>
      ${v.notes.length ? `<ul class="vc-n">${v.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <p class="dim small" style="margin:6px 0 0">Quality ${v.quality} of 5: quiet volume, volume shrinking across pullbacks, pivot-to-low within 8%, three or more pullbacks, no close under the 200-day inside the base. The pivot and last low are drawn on the daily chart in violet.</p>`
      : `<div class="na">No contraction base on the daily chart${v && v.why && v.why.length ? ': ' + esc(v.why.slice(0, 2).join('; ')) : v ? '' : ': the high is too recent for a base (under 3 weeks) or there is too little history'}.</div>`;
    el.innerHTML = `${head}
      <div class="vc-fit">${toneBadge(vv[0], vv[1])} <span class="tag tag-calc">Calculated</span><p>${esc(vv[2])}</p></div>
      <div class="vc-2"><div><h4>Trend template: ${tt.pass} of ${tt.of}</h4>
        <table class="levels vc-tt">${tt.tests.map((t) => `<tr><td>${mark(t)} ${esc(t.name)}<span class="dim small vc-d">${esc(t.detail)}</span></td></tr>`).join('')}</table></div>
        <div><h4>Contraction base</h4>${base}</div></div>
      <p class="dim small" style="margin:10px 0 0">${VCP_NOTE} Volume figures depend on Yahoo Finance’s NSE volume, which leaves out BSE trades. <a href="#/vcp">All stocks on the VCP page</a></p>
      ${['ALIGN', 'LATE', 'CONF', 'VCP', 'TREND', 'EARLY'].includes(fit.code) ? `<p class="dim small vc-side"><b>Separate note, wave count:</b> ${esc(fit.text)} This comparison is WaveFolio’s own and does not change either result.</p>` : ''}`;
    if (!renderVCP.ix && !renderVCP.tried) { renderVCP.tried = 1; fetch('/api/chart?s=' + encodeURIComponent('^NSEI') + '&i=1d').then((r) => r.json()).then((j) => { if (j && j.bars && j.bars.length > 200) { renderVCP.ix = j.bars; if ($('#vcpc') && cleanSym(decodeURIComponent(location.hash.replace(/^#\/?s\//, ''))) === sym) { const keep = vcpNow; renderVCP(sym, A, u); vcpNow = vcpNow || keep; } } }).catch(() => {}); }
  }

  async function indicesPage(cmd) {
    app.innerHTML = '<div class="loading">Loading…</div>';
    await uniReady;
    const all = (universe.indices || []).filter((x) => !!x.k === !!cmd), failed = (universe.stats || {})[cmd ? 'assetFailed' : 'indexFailed'] || [];
    const title = cmd ? 'Commodities and ETFs' : 'Indices';
    if (!all.length) { app.innerHTML = `<div class="about"><h1>${title}</h1><div class="note warn">This data has not been built yet. It is added at the next 3:45 PM IST refresh.</div></div>`; return; }
    const groups = (cmd ? ['Metal prices', 'Gold ETFs', 'Silver ETFs', 'Energy prices', 'Index ETFs'] : ['Broad', 'Sector', 'Thematic', 'Other']).map((g) => [g, all.filter((x) => (x.g || 'Other') === g)]).filter(([, a]) => a.length);
    const drawI = () => {
      $('#idx-body').innerHTML = groups.map(([g, a]) => `<h2 class="idx-h">${g === 'Broad' ? 'Broad market' : g === 'Sector' ? 'Sectors' : /prices$/.test(g) ? g + ' (global futures, US dollars)' : /ETFs$/.test(g) ? g + ' (NSE, rupees)' : g}</h2><div class="cards">${a.map(card).join('')}</div>`).join('');
      $$('#idx-body .scard').forEach((c) => { c.addEventListener('click', (e) => { if (e.target.closest('[data-star]')) return; go(c.dataset.s); }); c.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(c.dataset.s); }); });
      $$('#idx-body [data-star]').forEach((b) => b.addEventListener('click', () => { const s = b.dataset.star; watch.has(s) ? watch.delete(s) : watch.add(s); saveWatch(); drawI(); }));
    };
    app.innerHTML = `
      <div class="hbar"><h1>${title}</h1>
        <div class="seg" role="group" aria-label="Wave chart timeframe">${[['wd', 'Daily'], ['ww', 'Weekly'], ['wm', 'Monthly']].map(([k, t]) => `<button data-tf="${k}" class="${scr.f.tf === k ? 'on' : ''}">${t}</button>`).join('')}</div>
        <span class="sp"></span><span class="muted small">${all.length} ${cmd ? 'instruments' : 'indices'} · closes of ${esc(all.map((x) => x.d).filter(Boolean).sort().at(-1) || '—')}</span></div>
      ${cmd ? `<p class="muted small" style="margin:0 0 4px">Gold, silver, copper and other commodities with full daily, weekly and monthly wave counts. Metal and energy prices are the global futures contracts (COMEX and NYMEX) in US dollars, because the price feed does not carry MCX. Indian prices also move with the rupee and import duty, so for rupee levels read the ETF charts below (GoldBees, SilverBees and others), which trade on NSE. There is no copper ETF on NSE, so copper is shown as the global price only.</p>` : ''}
      <p class="muted small" style="margin:0 0 4px" ${cmd ? 'hidden' : ''}>Use these to study an index fund or ETF: the fund follows its index, so the index chart is the one to read. Values are index points. Fund NAVs, expense ratios and tracking difference are not shown (no verified source connected).</p>
      <div id="idx-body"></div>
      ${failed.length ? `<div class="note">No data from the price feed today for: ${failed.map(esc).join(', ')}. ${NA} rather than estimated.</div>` : ''}`;
    $$('[data-tf]').forEach((b) => b.addEventListener('click', () => { scr.f.tf = b.dataset.tf; $$('[data-tf]').forEach((x) => x.classList.toggle('on', x === b)); drawI(); }));
    drawI();
  }
  const FLAB = { status: 'Status', dir: 'Direction', wl: 'Wave', fam: 'Family', cs: 'Confirmation', cf: 'Confidence', trMax: 'Trigger within %', invMax: 'Invalidation within %', rrMin: 'Min R/R', qMin: 'Min quality', mcMin: 'Min MCap', mcMax: 'Max MCap', peMax: 'Max PE', pbMax: 'Max PB', roeMin: 'Min ROE %', roceMin: 'Min ROCE %', deMax: 'Max D/E', sgMin: 'Min sales 3y %', pgMin: 'Min profit 3y %', omMin: 'Min op. margin %', fcf: 'Free cash flow', posMin: '52w pos min %', posMax: '52w pos max %' };
  function drawChips(wlOnly) {
    const el = $('#chips'); if (!el) return;
    const act = Object.keys(FLAB).filter((k) => scr.f[k] !== '' && scr.f[k] != null);
    const pr = PRESETS.find((p) => p.id === scr.f.preset);
    const txt = (k) => { const sl = document.querySelector(`select[data-f="${k}"]`); return sl ? sl.options[sl.selectedIndex].text : scr.f[k]; };
    const fc = $('#fcount'); if (fc) { fc.textContent = act.length; fc.hidden = !act.length; }
    el.innerHTML = (pr ? `<button class="fchip" data-clr="preset" title="Remove this scan">Scan: ${esc(pr.t)} ✕</button>` : '') + act.map((k) => `<button class="fchip" data-clr="${k}" title="Remove this filter">${FLAB[k]}: ${esc(txt(k))} ✕</button>`).join('') + (act.length + (pr ? 1 : 0) > 1 ? '<button class="fchip clr" data-clr="*">Clear all</button>' : '');
    el.hidden = !act.length && !pr;
    $$('[data-clr]', el).forEach((b) => b.addEventListener('click', () => { if (b.dataset.clr === '*') { act.forEach((k) => (scr.f[k] = F0[k])); scr.f.preset = ''; } else scr.f[b.dataset.clr] = F0[b.dataset.clr]; screenerPage(wlOnly); }));
  }
  function downloadCSV(rows) {
    const head = ['Symbol', 'Company', 'Price', 'Day change %', 'Market cap (Rs Cr)', 'PE', 'PB', 'ROE %', 'ROCE %', 'Debt/Equity', 'Sales 3y %', 'Profit 3y %', 'Quality score', 'Daily wave', 'Weekly wave', 'Monthly wave', 'Research status', 'Trigger', 'Invalidation', 'Target 1', 'R/R', 'Data date'];
    const p = (v) => (ok(v) ? (v * 100).toFixed(2) : ''), w = (x) => (x ? `${x.pn || x.l} (${x.dr || ''}, ${x.cs || ''})` : '');
    const lines = rows.map((x) => { const s = selW(x) || {}; return [x.s, x.n, x.p, p(x.chg), x.mc, x.pe, x.pb, p(x.roe), p(x.roce), x.de, p(x.sg), p(x.pg), x.q, w(x.wd), w(x.ww), w(x.wm), x.v ? x.v.l : '', s.tr, s.inv, s.t1, s.rr, x.d].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','); });
    const blob = new Blob([head.join(',') + '\n' + lines.join('\n')], { type: 'text/csv' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `wavefolio-screen-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- alerts ----------
  function evalAlerts(sym, price, asOf) {
    let changed = false;
    alerts.forEach((a) => {
      if (sym && a.sym !== sym) return;
      const px = sym ? price : uniMap.get(a.sym)?.p, when = sym ? asOf : (universe.built ? Date.parse(universe.built) : null);
      if (!ok(px)) return;
      a.lastPrice = px; a.checked = when || Date.now();
      if (a.status === 'pending') {
        const hit = a.type === 'above' ? px >= a.level : a.type === 'below' ? px <= a.level : Math.abs(px / a.level - 1) <= 0.03;
        if (hit) { a.status = 'fired'; a.firedAt = a.checked; a.firedPrice = px; changed = true; }
        else if (Date.now() - a.created > 45 * 864e5) { a.status = 'stale'; changed = true; }
      }
    });
    if (changed || sym) saveAlerts(); else badge();
  }
  function badge() { const el = $('#alert-n'); if (!el) return; const n = alerts.filter((a) => a.status === 'fired' && !a.seen).length; el.textContent = n || ''; el.hidden = !n; }
  const alertText = (a) => (a.type === 'above' ? `Price at or above ₹${fmt(a.level)}` : a.type === 'below' ? `Price at or below ₹${fmt(a.level)}` : `Price within 3% of ₹${fmt(a.level)}`);
  async function alertsPage() {
    await uniReady; evalAlerts();
    const rows = alerts.slice().sort((a, b) => (a.status === 'fired' ? 0 : 1) - (b.status === 'fired' ? 0 : 1) || b.created - a.created);
    app.innerHTML = `<div class="hero"><div><h1>Alerts</h1><p>Price alerts you created on stock pages. They are stored in this browser and checked whenever you open WaveFolio. There are no push notifications or emails.</p></div></div>
      ${rows.length ? `<div class="tablewrap"><table><thead><tr><th>Stock</th><th>Condition</th><th>Why</th><th>Status</th><th class="n">Last price checked</th><th>Checked</th><th>Created</th><th></th></tr></thead><tbody>
      ${rows.map((a) => `<tr><td><a href="#/s/${encodeURIComponent(a.sym)}"><b class="mono">${esc(a.sym)}</b></a></td><td>${alertText(a)}</td><td class="muted">${esc(a.label)}</td>
        <td>${toneBadge(a.status === 'fired' ? 'Fired' : a.status === 'stale' ? 'Stale' : 'Pending', a.status === 'fired' ? 'buy' : a.status === 'stale' ? 'neutral' : 'watch')}${a.status === 'fired' ? ` <span class="dim small">at ₹${fmt(a.firedPrice)}</span>` : ''}</td>
        <td class="n">${ok(a.lastPrice) ? '₹' + fmt(a.lastPrice) : '—'}</td><td class="muted">${dt(a.checked, true)}</td><td class="muted">${dt(a.created)}</td><td><button class="btn" data-del="${a.id}">Remove</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="note">No alerts yet. Open a stock and press “Create alert”.</div>'}
      <div class="note"><b>Source:</b> the screener list price (as of ${universe.built ? dt(universe.built, true) : '—'}), or the fresh quote when you open that stock’s page. <b>Pending</b> = not reached. <b>Fired</b> = condition met at the last check. <b>Stale</b> = pending for more than 45 days.<br>
      <b>Not available yet</b> (they need a server that runs when the site is closed, and verified news feeds): alerts on wave-count changes, timeframe-alignment changes, earnings, concalls, order-book updates, score changes and PE thresholds.</div>`;
    alerts.forEach((a) => { if (a.status === 'fired') a.seen = true; }); saveAlerts();
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => { alerts = alerts.filter((a) => a.id !== b.dataset.del); saveAlerts(); alertsPage(); }));
  }

  // ---------- stock page ----------
  const view = { tf: prefs.tf, scen: 0, ov: Object.assign({ labels: true, swings: true, cloud: false, ma: true, vol: true, fib: true, levels: true }, store.get('overlays', {})), log: null };
  const scenarios = (r) => [r.primary, ...(r.alternates || [])].filter(Boolean);
  async function stockPage(sym) {
    await uniReady;
    const u = uniMap.get(sym) || { s: sym };
    document.title = `${sym} · WaveFolio`;
    if (u.po) { app.innerHTML = `<div class="about"><div class="shead"><div><h1>${esc(u.n)}</h1><div class="sub">Index${u.g ? ' · ' + esc(u.g) : ''} · <b class="mono">${esc(sym)}</b> · values are index points</div>
      <div class="price">${fmt(u.p)}${ok(u.chg) ? `<small class="${u.chg >= 0 ? 'pos' : 'neg'}">${spct(u.chg, 2)}</small>` : ''}</div><div class="sub small">Close of ${esc(u.d || '—')} · Source: Yahoo Finance</div></div></div>
      <div class="note warn"><b>Chart and wave count: ${NA}.</b> Yahoo Finance gives this index a current value but no price history, so there is nothing to count waves on. No chart is drawn rather than an estimated one. <a href="#/indices">Back to all indices</a></div></div>`; return; }
    app.innerHTML = `<div class="loading">Analysing ${esc(sym)} on daily, weekly and monthly charts…</div>`;
    let A;
    try { A = await analyzeAll(sym); } catch (e) { app.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    if (cleanSym(decodeURIComponent(location.hash.replace(/^#\/?s\//, ''))) !== sym) return;
    const daily = A.charts.find((c) => !c.error);
    if (!daily) { app.innerHTML = `<div class="err">Could not load <b>${esc(sym)}</b>: ${esc(A.charts[0].error)}. Check the NSE symbol (for example <b>M&amp;M</b>, <b>BAJAJ-AUTO</b>). <a href="#/">Back to the screener</a></div>`; return; }
    view.tf = TFS.includes(prefs.tf) && !A.res[prefs.tf].error ? prefs.tf : TFS.find((t) => !A.res[t].error) || '1d'; view.scen = 0; view.log = null;
    const prev = daily.prevClose, chg = prev ? (daily.price - prev) / prev : null;
    const kind = kindOf(u, sym), isIdx = !!u.idx || !!kind || sym.startsWith('^') || /^NIFTY/.test(sym), cur = kind === 'cmd' ? '$' : kind === 'etf' || !isIdx ? '₹' : '';
    const name = (isIdx && u.n) || daily.name || u.n || sym, fr = freshness(daily);
    const lo = daily.low52, hi = daily.high52, p52 = hi > lo ? Math.min(1, Math.max(0, (daily.price - lo) / (hi - lo))) : null;
    const short = TFS.filter((t) => A.res[t].error);
    evalAlerts(sym, daily.price, daily.marketTime || daily.lastBar);
    const changes = recordAudit(sym, A);
    app.innerHTML = `
      <div class="shead">
        <div>
          <h1>${esc(name)}</h1>
          <div class="sub">${kind === 'cmd' ? `Commodity · global futures contract <b class="mono">${esc(sym)}</b> · price in US dollars, not the MCX rupee price` : kind === 'etf' ? `ETF on NSE · <b class="mono">${esc(sym)}</b> · ${esc(u.g || '')} · price in rupees per unit` : isIdx ? `Index${u.g ? ' · ' + esc(u.g) : ''} · <b class="mono">${esc(sym)}</b> · values are index points, not rupees` : `NSE: <b class="mono">${esc(sym)}</b> · <span id="secind">Sector and industry: ${NA}</span>${ok(u.mc) ? ` · Market cap ₹${num(u.mc, 0)} Cr <span class="dim">(list data)</span>` : ''}`}</div>
          <div class="price">${cur}${fmt(daily.price)}${chg != null ? `<small class="${chg >= 0 ? 'pos' : 'neg'}">${spct(chg, 2)}</small>` : ''}</div>
          ${isIdx ? '' : '<div id="why" class="why" hidden></div>'}
          <div class="sub small">${toneBadge(fr.k, fr.cls)} <span class="tag tag-fact">Observed</span> Closing price of ${dt(daily.lastBar)} (end of day, not a live quote) · Source: Yahoo Finance</div>
          ${p52 != null ? `<div class="range52"><div class="bar"><div class="dot" style="left:calc(${(p52 * 100).toFixed(1)}% - 2px)"></div></div><div class="lbl"><span>52w low ${fmt(lo)}</span><span>52w high ${fmt(hi)}</span></div></div>` : ''}
          <div class="actions"><button class="btn" id="star">${watch.has(sym) ? '★ In watchlist' : '☆ Add to watchlist'}</button><button class="btn" id="mkalert">Create alert</button></div>
          <div id="alertbox" hidden></div>
        </div>
        <div class="card verdict" id="verdict"></div>
      </div>
      ${short.length ? `<div class="note warn">Not enough price history for: ${short.map((t) => NW.TF[t].name).join(', ')} (${esc(A.res[short[0]].error)}). This is normal for a recently listed stock. Those timeframes are left out of the verdict.</div>` : ''}
      <div class="align al-${A.overall.align.color}" id="align"><b>${A.overall.align.color === 'green' ? '●' : A.overall.align.color === 'red' ? '▲' : '◆'} ${esc(A.overall.align.label)}</b><span>${esc(A.overall.align.text)}</span></div>
      <div class="tfsum" id="tfsum"></div>
      <div class="main2">
        <div class="card" id="chartcard">
          <div class="charthead">
            <div class="tabs" id="tabs" role="tablist">${TFS.map((t) => `<button role="tab" data-t="${t}" ${A.res[t].error ? 'disabled' : ''}>${NW.TF[t].name}</button>`).join('')}</div>
            <div class="scen" id="scen"></div>
            <div class="ctools"><button class="btn sm" id="c-reset" title="Reset zoom">Reset view</button><button class="btn sm" id="c-png" title="Save the chart as an image">Export image</button><button class="btn sm" id="c-full" title="Fullscreen">Fullscreen</button></div>
          </div>
          <div class="toggles" id="toggles">
            ${[['labels', 'Wave labels'], ['swings', 'Swings'], ['levels', 'Levels'], ['ma', 'EMA 21 / 50 / 100 / 200'], ['vol', 'Volume'], ['cloud', 'Ichimoku'], ['fib', 'Fibonacci (last wave)']].map(([k, t]) => `<label><input type="checkbox" data-ov="${k}" ${view.ov[k] ? 'checked' : ''}> ${t}</label>`).join('')}
            <label><input type="checkbox" id="tg-log"> Log scale</label>
          </div>
          <div class="hover" id="hover">Move over the chart for date, OHLC, volume and indicator values.</div>
          <div id="chart"></div>
          <div class="legend">
            <span><i style="background:#22d3ee"></i>Selected count</span><span><i style="background:#64748b"></i>Swings</span>
            <span><i style="background:#fbbf24"></i>Confirmation line / trigger</span><span><i style="background:#f87171"></i>Invalidation</span>
            <span><i style="background:#4ade80"></i>Targets</span>${EMAS.map(([n, c]) => `<span><i style="background:${c};height:3px"></i><b style="color:${c}">EMA ${n}</b></span>`).join('')}
          </div>
          <p class="dim small" style="margin:8px 0 0">Wave count: generated by algorithm (${esc(NW.VERSION)}). Not analyst-reviewed. Not available: RSI, trend channels and manual re-labelling of the count.</p>
        </div>
        <div class="grid side" style="align-content:start">
          <div class="card" id="scenario"></div>
          <div class="card" id="levels"></div>
          <div class="card" id="risk"></div>
        </div>
      </div>
      <div class="card" id="vcpc" style="margin-top:16px"></div>
      ${isIdx ? '' : `<div class="row3 pn"><div class="card" id="about"><h3>About the company</h3><div class="muted">Loading…</div></div><div class="card" id="news"><h3>News</h3><div class="muted">Loading…</div></div></div>`}
      <div class="card" id="rules" style="margin-top:16px"></div>
      <div class="row3">
        <div class="card" id="pivots"></div>
        <div class="card" id="notes"></div>
      </div>
      <div class="card" id="fund" style="margin-top:16px"><h3>Fundamentals</h3><div class="muted">Loading…</div></div>
      <div class="row3">
        <div class="card" id="audit"></div>
        <div class="card" id="filings"><h3>Filings, concalls and order book</h3>
          <p class="muted small" style="margin-top:0">No verified source is connected for concall summaries, management guidance, order book, shareholding, corporate actions or bulk deals, so none are shown. Use the official pages:</p>
          <div class="links">
            <a target="_blank" rel="noopener" href="https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(sym)}">NSE quote and filings</a>
            <a target="_blank" rel="noopener" href="https://www.bseindia.com/corporates/ann.html">BSE announcements</a>
            <a target="_blank" rel="noopener" href="https://www.screener.in/company/${encodeURIComponent(sym)}/consolidated/">Screener.in (concall documents)</a>
            <a target="_blank" rel="noopener" href="https://www.tradingview.com/chart/?symbol=NSE%3A${encodeURIComponent(sym)}">TradingView chart</a>
          </div>
        </div>
      </div>`;
    $('#star').addEventListener('click', (e) => { watch.has(sym) ? watch.delete(sym) : watch.add(sym); saveWatch(); e.target.textContent = watch.has(sym) ? '★ In watchlist' : '☆ Add to watchlist'; });
    $('#mkalert').addEventListener('click', () => alertBox(sym, A, daily));
    $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { view.tf = b.dataset.t; view.scen = 0; view.log = null; renderTF(sym, A); } });
    $('#scen').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { view.scen = +b.dataset.k; renderTF(sym, A); } });
    $$('[data-ov]').forEach((c) => c.addEventListener('change', () => { view.ov[c.dataset.ov] = c.checked; store.set('overlays', view.ov); renderTF(sym, A, true); }));
    $('#tg-log').addEventListener('change', (e) => { view.log = e.target.checked; renderTF(sym, A, true); });
    $('#c-reset').addEventListener('click', () => renderTF(sym, A));
    $('#c-full').addEventListener('click', () => { const el = $('#chartcard'); if (document.fullscreenElement) document.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen(); });
    $('#c-png').addEventListener('click', () => { if (!activeChart) return; const cv = activeChart.takeScreenshot(), a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = `${sym}-${view.tf}-wavefolio.png`; a.click(); });
    renderVCP(sym, A, u); renderTFSummary(sym, A); renderTF(sym, A); renderVerdict(A, null, daily); renderAudit(sym, A, changes);
    if (kind) {
      $('#fund').innerHTML = `<h3>Fundamentals</h3><div class="note">${kind === 'cmd' ? 'This is a commodity price, so there are no company financials. The chart is the front-month futures contract in US dollars; when one contract expires and the next takes over, the price can show a small jump that is not a real move. Indian (MCX) prices also depend on the rupee and import duty.' : 'This is an exchange-traded fund, so there are no company financials. Its price follows the metal or index it holds, less costs. Expense ratio, tracking difference and NAV are ' + NA + ' here: no verified source is connected.'}</div>`;
      const fl = $('#filings'); if (fl) fl.innerHTML = kind === 'cmd' ? `<h3>Official pages</h3><div class="links"><a target="_blank" rel="noopener" href="https://www.mcxindia.com/market-data/market-watch">MCX market watch (rupee prices)</a><a target="_blank" rel="noopener" href="https://www.cmegroup.com/markets/metals.html">CME Group (contract details)</a></div>` : `<h3>Official pages</h3><div class="links"><a target="_blank" rel="noopener" href="https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(sym)}">NSE quote</a><a target="_blank" rel="noopener" href="https://www.nseindia.com/market-data/exchange-traded-funds-etf">NSE list of ETFs</a></div>`;
      renderVerdict(A, { index: true }, daily); return;
    }
    if (isIdx) {
      $('#fund').innerHTML = `<h3>Fundamentals</h3><div class="note">This is an index, so there are no company financials. Index PE, PB and dividend yield are published by NSE but no verified feed is connected here, so they are shown as ${NA}. The wave counts, levels and EMAs above apply to the index itself, and so to index funds and ETFs that track it (before their costs and tracking difference).</div>`;
      const fl = $('#filings'); if (fl) fl.innerHTML = `<h3>Official index pages</h3><div class="links"><a target="_blank" rel="noopener" href="https://www.nseindia.com/market-data/live-market-indices">NSE indices</a><a target="_blank" rel="noopener" href="https://www.niftyindices.com/">Nifty Indices (factsheets, constituents)</a></div>`;
      renderVerdict(A, { index: true }, daily); return;
    }
    loadAboutNews(sym, u, daily, chg);
    try { const f = await fund(sym, daily.price); if ($('#fund')) { renderFund(f, daily); renderVerdict(A, f, daily); } }
    catch (e) { if ($('#fund')) { $('#fund').innerHTML = `<h3>Fundamentals</h3><div class="note">${NA}: the data source returned no financial statements for this symbol (${esc(e.message)}).</div>`; renderVerdict(A, { error: true }, daily); } }
  }

  function alertBox(sym, A, daily) {
    const box = $('#alertbox'); if (!box.hidden) { box.hidden = true; return; }
    const r = A.res[view.tf], p = r && r.primary, lv = p && p.check.ok ? p.levels : {};
    const opts = [];
    if (p && ok(lv.trigger) && !p.stage1) opts.push({ type: p.dir === 1 ? 'above' : 'below', level: lv.trigger, label: `${r.name} confirmation trigger (${p.name})` });
    if (p && ok(lv.invalidation)) opts.push({ type: 'near', level: lv.invalidation, label: `${r.name} invalidation level (${p.name})` });
    if (p && ok(lv.t1)) opts.push({ type: p.dir === 1 ? 'above' : 'below', level: lv.t1, label: `${r.name} target 1 (${p.name})` });
    box.innerHTML = `<div class="card abox"><b>Create a price alert</b>
      ${opts.map((o, k) => `<label class="chk"><input type="checkbox" data-ao="${k}" checked> ${alertText(o)} <span class="dim">· ${esc(o.label)}</span></label>`).join('') || '<div class="muted small">No model levels on this timeframe. Set your own price below.</div>'}
      <div class="filters" style="margin:8px 0 0"><label>Custom price<input id="a-px" type="number" style="width:110px"></label><label>Direction<select id="a-dir"><option value="above">At or above</option><option value="below">At or below</option></select></label><button class="btn" id="a-save">Save alerts</button></div>
      <div class="dim small">Checked when you open WaveFolio, against Yahoo prices. No push notification.</div></div>`;
    box.hidden = false;
    $('#a-save').addEventListener('click', () => {
      const mk = (o) => alerts.push({ id: Math.random().toString(36).slice(2), sym, ...o, created: Date.now(), status: 'pending', lastPrice: daily.price, checked: Date.now() });
      $$('[data-ao]', box).forEach((c) => { if (c.checked) mk(opts[+c.dataset.ao]); });
      const px = +$('#a-px').value; if (px > 0) mk({ type: $('#a-dir').value, level: px, label: 'Your custom price' });
      saveAlerts(); box.innerHTML = '<div class="note">Saved. See the <a href="#/alerts">Alerts</a> page.</div>';
    });
  }

  function renderTFSummary(sym, A) {
    $('#tfsum').innerHTML = TFS.map((t) => {
      const r = A.res[t];
      if (r.error) return `<div class="card tfcard"><div class="tfn">${NW.TF[t].name}</div><div class="pat">${NA}</div><div class="muted small">${esc(r.error)}</div></div>`;
      const p = r.primary, b = r.bias;
      if (!p) return `<div class="card tfcard" data-t="${t}"><div class="tfhead"><span class="tfn">${r.name}</span><span class="wb wb-sideways"><i>◆</i>No count</span></div><div class="pat">No rule-valid pattern</div><p class="tftext">No pattern that passes the hard rules ends near the current price, including the charting rule that the straight line between two wave labels must not pass through any candle body. Try the other timeframes: a wave that is not clean here is often clean on a higher one. Most likely a larger complex correction is still forming.</p></div>`;
      const lv = p.check.ok ? p.levels : {}, d = p.direction;
      return `<div class="card tfcard ${t === view.tf ? 'on' : ''}" data-t="${t}" tabindex="0">
        <div class="tfhead"><span class="tfn">${r.name}</span><span class="wb wb-${d}"><i>${ICON[d]}</i>${d[0].toUpperCase() + d.slice(1)}</span></div>
        <div class="mthline">${r.method === 'EW' ? '<b class="mth mth-e">Elliott Wave</b> <span class="dim small">No clean NEoWave count here, so classic Elliott rules are used.</span>' : '<b class="mth mth-n">NEoWave</b> <span class="dim small">All Neely rules met, straight wave lines.</span>'}</div>
        <div class="pat">${esc(p.name)}</div>
        <dl class="kvl">
          <div><dt>Current wave</dt><dd>${esc(p.waveLabel)}</dd></div>
          <div><dt>Degree</dt><dd>${p.degree} <span class="dim">(~${p.durationDays}d)</span></dd></div>
          <div><dt>Structure</dt><dd>${esc(p.structure)}</dd></div>
          <div><dt>Confidence</dt><dd><span class="cf cf-${p.confidence}">${p.confidence}</span></dd></div>
          <div><dt>Confirmation</dt><dd><span class="cs cs-${p.confirm}">${p.confirm}</span></dd></div>
          <div><dt>Status</dt><dd>${toneBadge(b.label, b.tone)}</dd></div>
        </dl>
        <div class="lvrow">${[['Invalidation', lv.invalidation, 'bad'], ['Trigger', !p.stage1 ? lv.trigger : null, 'pend'], ['T1', lv.t1, 'ok'], ['T2', lv.t2, 'ok']].filter((x) => ok(x[1])).map(([n, v, c]) => `<span><em>${n}</em><b class="${c}">${fmt(v)}</b></span>`).join('') || `<span class="dim">${p.done ? 'No live levels: this pattern has finished' : 'No valid levels'}</span>`}</div>
        <p class="tftext"><b>Next:</b> ${esc(p.next)}</p>
        <button class="linkbtn" data-t="${t}">View full count →</button>
      </div>`;
    }).join('');
    $$('.tfcard[data-t]').forEach((c) => { const f = () => { view.tf = c.dataset.t; view.scen = 0; view.log = null; renderTF(sym, A); $('#chartcard').scrollIntoView({ behavior: 'smooth', block: 'start' }); }; c.addEventListener('click', f); c.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
  }

  function renderVerdict(A, f, daily) {
    const o = A.overall, sc = f && !f.error ? f.scorecard : null;
    const good = sc && (sc.grade === 'Strong' || sc.grade === 'Good');
    const cls = o.code === 'CONF' ? (sc ? (good ? 'Actionable confirmed setup, for further research' : 'Technical setup only: fundamentals are weak') : 'Confirmed technical setup')
      : o.code === 'DEV' || o.code === 'WATCH' ? (good ? 'Watchlist setup' : 'Watchlist setup (technical only)')
      : o.code === 'BEAR' ? 'Avoid for now' : o.code === 'NODATA' ? 'Avoid / insufficient evidence' : good ? 'Research candidate (no wave setup yet)' : 'No setup';
    const src = A.res[o.from] || A.res['1d'] && !A.res['1d'].error && A.res['1d'] || TFS.map((t) => A.res[t]).find((r) => !r.error);
    const p = src && src.primary, lv = p && p.check.ok ? p.levels : {};
    const loading = f === null, isIdx = /^\^|^NIFTY/.test(daily.symbol || ''), cur = /=F$/.test(daily.symbol || '') ? '$' : isIdx ? '' : '₹';
    $('#verdict').innerHTML = `
      <div class="vtop"><span class="eyebrow">Research verdict</span><span class="dim small">not a buy or sell recommendation</span></div>
      <div class="vbig t-${o.tone} bg-${o.tone}">${esc(o.label)}</div>
      <div class="vcls">${esc(cls)}${o.method === 'NEO' ? ' <b class="mth mth-n">NEoWave</b>' : o.method === 'EW' ? ' <b class="mth mth-e">Elliott Wave</b>' : o.method === 'MIXED' ? ' <b class="mth mth-n">NEoWave</b><b class="mth mth-e">Elliott Wave</b>' : ''}</div>
      <p class="vtext">${esc(o.text)}</p>
      <dl class="vgrid">
        <div><dt>Fundamental score</dt><dd>${loading ? '<span class="dim">loading…</span>' : sc && sc.total != null ? `<b>${sc.total}/100</b> ${esc(sc.grade)} <span class="dim">· ${esc(sc.dims.filter((d) => d.score != null).sort((a, b) => b.score - a.score).slice(0, 1).map((d) => 'best: ' + d.name.toLowerCase()).join(''))}${sc.dims.some((d) => d.score != null && d.score < 50) ? ', weak: ' + esc(sc.dims.filter((d) => d.score != null && d.score < 50).map((d) => d.name.toLowerCase()).join(', ')) : ''}</span>` : isIdx ? 'Not applicable (index)' : NA}</dd></div>
        <div><dt>Wave view</dt><dd>${p ? `${esc(src.name)}: ${esc(p.name)}, <span class="cf cf-${p.confidence}">${p.confidence}</span> confidence, ${p.confirm}` : 'No rule-valid count'}</dd></div>
        <div><dt>Timeframes</dt><dd><span class="al-dot al-${o.align.color}"></span>${esc(o.align.label)}</dd></div>
        <div><dt>${p && p.dir ? esc(src.name) + (p.dir === 1 ? ' bullish' : ' bearish') + ' trigger' : 'Trigger'}</dt><dd>${p && ok(lv.trigger) && !p.stage1 ? `${cur}${fmt(lv.trigger)} <span class="dim">(${spct(lv.trigger / daily.price - 1)}; ${p.dir === 1 ? 'a close above confirms the bullish count' : 'a close below confirms the bearish count'})</span>` : p && p.stage1 && !p.done ? 'Already triggered' : '—'}</dd></div>
        <div><dt>Invalidation${p && p.dir && ok(lv.invalidation) ? ' of the ' + (p.dir === 1 ? 'bullish' : 'bearish') + ' count' : ''}</dt><dd>${p && ok(lv.invalidation) ? `${cur}${fmt(lv.invalidation)} <span class="dim">(${spct(lv.invalidation / daily.price - 1)})</span>` : '—'}</dd></div>
        <div><dt>Next review</dt><dd>${p ? esc(p.next) : 'When a new swing forms.'}</dd></div>
      </dl>
      ${(() => { const e = o.evidence; if (!e) return '';
        const fund = sc && sc.total != null ? `Fundamental score ${sc.total}/100 (${sc.grade}), calculated from annual filings` : null;
        const lean = o.tone === 'bear' ? -1 : ['buy', 'bull'].includes(o.tone) ? 1 : 0;
        const bull = e.bull.slice(), bear = e.bear.slice(); if (fund) (good ? bull : bear).push(fund);
        const li = (a) => (a.length ? a.map((x) => `<li>${esc(x)}</li>`).join('') : '<li class="dim">None found</li>');
        const col = (t, a) => `<div><h4>${t}</h4><ul>${li(a)}</ul></div>`;
        return `<div class="evid">${lean === -1 ? col('Evidence for (bearish)', bear) + col('Evidence against', bull.concat(e.weak)) : lean === 1 ? col('Evidence for (bullish)', bull) + col('Evidence against', bear.concat(e.weak)) : col('Bullish evidence', bull) + col('Bearish evidence', bear)}
          ${e.open.length || (lean === 0 && e.weak.length) ? col('Unsettled', e.open.concat(lean === 0 ? e.weak : [])) : ''}
          ${col('What would change this view', (o.change || []).slice(0, 4))}</div>
          <p class="dim small" style="margin:6px 0 0"><span class="tag tag-inf">Model inference</span> Wave evidence is generated by ${esc(NW.VERSION)} from end-of-day prices of ${esc(dt(daily.lastBar))}. Not analyst-reviewed.</p>`; })()}
      ${isIdx || (f && f.index) ? '<p class="dim small" style="margin:8px 0 0">The wave engine has never been tested on indices, ETFs or commodities, so treat this verdict as untested.</p>' : o.code === 'CONF' || o.code === 'DEV' ? '<p class="dim small" style="margin:8px 0 0">How reliable is this label? The current engine has no backtest. Its forward record since 14 Dec 2026 is on the <a href="#/performance">Performance</a> tab and is still too short to prove anything.</p>' : ''}
      <p class="dim small" style="margin:8px 0 0">Research tool only. Not investment advice. No return or profit is guaranteed. Always verify data and use your own judgment.</p>`;
  }

  // Risk and position planning: volatility, liquidity, stop distance and a position-size calculator. Arithmetic only, no advice.
  function renderRisk(A, r, p) {
    const el = $('#risk'); if (!el) return;
    const db = (A.charts[0] || {}).bars || [], close = db.length ? db[db.length - 1].c : null;
    const atrA = db.length > 20 ? NW.atrPct(db) : [], atr = atrA.length ? atrA[atrA.length - 1] : null;
    const l20 = db.slice(-20).filter((x) => ok(x.v) && x.v > 0), adv = l20.length >= 10 ? l20.reduce((a, x) => a + x.v * x.c, 0) / l20.length / 1e7 : null;
    const isCmd = /=F$|^\^/.test((A.charts[0] || {}).symbol || '');
    const liq = adv == null || isCmd ? null : adv >= 50 ? ['High', 'buy'] : adv >= 5 ? ['Medium', 'neutral'] : adv >= 1 ? ['Low', 'watch'] : ['Very low', 'bear'];
    const rets = db.slice(-61).map((x, i, a) => (i ? Math.log(x.c / a[i - 1].c) : null)).filter((x) => x != null), mu = rets.reduce((a, b) => a + b, 0) / (rets.length || 1);
    const vol = rets.length >= 30 ? Math.sqrt(rets.reduce((a, b) => a + (b - mu) ** 2, 0) / (rets.length - 1)) * Math.sqrt(252) : null;
    const gaps = db.slice(-250).map((x, i, a) => (i ? Math.abs(x.o / a[i - 1].c - 1) : 0)), bigGap = gaps.filter((g) => g > 0.03).length, maxGap = gaps.length ? Math.max(...gaps) : null;
    const ck = p ? p.check : null, lv = p && ck.ok ? p.levels : {}, live = p && !p.done && p.dir && ok(lv.invalidation) && ok(ck.entry);
    const stop = live ? Math.abs(ck.entry / lv.invalidation - 1) : null, stopAtr = live && atr ? (stop * 100) / atr : null;
    const warn = [];
    if (live && stopAtr != null && stopAtr < 1) warn.push('The invalidation is closer than one average day’s range, so normal daily noise can hit it.');
    if (live && stop > 0.15) warn.push('The invalidation is more than 15% away: a position sized on it would be small, or the loss large.');
    if (liq && (liq[0] === 'Low' || liq[0] === 'Very low')) warn.push('Thin trading: entering or exiting a meaningful position may move the price.');
    if (bigGap >= 5) warn.push(`${bigGap} overnight gaps above 3% in the last year: a stop may fill well beyond its level.`);
    const ps = Object.assign({ cap: 500000, risk: 1, slip: 0.2, cost: 0.25 }, store.get('possize', {}));
    const K = (k, v, tag, t) => `<div title="${esc(t || '')}"><dt>${k} <span class="tag tag-${tag === 'O' ? 'fact' : 'calc'}">${tag === 'O' ? 'Observed' : 'Calculated'}</span></dt><dd>${v}</dd></div>`;
    el.innerHTML = `<h3>Risk and position planning · ${esc(r.name)} count</h3>
      <dl class="sgrid">
        ${K('Average daily range (ATR 14)', ok(atr) ? num(atr, 2) + '% of price' : NA, 'C', 'Average true range over the last 14 daily candles')}
        ${K('Volatility (60 days, annualised)', ok(vol) ? pct(vol, 0) : NA, 'C', 'Standard deviation of daily log returns over 60 sessions, times the square root of 252')}
        ${K('Average daily traded value (20 days)', isCmd ? 'Not applicable' : ok(adv) ? '₹' + num(adv, adv < 10 ? 2 : 0) + ' Cr' + (liq ? ` ${toneBadge(liq[0] + ' liquidity', liq[1])}` : '') : NA, 'C', 'Close × volume, averaged over 20 sessions (Yahoo volume). Grades: High ≥ ₹50 Cr, Medium ≥ ₹5 Cr, Low ≥ ₹1 Cr. The thresholds are this site’s own assumption.')}
        ${K('Largest overnight gap (1 year)', ok(maxGap) ? pct(maxGap, 1) + ` <span class="dim">· ${bigGap} gaps above 3%</span>` : NA, 'C', 'Open against the previous close')}
        ${K('Distance to invalidation', live ? `${pct(stop, 1)} <span class="dim">from ${ck.entryIs} ${fmt(ck.entry)} to ${fmt(lv.invalidation)}${ok(stopAtr) ? ' · ' + num(stopAtr, 1) + '× ATR' : ''}</span>` : '<span class="dim">No live count with valid levels on this timeframe</span>', 'C')}
      </dl>
      ${warn.length ? `<div class="note warn" style="margin-top:8px">${warn.map(esc).join(' ')}</div>` : ''}
      <h3 style="margin-top:14px">Position-size calculator</h3>
      ${live ? `<div class="psz"><label>Capital ₹<input id="ps-cap" type="number" min="0" step="10000" value="${ps.cap}"></label><label>Max risk %<input id="ps-risk" type="number" min="0" max="100" step="0.25" value="${ps.risk}"></label><label>Slippage %<input id="ps-slip" type="number" min="0" step="0.05" value="${ps.slip}"></label><label>Charges % (round trip)<input id="ps-cost" type="number" min="0" step="0.05" value="${ps.cost}"></label></div><div id="ps-out" class="small"></div>
      <p class="dim small" style="margin:6px 0 0"><span class="tag tag-user">Your assumption</span> Capital, risk, slippage and charges are your inputs, saved in this browser. Entry is the ${ck.entryIs} and the exit is the invalidation level of the selected count. Earnings dates, correlation with your other holdings and taxes are not included. This is arithmetic, not a recommendation to take the position.</p>` : '<div class="na">Unavailable: the selected count has no live entry and invalidation to size against.</div>'}`;
    if (!live) return;
    const calc = () => {
      for (const k of ['cap', 'risk', 'slip', 'cost']) ps[k] = Math.max(0, +$('#ps-' + k).value || 0);
      store.set('possize', ps);
      const perShare = Math.abs(ck.entry - lv.invalidation) + ck.entry * (ps.slip * 2 + ps.cost) / 100, budget = ps.cap * ps.risk / 100;
      const qty = perShare > 0 ? Math.floor(budget / perShare) : 0, val = qty * ck.entry, rr = ok(lv.t1) ? (Math.abs(lv.t1 - ck.entry) - ck.entry * (ps.slip * 2 + ps.cost) / 100) / perShare : null;
      const advShare = ok(adv) && adv > 0 ? val / (adv * 1e7) : null;
      $('#ps-out').innerHTML = qty < 1 ? '<div class="note warn">With these inputs not even one share fits inside the risk limit.</div>'
        : `<table class="levels"><tr><td>Risk budget</td><td>₹${num(budget, 0)}</td></tr><tr><td>Loss per share if invalidated, after slippage and charges</td><td>₹${fmt(perShare)}</td></tr><tr><td>${p.dir === 1 ? 'Shares' : 'Shares (short side: cash shorting is intraday only in India)'}</td><td><b>${qty.toLocaleString('en-IN')}</b></td></tr><tr><td>Position value</td><td>₹${num(val, 0)} <span class="dim">(${pct(ps.cap ? val / ps.cap : 0, 0)} of capital)</span></td></tr>${ok(rr) ? `<tr><td>Reward to risk to target 1, after costs</td><td>${num(rr, 2)}</td></tr>` : ''}${ok(advShare) ? `<tr><td>Share of an average day’s trading</td><td class="${advShare > 0.02 ? 'bad' : ''}">${pct(advShare, 2)}</td></tr>` : ''}</table>${val > ps.cap ? '<div class="note warn" style="margin-top:6px">The position would be larger than your capital. Lower the risk % or skip the setup.</div>' : ''}${ok(rr) && rr < 1 ? '<div class="note warn" style="margin-top:6px">After costs the reward to target 1 is smaller than the risk.</div>' : ''}`;
    };
    ['cap', 'risk', 'slip', 'cost'].forEach((k) => $('#ps-' + k).addEventListener('input', calc)); calc();
  }

  function renderTF(sym, A, keepRange) {
    const r = A.res[view.tf], c = A.charts[TFS.indexOf(view.tf)], bars = c.bars;
    if (r.error) {
      const msg = `<div class="note warn"><b>Insufficient data.</b> ${esc(r.error)} on the ${esc(r.name)} chart (${bars ? bars.length : 0} bars; the engine needs at least 60). No wave count, levels or verdict are produced. Only the price history is shown.</div>`;
      $('#scen').innerHTML = ''; $('#tg-log').checked = false;
      if (bars && bars.length > 1) drawChart(bars, { ich: { sa: [], sb: [] }, pivots: [] }, null, false, false);
      $('#scenario').innerHTML = `<h3>${esc(r.name)} scenario</h3>${msg}`;
      $('#levels').innerHTML = `<h3>Levels</h3><div class="na">Unavailable: no count to derive levels from.</div>`;
      $('#rules').innerHTML = `<h3>NEoWave rule validation</h3><div class="na">Not enough data to test any rule.</div>`;
      renderRisk(A, r, null);
      $('#pivots').innerHTML = `<h3>Swing pivots</h3><div class="na">Unavailable.</div>`;
      const nk0 = 'note.' + sym; $('#notes').innerHTML = `<h3>Your analyst notes · ${esc(sym)}</h3><textarea id="note" placeholder="Saved in this browser only.">${esc(store.get(nk0, ''))}</textarea>`;
      $('#note').addEventListener('input', (e) => store.set(nk0, e.target.value));
      return;
    }
    $$('#tabs button').forEach((b) => { b.classList.toggle('on', b.dataset.t === view.tf); b.setAttribute('aria-selected', b.dataset.t === view.tf); });
    $$('#tfsum .tfcard').forEach((x) => x.classList.toggle('on', x.dataset.t === view.tf));
    const sc = scenarios(r), p = sc[view.scen] || null, primary = sc[0];
    $('#scen').innerHTML = sc.map((s, k) => `<button data-k="${k}" class="${k === view.scen ? 'on' : ''} ${k ? 'alt' : ''}" title="${esc(s.name)}">${k ? (s.impAlt ? '1-5 alternate' : 'Alternate ' + k) : 'Primary'}${s.method === 'EW' ? '<b class="mth mth-e">EW</b>' : '<b class="mth mth-n">NW</b>'}</button>`).join('');
    const useLog = view.log ?? view.tf === '1mo'; $('#tg-log').checked = useLog;
    drawChart(bars, r, p, useLog, keepRange);
    const isAlt = view.scen > 0, b = isAlt ? null : r.bias, close = r.close;
    const lv = p && p.check.ok ? p.levels : {}, ck = p ? p.check : null;
    const up = p && p.dir === 1;
    $('#scenario').innerHTML = `<h3>${r.name} scenario · ${isAlt ? 'alternate ' + view.scen : 'primary count'}</h3>
      ${p ? `
      <div class="schead"><b>${esc(p.name)}</b>${p.method === 'EW' ? '<b class="mth mth-e" title="Classic Elliott Wave rules">Elliott Wave</b>' : '<b class="mth mth-n" title="All NEoWave rules, straight clean wave lines">NEoWave</b>'}<span class="wb wb-${p.direction}"><i>${ICON[p.direction]}</i>${p.direction}</span>${window.WFLearn ? `<a class="small lhelp" href="#/learn/${window.WFLearn.lessonFor(p.name)}">What is a ${esc(p.name.toLowerCase())}?</a>` : ''}</div>
      <p class="nowbox"><span>Current wave</span>${esc(p.waveLabel)} <em class="dim">· ${esc(p.now || '')}</em></p>
      <dl class="sgrid">
        <div><dt>Bias</dt><dd>${b ? esc(b.label) : (p.dir === 1 ? 'Conditional bullish' : p.dir === -1 ? 'Conditional bearish' : 'Neutral')}</dd></div>
        <div><dt>Confidence</dt><dd><span class="cf cf-${p.confidence}">${p.confidence}</span></dd></div>
        <div><dt>Confirmation</dt><dd><span class="cs cs-${p.confirm}">${p.confirm}</span></dd></div>
        <div><dt>Risk / reward</dt><dd>${ok(ck.rr) ? `${num(ck.rr, 2)} to ${ck.rrTo} <span class="dim">from ${ck.entryIs}</span>` : '<span class="dim">not calculated</span>'}</dd></div>
      </dl>
      <p class="st"><span class="tag tag-inf">Model inference</span><b>What has happened.</b> ${esc(p.text)}</p>
      <p class="st"><span class="tag tag-inf">Model inference</span><b>What must happen next.</b> ${esc(p.next)}</p>
      <p class="st"><span class="tag tag-calc">Calculated</span><b>Why this confidence.</b> ${esc(p.confidenceWhy.join('; '))}. This is a rule-based grade, not a probability.</p>
      ${b && b.why ? `<p class="st muted">${esc(b.why)}</p>` : ''}
      ${!isAlt && sc.length > 1 ? `<p class="st"><b>Alternates.</b> ${sc.slice(1).map((a, k) => `${k + 1}. ${esc(a.name)} (${a.direction}, ${a.confidence.toLowerCase()} confidence)`).join(' · ')}. ${ok(primary.levels.invalidation) ? `An alternate becomes preferred if price moves ${primary.dir === 1 ? 'below' : 'above'} ₹${fmt(primary.levels.invalidation)}, which invalidates the primary.` : ''}</p>` : ''}
      ${isAlt ? `<p class="st muted">This is not the preferred count. It ranks below the primary because of ${p.confidence.toLowerCase()} confidence or an earlier end point.</p>` : ''}
      <p class="dim small" style="margin:6px 0 0">No time estimate is given: the method has no tested timing rule. <span class="tag tag-fact">Observed</span> Ichimoku: price ${esc(r.cloud.text)}. Swing filter ${r.threshold.toFixed(1)}%.</p>`
      : `<p class="st"><b>No rule-valid pattern.</b> No pattern that passes the hard rules ends near the current price, including the charting rule that the straight line between two wave labels must not pass through any candle body. Try the other timeframes: a wave that is not clean here is often clean on a higher one. The market is most likely inside a larger complex correction. Nothing is confirmed or invalidated; wait for a new swing.</p>`}`;
    // levels (always ordered by price for the trade direction)
    const L = [];
    if (p) {
      const add = (n, v, c, note) => { if (ok(v)) L.push({ n, v, c, note }); };
      add('Invalidation', lv.invalidation, 'bad', 'Count is wrong beyond this');
      if (!p.stage1) add(p.type === 'CORR' ? 'Trigger (0-B line now)' : 'Trigger', lv.trigger, 'pend', 'Scenario confirmed only beyond this'); else if (ok(lv.trigger)) add('Trigger (already crossed)', lv.trigger, 'dim', '');
      add('Wave 2 end', lv.wave2, '', ''); add('Target 1', lv.t1, 'ok', ''); add('Target 2', lv.t2, 'ok', '');
      add('Range high', lv.rangeHigh, '', ''); add('Range low', lv.rangeLow, '', '');
      L.push({ n: 'Last close', v: close, c: 'now', note: dt(bars[bars.length - 1].t) });
      L.sort((a, z) => z.v - a.v);
    }
    $('#levels').innerHTML = `<h3>Levels · ${r.name}${p ? (up ? ' · long scenario' : p.dir === -1 ? ' · short scenario' : '') : ''}</h3>
      ${p && !p.check.ok ? `<div class="note warn">Levels are hidden: they failed the automatic order check. ${esc(ck.notes.join(' '))}</div>` : ''}
      ${L.length > 1 ? `<table class="levels">${L.map((x) => `<tr class="${x.c === 'now' ? 'nowrow' : ''}"><td>${x.n}${x.note ? `<div class="dim small">${esc(x.note)}</div>` : ''}</td><td class="${x.c}">${fmt(x.v)}${x.c === 'now' ? '' : ` <span class="dim" style="font-weight:400">(${spct(x.v / close - 1)})</span>`}</td></tr>`).join('')}</table>` : '<div class="muted">No levels: no active pattern.</div>'}
      ${p && p.check.ok && ck.notes.length ? `<p class="dim small" style="margin:8px 0 0">${esc(ck.notes.join(' '))}</p>` : ''}
      <p class="dim small" style="margin:8px 0 0">Order check: ${p ? (ck.retired ? 'not applicable, the pattern has finished' : p.check.ok ? (ck.order ? 'passed (' + esc(ck.order) + ')' : p.dir ? 'passed' : 'not applicable to a range') : 'failed') : 'n/a'}. Every level here is also drawn on the chart when “Levels” is on.</p>`;
    // Fibonacci retracements of the selected count: the last finished wave, and the whole pattern
    if (p && p.P.length >= 2) {
      const FR = [0.236, 0.382, 0.5, 0.618, 0.786, 1];
      const block = (title, a, b) => {
        const lenP = b.p - a.p; if (!lenP) return '';
        const now = (b.p - close) / lenP;
        return `<div class="fibb"><div class="fibh"><b>${title}</b><span class="dim small">${fmt(a.p)} → ${fmt(b.p)} · price has retraced <b>${pct(Math.max(0, now), 1)}</b></span></div>
          <table class="levels fibt">${FR.map((f) => { const v = b.p - lenP * f, near = Math.abs(now - f) < 0.03; return `<tr class="${near ? 'nowrow' : ''}"><td>${(f * 100).toFixed(1)}%${near ? ' <span class="dim small">← price here</span>' : ''}</td><td style="text-align:right">${fmt(v)}</td></tr>`; }).join('')}</table></div>`;
      };
      const P = p.P, a = P[P.length - 2], b = P[P.length - 1], lab = (k) => p.labels[k] || '';
      $('#levels').insertAdjacentHTML('beforeend', `<h3 style="margin-top:16px">Fibonacci retracements</h3>
        ${block(`Last wave (${lab(P.length - 2)} to ${lab(P.length - 1)})`, a, b)}
        ${P.length > 2 ? block(`Whole pattern (${lab(0)} to ${lab(P.length - 1)})`, P[0], b) : ''}
        <p class="dim small" style="margin:6px 0 0">Levels where a pullback against that move often pauses. NEoWave uses 38.2%, 61.8% and 100% (±4%) most; 50% and 78.6% are common Elliott references. The chart draws the last wave’s levels (switch: “Fibonacci” above the chart).</p>`);
    }
    // rules
    renderRisk(A, r, p);
    $('#rules').innerHTML = `<h3>NEoWave rule validation · ${p ? esc(p.name) : 'none'} · ${r.name}</h3>${p ? `<div class="tablewrap flat"><table class="rules"><thead><tr><th>Result</th><th>Rule (required condition)</th><th>Measured</th><th>What it means</th><th>Effect on confidence</th></tr></thead><tbody>${p.rules.map((x) => `<tr><td class="st2 r-${x.result.replace(/ .*/, '')}">${x.result === 'Pass' ? '✓ Pass' : x.result === 'Fail' ? '✗ Fail' : x.result === 'Warning' ? '! Warning' : x.result === 'Pending' ? '… Pending' : esc(x.result)}</td><td>${esc(x.name)}<div class="kind">${esc(x.kind)}</div></td><td class="muted">${esc(x.detail || '—')}</td><td class="muted">${esc(x.meaning)}</td><td class="muted">${esc(x.affects)}</td></tr>`).join('')}</tbody></table></div>
      <p class="dim small" style="margin:8px 0 0">A pattern is only shown if every hard rule passes. Rules follow Glenn Neely’s NEoWave plus the course filters marked “(course)”.</p>` : '<div class="muted">Nothing to check.</div>'}`;
    // pivots
    $('#pivots').innerHTML = `<h3>Swing pivots of the selected count</h3>${p ? `<table class="levels"><tr><th>Label</th><th>Date</th><th style="text-align:right">Price</th></tr>${p.P.map((q, k) => `<tr><td><b>${esc(p.labels[k])}</b></td><td class="muted">${dt(bars[q.i].t)}</td><td>${fmt(q.p)}</td></tr>`).join('')}${p.livePt ? `<tr><td><b>${esc(p.liveLabel)} (running)</b></td><td class="muted">${dt(bars[p.livePt.i].t)}</td><td>${fmt(p.livePt.p)}</td></tr>` : ''}</table><p class="dim small" style="margin:8px 0 0"><span class="tag tag-fact">Observed</span> Pivot prices are actual highs and lows. Labels are the model’s reading.</p>` : '<div class="muted">No count selected.</div>'}`;
    // notes
    const nk = 'note.' + sym, notes = store.get(nk, '');
    $('#notes').innerHTML = `<h3>Your analyst notes · ${esc(sym)}</h3><textarea id="note" placeholder="Your own view, alternate count or checklist. Saved in this browser only. It never changes the model count.">${esc(notes)}</textarea><div class="dim small" id="note-s">Stored locally in this browser. <span class="tag tag-user">Your assumption</span></div>`;
    $('#note').addEventListener('input', (e) => { store.set(nk, e.target.value); $('#note-s').firstChild.textContent = 'Saved ' + new Date().toLocaleTimeString('en-IN') + '. '; });
  }

  // ---------- chart ----------
  function nextTime(t, tf) {
    const d = new Date(t * 1000);
    if (tf === '1mo') { d.setUTCMonth(d.getUTCMonth() + 1); return d.getTime() / 1000; }
    if (tf === '1wk') return t + 7 * 86400;
    do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
    return d.getTime() / 1000;
  }
  const EMAS = [[21, '#f472b6'], [50, '#a78bfa'], [100, '#fb923c'], [200, '#e2e8f0']];
  // Exponential moving average, seeded with the simple average of the first n closes.
  const ema = (bars, n) => { const out = [], k = 2 / (n + 1); let s = 0, e = null; for (let i = 0; i < bars.length; i++) { if (i < n) { s += bars[i].c; e = i === n - 1 ? s / n : null; } else e = bars[i].c * k + e * (1 - k); out.push(e); } return out; };
  const sma = (bars, n) => { const out = []; let s = 0; for (let i = 0; i < bars.length; i++) { s += bars[i].c; if (i >= n) s -= bars[i - n].c; out.push(i >= n - 1 ? s / n : null); } return out; };
  const dedupe = (pts) => { const out = []; for (const x of pts) { if (out.length && out[out.length - 1].time >= x.time) continue; out.push(x); } return out; };
  function drawChart(bars, r, p, useLog, keepRange) {
    const el = $('#chart'), ov = view.ov;
    let range = null;
    if (activeChart) { if (keepRange) range = activeChart.timeScale().getVisibleLogicalRange(); activeChart.remove(); }
    const ch = LW.createChart(el, {
      autoSize: true, layout: { background: { color: 'transparent' }, textColor: '#8b9ab8', fontSize: 11 },
      grid: { vertLines: { color: 'rgba(36,49,77,.45)' }, horzLines: { color: 'rgba(36,49,77,.45)' } },
      rightPriceScale: { borderColor: '#24314d', mode: useLog ? 1 : 0, scaleMargins: { top: 0.08, bottom: ov.vol ? 0.2 : 0.06 } }, timeScale: { borderColor: '#24314d', rightOffset: 8 },
      crosshair: { mode: 0 }, localization: { priceFormatter: (v) => fmt(v) },
    });
    activeChart = ch;
    const T = bars.map((b) => Math.floor(b.t / 1000)), idx = new Map(T.map((t, i) => [t, i]));
    const line = (color, w = 1, style = 0) => ch.addLineSeries({ color, lineWidth: w, lineStyle: style, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    const cs = ch.addCandlestickSeries({ upColor: '#22c55e', downColor: '#ef4444', borderVisible: false, wickUpColor: '#22c55e', wickDownColor: '#ef4444', priceLineColor: '#64748b' });
    cs.setData(bars.map((b, i) => ({ time: T[i], open: b.o, high: b.h, low: b.l, close: b.c })));
    if (ov.vol && bars.some((b) => b.v > 0)) {
      const vs = ch.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false });
      ch.priceScale('vol').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
      vs.setData(bars.map((b, i) => ({ time: T[i], value: b.v || 0, color: b.c >= b.o ? 'rgba(34,197,94,.35)' : 'rgba(239,68,68,.35)' })));
    }
    const emas = [];
    if (ov.ma) {
      for (const [n, color] of EMAS) {
        const e = ema(bars, n); emas.push([n, color, e]);
        if (bars.length < n) continue;
        // the tag on the price axis names each line, so they can be told apart without the legend
        ch.addLineSeries({ color, lineWidth: n >= 100 ? 2 : 1, priceLineVisible: false, lastValueVisible: true, title: 'EMA ' + n, crosshairMarkerVisible: false })
          .setData(e.map((v, i) => (v == null ? null : { time: T[i], value: v })).filter(Boolean));
      }
    }
    if (ov.cloud) {
      const ft = T.slice(); while (ft.length < r.ich.sa.length) ft.push(nextTime(ft[ft.length - 1], view.tf));
      const mk = (arr, color) => line(color).setData(arr.map((v, i) => (v == null ? { time: ft[i] } : { time: ft[i], value: v })));
      mk(r.ich.sa, 'rgba(74,222,128,.55)'); mk(r.ich.sb, 'rgba(248,113,113,.55)');
    }
    if (ov.swings && r.pivots?.length) line('rgba(100,116,139,.8)', 1, 2).setData(dedupe(NW.cleanPath(bars, [...r.pivots, r.live].filter(Boolean)).map((q) => ({ time: T[q.i], value: q.p }))));
    const markers = [], pivAt = new Map();
    if (p) {
      line('#22d3ee', 2).setData(dedupe(p.P.map((q) => ({ time: T[q.i], value: q.p })))); // straight label-to-label lines; the engine only keeps counts whose lines cut no candle body
      p.P.forEach((q, k) => {
        const nb = p.P[k + 1] || p.P[k - 1], high = nb ? q.p > nb.p : true; pivAt.set(q.i, p.labels[k]);
        if (ov.labels) markers.push({ time: T[q.i], position: high ? 'aboveBar' : 'belowBar', color: '#22d3ee', shape: high ? 'arrowDown' : 'arrowUp', text: p.labels[k] });
      });
      if (p.livePt && p.livePt.i > p.P[p.P.length - 1].i) {
        const e = p.P[p.P.length - 1];
        line('#22d3ee', 2, 2).setData([{ time: T[e.i], value: e.p }, { time: T[p.livePt.i], value: p.livePt.p }]);
        const hi = p.livePt.p > e.p; pivAt.set(p.livePt.i, p.liveLabel + ' (running)');
        if (ov.labels) markers.push({ time: T[p.livePt.i], position: hi ? 'aboveBar' : 'belowBar', color: '#fbbf24', shape: hi ? 'arrowDown' : 'arrowUp', text: p.liveLabel + ' now' });
      }
      const lv = p.check.ok ? p.levels : {};
      if (ov.levels) {
        if (p.line) {
          const [a, b] = p.line, last = bars.length - 1, at = (j) => a.p + (b.p - a.p) / Math.max(1, b.i - a.i) * (j - a.i);
          const end = Math.min(last, Math.max(b.i, p.end) + Math.max(10, Math.round((p.end - a.i) * 0.8))), v = at(end);
          if (v > 0) line('#fbbf24', 1, 2).setData([{ time: T[a.i], value: a.p }, { time: T[end], value: v }]);
        }
        const pl = (price, color, title, style = 2) => { if (ok(price) && price > 0) cs.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }); };
        pl(lv.invalidation, '#f87171', 'Invalidation'); pl(lv.t1, '#4ade80', 'T1'); pl(lv.t2, '#4ade80', 'T2');
        if (!p.stage1) pl(lv.trigger, '#fbbf24', 'Trigger', 3);
        pl(lv.rangeHigh, '#94a3b8', 'Range high'); pl(lv.rangeLow, '#94a3b8', 'Range low');
        if (view.tf === '1d' && vcpNow) { pl(vcpNow.pivot, '#a78bfa', 'VCP pivot', 1); pl(vcpNow.stop, '#a78bfa', 'VCP low', 1); }
      }
      if (ov.fib && p.P.length >= 2) {
        const a = p.P[p.P.length - 2], b = p.P[p.P.length - 1];
        [0.236, 0.382, 0.5, 0.618, 0.786].forEach((f) => cs.createPriceLine({ price: b.p - (b.p - a.p) * f, color: 'rgba(148,163,184,.7)', lineWidth: 1, lineStyle: 1, axisLabelVisible: false, title: `Fib ${(f * 100).toFixed(1)}%` }));
      }
    }
    markers.sort((a, b) => a.time - b.time); cs.setMarkers(markers);
    const hov = $('#hover');
    ch.subscribeCrosshairMove((pr) => {
      const i = pr && pr.time != null ? idx.get(pr.time) : null; if (i == null || !hov) return;
      const b = bars[i], pc = i ? bars[i - 1].c : null;
      hov.innerHTML = `<b>${dt(b.t)}</b> O ${fmt(b.o)} H ${fmt(b.h)} L ${fmt(b.l)} C <b class="${pc != null && b.c >= pc ? 'pos' : 'neg'}">${fmt(b.c)}</b>${pc ? ` (${spct(b.c / pc - 1, 2)})` : ''} · Vol ${b.v ? num(b.v, 0) : '—'}`
        + emas.map(([n, c, e]) => (e[i] != null ? ` · <b style="color:${c}">EMA${n} ${fmt(e[i])}</b>` : '')).join('')
        + (ov.cloud && r.ich.sa[i] != null ? ` · Cloud ${fmt(Math.min(r.ich.sa[i], r.ich.sb[i] ?? r.ich.sa[i]))}–${fmt(Math.max(r.ich.sa[i], r.ich.sb[i] ?? r.ich.sa[i]))}` : '')
        + (pivAt.has(i) ? ` · <span class="t-watch">Wave ${esc(pivAt.get(i))}</span>` : '');
    });
    if (range) ch.timeScale().setVisibleLogicalRange(range);
    else {
      const minBars = view.tf === '1d' ? 260 : view.tf === '1wk' ? 200 : 160;
      const from = p ? Math.min(p.P[0].i - 15, bars.length - minBars) : bars.length - minBars;
      ch.timeScale().setVisibleLogicalRange({ from: Math.max(0, from), to: bars.length + 6 });
    }
  }

  // ---------- audit trail (per browser) ----------
  function recordAudit(sym, A) {
    const key = 'audit.' + sym, log = store.get(key, []), changes = [], now = Date.now();
    TFS.forEach((t, k) => {
      const r = A.res[t]; if (r.error) return;
      const c = A.charts[k], p = r.primary;
      const snap = { ts: now, tf: t, ver: NW.VERSION, from: c.firstBar, to: c.lastBar, bars: c.bars.length, primary: p ? p.name : 'No count', piv: p ? p.P.map((q) => Math.round(q.p)).join('/') : '', confirm: p ? p.confirm : '', alts: (r.alternates || []).map((a) => a.name) };
      const prev = [...log].reverse().find((x) => x.tf === t);
      if (!prev || prev.primary !== snap.primary || prev.piv !== snap.piv || prev.confirm !== snap.confirm) {
        if (prev) changes.push({ tf: t, prev, snap, why: prev.piv !== snap.piv ? 'New price bars changed the confirmed swings, or the earlier count was invalidated or completed.' : 'Same swings; the confirmation state changed as price moved.' });
        log.push(snap);
      } else prev.seen = now;
    });
    store.set(key, log.slice(-30));
    return changes;
  }
  function renderAudit(sym, A, changes) {
    const log = store.get('audit.' + sym, []);
    $('#audit').innerHTML = `<h3>Count audit trail</h3>
      <dl class="sgrid" style="grid-template-columns:1fr 1fr">
        <div><dt>Method</dt><dd>${esc(NW.VERSION)}, rule-based algorithm</dd></div><div><dt>Human review</dt><dd>None</dd></div>
        <div><dt>Run at</dt><dd>${dt(Date.now(), true)}</dd></div><div><dt>Input data</dt><dd>${TFS.map((t, k) => (A.res[t].error ? null : `${NW.TF[t].name} ${A.charts[k].bars.length} bars from ${new Date(A.charts[k].firstBar).getFullYear()}`)).filter(Boolean).join(' · ')}</dd></div>
      </dl>
      ${changes.length ? `<div class="note warn" style="margin-top:10px"><b>Changed since your last visit</b>${changes.map((c) => `<div>${NW.TF[c.tf].name}: “${esc(c.prev.primary)}” (${esc(c.prev.confirm)}) on ${dt(c.prev.ts)} → “${esc(c.snap.primary)}” (${esc(c.snap.confirm)}). ${esc(c.why)}</div>`).join('')}</div>` : '<p class="muted small">No change in the primary counts since your last visit, or this is your first visit.</p>'}
      <details><summary class="muted small">History in this browser (${log.length})</summary><table class="levels">${log.slice().reverse().map((x) => `<tr><td class="muted">${dt(x.ts, true)}</td><td>${NW.TF[x.tf].name}</td><td style="text-align:left">${esc(x.primary)} <span class="dim">${esc(x.piv)} · ${esc(x.confirm)}</span></td></tr>`).join('')}</table></details>
      <p class="dim small" style="margin:8px 0 0">The history is kept in this browser only. Counts are recalculated from fresh prices on every visit.</p>`;
  }

  // ---------- fundamentals ----------
  function renderFund(f, daily) {
    const sc = f.scorecard, fin = f.isFinancial, fy = f.lastFY ? f.lastFY.slice(0, 7) : null;
    const src = `Source: Yahoo Finance fundamentals${f.reportCurrency && f.reportCurrency !== 'INR' ? `, reported in ${esc(f.reportCurrency)} and converted at ₹${num(f.fx, 2)}` : ''} · annual period ending ${fy || '—'} · fetched ${dt(f.fetchedAt, true)}`;
    const K = (label, val, how) => `<div title="${esc(how || '')}"><span>${label}</span><b>${val}</b></div>`;
    const tabs = {
      Overview: `<div class="kv">
        ${K('Market cap', ok(f.marketCap) ? '₹' + cr(f.marketCap) + ' Cr' : NA, 'Price × shares outstanding')}${K('Enterprise value', ok(f.ev) && !fin ? '₹' + cr(f.ev) + ' Cr' : fin ? 'n/a (lender)' : NA, 'Market cap + total debt − cash')}
        ${K('PE (TTM)', num(f.pe), f.peExOneOff ? 'Price ÷ trailing 12-month EPS, leaving out a one-off gain from discontinued operations' : 'Price ÷ trailing 12-month EPS')}${K('Price / book', num(f.pb), f.bookAsOf ? 'Book value from the balance sheet of ' + esc(f.bookAsOf.slice(0, 7)) : '')}${K('EV / EBIT', fin ? 'n/a' : num(f.evEbit))}${K('EPS (TTM)', fmt(f.eps))}
        ${K('ROE', pct(f.roe), 'Net profit ÷ average equity')}${K('ROCE', fin ? 'n/a (lender)' : pct(f.roce), 'EBIT ÷ average (equity + borrowings)')}${K('Operating margin', fin ? 'n/a' : pct(f.operatingMargin), 'EBIT ÷ revenue')}${K('Net margin', pct(f.netMargin))}
        ${K('Debt / equity', fin ? 'n/a (lender)' : num(f.debtToEquity, 2))}${K('Interest cover', fin ? 'n/a' : ok(f.interestCoverage) ? num(f.interestCoverage) + '×' : '—', 'EBIT ÷ interest expense')}
        ${K('Sales growth 1y / 3y / 5y', `${pct(f.salesGrowth1, 0)} / ${pct(f.salesCagr3, 0)} / ${pct(f.salesCagr5, 0)}`)}${K('Profit growth 1y / 3y / 5y', `${pct(f.profitGrowth1, 0)} / ${pct(f.profitCagr3, 0)} / ${pct(f.profitCagr5, 0)}`)}
        ${K('Cash from operations', fin ? 'n/a' : ok(f.cfo) ? '₹' + cr(f.cfo) + ' Cr' : '—')}${K('Free cash flow', fin ? 'n/a' : ok(f.fcf) ? '₹' + cr(f.fcf) + ' Cr' : '—')}${K('Capex', fin ? 'n/a' : ok(f.capex) ? '₹' + cr(Math.abs(f.capex)) + ' Cr' : '—')}${K('Book value / share', fmt(f.bookValue))}
      </div>${fin ? '<div class="note warn">This is a bank or lender. Industrial ratios (ROCE, debt/equity, operating margin, cash flow) do not apply and are not shown. The ratios that matter (NIM, GNPA, NNPA, CASA, credit growth, provision coverage, capital adequacy) have no verified source here: read them in the latest results on NSE. The equity figure in the data feed for some lenders (for example HDFC Bank after its merger) is larger than the reported net worth, so book value, PB and ROE here can be off.</div>' : ''}`,
      Annual: (f.history || []).length ? `<div class="tablewrap flat"><table class="hist"><thead><tr><th>Year ending</th><th class="n">Revenue ₹Cr</th><th class="n">EBIT ₹Cr</th><th class="n">Net profit ₹Cr</th><th class="n">ROE</th><th class="n">ROCE</th><th class="n">Cash from ops ₹Cr</th></tr></thead><tbody>
        ${f.history.slice().reverse().map((h) => `<tr><td>${esc(h.year)}</td><td class="n">${cr(h.revenue)}</td><td class="n">${fin ? '—' : cr(h.ebit)}</td><td class="n">${cr(h.netIncome)}</td><td class="n">${pct(h.roe)}</td><td class="n">${fin ? '—' : pct(h.roce)}</td><td class="n">${fin ? '—' : cr(h.cfo)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="note">${NA}: no annual statements returned.</div>`,
      Quarterly: (f.quarters || []).length ? `<div class="tablewrap flat"><table class="hist"><thead><tr><th>Quarter ending</th><th class="n">Revenue ₹Cr</th><th class="n">EBIT ₹Cr</th><th class="n">Net profit ₹Cr</th><th class="n">Net margin</th></tr></thead><tbody>
        ${f.quarters.slice().reverse().map((h) => `<tr><td>${esc(h.period.slice(0, 7))}</td><td class="n">${cr(h.revenue)}</td><td class="n">${fin ? '—' : cr(h.ebit)}</td><td class="n">${cr(h.netIncome)}</td><td class="n">${ok(h.netIncome) && h.revenue ? pct(h.netIncome / h.revenue) : '—'}</td></tr>`).join('')}</tbody></table></div><p class="dim small">Yahoo keeps only the last few quarters, and some may be missing.</p>` : `<div class="note">${NA}: no quarterly statements returned for this company.</div>`,
      Scorecard: sc ? `<p class="muted small" style="margin-top:0">Each dimension is the share of its checks that pass. Overall = average of the scored dimensions: <b>${sc.total ?? '—'}/100 (${esc(sc.grade)})</b>. No weights, no black box.</p>
        <div class="dims">${sc.dims.map((d) => `<div class="dim-card"><div class="dhead"><b>${esc(d.name)}</b><span class="qs q${d.score == null ? 0 : d.score >= 75 ? 4 : d.score >= 55 ? 3 : d.score >= 35 ? 2 : 1}">${d.score == null ? 'not scored' : d.score}</span></div>
          <ul class="checks">${d.checks.map((c) => `<li><span>${c.ok === true ? '<span class="ok">✓</span>' : c.ok === false ? '<span class="bad">✗</span>' : '<span class="dim">?</span>'} ${esc(c.text)}</span><span class="muted">${esc(c.value)}</span></li>`).join('') || '<li class="dim">No checks apply.</li>'}</ul>
          <div class="dim small">Period: FY ending ${esc((d.period || '—').slice(0, 7))}. Limits: ${esc(d.limits)}</div></div>`).join('')}</div>
        ${f.fscoreTests ? `<div class="dim-card" style="margin-top:10px"><div class="dhead"><b>Strength test (Piotroski-style, latest year against the year before)</b><span class="qs q${f.fscore == null ? 0 : f.fscore >= 7 ? 4 : f.fscore >= 5 ? 3 : f.fscore >= 3 ? 2 : 1}">${f.fscore == null ? 'not scored' : f.fscore + ' of ' + f.fscoreOf}</span></div>
          <ul class="checks two">${f.fscoreTests.map((c) => `<li><span>${c.ok === true ? '<span class="ok">✓</span>' : c.ok === false ? '<span class="bad">✗</span>' : '<span class="dim">?</span>'} ${esc(c.name)}</span></li>`).join('')}</ul>
          <div class="dim small">A "?" means the feed lacks a figure for that test. See the <a href="#/fundamentals">Fundamentals</a> tab for how this company ranks against the rest.</div></div>` : ''}
        <p class="dim small">Not scored, no verified source: ${sc.unavailable.map(esc).join('; ')}.</p>` : NA,
      'Not available': `<table class="levels">${[['Business overview and revenue segments', 'Annual report on NSE'], ['Shareholding pattern, promoter pledge, ownership changes', 'NSE shareholding filings'], ['Peer comparison and historical valuation bands', 'No sector classification in the feed'], ['Forward PE, analyst estimates, guidance', 'No licensed estimates source'], ['Concall summaries and management commentary', 'Transcripts on BSE/NSE filings; not summarised here'], ['Order book and pipeline', 'Company presentations; not parsed here'], ['Bank metrics: NIM, GNPA, NNPA, CASA, capital adequacy', 'Quarterly results on NSE'], ['Corporate actions, insider and bulk/block deals', 'NSE corporate filings'], ['Dividend yield', 'Not in the current feed']].map(([a, b]) => `<tr><td>${a}<div class="dim small">Where to find it: ${b}</div></td><td><span class="na">No verified source available</span></td></tr>`).join('')}</table>`,
    };
    const names = Object.keys(tabs); let cur = 'Overview';
    const draw = () => {
      $('#fund').innerHTML = `<h3>Fundamentals</h3><div class="tabs ftabs" role="tablist">${names.map((n) => `<button role="tab" data-ft="${n}" class="${n === cur ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="fbody">${tabs[cur]}</div><p class="dim small prov">${cur === 'Not available' ? 'WaveFolio does not invent data. These items appear only when a verified source is connected.' : src + '. TTM profit as of ' + esc((f.ttmAsOf || '—').slice(0, 7)) + (f.ttmAsOf && Date.now() - Date.parse(f.ttmAsOf) > 200 * 864e5 ? ' (the feed has no newer quarter, so PE may be stale)' : '') + '. Figures are consolidated as standardised by Yahoo and can differ from the annual report.'}</p>`;
      $$('[data-ft]').forEach((b) => b.addEventListener('click', () => { cur = b.dataset.ft; draw(); }));
    };
    draw();
  }

  // ---------- company profile and news ----------
  const ago = (t) => { const m = (Date.now() - t) / 60e3; return m < 60 ? Math.max(1, Math.round(m)) + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : m < 2880 ? 'yesterday' : Math.round(m / 1440) + ' days ago'; };
  const istTime = (t) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  async function loadAboutNews(sym, u, daily, chg) {
    const name = u.n || daily.name || sym;
    const [pr, nw] = await Promise.all([getJSON(`${API}/profile?s=${encodeURIComponent(sym)}`).catch((e) => ({ error: e.message })), getJSON(`${API}/news?s=${encodeURIComponent(sym)}&n=${encodeURIComponent(name)}`).catch((e) => ({ error: e.message }))]);
    const ab = $('#about'), ne = $('#news'); if (!ab || !ne) return;
    const news = (nw && nw.news) || [], orders = news.filter((x) => x.order);
    const kv = (l, v) => `<div><dt>${l}</dt><dd>${v ?? NA}</dd></div>`;
    const sum = pr && pr.summary ? esc(pr.summary) : null;
    ab.innerHTML = `<h3>About the company</h3>
      ${sum ? `<p class="bsum">${sum.length > 520 ? `<span class="bshort">${sum.slice(0, sum.lastIndexOf(' ', 500))}… <button class="linkbtn" id="bmore">Read more</button></span><span class="bfull" hidden>${sum}</span>` : sum}</p>` : `<p class="muted">Business description: ${NA} from the data feed.</p>`}
      <dl class="kvl">${kv('Sector', pr && pr.sector ? esc(pr.sector) : null)}${kv('Industry', pr && pr.industry ? esc(pr.industry) : null)}${kv('Market cap', ok(u.mc) ? '₹' + num(u.mc, 0) + ' Cr' : null)}${kv('Employees', pr && ok(pr.employees) ? num(pr.employees, 0) : null)}${kv('Head office', pr && pr.city ? esc(pr.city + (pr.country ? ', ' + pr.country : '')) : null)}${kv('Insider / promoter holding', pr && ok(pr.insiders) ? pct(pr.insiders) : null)}${kv('Institutional holding', pr && ok(pr.institutions) ? pct(pr.institutions) : null)}${kv('Dividend yield', pr && ok(pr.dividendYield) ? pct(pr.dividendYield, 2) : null)}</dl>
      ${pr && pr.officers && pr.officers.length ? `<p class="small muted" style="margin:8px 0 0">Management: ${pr.officers.map((o) => `${esc(o.name)} <span class="dim">(${esc(o.title || '')})</span>`).join(', ')}</p>` : ''}
      ${pr && pr.website ? `<p class="small" style="margin:6px 0 0"><a target="_blank" rel="noopener" href="${esc(pr.website)}">Company website</a></p>` : ''}
      <h3 style="margin-top:16px">Order book</h3>
      <p class="small muted" style="margin-top:0">The total order book value is ${NA}: companies publish it in results presentations, not in any feed connected here. Order wins reported in the news in the last 30 days:</p>
      ${orders.length ? `<ul class="nlist">${orders.slice(0, 5).map((x) => `<li><a target="_blank" rel="noopener" href="${esc(x.link)}">${esc(x.title)}</a><span class="dim small">${esc(x.publisher || '')} · ${istTime(x.t)}</span></li>`).join('')}</ul>` : '<p class="small dim">No order-related headlines found.</p>'}
      <p class="dim small prov">Profile: Yahoo Finance${pr && pr.fetchedAt ? ', fetched ' + dt(pr.fetchedAt, true) : ''}. Holding figures are as Yahoo classifies them and may not match the NSE shareholding pattern exactly.</p>`;
    const si = $('#secind'); if (si && pr && (pr.sector || pr.industry)) si.textContent = [pr.sector, pr.industry].filter(Boolean).join(' · ');
    const bm = $('#bmore'); if (bm) bm.addEventListener('click', () => { $('.bshort', ab).hidden = true; $('.bfull', ab).hidden = false; });
    // News
    const recent = news.filter((x) => Date.now() - x.t < 3 * 864e5);
    ne.innerHTML = `<h3>News <span class="dim small" style="text-transform:none;letter-spacing:0">· last 30 days, newest first</span></h3>
      ${nw && nw.error ? `<div class="note">News: ${NA} (${esc(nw.error)}).</div>` : news.length ? `<ul class="nlist">${news.slice(0, 12).map((x) => `<li class="${Date.now() - x.t < 2 * 864e5 ? 'fresh' : ''}"><a target="_blank" rel="noopener" href="${esc(x.link)}">${esc(x.title)}</a><span class="dim small">${esc(x.publisher || '')} · ${ago(x.t)} · ${istTime(x.t)} IST${x.order ? ' · <b class="t-watch">order</b>' : ''}</span></li>`).join('')}</ul>` : '<p class="muted">No headlines found for this company in the last 30 days.</p>'}
      <p class="dim small prov">Headlines from Google News (India) and Yahoo Finance, refreshed about every 30 minutes, so the 9 AM and 3:45 PM news is always included. WaveFolio shows headlines only and does not judge them: open the article to read it.</p>`;
    const why = $('#why');
    if (why && recent.length) { why.hidden = false; why.innerHTML = `<b>${ok(chg) && Math.abs(chg) >= 0.02 ? (chg > 0 ? 'Up' : 'Down') + ' ' + spct(Math.abs(chg) * Math.sign(chg), 1) + '. ' : ''}Latest news:</b> <a target="_blank" rel="noopener" href="${esc(recent[0].link)}">${esc(recent[0].title)}</a> <span class="dim">(${esc(recent[0].publisher || '')}, ${ago(recent[0].t)})</span> <a href="#news" class="small" onclick="document.getElementById('news').scrollIntoView({behavior:'smooth'});return false">All news</a>`; }
  }

  // ---------- static pages ----------
  function sourcesPage() {
    const row = (a, b, c, d, e) => `<tr><td><b>${a}</b></td><td>${b}</td><td>${c}</td><td>${d}</td><td>${e}</td></tr>`;
    app.innerHTML = `<div class="about wide"><h1>Data sources and freshness</h1>
      <p class="muted">Every number on WaveFolio comes from one of these sources or is calculated from them. Nothing is demo data. Where no verified source exists, the item is marked unavailable.</p>
      <div class="tablewrap"><table class="src"><thead><tr><th>Item</th><th>Source</th><th>Refresh</th><th>Quality</th><th>Notes</th></tr></thead><tbody>
      ${row('Stock prices and candles (stock page)', 'Yahoo Finance chart API', 'On every page load. During market hours today’s forming candle is left out; it is added after 3:45 PM IST', toneBadge('End-of-day', 'neutral'), 'Settled closing candles only, so counts do not change during the session. About 15 minutes behind NSE in market hours. End-of-day after close. Not a real-time feed.')}
      ${row('Screener list (prices, ratios, wave badges)', 'Calculated at build time from Yahoo data', 'Every weekday at 3:45 PM IST, and on each site update', toneBadge('End-of-day', 'neutral'), `Last build: ${universe.built ? dt(universe.built, true) : '—'}. Open a stock for fresh numbers.`)}
      ${row('NSE stock list', 'NSE archives (EQUITY_L.csv), series EQ, BE, BZ', 'Each build', toneBadge('End-of-day', 'neutral'), 'PE > 0 filter applied on top. Loss-making companies and those without earnings data are excluded by default.')}
      ${row('Financial statements and ratios', 'Yahoo Finance fundamentals time series', 'Fetched on page load; cached 6 hours', toneBadge('Reported', 'neutral'), 'Annual and recent quarterly figures as standardised by Yahoo. USD reporters are converted to INR. Can differ from annual reports, especially for banks and after mergers.')}
      ${row('Wave counts, confidence, levels', `${esc(NW.VERSION)} running in your browser`, 'Recalculated on every visit', toneBadge('Model output', 'watch'), 'Algorithmic. Not reviewed by an analyst. Confidence is a rule-based grade, not a probability.')}
      ${row('Backtest statistics', 'Our own test: Nifty 50, 10 years, daily candles', 'One-time (Dec 2026)', toneBadge('Limited scope', 'watch'), 'Only the completed zigzag/flat long setup beat random entries. Not tested on other stocks or timeframes.')}
      ${row('Index ticker at the top of each page', 'Yahoo Finance quote feed', 'Every 20 seconds while NSE is open', toneBadge('Follows the feed', 'watch'), 'The only part of the site that moves during the day. The label is RECENT, never live or real-time: this is not an exchange-certified feed. The time beside it is the feed’s own quote time; it can run behind the exchange, and it is labelled DELAYED when the quote is over 20 minutes old. Charts and wave counts do not use it.')}
      ${row('Fundamentals tab (scores, lenses, traits)', 'Calculated in your browser from the screener list', 'Every weekday at 3:45 PM IST', toneBadge('Model output', 'watch'), 'Scores are percentile ranks against other profitable NSE companies, built on four to five years of accounts. A ranking of past numbers, not a forecast. Method and research sources are on the Fundamentals page.')}
      ${row('Market open / closed', 'Timetable (Mon–Fri 9:15–15:30 IST)', 'Live clock', toneBadge('Approximate', 'neutral'), 'Exchange holidays are not checked.')}
      ${row('Sector, shareholding, concalls, order book, bank ratios, corporate actions, estimates', '—', '—', '<span class="na">Unavailable</span>', 'No verified source connected. Links to NSE and BSE are provided on each stock page.')}
      </tbody></table></div>
      <h2>Using the data</h2><p class="muted">Yahoo Finance data is for personal use. If this site is opened to the public or used commercially, replace <code>netlify/shared/yahoo.mjs</code> with a licensed vendor; the rest of the site reads only from that adapter.</p></div>`;
  }
  // ---------- live performance ----------
  const PK = { CONF: ['Confirmed bullish structure', 'buy'], DEV: ['Bullish setup developing', 'bull'], BEAR: ['Bearish structure', 'bear'] };
  const perf = { k: '', newOnly: false, txt: '', sort: 'd', asc: false, page: 0, per: 50 };
  async function perfPage() {
    app.innerHTML = '<div class="loading">Loading signal log…</div>';
    let L = null;
    try { const r = await fetch('data/signals.json', { cache: 'no-cache' }); if (r.ok) L = await r.json(); } catch { /* none yet */ }
    await uniReady;
    if (!L || !Array.isArray(L.sig) || !L.sig.length) {
      app.innerHTML = `<div class="about"><h1>Live performance</h1><div class="note warn"><b>No signals logged yet.</b> Tracking starts at the next 3:45 PM IST refresh. From then on every bullish and bearish setup is recorded with its date and closing price, and its returns after 1 day, 1 week and 1 month are filled in as the days pass.</div></div>`;
      return;
    }
    const med = (a) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
    const stat = (rows, key) => { const v = rows.map((r) => r[key]).filter(ok); const w = v.filter((x) => x > 0), l = v.filter((x) => x <= 0), sum = (a) => a.reduce((x, y) => x + y, 0);
      return { n: v.length, win: v.length ? w.length / v.length : null, avg: v.length ? sum(v) / v.length : null, med: med(v), aw: w.length ? sum(w) / w.length : null, al: l.length ? sum(l) / l.length : null, pf: l.length && sum(l) < 0 ? sum(w) / -sum(l) : null }; };
    const MINN = 30; // below this many finished observations a percentage is noise
    const HZ = [['r1', '1 day'], ['r5', '1 week'], ['r21', '1 month']];
    const base = () => L.sig.filter((r) => !perf.newOnly || !r.i);
    const nInit = L.sig.filter((r) => r.i).length;
    const cell = (st) => (!st.n ? '<b class="dim">Pending</b><span>No signal is old enough yet</span>'
      : st.n < MINN ? `<b class="dim" style="font-size:14px">Insufficient sample</b><span>only ${st.n} signal${st.n > 1 ? 's' : ''}: not statistically meaningful</span>`
      : `<b class="${st.win >= 0.5 ? 'pos' : 'neg'}">${pct(st.win, 0)}</b><span>share with a gain · n = ${st.n.toLocaleString('en-IN')}</span><span>expectancy ${spct(st.avg)} · median ${spct(st.med)}</span><span>avg win ${spct(st.aw)} · avg loss ${spct(st.al)}${ok(st.pf) ? ' · profit factor ' + num(st.pf, 2) : ''}</span>`);
    const draw = () => {
      const all = base();
      $('#pf-sum').innerHTML = Object.entries(PK).map(([k, [name, tone]]) => {
        const rows = all.filter((r) => r.k === k), t = rows.filter((r) => r.o === 'T').length, iv = rows.filter((r) => r.o === 'I').length;
        return `<div class="card pfcard v-${tone}">
          <div class="pf-h">${toneBadge(name, tone)}<span class="muted">${rows.length.toLocaleString('en-IN')} signals logged</span></div>
          <div class="pf-g">${HZ.map(([key, lab]) => `<div><em>After ${lab}</em>${cell(stat(rows, key))}</div>`).join('')}</div>
          <div class="pf-o small muted">Reached target 1 first: <b class="pos">${t}</b> · Hit invalidation first: <b class="neg">${iv}</b> · Neither yet: <b>${rows.filter((r) => !r.o && r.t1 != null).length}</b>${t + iv ? ` · Target-first rate <b>${pct(t / (t + iv), 0)}</b>` : ''}</div>
        </div>`;
      }).join('');
      const t = perf.txt.trim().toUpperCase();
      let rows = all.filter((r) => (!perf.k || r.k === perf.k) && (!t || r.s.includes(t)));
      const dir = perf.asc ? 1 : -1, key = perf.sort;
      rows.sort((a, b) => { const va = a[key], vb = b[key]; if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1; return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir || a.s.localeCompare(b.s); });
      const pages = Math.max(1, Math.ceil(rows.length / perf.per)); perf.page = Math.min(perf.page, pages - 1);
      const rc = (v) => `<td class="n ${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${ok(v) ? spct(v) : '<span class="dim">pending</span>'}</td>`;
      $('#pf-rows').innerHTML = rows.slice(perf.page * perf.per, (perf.page + 1) * perf.per).map((r) => `<tr data-s="${esc(r.s)}" tabindex="0">
        <td class="fx"><span class="sym">${esc(r.s)}</span><span class="nm">${esc(((uniMap.get(r.s) || {}).n || '').slice(0, 26))}</span></td>
        <td>${toneBadge(PK[r.k][0], PK[r.k][1])}${r.i ? ' <span class="dim small" title="Already in this state when tracking began, so the real start of the setup is earlier">start cohort</span>' : ''}${r.rc ? ' <span class="dim small" title="The earlier count for this stock was invalidated, so the waves were re-counted and logged again with new levels">re-count</span>' : ''}</td>
        <td class="muted">${esc(r.d)}</td><td class="n">${fmt(r.p)}</td>${rc(r.r1)}${rc(r.r5)}${rc(r.r21)}${rc(r.rl)}
        <td class="n muted">${r.n ?? 0}</td>
        <td>${r.o === 'T' ? `<span class="pos">Target 1 hit</span> <span class="dim small">${esc(r.od)}</span>` : r.o === 'I' ? `<span class="neg">Invalidated</span> <span class="dim small">${esc(r.od)}</span>` : r.t1 == null ? '<span class="dim">No levels</span>' : '<span class="muted">Open</span>'}</td>
        <td class="muted small">${r.x ? 'Setup ended ' + esc(r.x) : 'Still active'}</td></tr>`).join('') || '<tr><td colspan="11" class="muted" style="padding:22px">No signals match.</td></tr>';
      $$('#pf-rows tr[data-s]').forEach((tr) => { tr.addEventListener('click', () => go(tr.dataset.s)); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(tr.dataset.s); }); });
      $$('#pf-head th').forEach((th) => th.classList.toggle('sorted', th.dataset.k === perf.sort));
      $('#pf-count').textContent = `${rows.length.toLocaleString('en-IN')} signals`;
      $('#pf-pg').textContent = `Page ${perf.page + 1} of ${pages}`; $('#pf-prev').disabled = perf.page === 0; $('#pf-next').disabled = perf.page >= pages - 1;
      perf._rows = rows;
    };
    const cols = [['s', 'Stock'], ['k', 'Setup'], ['d', 'Signal date'], ['p', 'Price at signal'], ['r1', '1 day'], ['r5', '1 week'], ['r21', '1 month'], ['rl', 'Since signal'], ['n', 'Days'], ['o', 'Outcome'], ['x', 'Status']];
    app.innerHTML = `
      <div class="hbar"><h1>Live performance</h1>
        <input class="hfind" id="pf-txt" type="text" placeholder="Filter by symbol…" value="${esc(perf.txt)}" aria-label="Filter by symbol">
        <label class="hsort">Setup<select id="pf-k"><option value="">All setups</option>${Object.entries(PK).map(([k, [n]]) => `<option value="${k}" ${perf.k === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="hsort chk" title="Leave out the ${nInit} stocks that were already in a setup on the day tracking began"><input type="checkbox" id="pf-new" ${perf.newOnly ? 'checked' : ''}> New signals only</label>
        <span class="sp"></span><button class="hbtn" id="pf-csv" title="Download the signal log as CSV">Download CSV</button></div>
      <p class="muted small" style="margin:0 0 12px">Tracking began <b>${esc(L.started)}</b>. Prices up to the close of <b>${esc(L.asOf || '—')}</b>. A signal is logged on the day a stock’s research status first becomes one of the three below, at that day’s closing price. Returns are signed by direction: a bearish signal counts as a gain when the price falls. The percentage shown is the share of signals with a gain at that point, always with its sample size. ${nInit ? `${nInit.toLocaleString('en-IN')} stocks were already in a setup on the first day (marked “start cohort”); their setups began earlier, so judge the method mainly on new signals.` : ''} When price breaks a signal’s invalidation level, the waves are re-counted: the stock’s status changes, or if it stays the same it is logged again with the new levels (marked “re-count”).</p>
      ${L.sig.filter((r) => ok(r.r21)).length < MINN ? '<div class="note warn"><b>Insufficient sample size — performance is not statistically meaningful.</b> Fewer than ' + MINN + ' signals have a full month of history. Read the numbers below as a log, not as proof that the method works.</div>' : ''}
      <div class="pfsum" id="pf-sum"></div>
      <details class="note" style="margin-bottom:12px"><summary><b>Method and known biases</b> (read before trusting any number here)</summary>
        <ul class="ul" style="margin:8px 0 0">
        <li><b>Entry rule:</b> the closing price on the day a stock’s research status first becomes one of the three tracked states. The status is calculated after the close, so in practice you could only act at the next day’s open. Entry at the signal-day close is therefore slightly optimistic.</li>
        <li><b>Exit, stop and target rules:</b> none are simulated. Returns are measured at fixed points (1, 5 and 21 trading days). “Outcome” only records which was touched first, target 1 or invalidation.</li>
        <li><b>Costs, slippage, position sizing, drawdown:</b> not included and not calculated. Expectancy and profit factor are before all costs.</li>
        <li><b>Look-ahead:</b> signals are logged forward, on the day they appear, and are never back-filled.</li>
        <li><b>Repainting:</b> wave counts are recalculated every day and swing points can move, so today’s chart may not match the count that produced an old signal. The log keeps the original date, price and levels.</li>
        <li><b>Engine changes:</b> the wave engine was rewritten several times between 14 and 18 Dec 2026. Signals from different engine versions are mixed. ${L.cleaned ? L.cleaned.removed.toLocaleString('en-IN') + ' duplicate or same-day records created by those rebuilds were removed on ' + esc(L.cleaned.on) + '.' : ''} New records carry the engine version.</li>
        <li><b>Survivorship:</b> the universe is today’s NSE list; a stock that is delisted or suspended drops out of future updates.</li>
        <li><b>Selection:</b> ${nInit.toLocaleString('en-IN')} “start cohort” records were already in a setup when tracking began, so their real start is unknown. Tick “New signals only” to leave them out.</li>
        <li><b>Sample:</b> tracking began ${esc(L.started)}. Any percentage with fewer than ${MINN} observations is hidden as an insufficient sample.</li>
        <li><b>Not measured yet:</b> results by sector, by market regime and by timeframe, maximum drawdown, time in trade.</li></ul></details>
      <div class="tbar"><span id="pf-count" class="muted"></span><span class="sp"></span><button class="btn sm" id="pf-prev">‹ Prev</button><span id="pf-pg" class="muted"></span><button class="btn sm" id="pf-next">Next ›</button></div>
      <div class="tablewrap"><table class="scr"><thead><tr id="pf-head">${cols.map(([k, t], i) => `<th data-k="${k}" class="${i >= 3 && i <= 8 ? 'n' : ''} ${i === 0 ? 'fx' : ''}" tabindex="0">${t}</th>`).join('')}</tr></thead><tbody id="pf-rows"></tbody></table></div>
      <div class="note">This is a record of what happened after each signal, not a forecast and not investment advice. 1 week means 5 trading days and 1 month means 21 trading days after the signal date, using daily closing prices. Costs, slippage and position sizing are not included. Outcome compares the first touch of target 1 or the invalidation level using daily highs and lows; if both are touched on the same day it is counted as invalidated. A signal stops updating about three months after it was logged.</div>`;
    $('#pf-txt').addEventListener('input', (e) => { perf.txt = e.target.value; perf.page = 0; draw(); });
    $('#pf-k').addEventListener('change', (e) => { perf.k = e.target.value; perf.page = 0; draw(); });
    $('#pf-new').addEventListener('change', (e) => { perf.newOnly = e.target.checked; perf.page = 0; draw(); });
    $('#pf-prev').addEventListener('click', () => { if (perf.page > 0) { perf.page--; draw(); } });
    $('#pf-next').addEventListener('click', () => { perf.page++; draw(); });
    $$('#pf-head th').forEach((th) => { const f = () => { const k = th.dataset.k; if (perf.sort === k) perf.asc = !perf.asc; else { perf.sort = k; perf.asc = k === 's'; } draw(); }; th.addEventListener('click', f); th.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
    $('#pf-csv').addEventListener('click', () => {
      const p = (v) => (ok(v) ? (v * 100).toFixed(2) : '');
      const head = ['Symbol', 'Setup', 'Direction', 'Signal date', 'Price at signal', 'Return 1 day %', 'Return 1 week %', 'Return 1 month %', 'Return since signal %', 'Trading days', 'Invalidation', 'Target 1', 'Outcome', 'Outcome date', 'Setup ended', 'Start cohort'];
      const lines = (perf._rows || []).map((r) => [r.s, PK[r.k][0], r.sd === 1 ? 'Bullish' : 'Bearish', r.d, r.p, p(r.r1), p(r.r5), p(r.r21), p(r.rl), r.n, r.inv, r.t1, r.o === 'T' ? 'Target 1 hit' : r.o === 'I' ? 'Invalidated' : '', r.od, r.x, r.i ? 'yes' : ''].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
      const blob = new Blob([head.join(',') + '\n' + lines.join('\n')], { type: 'text/csv' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `wavefolio-signals-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    draw();
  }

  function aboutPage() {
    app.innerHTML = `<div class="about">
      <h1>Methodology</h1>
      <p class="muted">WaveFolio runs an automated NEoWave analysis in your browser on daily, weekly and monthly candles, using Glenn Neely’s rules plus the course method (faster-retracement start, two-stage confirmation, Ichimoku). It is a research aid, not investment advice, and it does not promise results.</p>
      <h2>What is fact and what is inference</h2>
      <ul><li><span class="tag tag-fact">Observed</span> prices, swing highs and lows, reported financials.</li><li><span class="tag tag-calc">Calculated</span> ratios, moving averages, Ichimoku, retracement percentages, risk/reward.</li>
      <li><span class="tag tag-inf">Model inference</span> wave labels, pattern names, targets, confidence, research verdict.</li><li><span class="tag tag-user">Your assumption</span> your notes and alerts.</li></ul>
      <h2>Wave engine</h2>
      <ul>
        <li>Swings come from a volatility-scaled zigzag (2.5× ATR% daily, 1.6× weekly, 1.2× monthly) at two degrees, then compacted into larger structures.</li>
        <li>Candidates: zigzag, flat, completed impulse, impulse in progress (waves 2, 3, 4, 5), triangle, diametric. A candidate is shown only if every hard rule passes. Terminal impulses, complex X-wave combinations and symmetricals are not detected.</li>
        <li>Patterns that broke their invalidation, or already hit both targets, are dropped. The rest are ranked; the top three are the primary and two alternates.</li>
        <li><b>Level check.</b> For a long scenario invalidation must be below the entry and targets above it; the reverse for a short. If the check fails, levels and risk/reward are hidden.</li>
        <li><b>Confidence</b> starts at Medium, goes up when post-pattern confirmation is seen, and down for unmet guidelines, missing or late confirmation, a conflicting alternate, or pattern types that algorithms often mis-detect (triangle, diametric, wave 2). It is a grade, not a probability.</li>
        <li><b>Degree</b> is named by how long the pattern lasted: under 90 days Minor, under 1 year Intermediate, under about 4 years Primary, longer Cycle.</li>
      </ul>
      <h2>Research verdict</h2>
      <ul>
        <li><b>Confirmed bullish structure</b>: a completed zigzag or flat with the 0-B line broken, price not past target 1, and no bearish timeframe.</li>
        <li><b>Bullish setup developing</b>: two bullish timeframes without that confirmation, or a confirmed setup with a bearish timeframe against it.</li>
        <li><b>Watch for confirmation</b>: a pattern looks complete but the trigger has not been crossed.</li>
        <li><b>Neutral / conflicting</b>, <b>Bearish structure</b> (two or more bearish timeframes), <b>Avoid / insufficient evidence</b>.</li>
      </ul>
      <h2>Evidence and its limits</h2>
      <ul><li><b>The backtest is out of date.</b> In December 2026 an early version of the engine was tested on 10 years of Nifty 50 daily candles; only the confirmed zigzag/flat long setup beat random entries, by a small margin. The engine has changed substantially since (straight-line rule, Elliott fallback, new swing detection) and has <b>not</b> been re-tested, so those numbers do not describe today’s signals.</li><li>The only evidence for the current engine is the forward record on the <a href="#/performance">Performance</a> tab, which is still too short to be statistically meaningful.</li>
      <li>Short setups, triangle thrusts and wave-3 entries were no better than random, so they are shown as context only.</li>
      <li>Nothing has been tested on mid and small caps or on weekly and monthly charts.</li></ul>
      <h2>Fundamentals ranking</h2>
      <p>The <a href="#/fundamentals">Fundamentals</a> tab ranks every profitable company against the others on profitability, growth, financial strength, cash generation and valuation, and offers lenses based on published research (quality investing, the Piotroski strength test, Greenblatt's return-and-yield ranking, and studies of past multibaggers). The method, its sources and its limits are set out on that page.</p>
      <h2>Fundamental scorecard</h2>
      <p class="muted">Five dimensions (growth, profitability, balance sheet, cash flow, valuation). Each is the share of simple, visible checks that pass; the total is their plain average. Banks and lenders skip balance-sheet and cash-flow checks. Governance, earnings momentum and sector-relative strength are not scored because no verified source is connected.</p>
    </div>`;
  }

  // ---------- index ticker (top of every page) ----------
  // Follows the quote feed while the market is open. Charts and wave counts are separate and stay on settled closes.
  const tk = { q: [], at: null, session: false, timer: null, built: '' };
  const tkItem = (x) => `<a class="tk-i" href="#/s/${encodeURIComponent(x.s)}" data-tk="${esc(x.s)}"><span class="tk-n">${esc(x.n)}</span><b class="tk-p">${fmt(x.p)}</b><span class="tk-c ${x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : ''}">${ok(x.chg) ? (x.chg > 0 ? '▲ ' : x.chg < 0 ? '▼ ' : '') + spct(x.chg, 2) : ''}</span></a>`;
  function tkDraw() {
    const track = $('#tk-track'), bar = $('#ticker'); if (!track || !tk.q.length) return;
    const key = tk.q.map((x) => x.s).join('|');
    if (key !== tk.built) {
      // two copies, so the strip can loop without a gap
      track.innerHTML = `<div class="tk-set">${tk.q.map(tkItem).join('')}</div><div class="tk-set" aria-hidden="true">${tk.q.map(tkItem).join('')}</div>`;
      track.style.animationDuration = Math.max(40, tk.q.length * 5) + 's';
      tk.built = key; bar.hidden = false;
    } else {
      for (const x of tk.q) $$(`[data-tk="${CSS.escape(x.s)}"]`, track).forEach((el) => {
        const p = $('.tk-p', el), c = $('.tk-c', el), old = p.textContent, nw = fmt(x.p);
        if (old !== nw) { p.textContent = nw; el.classList.remove('up', 'down'); void el.offsetWidth; el.classList.add(parseFloat(nw.replace(/,/g, '')) >= parseFloat(old.replace(/,/g, '')) ? 'up' : 'down'); }
        c.className = 'tk-c ' + (x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : '');
        c.textContent = ok(x.chg) ? (x.chg > 0 ? '▲ ' : x.chg < 0 ? '▼ ' : '') + spct(x.chg, 2) : '';
      });
    }
    const st = $('#tk-state'), open = marketState().open, newest = Math.max(0, ...tk.q.map((x) => x.t || 0));
    const fresh = newest && Date.now() - newest < 20 * 60e3;
    const hhmm = newest ? new Date(newest).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
    st.className = 'tk-tag ' + (open && fresh ? 'live' : '');
    st.innerHTML = open && fresh ? `<i></i>RECENT<small>${hhmm}</small>` : open ? `<i></i>DELAYED<small>${hhmm}</small>` : `<i></i>CLOSED<small>last close</small>`;
    st.title = open ? 'Index values follow the Yahoo quote feed and refresh every 20 seconds. The time shown is the feed\'s own quote time; it can lag the exchange. Charts and wave counts use settled closes only.' : 'Market closed: showing the last closing values.';
  }
  async function tkPoll() {
    try {
      const r = await fetch(API + '/quotes', { cache: 'no-store' }); const j = await r.json();
      if (r.ok && j.quotes && j.quotes.length) { tk.q = j.quotes; tk.at = j.fetchedAt; tkDraw(); }
    } catch { /* keep the last values */ }
  }
  function tkLoop() {
    clearTimeout(tk.timer);
    if (document.hidden) return;
    const now = new Date(Date.now() + 19800e3), m = now.getUTCHours() * 60 + now.getUTCMinutes(), wd = now.getUTCDay() >= 1 && now.getUTCDay() <= 5;
    const active = wd && m >= 550 && m <= 950; // 9:10 AM to 3:50 PM IST
    tkPoll(); tk.timer = setTimeout(tkLoop, active ? 20000 : 300000);
  }
  document.addEventListener('visibilitychange', tkLoop);
  uniReady.then(() => {
    // first paint from the last closes in the list data, then the feed takes over
    const want = ['^NSEI', '^BSESN', '^NSEBANK', '^CNXIT', 'NIFTY_FIN_SERVICE', 'NIFTY_MIDCAP_100', '^CNXSC', '^NSMIDCP', '^CNXAUTO', '^CNXPHARMA', '^CNXFMCG', '^CNXMETAL', '^CNXREALTY', '^CNXENERGY', '^INDIAVIX'];
    if (!tk.q.length) { tk.q = want.map((s) => uniMap.get(s)).filter((x) => x && ok(x.p)).map((x) => ({ s: x.s, n: x.n.replace(/ \(.*/, '').replace('BSE ', '').replace('Financial', 'Fin'), p: x.p, chg: x.chg, t: null })); tkDraw(); }
    tkLoop();
  });

  // ---------- fundamentals ----------
  const fnd = { lens: 'all', mc: '', fin: true, txt: '', page: 0, per: 50, rated: null };
  const g5 = (x) => x.sg5 ?? x.sg, p5 = (x) => x.pg5 ?? x.pg;
  const peg = (x) => (x.pe > 0 && p5(x) > 0 ? x.pe / (p5(x) * 100) : null);
  const invPE = (x) => (x.pe > 0 ? 1 / x.pe : null);
  const PILLARS = [
    { k: 'prof', t: 'Profitability', s: 'P', w: 25, non: [[(x) => x.roce, 1], [(x) => x.cmin, 1], [(x) => x.om, 1]], fin: [[(x) => x.roe, 1], [(x) => x.cmin, 1], [(x) => x.nm, 1]], d: 'Return on capital now, its lowest level in the last four years, and operating margin. Lenders: return on equity and net margin.' },
    { k: 'grow', t: 'Growth', s: 'G', w: 20, non: [[g5, 1], [p5, 1], [(x) => (x.gyn ? x.gy / x.gyn : null), 1]], d: 'Sales growth and profit growth a year (five years where on record, else three), and in how many of those years profit rose.' },
    { k: 'str', t: 'Financial strength', s: 'S', w: 20, non: [[(x) => x.de, -1], [(x) => x.ic, 1], [(x) => (x.fsn ? x.fs / x.fsn : null), 1]], fin: [], d: 'Debt to equity, interest cover and the nine-point strength test. Not rated for banks and lenders: their asset-quality data is unavailable.' },
    { k: 'cash', t: 'Cash generation', s: 'C', w: 15, non: [[(x) => (x.nm > 0 && ok(x.cfp) ? Math.min(x.cfp, 2) : null), 1], [(x) => x.fy, 1]], fin: [], d: 'Cash from operations against reported profit, and free cash flow as a share of market value. Not rated for lenders.' },
    { k: 'val', t: 'Valuation', s: 'V', w: 20, non: [[(x) => x.ey, 1], [invPE, 1], [peg, -1]], fin: [[invPE, 1], [(x) => (x.pb > 0 ? x.pb : null), -1]], d: 'Operating profit against enterprise value, price to earnings, and price to earnings against growth. Cheaper ranks higher.' },
  ];
  PILLARS[1].fin = PILLARS[1].non;
  ['Profit', 'Growth', 'Strength', 'Cash', 'Value'].forEach((c, i) => { PILLARS[i].c = c; });
  const TRAITS = [
    ['Small company (under ₹10,000 Cr)', (x) => (ok(x.mc) ? x.mc < 10000 : null)],
    ['Free cash flow yield 4% or more', (x) => (ok(x.fy) ? x.fy >= 0.04 : null)],
    ['ROCE 15%+ and never under 12% in four years', (x) => (ok(x.roce) && ok(x.cmin) ? x.roce >= 0.15 && x.cmin >= 0.12 : null)],
    ['Profit growing 15%+ and sales 10%+ a year', (x) => (ok(p5(x)) && ok(g5(x)) ? p5(x) >= 0.15 && g5(x) >= 0.1 : null)],
    ['Low debt (debt to equity 0.5 or less)', (x) => (ok(x.de) ? x.de <= 0.5 : null)],
    ['Price reasonable for its growth (PEG 1.5 or less)', (x) => (peg(x) == null ? null : peg(x) <= 1.5)],
    ['Operating profit growing at least as fast as assets', (x) => (ok(x.eg) && ok(x.ag) ? x.eg >= x.ag : null)],
    ['Price in the lower half of its 52-week range', (x) => (pos52(x) == null ? null : pos52(x) <= 0.5)],
  ];
  function rateAll() {
    if (fnd.rated) return fnd.rated;
    // left out: loss-makers, negative net worth, and PE under 3 (almost always a one-off gain, which would distort every ratio)
    const pool = universe.stocks.filter((x) => ok(x.p) && x.mc > 0 && x.pe >= 3 && !(x.de < 0) && !(x.pb < 0));
    const R = new Map(pool.map((x) => [x.s, { x, pil: {}, n: {} }]));
    for (const grp of ['non', 'fin']) {
      const rows = pool.filter((x) => (grp === 'fin') === !!x.fin);
      for (const P of PILLARS) {
        const acc = new Map();
        for (const [get, dir] of P[grp]) {
          const a = rows.map((x) => [x.s, get(x)]).filter(([, v]) => ok(v)).sort((p, q) => p[1] - q[1]);
          for (let i = 0; i < a.length;) {
            let j = i; while (j < a.length && a[j][1] === a[i][1]) j++;
            const pc = a.length > 1 ? 100 * ((i + j - 1) / 2) / (a.length - 1) : 50;
            for (let k = i; k < j; k++) { const e = acc.get(a[k][0]) || [0, 0]; e[0] += dir > 0 ? pc : 100 - pc; e[1]++; acc.set(a[k][0], e); }
            i = j;
          }
        }
        const need = Math.ceil(P[grp].length / 2);
        for (const [s, [sum, n]] of acc) if (n >= need) { R.get(s).pil[P.k] = sum / n; R.get(s).n[P.k] = n; }
      }
    }
    const list = [];
    for (const r of R.values()) {
      const have = PILLARS.filter((P) => r.pil[P.k] != null);
      const core = ['prof', 'grow', 'val'].every((k) => r.pil[k] != null) && (r.x.fin || r.pil.str != null || r.pil.cash != null);
      if (!core) continue;
      r.score = have.reduce((a, P) => a + r.pil[P.k] * P.w, 0) / have.reduce((a, P) => a + P.w, 0);
      r.tr = r.x.fin ? null : TRAITS.map(([, fn]) => fn(r.x));
      r.tc = r.tr ? r.tr.filter((v) => v === true).length : null; r.tk = r.tr ? r.tr.filter((v) => v !== null).length : null;
      list.push(r);
    }
    list.sort((a, b) => b.score - a.score); list.forEach((r, i) => { r.rank = i + 1; });
    // "good and cheap": add the rank on return on capital to the rank on earnings yield (Greenblatt's approach), larger companies only
    const mf = list.filter((r) => !r.x.fin && r.x.ey > 0 && r.x.roce > 0 && r.x.mc >= 500);
    const byR = [...mf].sort((a, b) => b.x.roce - a.x.roce), byE = [...mf].sort((a, b) => b.x.ey - a.x.ey);
    byR.forEach((r, i) => { r.mf = i; }); byE.forEach((r, i) => { r.mf += i; });
    fnd.rated = { list, pool: pool.length, deep: list.filter((r) => r.x.fy !== undefined).length };
    return fnd.rated;
  }
  const LENSES = [
    { id: 'all', t: 'Best overall', d: 'Every rated company, highest score first.', fn: () => true },
    { id: 'comp', t: 'Consistent compounders', d: 'Return on capital never under 15% in the last four years, sales and profit both growing 10%+ a year, profit up in nearly every year, debt to equity 1 or less.', fn: (r) => { const x = r.x; return x.cmin >= 0.15 && g5(x) >= 0.1 && p5(x) >= 0.1 && x.gyn >= 3 && x.gy >= x.gyn - 1 && (x.fin || x.de <= 1); } },
    { id: 'mf', t: 'Good and cheap', d: 'High return on capital and a high earnings yield together (Joel Greenblatt\'s "magic formula" idea). Companies of ₹500 Cr and above, lenders left out.', fn: (r) => r.mf != null, sort: (a, b) => a.mf - b.mf },
    { id: 'strong', t: 'Financially strong', d: 'Passes 7 or more of the 9 tests in a Piotroski-style strength check: profit, cash flow, falling debt, rising margins and efficiency, no new shares.', fn: (r) => r.x.fsn >= 8 && r.x.fs >= 7, sort: (a, b) => b.x.fs / b.x.fsn - a.x.fs / a.x.fsn || b.score - a.score },
    { id: 'multi', t: 'Multibagger traits', d: 'Companies showing at least 5 of the 8 traits that studies of past 10-baggers and 100-baggers found most often. A checklist of resemblance, not a forecast.', fn: (r) => r.tc >= 5, sort: (a, b) => b.tc - a.tc || b.score - a.score },
  ];
  const sq = (v) => (v == null ? 0 : v >= 75 ? 4 : v >= 55 ? 3 : v >= 35 ? 2 : 1);
  const pbars = (r) => `<span class="pbars" role="img" aria-label="${PILLARS.map((P) => P.t + ' ' + (r.pil[P.k] == null ? 'not rated' : Math.round(r.pil[P.k]))).join(', ')}">${PILLARS.map((P) => `<span class="pb" title="${P.t}: ${r.pil[P.k] == null ? 'not rated' : Math.round(r.pil[P.k]) + ' of 100'}"><i class="q${sq(r.pil[P.k])}" style="height:${r.pil[P.k] == null ? 0 : Math.max(8, Math.round(r.pil[P.k]))}%"></i><em>${P.s}</em></span>`).join('')}</span>`;
  async function fundPage() {
    app.innerHTML = '<div class="loading">Rating companies…</div>';
    await uniReady;
    const RA = rateAll();
    if (!RA.list.length) { app.innerHTML = `<div class="about"><h1>Fundamentals</h1><div class="note warn">Company figures have not been built yet. They are added at the next 3:45 PM IST refresh.</div></div>`; return; }
    const rowsNow = () => {
      const L = LENSES.find((l) => l.id === fnd.lens), t = fnd.txt.trim().toUpperCase();
      let a = RA.list.filter((r) => L.fn(r) && (fnd.fin || !r.x.fin) && (!t || r.x.s.includes(t) || (r.x.n || '').toUpperCase().includes(t)));
      if (fnd.mc === 'L') a = a.filter((r) => r.x.mc >= 50000); else if (fnd.mc === 'M') a = a.filter((r) => r.x.mc >= 10000 && r.x.mc < 50000); else if (fnd.mc === 'S') a = a.filter((r) => r.x.mc >= 1000 && r.x.mc < 10000); else if (fnd.mc === 'X') a = a.filter((r) => r.x.mc < 1000);
      if (L.sort) a = a.slice().sort(L.sort);
      return a;
    };
    const draw = () => {
      const L = LENSES.find((l) => l.id === fnd.lens), all = rowsNow(), pages = Math.max(1, Math.ceil(all.length / fnd.per));
      fnd.page = Math.min(fnd.page, pages - 1);
      const rows = all.slice(fnd.page * fnd.per, (fnd.page + 1) * fnd.per);
      $('#fd-lens-d').textContent = L.d;
      $('#fd-count').textContent = `${all.length.toLocaleString('en-IN')} companies`;
      const ret = (x) => (x.fin ? x.roe : x.roce);
      const fsc = (x) => (x.fsn ? `${x.fs}/${x.fsn}` : '—');
      const trc = (r) => (r.tr ? `<span class="trc" title="${TRAITS.map(([t], i) => (r.tr[i] === true ? '✓ ' : r.tr[i] === false ? '✗ ' : '? ') + t).join('\n')}">${r.tc}/8</span>` : '—');
      $('#fd-rows').innerHTML = rows.map((r, i) => { const x = r.x; return `<tr data-s="${esc(x.s)}" tabindex="0">
        <td class="n dim">${L.sort ? fnd.page * fnd.per + i + 1 : r.rank}</td><td class="fx"><span class="sym">${esc(x.s)}</span><span class="nm">${esc((x.n || '').slice(0, 30))}</span>${x.fin ? ' <span class="tag tag-fact">Lender</span>' : ''}</td>
        <td class="n"><span class="qs q${sq(r.score)}">${Math.round(r.score)}</span></td><td>${pbars(r)}</td>
        <td class="n">${pct(ret(x))}</td><td class="n">${pct(g5(x))}</td><td class="n">${pct(p5(x))}</td><td class="n">${x.fin ? '—' : num(x.de, 2)}</td><td class="n">${x.fin ? '—' : pct(x.fy)}</td><td class="n">${num(x.pe)}</td><td class="n">${fsc(x)}</td><td class="n">${trc(r)}</td><td class="n">${num(x.mc, 0)}</td></tr>`; }).join('') || '<tr><td colspan="13" class="muted" style="text-align:center;padding:30px">No company matches. Loosen the filters.</td></tr>';
      const mm = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
      $('#fd-cards').innerHTML = rows.map((r, i) => { const x = r.x; return `<div class="fcard" data-s="${esc(x.s)}" tabindex="0" role="link" aria-label="Open ${esc(x.s)}">
        <div class="fc-top"><span class="fc-rk">${L.sort ? fnd.page * fnd.per + i + 1 : r.rank}</span><div class="sc-id"><span class="sym">${esc(x.s)}</span><span class="sc-nm">${esc(x.n || '')}${x.fin ? ' · lender' : ''}</span></div><span class="fc-sc qs q${sq(r.score)}">${Math.round(r.score)}</span></div>
        <div class="fc-pil">${PILLARS.map((P) => `<div title="${P.t}"><span>${P.c}</span><div class="hb"><i class="q${sq(r.pil[P.k])}" style="width:${r.pil[P.k] == null ? 0 : Math.round(r.pil[P.k])}%"></i></div><b>${r.pil[P.k] == null ? '—' : Math.round(r.pil[P.k])}</b></div>`).join('')}</div>
        <div class="fc-m">${mm(x.fin ? 'ROE' : 'ROCE', pct(ret(x))) + mm('Sales growth', pct(g5(x))) + mm('Profit growth', pct(p5(x))) + mm('Debt/equity', x.fin ? '—' : num(x.de, 2)) + mm('FCF yield', x.fin ? '—' : pct(x.fy)) + mm('PE', num(x.pe)) + mm('Strength', fsc(x)) + mm('Traits', r.tr ? r.tc + '/8' : '—') + mm('MCap ₹Cr', num(x.mc, 0))}</div>
        ${fnd.lens === 'multi' && r.tr ? `<ul class="fc-tr">${TRAITS.map(([t], k) => `<li class="${r.tr[k] === true ? 'ok' : r.tr[k] === false ? 'bad' : 'dim'}">${r.tr[k] === true ? '✓' : r.tr[k] === false ? '✗' : '?'} ${t}</li>`).join('')}</ul>` : ''}
      </div>`; }).join('') || '<div class="note">No company matches. Loosen the filters.</div>';
      $('#fd-pg').textContent = `Page ${fnd.page + 1} of ${pages}`;
      $('#fd-prev').disabled = fnd.page === 0; $('#fd-next').disabled = fnd.page >= pages - 1;
      $$('#fd-rows tr[data-s], #fd-cards .fcard').forEach((el) => { el.addEventListener('click', () => go(el.dataset.s)); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(el.dataset.s); }); });
      $$('[data-lens]').forEach((b) => b.classList.toggle('on', b.dataset.lens === fnd.lens));
    };
    const SRC = [
      ['Yartseva (2025), "The Alchemy of Multibagger Stocks"', 'https://www.open-access.bcu.ac.uk/16180/', '464 US stocks that rose ten-fold between 2009 and 2024. Free cash flow yield was the strongest driver, cheaper price-to-book helped, small companies did better, and firms whose assets grew faster than their operating profit did worse. Entry near the 12-month low helped. Past earnings growth rates on their own did not predict the winners.'],
      ['Christopher Mayer, "100 Baggers"', 'https://www.livewiremarkets.com/wires/100-baggers-common-traits', '365 stocks that rose 100-fold between 1962 and 2014. Most started small, earned high returns on capital and reinvested them for many years, were often run by owner-managers, and took 16 to 30 years. No single sector dominated.'],
      ['MSCI Quality index method', 'https://www.msci.com/documents/1296102/8473352/Quality-brochure.pdf', 'Defines quality as high return on equity, low debt and steady earnings. The quality index has beaten the broad world index over the long run, with stretches of lagging.'],
      ['Motilal Oswal QGLP', 'https://www.motilaloswalmf.com/motilal-oswal-edge/qglp', 'An Indian framework: Quality of business and management, Growth in earnings, Longevity of both, at a reasonable Price.'],
      ['Piotroski F-score', 'https://en.wikipedia.org/wiki/Piotroski_F-score', 'Nine yes-or-no tests on profit, cash flow, debt, liquidity, dilution, margin and efficiency. Used here as the "strength test".'],
      ['Greenblatt "magic formula"', 'https://en.wikipedia.org/wiki/Magic_formula_investing', 'Rank companies on return on capital and on earnings yield, and prefer those high on both. Used here as "Good and cheap".'],
    ];
    app.innerHTML = `
      <div class="hbar"><h1>Fundamentals</h1>
        <input class="hfind" id="fd-txt" type="search" placeholder="Filter by name" aria-label="Filter by name" value="${esc(fnd.txt)}">
        <label class="hsort show">Size <select id="fd-mc" aria-label="Company size"><option value="">All sizes</option><option value="L">Large (₹50,000 Cr+)</option><option value="M">Mid (₹10,000 to 50,000 Cr)</option><option value="S">Small (₹1,000 to 10,000 Cr)</option><option value="X">Micro (under ₹1,000 Cr)</option></select></label>
        <label class="hsort show chk"><input type="checkbox" id="fd-fin" ${fnd.fin ? 'checked' : ''}> Banks and lenders</label>
        <span class="sp"></span><span class="muted small" id="fd-count"></span></div>
      <div class="lens" role="group" aria-label="Ranking lens">${LENSES.map((l) => `<button class="chip" data-lens="${l.id}">${l.t}</button>`).join('')}</div>
      <p class="muted small" id="fd-lens-d" style="margin:0 0 10px"></p>
      <div class="tablewrap fd-table"><table class="scr"><thead><tr><th class="n">#</th><th class="fx">Company</th><th class="n" title="Overall score, 0 to 100">Score</th><th title="Profitability, Growth, Strength, Cash, Valuation">P G S C V</th><th class="n" title="Return on capital employed (return on equity for lenders)">ROCE</th><th class="n">Sales growth</th><th class="n">Profit growth</th><th class="n">Debt/equity</th><th class="n" title="Free cash flow as a share of market value">FCF yield</th><th class="n">PE</th><th class="n" title="Strength test: tests passed out of those that could be checked">Strength</th><th class="n" title="Multibagger traits met, out of 8">Traits</th><th class="n">MCap ₹Cr</th></tr></thead><tbody id="fd-rows"></tbody></table></div>
      <div class="fd-cards" id="fd-cards"></div>
      <div class="tbar foot2"><button class="btn sm" id="fd-prev">Previous</button><span id="fd-pg"></span><button class="btn sm" id="fd-next">Next</button><span class="sp"></span><span class="dim small">${RA.list.length.toLocaleString('en-IN')} of ${RA.pool.toLocaleString('en-IN')} profitable companies rated${RA.deep < RA.list.length ? ` · cash-flow and strength figures loaded for ${RA.deep.toLocaleString('en-IN')} so far, the rest fill in at the next 3:45 PM refresh` : ''}</span></div>
      <div class="card fd-how">
        <h3>How the score is built</h3>
        <p style="margin-top:0">Each company is compared with every other profitable NSE company on five pillars. A pillar score of 80 means the company beats 80% of the others on that pillar. The overall score is the weighted average. Banks and lenders are compared only with each other, on three pillars. Left out of the ranking: loss-making companies, companies with negative net worth, and companies with a PE under 3, where a one-off gain usually inflates the profit.</p>
        <div class="dims">${PILLARS.map((P) => `<div class="dim-card"><div class="dhead"><b>${P.t}</b><span class="qs q0">${P.w}%</span></div><div class="muted small">${P.d}</div></div>`).join('')}</div>
        <h3 style="margin-top:18px">The eight multibagger traits</h3>
        <ol class="ulist">${TRAITS.map(([t]) => `<li>${t}</li>`).join('')}</ol>
        <h3 style="margin-top:18px">What the research says</h3>
        <div class="srcs">${SRC.map(([t, u, d]) => `<div><a target="_blank" rel="noopener" href="${u}">${t}</a><p class="muted small">${d}</p></div>`).join('')}</div>
        <div class="note warn" style="margin-top:12px"><b>Read this before using the list.</b> A high score describes the last few years of reported numbers. It does not forecast the share price, and it is not a recommendation. The multibagger studies looked back at winners, mostly in the US, and most companies with the same traits did not become multibaggers. Only four to five years of accounts are available from the data feed, so "consistent" here means consistent over that period. Management quality, promoter holding and pledges, and sector outlook are not in the data and are not rated. Figures come from Yahoo Finance and can contain errors: check the annual report before acting.</div>
      </div>`;
    $('#fd-mc').value = fnd.mc;
    $$('[data-lens]').forEach((b) => b.addEventListener('click', () => { fnd.lens = b.dataset.lens; fnd.page = 0; draw(); }));
    $('#fd-txt').addEventListener('input', (e) => { fnd.txt = e.target.value; fnd.page = 0; draw(); });
    $('#fd-mc').addEventListener('change', (e) => { fnd.mc = e.target.value; fnd.page = 0; draw(); });
    $('#fd-fin').addEventListener('change', (e) => { fnd.fin = e.target.checked; fnd.page = 0; draw(); });
    $('#fd-prev').addEventListener('click', () => { if (fnd.page > 0) { fnd.page--; draw(); app.scrollIntoView(); } });
    $('#fd-next').addEventListener('click', () => { fnd.page++; draw(); app.scrollIntoView(); });
    draw();
  }

  setInterval(headerStatus, 60000); headerStatus(); badge();
  route();
})();
