/* WaveFolio front end v2: research dashboard (screener, stock workspace, watchlist, alerts, methodology, data sources). */
(function () {
  'use strict';
  const API = '/api';
  const NW = window.NeoWave, LW = window.LightweightCharts;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = NW.fmt, PG = window.WFGuide;
  const WQ = window.WFQuote, px = WQ.px;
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
  // Filters, sort and view of a list are kept in this browser, so a reload or a visit to a stock page returns to the same list.
  // Only the listed keys are stored: never holdings, capital or anything typed on the paper basket.
  const KEEP = ['f', 'cf', 'csort', 'n', 'dir', 'mode', 'sort', 'asc', 'txt', 'lens'];
  const keepSt = (name, st) => { const def = JSON.stringify(st); st.pk = name; st._def = def; const o = store.get('view.' + name, null); if (o && typeof o === 'object') [...KEEP, ...(st.kx || [])].forEach((k) => { if (o[k] !== undefined && o[k] !== null) st[k] = o[k]; }); return st; };
  const saveSt = (st) => { if (!st || !st.pk) return; const o = {}; [...KEEP, ...(st.kx || [])].forEach((k) => { if (st[k] !== undefined) o[k] = st[k]; }); store.set('view.' + st.pk, o); };
  // Back to the page's published defaults (different from "Clear all filters", which removes every condition, the default ones included)
  const resetSt = (st) => { if (!st || !st._def) return; [...KEEP, ...(st.kx || [])].forEach((k) => { delete st[k]; }); Object.assign(st, JSON.parse(st._def)); saveSt(st); };
  const prefs = Object.assign({ tf: '1d' }, store.get('prefs', {}));
  const watch = new Set(store.get('watch', []));
  const saveWatch = () => store.set('watch', [...watch]);
  let alerts = store.get('alerts', []);
  const saveAlerts = () => { store.set('alerts', alerts); badge(); };

  // ---------- data ----------
  let universe = { stocks: [] }, uniMap = new Map();
  // Signal-log correction (23 Dec 2026): a record logged with an impossible first target keeps its published figures (t1x, ox)
  // but is counted with the records that have no levels, because target-first could never have happened for it.
  const fixLedger = (L) => { if (!L || !Array.isArray(L.sig)) return L; const b = { n: 0, I: 0, T: 0, open: 0 };
    for (const r of L.sig) if (r.t1x === undefined && (r.lq || (r.t1 != null && !(r.t1 > 0)) || (r.inv != null && !(r.inv > 0)))) { if (!r.lq) r.lq = 'target1_non_positive'; r.t1x = r.t1; r.ox = r.o || null; b.n++; b[r.o || 'open']++; r.t1 = null; r.o = null; }
    if (!L.levelFix) L.levelFix = b; return L; };
  // The second reading of the signal logs (public/assess.mjs), shared by every page that shows a signal. null = switched off or not loaded.
  let secondNow = null, secondP = null; const second = () => (!(window.WFSwitch || {}).assess ? Promise.resolve(null) : (secondP = secondP || Promise.all([import('./assess.mjs'), import('./actions.mjs'), uniReady]).then(([m, x]) => {
    const FIRST = '2026-12-01' /* before the first record of either log */, coarse = m.coarseSet(universe.stocks, []), M = new WeakMap(), D = new Map(), days = (a) => { if (!D.has(a)) D.set(a, window.WFCal && a ? window.WFCal.between(FIRST, a) : null); return D.get(a); };
    return secondNow = { ...m, ACTIONS: x.ACTIONS, learn: (L) => { for (const r of (L && L.sig) || []) if (r.mq) coarse.add(r.s); }, of: (r, ema, asOf) => { let a = M.get(r); if (!a) M.set(r, a = m.assess(r, ema, { asOf, u: uniMap.get(r.s), coarse, days: days(asOf), actions: x.ACTIONS })); return a; } }; }).catch((e) => { console.warn('second reading:', e); secondP = null; return null; })));
  const uniReady = fetch('data/universe.json', { cache: 'no-cache' }).then((r) => r.json()).then((u) => {
    try { for (const x of u.stocks || []) for (const k of ['wd', 'ww', 'wm']) NW.auditStage(x[k], x.p); } catch { /* validator unavailable */ } // the same level check the build runs, applied to whatever copy was served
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
    const now = Date.now(), day = window.WFQuote.istDay(now), open = window.WFQuote.clockOpen(now), why = !open && window.WFCal ? window.WFCal.why(day) : null;
    return { open, text: open ? 'NSE session scheduled' : 'NSE closed' + (why ? ` (${why})` : '') };
  }
  function headerStatus() {
    const el = $('#mkt'); if (!el) return; const ms = marketState();
    el.innerHTML = `<span class="dotc"></span><span id="mkt-t">${ms.text}</span><span class="dim"><span title="Lists, charts and wave counts use settled closes only."> · Analysis through ${closeDay() ? dShort(closeDay()) + ' close' : 'the last settled close'}</span><span class="sb-long"> · Updated ${universe.built ? dt(universe.built, true) : 'not yet'}</span><span id="lvst"></span></span>${(() => { const rs = closeDay() ? window.WFQuote.research(closeDay(), universe.built ? Date.parse(universe.built) : null, Date.now()) : null; return rs && rs.k !== 'settled' ? ` <span class="tag ${rs.cls === 'bear' ? 'tag-warn' : 'tag-inf'}" id="rs-state" data-k="${rs.k}">${esc(rs.label)}</span>` : rs ? `<span id="rs-state" data-k="settled" hidden></span>` : ''; })()}`;
    $$('#pxm [data-pxm]').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.pxm === pxMode)); if (!b._w) { b._w = 1; b.addEventListener('click', () => setPxMode(b.dataset.pxm)); } });
    liveApply();
  }
  // accepted candles against the rows the provider sent, with the reason for every difference
  function barsNote(c) {
    const q = (c && c.quality) || {}, n = c && c.bars ? c.bars.length : 0, why = [];
    if (q.held) why.push('today’s forming candle left out');
    if ((q.repaired || []).length) why.push(`${q.repaired.length} empty day${q.repaired.length > 1 ? 's' : ''} rebuilt from intraday candles (${q.repaired.map((x) => dShort(x.d)).join(', ')})`);
    if ((q.missing || []).length) why.push(`${q.missing.length} empty day${q.missing.length > 1 ? 's' : ''} with no data left out (${q.missing.map(dShort).join(', ')})`);
    if (q.emptyOlder) why.push(`${q.emptyOlder} older empty row${q.emptyOlder > 1 ? 's' : ''} left out`);
    if (q.duplicates) why.push(`${q.duplicates} repeated date${q.duplicates > 1 ? 's' : ''} merged`);
    if (q.merged) why.push(`${q.merged} finer bar${q.merged > 1 ? 's' : ''} merged into ${c.interval === '1mo' ? 'months' : 'weeks'}`);
    return `${n.toLocaleString('en-IN')} accepted candles${ok(q.rawBars) && (q.rawBars !== n || why.length) ? ` of ${q.rawBars.toLocaleString('en-IN')} provider rows` : ''}${why.length ? ' (' + why.join('; ') + ')' : ''}${q.basis && q.basis !== 'provider' ? ', ' + q.basis : ''}`;
  }
  // what the engine actually checked for one count: implemented checks only, never "all rules"
  function ruleCoverage(p) {
    if (!p || !p.rules) return 'Passed the NEoWave checks this engine implements; straight wave lines.';
    const R = p.rules, hard = R.filter((x) => !['guideline', 'confirmation', 'info'].includes(x.kind)), g = R.filter((x) => x.kind === 'guideline'), cf = R.filter((x) => x.kind === 'confirmation');
    const hp = hard.filter((x) => x.ok === true).length, hn = hard.filter((x) => x.ok == null).length, gw = g.filter((x) => x.ok === false).length, cp = cf.filter((x) => x.ok == null).length, cx = cf.filter((x) => x.ok === false).length;
    return `${hp} of ${hard.length} implemented hard checks passed${hn ? `, ${hn} not testable yet` : ''} · ${g.length ? `${gw} of ${g.length} guidelines flagged` : 'no guidelines apply'} · ${cf.length ? `confirmations: ${cf.length - cp - cx} met, ${cp} pending${cx ? `, ${cx} missed` : ''}` : 'no confirmation step'} · duration policy: ${NW.config().duration === 'baseline' ? 'baseline' : 'EXPERIMENTAL ' + NW.config().duration}`;
  }
  // Freshness of the settled candles on a stock, index, ETF or commodity page. Instrument-specific: global commodity
  // futures and overseas indices do not keep NSE hours, so the NSE cutoff wording is not used for them.
  function freshness(c, kind, idx) {
    if (!c || !c.lastBar) return { k: 'Unavailable', cls: 'neutral' };
    const day = c.asOf || (c.bars && c.bars.length ? new Date(c.bars[c.bars.length - 1].t * 1000 + 19800e3).toISOString().slice(0, 10) : null);
    const age = (Date.now() - c.lastBar) / 3600e3, on = day ? ' · ' + dShort(day) : '';
    if (age > 24 * 5) return { k: 'Stale' + on, cls: 'bear' };
    if (kind === 'cmd') return { k: 'Last settled daily bar' + on + ' · global futures, not NSE hours', cls: 'neutral' };
    const what = kind === 'etf' ? 'ETF close' : idx ? 'Index close' : 'Close';
    if (c.todayHeld) return { k: what + on + ' · today is accepted after 3:45 PM IST', cls: 'neutral' };
    return { k: what + on + ' · end of day', cls: 'neutral' };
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
    items = search(q.value); if (valOn() && valCat) { const L = valCat.find(q.value.trim()).filter((x) => !(x.sym && !x.via && items.some((i) => i.s === x.sym))).slice(0, items.length > 6 ? 2 : 4); items = [...items.slice(0, 10 - L.length), ...L.map((x) => ({ s: x.name, n: valCat.hasBasket(x) ? 'Index · stocks in it' : 'Index · what it holds', ix: x.id }))]; } sel = items.length ? 0 : -1;
    if (raw && !items.some((x) => x.s === raw) && /^[A-Z0-9&\-^._=]{1,24}$/.test(raw)) items.push({ s: raw, n: 'Open this symbol as typed' });
    if (!items.length) { sugg.hidden = true; return; }
    sugg.innerHTML = items.map((x, k) => `<li role="option" data-k="${k}" class="${k === sel ? 'on' : ''}"><b>${esc(x.s)}</b><span>${esc(x.n || '')}${x.mc ? ' · ₹' + num(x.mc, 0) + ' Cr' : ''}</span></li>`).join('');
    sugg.hidden = false;
  }
  // A link from a ranked list carries the setup it points to (timeframe, direction, method, list date, source, rank), so the stock page opens that setup and not a stored chart preference.
  const TFLINK = { D: '1d', W: '1wk', M: '1mo' }, TFBACK = { '1d': 'D', '1wk': 'W', '1mo': 'M' };
  const hashParts = () => { const h = location.hash.replace(/^#\/?/, ''), i = h.indexOf('?'); return { path: i < 0 ? h : h.slice(0, i), q: new URLSearchParams(i < 0 ? '' : h.slice(i + 1)) }; };
  const hashSym = () => cleanSym(decodeURIComponent(hashParts().path.replace(/^s\//, '')));
  const setupLink = () => { const q = hashParts().q, tf = TFLINK[q.get('tf')]; if (!tf) return null; const dir = +q.get('dir'); return { tf, tfk: q.get('tf'), dir: dir === 1 || dir === -1 ? dir : 0, m: q.get('m') || '', d: /^\d{4}-\d\d-\d\d$/.test(q.get('d') || '') ? q.get('d') : '', src: (q.get('src') || '').replace(/[^a-z]/g, ''), rank: +q.get('rank') || 0 }; };
  function go(sym, st) {
    sugg.hidden = true; q.value = ''; q.blur(); if (st && st.ix) { location.hash = '#/ix/' + st.ix; return; }
    const rec = [sym, ...store.get('recent', []).filter((s) => s !== sym)].slice(0, 8); store.set('recent', rec);
    const qs = st && st.tf ? '?' + new URLSearchParams(Object.entries({ tf: st.tf, dir: st.dir, m: st.m, d: st.d, src: st.src, rank: st.rank }).filter(([, v]) => v != null && v !== '' && v !== 0)).toString() : '';
    location.hash = '#/s/' + encodeURIComponent(sym) + qs;
  }
  q.addEventListener('input', showSugg); q.addEventListener('focus', showSugg); if (valOn()) q.addEventListener('focus', () => valNames().then(() => { if (document.activeElement === q && q.value.trim()) showSugg(); }), { once: true });
  q.addEventListener('keydown', (e) => {
    const lis = $$('li[data-k]', sugg);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (!items.length) return;
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      lis.forEach((li, k) => li.classList.toggle('on', k === sel));
    } else if (e.key === 'Enter') {
      const t = items[sel] || (q.value.trim() && { s: cleanSym(q.value) });
      if (t && t.s) go(t.s, t.ix ? { ix: t.ix } : undefined);
    } else if (e.key === 'Escape') { sugg.hidden = true; }
  });
  sugg.addEventListener('mousedown', (e) => { const li = e.target.closest('li[data-k]'); if (li) { e.preventDefault(); const t = items[+li.dataset.k]; go(t.s, t.ix ? { ix: t.ix } : undefined); } });
  q.addEventListener('blur', () => setTimeout(() => (sugg.hidden = true), 120));
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); q.focus(); } });
  // phone navigation: one Menu button that lists every destination (no sideways-scrolling strip)
  function navOpen(v) { const b = $('#navbtn'), t = $('.top'); if (!b || !t) return; t.classList.toggle('nav-open', v); b.setAttribute('aria-expanded', String(v)); }
  (function navInit() {
    const b = $('#navbtn'); if (!b) return;
    b.addEventListener('click', () => navOpen(b.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && b.getAttribute('aria-expanded') === 'true') { navOpen(false); b.focus(); } });
    $$('.nav a').forEach((x) => x.addEventListener('click', () => navOpen(false)));
    const q = $('#q'), fit = () => { if (q) q.placeholder = window.innerWidth <= 520 ? 'Search stock' : 'Search NSE stock: TCS, Reliance, NSE:INFY   ( / )'; };
    fit(); window.addEventListener('resize', fit);
  })();
  // colour theme: value of a CSS variable for chart libraries that need a literal colour
  function TH(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#8b9ab8'; }
  (function themeInit() {
    const sel = $('#theme'); if (!sel || !window.WFTheme) return;
    sel.value = WFTheme.get();
    sel.addEventListener('change', () => { WFTheme.set(sel.value); try { route(); } catch { /* first paint */ } });
    WFTheme.onSystem(() => { try { route(); } catch { /* ignore */ } });
  })();
  const prefTf = $('#pref-tf');
  if (prefTf) { prefTf.value = prefs.tf; prefTf.addEventListener('change', () => { prefs.tf = prefTf.value; store.set('prefs', prefs); }); }

  document.addEventListener('click', (e) => { $$('details.dd[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; }); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $$('details.dd[open]').forEach((d) => (d.open = false)); });
  // ---------- router ----------
  // Back, Forward and refresh return to where the reader was on that page; a new visit starts at the top. Kept for this tab only.
  try { history.scrollRestoration = 'manual'; } catch { /* old browser */ }
  let visit = 0, backT = 0;
  function backTo() {
    clearInterval(backT); const st = history.state && typeof history.state === 'object' ? history.state : null; let y = 0;
    if (st && st.wfk) { visit = st.wfk; try { y = +sessionStorage.getItem('wf.y.' + visit) || 0; } catch { /* private mode */ } }
    else { visit = Date.now() + Math.random(); try { history.replaceState({ ...(st || {}), wfk: visit }, ''); } catch { /* not allowed */ } }
    window.scrollTo({ top: 0, behavior: 'instant' }); if (!(y > 0)) return;
    const mine = visit, t0 = Date.now(), stop = () => { clearInterval(backT); ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((e) => window.removeEventListener(e, stop)); restoring = false; }; restoring = true;
    ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((e) => window.addEventListener(e, stop, { passive: true, once: true }));
    backT = setInterval(() => { if (visit !== mine || Date.now() - t0 > 4000) return stop(); if (document.documentElement.scrollHeight >= y + window.innerHeight * 0.5) { window.scrollTo({ top: y, behavior: 'instant' }); if (Math.abs(window.scrollY - y) < 2 && Date.now() - t0 > 700) stop(); } }, 60);
  }
  let restoring = false, yT = 0;
  window.addEventListener('scroll', () => { if (restoring) return; clearTimeout(yT); const v = visit; yT = setTimeout(() => { if (v === visit) try { sessionStorage.setItem('wf.y.' + v, String(Math.round(window.scrollY))); } catch { /* private mode */ } }, 120); }, { passive: true });
  document.addEventListener('click', () => { if (!clearOn() || restoring || !visit) return; clearTimeout(yT); try { sessionStorage.setItem('wf.y.' + visit, String(Math.round(window.scrollY))); } catch { /* private mode */ } }, true); // a tap straight after a scroll leaves before the timer above has run
  // Chart structure (public/structure/): an optional, separately versioned layer. With the switch off none of the lines below fetches, calculates or draws anything.
  const structOn = () => !!(window.WFStructureOn && window.WFStructureOn());
  const structSt = store.get('structure', null) || { preset: 'waves' }; let structNo = 0, structTemp = false, structFail = false;
  // Second presentation of the chart, Pattern Radar and Performance (public/v3/), one switch: WFSwitch.clarity. Off = the pages below work exactly as before it.
  const clearOn = () => !!(window.WFClearOn && window.WFClearOn()); let V3 = null, tempOv = null, keepShape = null; // tempOv: overlays of a visit from a Radar link, never saved
  function valOn() { return !!(window.WFSwitch || {}).valueRadar; }
  if (!valOn()) { const a = $('.nav a[href="#/value"]'); if (a) a.remove(); } // in the page from the start, so the menu does not move while loading
  const clearChart = () => clearOn() && structOn() && !!V3; const clearLoad = async () => { if (clearOn() && structOn() && !V3) try { V3 = await import('./v3/chart.mjs'); } catch (e) { console.warn('chart view:', e); } return V3; };
  const ovNow = () => (!clearChart() || structSt.preset === 'waves' ? view.ov : (tempOv && tempOv.p === structSt.preset ? tempOv.o : V3.overlaysOf(store, structSt.preset, view.ov)));
  if (!structOn()) { const a = $('.nav a[href="#/patterns"]'); if (a) a.remove(); } // it stands in the page itself, so the header does not move when this file loads
  async function radarPage() { const mine = pageNo; app.innerHTML = '<div class="loading">Loading Pattern Radar…</div>'; document.title = 'Pattern Radar · WaveFolio';
    try { const M = await import(clearOn() ? './v3/radar.mjs' : './structure/radar.mjs'); await uniReady; if (mine === pageNo) await M.page({ app, CF: window.CF, store, universe, esc, px, num, route, toSym: (u) => '#/s/' + u, isCurrent: () => mine === pageNo, viewsBox, keepSt }); }
    catch (e) { if (mine === pageNo) app.innerHTML = `<div class="about"><h1>Pattern Radar</h1><div class="note warn"><b>Unavailable.</b> ${esc(e.message)}. The rest of the site is not affected.</div></div>`; } }
  async function structChart(sym, A, drawn, redraw) { const no = ++structNo, card = $('#chartcard'); if (!card || !drawn) return; if (clearChart()) return clearStruct(sym, A, drawn, redraw, no); let bar = $('#sx-bar'), panel = $('#sx-panel'), tip = $('#sx-tip');
    if (!bar) { bar = document.createElement('div'); bar.id = 'sx-bar'; $('#toggles').after(bar); panel = document.createElement('div'); panel.id = 'sx-panel'; panel.hidden = true; $('#chart').after(panel); tip = document.createElement('div'); tip.id = 'sx-tip'; tip.hidden = true; tip.setAttribute('aria-hidden', 'true'); $('#hover').after(tip); }
    const q = hashParts().q, link = q.get('sx') ? { id: q.get('sx'), d: q.get('sd') || '', name: q.get('sn') || '' } : null;
    try { const M = await import('./structure/ui.mjs'); if (no !== structNo || activeChart !== drawn.ch) return; const st = Object.assign(structSt, M.pref({ get: () => structSt }));
      await M.attach({ sym, A, tf: view.tf, ch: drawn.ch, cs: drawn.cs, TH, store, st, bar, panel, tip, temp: structTemp, link: link && (TFLINK[q.get('v')] || prefs.tf) === view.tf ? link : null, isCurrent: () => no === structNo && activeChart === drawn.ch, onPreset: () => { structTemp = false; redraw(); } }); }
    catch (e) { console.warn('structure layer:', e); if (panel && no === structNo) { if (structSt.preset === 'structure') { structSt.preset = 'waves'; structFail = true; return redraw(); } structFail = true; } } // the waves come back when they were hidden for this layer
    if (structFail && no === structNo) { structFail = false; panel.hidden = false; panel.innerHTML = '<div class="note warn"><b>Structure is unavailable.</b> The chart and the wave count are not affected.</div>'; } }
  // the second presentation: chart view selector above, one selected shape on the chart, its evidence below
  async function clearStruct(sym, A, drawn, redraw, no) { let bar = $('#sx-bar'), panel = $('#sx-panel');
    if (!bar) { bar = document.createElement('div'); bar.id = 'sx-bar'; bar.className = 'v3'; $('#chartcard .charthead').after(bar); panel = document.createElement('div'); panel.id = 'sx-panel'; panel.className = 'v3'; panel.hidden = true; $('#chart').after(panel); for (const id of ['sx-pick', 'sx-tip']) { const d = document.createElement('div'); d.id = id; d.hidden = true; if (id === 'sx-tip') d.setAttribute('aria-hidden', 'true'); $('#hover').after(d); } }
    const q = hashParts().q, link = q.get('sx') ? { id: q.get('sx'), d: q.get('sd') || '', name: q.get('sn') || '' } : null, here = () => no === structNo && activeChart === drawn.ch;
    try { const st = Object.assign(structSt, V3.pref(structTemp ? { get: (k) => (k === 'structure' ? structSt : null) } : store)), lv = drawn.levels || [];
      await V3.attach({ sym, A, tf: view.tf, ch: drawn.ch, cs: drawn.cs, store, st, bar, panel, tip: $('#sx-tip'), toChart, pickBox: $('#sx-pick'), layerBox: $('#c-lay2'), temp: structTemp, link: link && (TFLINK[q.get('v')] || prefs.tf) === view.tf ? link : null, wave: drawn.wave, waveOn: !!drawn.wave, levels: lv, keepRange: drawn.kept, isCurrent: here,
        onView: () => { structTemp = false; tempOv = null; redraw(); }, onReset: () => { const p = structSt.preset; if (structTemp) tempOv = { p, o: { ...V3.OVERLAYS[p] } }; else store.set('overlays.' + p, { ...V3.OVERLAYS[p] }); redraw(); }, onHorizons: (H, r) => { if (here()) structSay(H, r); } });
      const fb = $('#c-fit'); if (fb && here()) { const on = !!(window.WFStructView && window.WFStructView.ch === drawn.ch && window.WFStructView.sel); fb.hidden = !on; fb.onclick = () => window.WFStructView.fit(); } }
    catch (e) { console.warn('chart view:', e); if (!here()) return; if (structSt.preset === 'structure') { structSt.preset = 'waves'; structFail = true; return redraw(); } structFail = true; }
    if (structFail && here()) { structFail = false; panel.hidden = false; panel.innerHTML = '<div class="note warn"><b>Structure is unavailable.</b> The chart and the wave count are not affected.</div>'; } }
  // the verdict speaks about waves only; what the chart shape says is written beside it under its own name and changes nothing in it
  document.addEventListener('fullscreenchange', () => { const b = $('#c-full'); if (b && clearChart()) b.textContent = document.fullscreenElement ? 'Leave fullscreen' : 'Fullscreen'; });
  // a Radar link lands on the chart itself, under the sticky bars. Held for a moment while the page above it finishes loading; the reader's first touch ends it.
  function toChart() { const mine = pageNo, t0 = Date.now(), ev = ['wheel', 'touchstart', 'keydown', 'pointerdown']; let on = true; const stop = () => { on = false; ev.forEach((e) => window.removeEventListener(e, stop)); }; ev.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    const go1 = () => { const c = $('#chart'), k = $('#chartcard'), n = $('#wsnav'); if (!on || mine !== pageNo || !c || !k || !n) return stop(); const bar = (parseFloat(getComputedStyle(n).top) || 0) + n.offsetHeight + 6, y = window.scrollY, ct = c.getBoundingClientRect(), kt = k.getBoundingClientRect(), want = Math.min(ct.top + y - bar, Math.max(kt.top + y - bar, ct.bottom + y - window.innerHeight + 10)); if (Math.abs(want - y) > 2) window.scrollTo({ top: want, behavior: 'instant' }); if (Date.now() - t0 < 2600) setTimeout(go1, 90); else stop(); }; go1(); }
  let said = null; function structSay(H, r) { said = { sym: hashSym(), H }; structLine(); void r; }
  function structLine() { const v = $('#verdict'); if (!v || !said || said.sym !== hashSym()) return; let d = $('#v-struct'); if (!d) { d = document.createElement('div'); d.id = 'v-struct'; d.className = 'v-struct'; const e = v.querySelector('.evid'); if (e) e.before(d); else v.appendChild(d); } const h = said.H; d.innerHTML = `<h4>Chart structure, day <span class="sx-exp">Experimental</span></h4><p>${esc(h.day)}. This is separate from the wave evidence and does not change the verdict.</p>`; const m = $('#mt-sx'); if (m) { m.className = ''; m.textContent = h.day; } }
  let activeChart = null, pageNo = 0; // pageNo: goes up on every page change, so a page that finishes loading late can tell the reader has left
  function route() {
    pageNo++;
    if (activeChart) { activeChart.remove(); activeChart = null; }
    const h = location.hash.replace(/^#\/?/, '').replace(/^(?!s\/)([^?]*)\?.*$/, '$1'); // a query never changes which page opens
    backTo();
    app.classList.remove('enter'); void app.offsetWidth; app.classList.add('enter');
    $$('.nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#/' + h.split(/[/?]/)[0].replace(/^ix$/, 'value') || (h === '' && a.getAttribute('href') === '#/')));
    { const on = $('.nav a.on'), nc = $('#navcur'); if (nc) nc.textContent = on ? on.textContent : ''; $$('.nav a').forEach((x) => { if (x.classList.contains('on')) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); }); navOpen(false); }
    if (h.startsWith('s/')) return stockPage(hashSym());
    document.title = 'WaveFolio: NEoWave + fundamentals for NSE stocks';
    if (valOn() && (h === 'value' || h === 'ix' || h.startsWith('ix/'))) return valuePage(h);
    if (h === 'indices') return indicesPage();
    if (h === 'fundamentals') return fundPage();
    if (h === 'commodities') return indicesPage(true);
    if (h === 'fno') return fnoPage();
    if (h === 'vcp') return vcpPage();
    if (h === 'ema') return emaPage();
    if (h === 'top') return topPage();
    if (h === 'learn' || h.startsWith('learn/')) return window.WFLearn ? window.WFLearn.render(app, h) : aboutPage();
    if (h === 'performance') return perfPage();
    if (h === 'about') return aboutPage();
    if (h === 'sources') return sourcesPage();
    if (h === 'alerts') return alertsPage();
    if (h === 'basket') return basketPage();
    if (h === 'watchlist') return screenerPage(true);
    if (h === 'patterns' && structOn()) return radarPage();
    return screenerPage(false);
  }
  // No table may scroll sideways: a table that does not fit its box is redrawn as stacked cards, each value beside its column name.
  let fitT = 0;
  // a kept table that is wider than its box says so in words, and can be scrolled with the arrow keys once it has the focus
  function wideCue(w, on) {
    let c = w.previousElementSibling; const has = c && c.classList.contains('tw-cue');
    if (on && !has) { c = document.createElement('p'); c.className = 'tw-cue'; c.textContent = 'More columns to the right: scroll inside the table, or click it and use the arrow keys.'; w.before(c); }
    if (on || has) c.classList.toggle('on', on);
    w.classList.toggle('wide', on); if (on) { w.tabIndex = 0; if (!w.getAttribute('role')) w.setAttribute('role', 'region'); if (!w.getAttribute('aria-label')) w.setAttribute('aria-label', 'Table that scrolls sideways'); }
  }
  function fitTables() {
    for (const w of $$('.tablewrap')) {
      if (!w.offsetWidth) continue;
      w.classList.remove('stk', 'keep');
      wideCue(w, false);
      if (w.scrollWidth <= w.clientWidth + 2) continue;
      if (w.dataset.keep && window.innerWidth >= 1000) { w.classList.add('keep'); wideCue(w, true); continue; }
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
    const m = w.c === 'NONE' ? '' : w.m === 'E' ? '<b class="mth mth-e" title="Classic Elliott Wave count: no clean NEoWave count on this chart">EW</b>' : '<b class="mth mth-n" title="NEoWave count: it passed the NEoWave checks this engine implements and has clean straight wave lines. See the rule table on the stock page for what was checked.">NW</b>';
    return `<span class="wb wb-${dr}" title="${esc((w.m === 'E' ? 'Elliott Wave count · ' : w.c === 'NONE' ? '' : 'NEoWave count · ') + title)}"><i aria-hidden="true">${ICON[dr] || '◆'}</i><span class="sr-only">${esc(dr || 'no direction')} </span>${esc(SHORT[w.c] || w.c)}${m}</span>`;
  }
  // A verdict from a list that is one or more completed sessions behind is shown with its date and without the colour of a current setup.
  const listLag = () => { const c = closeDay(); if (!c) return null; const r = window.WFQuote.research(c, universe.built ? Date.parse(universe.built) : null, Date.now()); return r.k === 'behind' || r.k === 'stale' ? r : null; };
  const vBadge = (x) => (['CONF', 'DEV', 'BEAR'].includes(x.v.c) && listLag() ? `<span class="oldv">${toneBadge(x.v.l, 'neutral')}<span class="oldv-d">as of ${dShort(x.d || closeDay())}, not current</span></span>` : toneBadge(x.v.l, x.v.t));
  const toneBadge = (label, tone, extra = '') => `<span class="badge t-${tone} bg-${tone}">${esc(label)}${extra}</span>`;
  const VRANK = { CONF: 5, DEV: 4, WATCH: 3, NEUT: 2, NODATA: 1, BEAR: 0 };

  // kind of a non-company instrument: index (points), ETF on NSE (rupees) or global commodity futures (US dollars)
  const kindOf = (x, sym) => (x && x.k) || (/=F$/.test(sym || (x && x.s) || '') ? 'cmd' : null);
  const curOf = (x, sym) => { const k = kindOf(x, sym); return k === 'cmd' ? '$' : k === 'etf' || !(x && x.idx) ? '₹' : ''; };
  // the three charts of a card in words, from the same directions as the arrows
  const plainTf = (x) => { const s = [['Daily', x.wd], ['weekly', x.ww], ['monthly', x.wm]].map(([n, w]) => `${n} ${!w || w.c === 'NONE' ? 'no count' : ({ bullish: 'up', bearish: 'down', sideways: 'sideways', transitional: 'not settled' }[w.dr || (w.t === 'bear' ? 'bearish' : w.t === 'bull' || w.t === 'buy' ? 'bullish' : 'sideways')] || 'not settled')}`); return s.join(', ') + '.'; };
  // what one unit of the shown price is: contract sizes and units as published by COMEX and NYMEX for each futures contract
  const CMD_UNIT = { 'GC=F': 'troy ounce', 'SI=F': 'troy ounce', 'PL=F': 'troy ounce', 'PA=F': 'troy ounce', 'HG=F': 'pound', 'ALI=F': 'metric ton', 'CL=F': 'barrel', 'BZ=F': 'barrel', 'NG=F': 'million BTU' };
  const quotedIn = (x) => (x.k === 'cmd' ? `US$${CMD_UNIT[x.s] ? ' per ' + CMD_UNIT[x.s] : ''} · front-month futures contract` : x.k === 'etf' ? '₹ per unit · ETF on NSE' : 'Index points, not rupees');
  const kindLabel = (x) => (x.k === 'cmd' ? 'Futures price · US$ · ' : x.k === 'etf' ? 'ETF · NSE: ' : 'Index · ') + x.s;

  // ---------- screener ----------
  const COLS = [
    { k: 's', t: 'Stock', fixed: 1 },
    { k: 'p', t: 'Close', n: 1 }, { k: 'chg', t: 'Day % (close)', n: 1 }, { k: 'lq', t: 'Latest quote', n: 1, nosort: 1 }, { k: 'mc', t: 'MCap', n: 1 },
    { k: 'pe', t: 'PE', n: 1, opt: 1 }, { k: 'pb', t: 'PB', n: 1, opt: 1 }, { k: 'q', t: 'Quality', n: 1 },
    { k: 'wd', t: 'D' }, { k: 'ww', t: 'W' }, { k: 'wm', t: 'M' },
    { k: 'pn', t: 'Pattern (selected chart)', opt: 1 }, { k: 'v', t: 'Research status' },
    { k: 'trd', t: 'To trigger', n: 1, opt: 1 }, { k: 'invd', t: 'To invalidation', n: 1, opt: 1 }, { k: 'rr', t: 'R/R', n: 1, opt: 1 },
    { k: 'roe', t: 'ROE', n: 1, opt: 1 }, { k: 'roce', t: 'ROCE', n: 1, opt: 1 }, { k: 'de', t: 'D/E', n: 1, opt: 1 },
    { k: 'sg', t: 'Sales 3y', n: 1, opt: 1 }, { k: 'pg', t: 'Profit 3y', n: 1, opt: 1 }, { k: 'pos', t: '52w pos', n: 1, opt: 1 }, { k: 'pf', t: 'Earnings', opt: 1 }, { k: 'plr', t: 'Loss reduction', n: 1, opt: 1 }, { k: 'pqi', t: 'Better quarters', n: 1, opt: 1 }, { k: 'pag', t: 'Statement age', n: 1, opt: 1 }, { k: 'adv', t: 'Traded value', n: 1, opt: 1 }, { k: 'sec', t: 'Sector', opt: 1 }, { k: 'cs', t: 'Confirmation', opt: 1 }, { k: 'cf', t: 'Confidence', opt: 1 }, { k: 'meth', t: 'Method', opt: 1 }, { k: 'sl', t: 'Short legs', n: 1, opt: 1 }, { k: 'nrr', t: 'R/R after costs', n: 1, opt: 1 }, { k: 'd', t: 'Close date', opt: 1 },
  ];
  const F0 = { txt: '', mcMin: '', mcMax: '', peMax: '', pbMax: '', roeMin: '', roceMin: '', deMax: '', sgMin: '', pgMin: '', omMin: '', fcf: '', posMin: '', posMax: '', qMin: '',
    tf: TFKEY[prefs.tf] || 'wd', meth: '', dir: '', fam: '', wl: '', status: '', cs: '', cf: '', trMax: '', invMax: '', rrMin: '', pe0: true, uni: 'auto', preset: '' };
  const scr = { view: store.get('view', 'cards'), sort: 'rank', asc: false, page: 0, per: 48, f: { ...F0 }, cf: {}, cols: store.get('cols', null) };
  // the list keeps its filters, sort and page across a refresh and the Back button (this browser only; the search text and filters are never put in the address)
  { const o = store.get('view.screener', null); if (o && typeof o === 'object') { scr.f = { ...F0, ...(o.f || {}) }; scr.cf = o.cf && typeof o.cf === 'object' ? o.cf : {}; scr.sort = o.sort || 'rank'; scr.asc = !!o.asc; scr.page = o.page > 0 ? o.page : 0; } }
  const saveScr = () => store.set('view.screener', { f: { txt: scr.f.txt, tf: scr.f.tf, preset: scr.f.preset, uni: scr.f.uni, pe0: scr.f.uni !== 'all' }, cf: scr.cf, sort: scr.sort, asc: scr.asc, page: scr.page });
  // Which companies the list starts from. This is separate from the scans (wave conditions) and from the valuation filters.
  //   auto = the familiar starting view: trailing PE above 0. It steps aside by itself when the reader asks for an earnings category or a loss figure, or for a PE that is not positive.
  //   prof = the reader chose "PE above 0" and it is kept.   all = every listed company, with nothing hidden.
  const PF_NONPOS = ['NL', 'LR', 'LI', 'LP', 'LU', 'U', 'BE', 'NA'];
  const peNeedsPositive = (c) => !!c && ((['gt', 'ge'].includes(c.op) && c.a >= 0) || (c.op === 'eq' && c.a > 0) || (c.op === 'between' && c.a >= 0));
  const peNotPositive = (c) => !!c && (c.op === 'missing' || (['lt', 'le'].includes(c.op) && c.a <= 0) || (c.op === 'eq' && c.a <= 0) || (c.op === 'between' && c.b <= 0));
  function uniGate(wlOnly) {
    const f = scr.f, cf = scr.cf || {};
    if (!hasF() || f.uni === 'all') return { gate: false, why: '' };
    if (f.uni === 'prof') return { gate: true, why: '' };
    if (wlOnly) return { gate: false, why: 'watchlist' };
    if (cf.pf || cf.strict || cf.plr) return { gate: false, why: 'your earnings filter' };
    if (peNotPositive(cf.pe)) return { gate: false, why: 'your PE filter' };
    return { gate: true, why: '' };
  }
  // conditions that cannot both hold: named to the reader, never silently dropped
  function uniConflict(wlOnly) {
    const cf = scr.cf || {}, loss = (cf.pf && cf.pf.vals && cf.pf.vals.every((v) => PF_NONPOS.includes(v))) || (cf.plr && !['missing'].includes(cf.plr.op)) || (cf.strict && cf.strict.vals.every((v) => v === '1'));
    const g = uniGate(wlOnly).gate, posPe = peNeedsPositive(cf.pe);
    if (loss && (g || posPe)) return { a: cf.pf ? CF.core.describe(SF.pf, cf.pf) : cf.plr ? CF.core.describe(SF.plr, cf.plr) : CF.core.describe(SF.strict, cf.strict), b: posPe ? CF.core.describe(SF.pe, cf.pe) : 'Companies: PE above 0', fix: posPe && g ? 'both' : posPe ? 'pe' : 'uni' };
    if (g && peNotPositive(cf.pe)) return { a: CF.core.describe(SF.pe, cf.pe), b: 'Companies: PE above 0', fix: 'uni' };
    return null;
  }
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
  // a row whose last accepted candle is older than the list's cutoff says so next to its price
  const asOfMark = (x) => (x && x.d && closeDay() && x.d < closeDay() ? ` <span class="asof" title="The last accepted candle of this stock is ${esc(x.d)}; most of the list is on ${esc(closeDay())}. Its price, wave count and levels are as of the older date.">as of ${esc(dShort(x.d))}</span>` : '');
  const pos52 = (x) => (ok(x.p) && x.h52 > x.l52 ? (x.p - x.l52) / (x.h52 - x.l52) : null);
  const selW = (x) => x[scr.f.tf];
  const trd = (x) => { const w = selW(x); return w && ok(w.tr) && ok(x.p) ? w.tr / x.p - 1 : null; };
  const invd = (x) => { const w = selW(x); return w && ok(w.inv) && ok(x.p) ? w.inv / x.p - 1 : null; };
  const rank = (x) => (x.v ? VRANK[x.v.c] ?? 1 : -1) * 1000 + (ok(x.q) ? x.q : 0);
  const hasF = () => universe.stocks.some((x) => x.pe != null);
  // ---- screener column filters: ONE state (scr.cf) for table, cards, chips, saved views, counts and CSV ----
  const pc8 = (v) => (ok(v) ? +(v * 100).toFixed(8) : null);
  const ageM = (d) => { if (!d) return null; const a = new Date(String(d).length === 7 ? d + '-28' : d), b = new Date(); return isNaN(a) ? null : (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth(); };
  const DIRO = [['bullish', '▲ Bullish'], ['bearish', '▼ Bearish'], ['transitional', '◇ Transitional'], ['sideways', '◆ Sideways'], ['', 'No count']];
  const keyIn = (map, c) => Object.keys(map).find((k) => map[k].includes(c)) || '';
  const dirF = (k, name) => ({ label: name + ' direction', type: 'cat', group: 'Wave direction by timeframe', options: DIRO, get: (x) => (x[k] && x[k].dr) || '', sortv: (x) => (x[k] ? (x[k].dr === 'bullish' ? 3 : x[k].dr === 'transitional' ? 2 : x[k].dr === 'sideways' ? 1 : 0) : null), help: 'The wave direction on the ' + name.toLowerCase() + ' chart only. This is not the overall research status.' });
  const numF = (label, group, get, o) => Object.assign({ label, type: 'num', group, get }, o || {});
  const SELTF = 'Wave on the selected chart';
  const SF = {
    s: { label: 'Stock', type: 'text', group: 'Stock', get: (x) => x.s, alt: (x) => x.n, eg: 'TCS' },
    p: numF('Close price', 'Stock', (x) => (ok(x.p) ? x.p : null), { unit: '₹', eg: '500', help: 'The close of the last settled session. The latest quote is not filtered: quotes are held only for the rows on screen, so a filter on them would cover part of the market only.' }),
    chg: numF('Day change at close', 'Stock', (x) => pc8(x.chg), { unit: '%', eg: '2', help: 'Last settled close against the close before it. Not the change during the current session.' }),
    mc: numF('Market cap', 'Stock', (x) => (ok(x.mc) && x.mc > 0 ? x.mc : null), { unit: '₹ Cr', eg: '5,000', defOp: 'ge', missing: 'Unknown', presets: [['20,000 and above', { op: 'ge', a: 20000 }], ['5,000 to under 20,000', { op: 'between', a: 5000, b: 19999.99 }], ['1,000 to under 5,000', { op: 'between', a: 1000, b: 4999.99 }], ['Under 1,000', { op: 'lt', a: 1000 }]] }),
    pos: numF('52-week position', 'Stock', (x) => { const v = pos52(x); return v == null ? null : +(v * 100).toFixed(8); }, { unit: '%', eg: '80', help: '0 is the 52-week low, 100 is the 52-week high.' }),
    pf: { label: 'Company earnings', type: 'cat', group: 'Stock', options: Object.entries(WFProfit.CATS).map(([k, c]) => [k, c[0]]).concat([['NA', 'Not classified yet']]), get: (x) => x.pfc || 'NA', help: 'Sign and direction of net profit from the data provider\'s statements. Not checked against exchange filings.' },
    plr: numF('Loss reduction', 'Stock', (x) => (ok(x.plr) ? x.plr : null), { unit: '%', eg: '20', defOp: 'ge', missing: 'Not a loss in both periods, or unknown', help: '100 × (earlier loss − current loss) ÷ earlier loss, only when both periods are losses. Never worked out across a change of sign.' }),
    strict: { label: 'Stricter recovery screen', type: 'cat', group: 'Stock', options: [['1', 'Passes'], ['0', 'Does not pass or not testable']], get: (x) => ((x.pfb || []).includes('strict-improving-losses') ? '1' : '0'), help: '“Losses reducing” only says the latest loss is more than 5% smaller. This separate screen also asks for two years of at least 20% narrowing, better quarters, revenue, margin, cash flow and net worth. Few companies pass it.' },
    adv: numF('Average traded value', 'Stock', (x) => (ok(x.adv) ? x.adv : null), { unit: '₹ Cr/day', eg: '5', defOp: 'ge', missing: 'Not available', help: 'Close × volume, average of the last 20 sessions.' }),
    sec: { label: 'Sector', type: 'text', group: 'Stock', get: (x) => x.sec || '', eg: 'Industrials', help: 'The data provider\'s sector, not the exchange\'s. It is being collected from 29 Dec 2026, so it is empty for many stocks at first.' },
    d: { label: 'Close date', type: 'date', group: 'Stock', get: (x) => x.d || '', sessions: (x) => (x.d && closeDay() && window.WFCal ? window.WFCal.between(x.d, closeDay()).length : null) },
    v: { label: 'Research status', type: 'cat', group: 'Overall', options: [['CONF', 'Confirmed bullish structure'], ['DEV', 'Bullish setup developing'], ['WATCH', 'Watch for confirmation'], ['NEUT', 'Neutral / conflicting'], ['BEAR', 'Bearish risk'], ['NODATA', 'Avoid / insufficient evidence']], get: (x) => (x.v && x.v.c) || 'NODATA', sortv: (x) => (x.v ? VRANK[x.v.c] : null), help: 'The overall verdict across timeframes. It is separate from the direction of any one chart.' },
    q: numF('Quality score', 'Overall', (x) => (ok(x.q) ? x.q : null), { eg: '70', defOp: 'ge', missing: 'Unavailable', help: 'Fundamentals score, 0 to 100.' }),
    wd: dirF('wd', 'Daily'), ww: dirF('ww', 'Weekly'), wm: dirF('wm', 'Monthly'),
    wl: { label: 'Current wave', type: 'cat', group: SELTF, options: [['2', 'Wave 2'], ['3', 'Wave 3'], ['4', 'Wave 4'], ['5', 'Wave 5'], ['afterC', 'After C (A-B-C done)'], ['after5', 'After wave 5'], ['thrust', 'Triangle thrust'], ['', 'Other or none']], get: (x) => { const w = selW(x); return w ? keyIn(WL, w.c) : ''; } },
    fam: { label: 'Wave family', type: 'cat', group: SELTF, options: [['imp', 'Impulse in progress'], ['impdone', 'Impulse complete'], ['corr', 'Zigzag / flat complete'], ['tri', 'Triangle'], ['dia', 'Diametric'], ['', 'Other or none']], get: (x) => { const w = selW(x); return w ? keyIn(FAM, w.c) : ''; } },
    pn: { label: 'Pattern', type: 'text', group: SELTF, get: (x) => (selW(x) || {}).pn || '', eg: 'Zigzag' },
    meth: { label: 'Wave method', type: 'cat', group: SELTF, options: [['N', 'NEoWave'], ['E', 'Elliott Wave'], ['', 'No count']], get: (x) => { const w = selW(x); return w && w.c !== 'NONE' ? (w.m || 'N') : ''; } },
    cs: { label: 'Confirmation', type: 'cat', group: SELTF, options: [['confirmed', 'Confirmed'], ['developing', 'Developing'], ['unconfirmed', 'Unconfirmed'], ['expired', 'Window expired'], ['', 'None']], get: (x) => (selW(x) || {}).cs || '' },
    cf: { label: 'Confidence', type: 'cat', group: SELTF, options: [['H', 'High'], ['M', 'Medium'], ['L', 'Low'], ['', 'None']], get: (x) => (selW(x) || {}).cf || '' },
    trd: numF('Trigger distance', SELTF, (x) => pc8(trd(x)), { unit: '%', eg: '-3', missing: 'No trigger', help: 'Signed: how far the trigger is from the price. Positive means the trigger is above the price.' }),
    trdA: numF('Trigger proximity', SELTF, (x) => { const v = pc8(trd(x)); return v == null ? null : Math.abs(v); }, { unit: '%', eg: '3', defOp: 'le', missing: 'No trigger', help: 'Unsigned: how close price is to the trigger, in either direction.' }),
    invd: numF('Invalidation distance', SELTF, (x) => pc8(invd(x)), { unit: '%', eg: '-8', missing: 'No level', help: 'Signed: negative means the invalidation level is below the price.' }),
    invA: numF('Invalidation proximity', SELTF, (x) => { const v = pc8(invd(x)); return v == null ? null : Math.abs(v); }, { unit: '%', eg: '8', defOp: 'le', missing: 'No level', help: 'Unsigned distance to the invalidation level.' }),
    rr: numF('Reward / risk', SELTF, (x) => { const w = selW(x); return w && ok(w.rr) ? w.rr : null; }, { eg: '2', defOp: 'ge', missing: 'No levels' }),
    nrr: numF('Reward / risk, net of costs', SELTF, (x) => { const w = selW(x); if (!(w && ok(w.inv) && ok(w.t1) && ok(x.p))) return null; const ps = Object.assign({ slip: 0.2, cost: 0.25 }, store.get('possize', {})), n = WFS.net(x.p, w.inv, w.t1, +ps.slip, +ps.cost); return n && ok(n.net) ? n.net : null; }, { eg: '1', defOp: 'ge', missing: 'No levels', help: 'After the slippage and charges saved in the position calculator (0.2% each side and 0.25% unless you changed them).' }),
    sl: numF('Short legs in the count', SELTF, (x) => { const w = selW(x); return w && w.c !== 'NONE' ? (w.sl || 0) : null; }, { eg: '0', defOp: 'le', missing: 'No count', help: 'How many legs of the selected chart\'s count are very short. 0 means none.' }),
    pqi: numF('Quarters better than a year earlier', 'Company', (x) => { const m = /^(\d+)\/(\d+)$/.exec(x.pqi || ''); return m ? +m[1] : null; }, { eg: '3', defOp: 'ge', missing: 'Not available', help: 'Of the latest quarters that can be compared (up to four), how many had a higher net profit or a smaller loss than the same quarter a year before. Provider data.' }),
    pag: numF('Age of the latest earnings statement', 'Company', (x) => ageM(x.pas), { unit: 'months', eg: '6', defOp: 'le', missing: 'Not available', help: 'Months since the end of the period the earnings category is based on. This is the period end from the data provider, not the date the results were filed.' }),
    pe: numF('PE', 'Fundamentals', (x) => (ok(x.pe) ? x.pe : null), { eg: '25', defOp: 'le', missing: 'Unavailable' }),
    pb: numF('PB', 'Fundamentals', (x) => (ok(x.pb) ? x.pb : null), { eg: '5', defOp: 'le', missing: 'Unavailable' }),
    roe: numF('ROE', 'Fundamentals', (x) => pc8(x.roe), { unit: '%', eg: '15', defOp: 'ge', missing: 'Unavailable' }),
    roce: numF('ROCE', 'Fundamentals', (x) => (x.fin ? null : pc8(x.roce)), { unit: '%', eg: '15', defOp: 'ge', missing: 'Unavailable or a lender', help: 'Not calculated for banks and other lenders.' }),
    de: numF('Debt / equity', 'Fundamentals', (x) => (x.fin || !ok(x.de) ? null : x.de), { eg: '0.5', defOp: 'le', missing: 'Unavailable or a lender' }),
    sg: numF('Sales growth, 3 years', 'Fundamentals', (x) => pc8(x.sg), { unit: '%', eg: '10', defOp: 'ge', missing: 'Unavailable' }),
    pg: numF('Profit growth, 3 years', 'Fundamentals', (x) => pc8(x.pg), { unit: '%', eg: '10', defOp: 'ge', missing: 'Unavailable' }),
    om: numF('Operating margin', 'Fundamentals', (x) => pc8(x.om), { unit: '%', eg: '15', defOp: 'ge', missing: 'Unavailable' }),
    fcf: { label: 'Free cash flow', type: 'cat', group: 'Fundamentals', options: [['1', 'Positive'], ['0', 'Not positive or unavailable']], get: (x) => (x.fcf === 1 ? '1' : '0') },
  };
  // saved filters from before column filters existed: same meaning, new form
  function legacyCf(f) {
    const c = {}, n = (v) => (v === '' || v == null || isNaN(+v) ? null : +v), mm = (k, lo, hi) => { const a = n(f[lo]), b = n(f[hi]); if (a != null && b != null) c[k] = { op: 'between', a, b }; else if (a != null) c[k] = { op: 'ge', a }; else if (b != null) c[k] = { op: 'le', a: b }; };
    mm('mc', 'mcMin', 'mcMax'); mm('pos', 'posMin', 'posMax'); mm('pe', '_', 'peMax'); mm('pb', '_', 'pbMax'); mm('de', '_', 'deMax'); mm('roe', 'roeMin', '_'); mm('roce', 'roceMin', '_'); mm('sg', 'sgMin', '_'); mm('pg', 'pgMin', '_'); mm('om', 'omMin', '_'); mm('q', 'qMin', '_'); mm('rr', 'rrMin', '_'); mm('trdA', '_', 'trMax'); mm('invA', '_', 'invMax');
    if (f.fcf === '1') c.fcf = { vals: ['1'] };
    if (f.status) c.v = { vals: [f.status] };
    if (f.dir) c[f.tf && SF[f.tf] ? f.tf : 'wd'] = { vals: [f.dir] };
    for (const k of ['fam', 'wl', 'cs', 'cf', 'meth']) if (f[k]) c[k] = { vals: [f[k]] };
    return c;
  }
  const scrCfg = { fields: SF, state: null, sort: null, noun: 'stocks', rows: () => [], onChange: () => {}, onSort: () => {} };
  let wlAll = false; // the watchlist shown whole for this visit; the shared filters are left as they are
  function filtered(wlOnly) {
    if (wlOnly && wlAll) { const a = [...(universe.indices || []), ...universe.stocks].filter((x) => watch.has(x.s)); scr.eligible = a.length; return a.sort((p, q) => p.s.localeCompare(q.s)); }
    const f = scr.f, t = f.txt.trim().toUpperCase(), n = (v) => (v === '' || v == null ? null : +v);
    const preset = PRESETS.find((p) => p.id === f.preset);
    const gate = uniGate(wlOnly).gate;
    let rows = (wlOnly ? [...(universe.indices || []), ...universe.stocks] : universe.stocks).filter((x) => {
      if (gate && !x.idx && !(x.pe > 0)) return false;
      if (wlOnly && !watch.has(x.s)) return false;
      if (t && !x.s.includes(t) && !(x.n || '').toUpperCase().includes(t)) return false;
      if (preset && !preset.fn(x)) return false;
      return true;
    });
    scr.eligible = rows.length; rows = CF.core.apply(rows, SF, scr.cf || {});
    const key = scr.sort, dir = scr.asc ? 1 : -1;
    const val = (x) => key === 'rank' ? rank(x) : SF[key] && SF[key].sortv ? SF[key].sortv(x) : SF[key] && !['trd', 'invd'].includes(key) && key !== 'pn' ? (SF[key].get(x) === '' ? null : SF[key].get(x)) : key === 'pos' ? pos52(x) : key === 'trd' ? (trd(x) == null ? null : Math.abs(trd(x))) : key === 'invd' ? (invd(x) == null ? null : Math.abs(invd(x))) : key === 'rr' ? selW(x)?.rr ?? null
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
    wlAll = false;
    app.innerHTML = '<div class="loading">Loading stock list…</div>';
    await uniReady;
    const st = universe.stocks, useF = hasF(), stats = universe.stats || {};
    const nPE = st.filter((x) => x.pe > 0).length, noData = st.filter((x) => x.p == null).length, nonPos = st.length - nPE - noData;
    const hasWave = st.some((x) => x.v);
    if (scr.cols && store.get('colsV', 1) < 2) { if (!scr.cols.includes('lq')) { const i = Math.max(scr.cols.indexOf('chg'), scr.cols.indexOf('p')); scr.cols.splice(i + 1, 0, 'lq'); store.set('cols', scr.cols); } store.set('colsV', 2); } // column added 23 Dec 2026: saved column choices keep everything else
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
        ${useF ? `<label class="hsort show" title="Which companies this list starts from. Scans and filters are applied afterwards.">Companies <select id="uni"><option value="prof">PE above 0 (${nPE.toLocaleString('en-IN')})</option><option value="all">All companies (${st.length.toLocaleString('en-IN')})</option></select></label>` : ''}
        <input class="hfind" data-f="txt" type="text" placeholder="Filter by name…" value="${esc(scr.f.txt)}" aria-label="Filter by name or symbol">
        <div class="seg" role="group" aria-label="Wave chart timeframe">${[['wd', 'Daily'], ['ww', 'Weekly'], ['wm', 'Monthly']].map(([k, t]) => `<button data-tf="${k}" class="${scr.f.tf === k ? 'on' : ''}">${t}</button>`).join('')}</div>
        ${wlOnly ? '' : `<details class="dd" id="dd-scan"><summary class="hbtn ${curPreset ? 'act' : ''}">${IC.scan}<span id="scan-l">${curPreset ? esc(curPreset.t) : 'Scans'}</span><i class="car">▾</i></summary>
          <div class="ddp"><button class="ddi" data-preset="">No technical scan <span>Removes the scan only. To see every company, set Companies to “All companies”.</span></button>${PRESETS.map((p) => `<button class="ddi ${scr.f.preset === p.id ? 'on' : ''}" data-preset="${p.id}">${p.t}<span>${esc(p.d)}</span></button>`).join('')}</div></details>`}
        <button class="hbtn" id="scr-fbtn" type="button" data-drawer aria-haspopup="dialog">${IC.filter}<span id="scr-fn">Filters (0)</span></button>
        <details class="dd" id="dd-saved"><summary class="hbtn"><span>Saved views</span><i class="car">▾</i></summary>
          <div class="ddp wide">
            <div class="ddh">Saved views</div>
            <div class="filters">
              <label>Load<select id="sv-load"><option value="">Choose…</option>${Object.keys(saved).map((k) => `<option>${esc(k)}</option>`).join('')}</select></label>
              <label>Save current as<input id="sv-name" type="text" placeholder="name" style="width:130px"></label>
              <button class="btn sm" id="sv-save">Save</button><button class="btn sm" id="sv-del">Delete selected</button>
            </div>
            <div class="ddh">Defaults</div>
            <div class="filters">
              <p class="small muted" style="margin:0;flex:1 1 260px">The list opens on companies with a trailing PE above 0. Loss-makers and companies without an earnings figure are in “All companies”, and the Company earnings filter tells the two apart.</p>
              <span class="sp"></span><button class="btn sm" id="reset" title="Clear every filter, the scan, the search and the sort, and turn the default back on">Restore defaults</button>
            </div>
            <p class="dim small" style="margin:8px 0 0">A saved view keeps the filters, scan, timeframe and sort. Not available as filters (no verified data source): promoter and institutional holding, promoter pledge.</p>
          </div></details>
        <label class="hsort" title="Sort order">Sort<select id="sortsel">${[['rank', 'Research status'], ['mc', 'Market cap'], ['chg', 'Day change at close'], ['q', 'Quality score'], ['pe', 'PE (low first)'], ['rr', 'Risk / reward'], ['trd', 'Nearest to trigger'], ['pos', '52-week position'], ['s', 'Name']].map(([v, t]) => `<option value="${v}" ${scr.sort === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <span class="sp"></span>
        <div class="seg icons" role="group" aria-label="View"><button data-view="cards" class="${scr.view === 'cards' ? 'on' : ''}" aria-pressed="${scr.view === 'cards'}" title="Card view" aria-label="Card view">${IC.cards}</button><button data-view="table" class="${scr.view === 'table' ? 'on' : ''}" aria-pressed="${scr.view === 'table'}" title="Table view" aria-label="Table view">${IC.table}</button></div>
        <details class="dd right" id="dd-cols" ${scr.view === 'table' ? '' : 'hidden'}><summary class="hbtn ico" title="Choose table columns" aria-label="Columns">${IC.cols}</summary>
          <div class="ddp"><div class="ddh">Table columns</div><div class="colpick">${COLS.filter((c) => !c.fixed).map((c) => `<label><input type="checkbox" data-col="${c.k}" ${cols.includes(c.k) ? 'checked' : ''}> ${c.t}</label>`).join('')}</div></div></details>
        <button class="hbtn ico" id="csv" title="Download this list as CSV" aria-label="Download CSV">${IC.dl}</button>
        <details class="dd right" id="dd-info"><summary class="hbtn ico" title="About this list" aria-label="About this list">${IC.info}</summary>
          <div class="ddp wide">
            <div class="ddh">This list</div>
            <ul class="ulist">
              <li><b>${st.length.toLocaleString('en-IN')}</b> NSE equities (series EQ, BE, BZ)</li>
              <li><b>${useF ? nPE.toLocaleString('en-IN') : '—'}</b> with a trailing PE above 0 (the starting view) + <b>${useF ? (st.length - nPE).toLocaleString('en-IN') : '—'}</b> without one = ${st.length.toLocaleString('en-IN')}</li>
              ${useF && st.some((x) => x.pfc) ? `<li>The ${(st.length - nPE).toLocaleString('en-IN')} by earnings category (classified from provider statements): ${(() => { const m = {}; st.filter((x) => !(x.pe > 0)).forEach((x) => { const k = x.pfc ? WFProfit.label(x.pfc) : 'Not classified'; m[k] = (m[k] || 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(k)} ${n.toLocaleString('en-IN')}`).join(' · '); })()}</li>` : ''}
              <li><b>${noData}</b> with no price data${stats.failed ? ` (${stats.failed} fetch failures in the last build)` : ''}</li>
              <li>Closes of <b>${closeDay() ? dShort(closeDay()) : '—'}</b>, list built <b>${universe.built ? dt(universe.built, true) : 'starter list'}</b>. A refresh is attempted every weekday at 3:45 PM IST; the build time is when it ran, not a trade time.</li>
              <li><b>One basis:</b> filters, chips, order, counts, pages and the CSV all use the settled close. The latest quote is shown beside it for the rows on screen only and is never filtered or ranked, because quotes are not held for the whole market.</li>
            </ul>
            <div class="ddh">Wave badges</div>
            <p class="small muted" style="margin:0">▲ bullish ▼ bearish ◇ transitional ◆ sideways · <b>2, 3, 4, 5</b> wave now running · <b>2→3</b> wave 2 ready to end · <b>C</b> A-B-C correction complete, unconfirmed · <b>C✓</b> confirmed by 0-B line break · <b>5✓</b> five waves complete · <b>Tri</b> triangle · <b>Dia</b> diametric.</p>
            <div class="ddh">How to read it</div>
            <p class="small muted" style="margin:0">Counts are generated by an algorithm (${esc(universe.engine || NW.VERSION)}) and are not reviewed by an analyst. “Confirmed bullish structure” means a completed zigzag or flat with its 0-B line broken. It describes the chart only: it is not a forecast and says nothing about the business. An earlier engine version was backtested on Nifty 50 daily charts; the current engine has not been re-tested, so judge it by the live record on the Performance tab. Research tool only. Not investment advice. No return or profit is guaranteed.</p>
          </div></details>
      </div>
      ${wlOnly ? PG.head('watchlist', { w: watch.size }) : useF ? PG.head('screener', { pe: nPE.toLocaleString('en-IN'), n: st.length.toLocaleString('en-IN') }) : ''}
      <div class="chips" id="chips"></div>
      <div class="cards" id="cards"></div>
      <div class="tablewrap" id="twrap" data-keep="1"><table class="scr"><thead><tr id="thead"></tr></thead><tbody id="rows"></tbody></table></div>
      <div class="tbar foot2"><span id="count" class="muted"></span><span class="sp"></span>
        <button class="btn sm" id="prev">‹ Prev</button><span id="pg" class="muted"></span><button class="btn sm" id="next">Next ›</button></div>
      ${hasWave ? '' : '<div class="note">Research status and monthly counts for the whole list are calculated during the site build. They will fill in when the next build finishes.</div>'}`;
    $$('details.dd').forEach((d) => d.addEventListener('toggle', () => { if (d.open) $$('details.dd').forEach((o) => { if (o !== d) o.open = false; }); }));
    $$('[data-tf]').forEach((b) => b.addEventListener('click', () => { scr.f.tf = b.dataset.tf; $$('[data-tf]').forEach((x) => x.classList.toggle('on', x === b)); scr.page = 0; drawRows(wlOnly); }));
    $$('[data-view]').forEach((b) => b.addEventListener('click', () => { scr.view = b.dataset.view; store.set('view', scr.view); $$('[data-view]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); $('#dd-cols').hidden = scr.view !== 'table'; drawRows(wlOnly); }));
    $('#sortsel').addEventListener('change', (e) => { scr.sort = e.target.value; scr.asc = ['s', 'pe', 'trd'].includes(scr.sort); scr.page = 0; drawRows(wlOnly); });
    const redraw = () => { scr.page = 0; drawRows(wlOnly); };
    $$('[data-f]').forEach((el) => el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => { scr.f[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; redraw(); }));
    $$('[data-preset]').forEach((b) => b.addEventListener('click', () => { scr.f.preset = b.dataset.preset; const pr = PRESETS.find((p) => p.id === scr.f.preset); $$('[data-preset]').forEach((x) => x.classList.toggle('on', !!scr.f.preset && x.dataset.preset === scr.f.preset)); $('#scan-l').textContent = pr ? pr.t : 'Scans'; $('#dd-scan > summary').classList.toggle('act', !!pr); $('#dd-scan').open = false; redraw(); }));
    if ($('#uni')) $('#uni').addEventListener('change', (e) => { scr.f.uni = e.target.value; redraw(); });
    $('#reset').addEventListener('click', () => { scr.f = { ...F0 }; scr.cf = {}; scr.sort = 'rank'; scr.asc = false; screenerPage(wlOnly); });
    scrCfg.rows = () => { const keep = scr.cf; scr.cf = {}; const r = filtered(wlOnly); scr.cf = keep; return r; };
    scrCfg.onChange = () => { scr.page = 0; drawRows(wlOnly); };
    scrCfg.onSort = () => { if (scrCfg.sort) { scr.sort = scrCfg.sort.key; scr.asc = scrCfg.sort.asc; } else { scr.sort = 'rank'; scr.asc = false; } const ss = $('#sortsel'); if (ss) ss.value = [...ss.options].some((o) => o.value === scr.sort) ? scr.sort : ''; drawRows(wlOnly); };
    CF.bind($('#twrap'), scrCfg); CF.bind($('#chips'), scrCfg); CF.bind($('#scr-fbtn').parentElement, scrCfg);
    $$('[data-col]').forEach((c) => c.addEventListener('change', () => { scr.cols = $$('[data-col]').filter((x) => x.checked).map((x) => x.dataset.col); store.set('cols', scr.cols); drawRows(wlOnly); }));
    $('#sv-save').addEventListener('click', () => { const nm = $('#sv-name').value.trim(); if (!nm) return; const s = store.get('filters', {}); s[nm] = { f: { ...scr.f, pe0: scr.f.uni !== 'all' }, cf: { ...scr.cf }, sort: scr.sort, asc: scr.asc }; store.set('filters', s); screenerPage(wlOnly); });
    $('#sv-load').addEventListener('change', (e) => { const s = store.get('filters', {})[e.target.value]; if (s) { scr.cf = s.cf ? { ...s.cf } : legacyCf(s.f || {}); scr.f = { ...F0, txt: (s.f || {}).txt || '', tf: (s.f || {}).tf || F0.tf, preset: (s.f || {}).preset || '', uni: (s.f || {}).uni || ((s.f || {}).pe0 !== false ? 'auto' : 'all') }; scr.page = 0; scr.sort = s.sort; scr.asc = s.asc; screenerPage(wlOnly).then(() => { const l = $('#sv-load'); if (l) l.value = e.target.value; }); } });
    $('#sv-del').addEventListener('click', () => { const k = $('#sv-load').value; if (!k) return; const s = store.get('filters', {}); delete s[k]; store.set('filters', s); screenerPage(wlOnly); });
    $('#prev').addEventListener('click', () => { if (scr.page > 0) { scr.page--; drawRows(wlOnly); } });
    $('#next').addEventListener('click', () => { scr.page++; drawRows(wlOnly); });
    $('#csv').addEventListener('click', () => downloadCSV(filtered(wlOnly)));
    drawRows(wlOnly);
  }
  function cell(c, x) {
    const w = selW(x);
    switch (c.k) {
      case 's': return `<td class="fx"><button class="star ${watch.has(x.s) ? 'on' : ''}" data-star="${esc(x.s)}" title="${watch.has(x.s) ? 'Remove from watchlist' : 'Add to watchlist'}" aria-pressed="${watch.has(x.s)}" aria-label="${watch.has(x.s) ? 'Remove ' + esc(x.s) + ' from watchlist' : 'Add ' + esc(x.s) + ' to watchlist'}"><span aria-hidden="true">${watch.has(x.s) ? '★' : '☆'}</span></button><span class="sym">${esc(x.s)}</span><span class="nm" title="${esc(x.n || '')}">${esc((x.n || '').slice(0, 30))}</span></td>`;
      case 'p': return `<td class="n">${px(x.p)}${asOfMark(x)}${(scr.cols || []).includes('lq') || !scr.cols ? `<span class="lq-in">${LQ(x.s)}</span>` : ''}</td>`; // narrower windows fold the quote under the close instead of a separate column
      case 'lq': return `<td class="n lqcell">${LQ(x.s)}</td>`;
      case 'chg': return `<td class="n ${x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : ''}">${spct(x.chg, 2)}</td>`;
      case 'mc': return `<td class="n">${num(x.mc, 0)}</td>`;
      case 'pe': return `<td class="n">${num(x.pe)}</td>`;
      case 'pb': return `<td class="n">${num(x.pb)}</td>`;
      case 'q': return `<td class="n">${ok(x.q) ? `<span class="qs q${x.q >= 75 ? 4 : x.q >= 55 ? 3 : x.q >= 35 ? 2 : 1}" title="Fundamental quality score, 0–100">${x.q}</span>` : '<span class="dim">—</span>'}</td>`;
      case 'wd': case 'ww': case 'wm': return `<td class="${scr.f.tf === c.k ? 'selcol' : ''}">${waveBadge(x[c.k])}</td>`;
      case 'pn': return `<td class="muted">${w ? esc(w.pn || w.l) + (w.wl ? ` <span class="dim">· now: ${esc(w.wl)}</span>` : '') : '<span class="dim">—</span>'}</td>`;
      case 'v': return `<td>${x.v ? vBadge(x) : '<span class="dim">…</span>'}</td>`;
      case 'trd': { const d = trd(x); return `<td class="n">${d == null ? '<span class="dim">—</span>' : spct(d) + LD(x.s, w.tr, 'lp')}</td>`; }
      case 'invd': { const d = invd(x); return `<td class="n">${d == null ? '<span class="dim">—</span>' : spct(d) + LD(x.s, w.inv, 'lp')}</td>`; }
      case 'rr': return `<td class="n">${w && ok(w.rr) ? num(w.rr, 2) : '<span class="dim">—</span>'}</td>`;
      case 'roe': return `<td class="n">${pct(x.roe)}</td>`;
      case 'roce': return `<td class="n">${x.fin ? '<span class="dim">bank</span>' : pct(x.roce)}</td>`;
      case 'de': return `<td class="n">${x.fin ? '—' : num(x.de, 2)}</td>`;
      case 'sg': return `<td class="n ${x.sg > 0 ? 'pos' : x.sg < 0 ? 'neg' : ''}">${pct(x.sg)}</td>`;
      case 'pg': return `<td class="n ${x.pg > 0 ? 'pos' : x.pg < 0 ? 'neg' : ''}">${pct(x.pg)}</td>`;
      case 'pos': { const p = pos52(x); return `<td class="n">${p == null ? '—' : Math.round(p * 100) + '%'}</td>`; }
      case 'pf': return `<td class="muted">${x.pfc ? esc(WFProfit.label(x.pfc)) + ((x.pfb || []).includes('strict-improving-losses') ? ' <span class="tag tag-inf" title="Also passes the stricter recovery screen">strict</span>' : '') : 'Not classified'}</td>`;
      case 'plr': return `<td class="n">${ok(x.plr) ? num(x.plr, 1) + '%' : '<span class="dim">n/a</span>'}</td>`;
      case 'pqi': return `<td class="n">${x.pqi ? esc(x.pqi.replace('/', ' of ')) : '<span class="dim">—</span>'}</td>`;
      case 'pag': { const a = ageM(x.pas); return `<td class="n">${a == null ? '<span class="dim">—</span>' : a}</td>`; }
      case 'adv': return `<td class="n">${ok(x.adv) ? num(x.adv, x.adv < 10 ? 2 : 0) : '<span class="dim">—</span>'}</td>`;
      case 'sec': return `<td class="muted">${x.sec ? esc(x.sec) : '<span class="dim">Not recorded yet</span>'}</td>`;
      case 'cs': return `<td class="muted">${w && w.cs ? esc(w.cs[0].toUpperCase() + w.cs.slice(1)) : '<span class="dim">—</span>'}</td>`;
      case 'cf': return `<td class="muted">${w && w.cf ? ({ H: 'High', M: 'Medium', L: 'Low' }[w.cf] || '—') : '<span class="dim">—</span>'}</td>`;
      case 'meth': return `<td class="muted">${w && w.c !== 'NONE' ? (w.m === 'E' ? 'Elliott' : 'NEoWave') : '<span class="dim">—</span>'}</td>`;
      case 'sl': return `<td class="n">${w && w.c !== 'NONE' ? w.sl || 0 : '<span class="dim">—</span>'}</td>`;
      case 'nrr': { const v = SF.nrr.get(x); return `<td class="n">${v == null ? '<span class="dim">—</span>' : num(v, 2)}</td>`; }
      case 'd': return `<td class="muted">${esc(x.d || (x.u ? new Date(x.u).toISOString().slice(0, 10) : '—'))}</td>`;
      default: return '<td></td>';
    }
  }
  const emptyMsg = (wlOnly) => (!wlOnly ? 'No stocks match these filters.' : !watch.size ? '<b>No stocks saved yet.</b> Press the star on a stock card or on its page to add it here.' : `<b>${watch.size} saved, none shown.</b> The filters shared with the Screener hide ${watch.size === 1 ? 'it' : 'all of them'}. <button type="button" class="btn sm" data-wlall>Show all saved stocks</button>`);
  function drawRows(wlOnly) {
    if (wlOnly) { const b = $('#wl-n') || (() => { const e = document.createElement('p'); e.id = 'wl-n'; e.className = 'small'; $('#chips').after(e); return e; })(), n = filtered(true).length; b.innerHTML = watch.size ? `<b>${n}</b> of <b>${watch.size}</b> saved shown.${wlAll ? ' Filters are ignored here. <button type="button" class="btn sm" data-wlall="0">Use the filters again</button>' : n && n < watch.size ? ' The rest are hidden by filters. <button type="button" class="btn sm" data-wlall>Show all saved stocks</button>' : ''}` : ''; setTimeout(() => $$('[data-wlall]').forEach((x) => { x.onclick = () => { wlAll = x.dataset.wlall !== '0'; scr.page = 0; drawRows(true); }; }), 0); }
    const body = $('#rows'); if (!body) return; const ug = uniGate(wlOnly); if ($('#uni')) $('#uni').value = ug.gate ? 'prof' : 'all';
    const rows = filtered(wlOnly), cols = COLS.filter((c) => c.fixed || (scr.cols || COLS.filter((k) => !k.opt).map((k) => k.k)).includes(c.k));
    const pages = Math.max(1, Math.ceil(rows.length / scr.per)); scr.page = Math.min(scr.page, pages - 1);
    scrCfg.state = scr.cf; scrCfg.sort = scr.sort === 'rank' ? null : { key: scr.sort, asc: scr.asc };
    $('#thead').innerHTML = cols.map((c) => (c.nosort ? `<th scope="col" class="n lqcell" title="The latest quote for the rows on screen. It is shown for reference only: this list is filtered and ordered on closes, because quotes are not held for the whole market.">${esc(c.t)}</th>` : CF.th(scrCfg, c.k, c.t, { num: c.n, fx: c.fixed }))).join('');
    body.innerHTML = rows.slice(scr.page * scr.per, (scr.page + 1) * scr.per).map((x) => `<tr data-s="${esc(x.s)}" tabindex="0">${cols.map((c) => cell(c, x)).join('')}</tr>`).join('')
      || `<tr><td colspan="${cols.length}" class="muted" style="padding:22px">${emptyMsg(wlOnly)}</td></tr>`;
    $$('tr[data-s]', body).forEach((tr) => { tr.addEventListener('click', (e) => { if (e.target.closest('[data-star]')) return; go(tr.dataset.s); }); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('[data-star]')) go(tr.dataset.s); }); });
    $$('[data-star]', body).forEach((b) => b.addEventListener('click', () => { const s = b.dataset.star; watch.has(s) ? watch.delete(s) : watch.add(s); saveWatch(); drawRows(wlOnly); }));
    const cardsEl = $('#cards'), isCards = scr.view === 'cards';
    cardsEl.hidden = !isCards; $('#twrap').hidden = isCards;
    if (isCards) {
      cardsEl.innerHTML = rows.slice(scr.page * scr.per, (scr.page + 1) * scr.per).map(card).join('')
        || `<div class="muted" style="padding:22px">${emptyMsg(wlOnly)}</div>`;
      $$('.scard', cardsEl).forEach((c) => { c.addEventListener('click', (e) => { if (e.target.closest('[data-star]')) return; go(c.dataset.s); }); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('[data-star]')) go(c.dataset.s); }); });
      $$('[data-star]', cardsEl).forEach((b) => b.addEventListener('click', () => { const s = b.dataset.star; watch.has(s) ? watch.delete(s) : watch.add(s); saveWatch(); drawRows(wlOnly); }));
    }
    drawChips(wlOnly); saveScr();
    { const from = scr.page * scr.per, n = Math.min(scr.per, rows.length - from); $('#count').textContent = `${rows.length.toLocaleString('en-IN')} stocks match${rows.length ? `, showing ${from + 1} to ${from + n}` : ''} · ${(scr.eligible || 0).toLocaleString('en-IN')} ${ug.gate ? 'companies with PE above 0' : wlOnly ? 'in the watchlist' : 'companies (all listed)'}${scr.f.preset ? ' passing the scan' : ''}` + (scr.sort === 'rank' ? ' · ranked by research status, then quality' : '') + (closeDay() ? ` · prices, filters and order: close of ${dShort(closeDay())}` : ''); }
    $('#pg').textContent = `Page ${scr.page + 1} of ${pages}`;
    $('#prev').disabled = scr.page === 0; $('#next').disabled = scr.page >= pages - 1;
  }
  function card(x) {
    if (x.po) return `<div class="scard v-neutral" data-s="${esc(x.s)}" tabindex="0" role="link" aria-label="Open ${esc(x.n)}">
      <div class="sc-top"><div class="sc-id"><span class="sym">${esc(x.n)}</span><span class="sc-nm">${esc(kindLabel(x))}</span></div></div>
      <div class="sc-px"><b>${curOf(x)}<bdi>${px(x.p)}</bdi></b>${ok(x.chg) ? `<span class="${x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : ''}">${spct(x.chg, 2)}</span>` : ''}</div>
      <div class="sc-lq">${LQ(x.s)}</div>
      <div class="sc-note"><span class="na">Wave count unavailable.</span> The price feed gives this ${x.k === 'etf' ? 'fund' : x.k === 'cmd' ? 'contract' : 'index'} a value but no price history.</div>
      <div class="sc-u small">${esc(quotedIn(x))} · latest figure only${x.d ? `, dated ${esc(dShort(x.d))}` : ', no date given'}</div>${x.k ? '' : valLink(x.s)}
    </div>`;
    const w = selW(x), p52 = pos52(x), t = trd(x), iv = invd(x);
    const m = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
    const lvl = (x, w, t, iv) => { const L = t != null ? w && w.tr : w && w.inv, d = t != null ? t : iv; return `<div class="sc-lvl"><span>${t != null ? 'Trigger' : 'Wave fails'}</span><b>${d == null ? '<i class="dim">No level</i>' : ok(L) ? curOf(x) + fmt(L) : spct(d)}</b>${d != null && ok(L) ? `<small>${pct(Math.abs(d), 1)} ${d > 0 ? 'above' : 'below'} close</small>` : ''}</div>`; };
    return `<div class="scard v-${x.v ? x.v.t : 'neutral'}" data-s="${esc(x.s)}" tabindex="0" role="link" aria-label="Open ${esc(x.s)}">
      <div class="sc-top"><div class="sc-id"><span class="sym">${esc(x.idx ? x.n : x.s)}</span><span class="sc-nm">${esc(x.idx ? kindLabel(x) : x.n || '')}</span></div>
        <button class="star ${watch.has(x.s) ? 'on' : ''}" data-star="${esc(x.s)}" title="${watch.has(x.s) ? 'Remove from watchlist' : 'Add to watchlist'}" aria-pressed="${watch.has(x.s)}" aria-label="${watch.has(x.s) ? 'Remove ' + esc(x.s) + ' from watchlist' : 'Add ' + esc(x.s) + ' to watchlist'}"><span aria-hidden="true">${watch.has(x.s) ? '★' : '☆'}</span></button></div>
      <div class="sc-px"><b>${curOf(x)}<bdi>${px(x.p)}</bdi></b>${ok(x.chg) ? `<span class="${x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : ''}">${spct(x.chg, 2)}</span>` : ''}<span class="sp"></span>${x.v ? vBadge(x) : ''}</div>
      ${x.idx ? `<div class="sc-u small">${esc(quotedIn(x))} · close of ${esc(dShort(x.d))}</div>` : ''}<div class="sc-lq">${asOfMark(x)}${LQ(x.s)}</div>
      <div class="sc-w">${[['D', 'wd'], ['W', 'ww'], ['M', 'wm']].map(([l, k]) => `<span class="${scr.f.tf === k ? 'cur' : ''}"><em>${l}</em>${waveBadge(x[k])}</span>`).join('')}</div>
      <div class="sc-say small">${esc(plainTf(x))}</div>
      <div class="sc-pat">${w ? esc(w.pn || w.l) + (w.wl ? ` · now: <b>${esc(w.wl)}</b>` : '') : '<span class="dim">No count on this chart</span>'}</div>
      ${p52 == null ? '' : `<div class="sc-52" title="Position in the 52-week range: ${Math.round(p52 * 100)}%"><i style="left:${Math.max(0, Math.min(100, p52 * 100)).toFixed(0)}%"></i></div>`}
      <div class="sc-m">${x.idx ? m('52w low', curOf(x) + fmt(x.l52)) + m('52w high', curOf(x) + fmt(x.h52)) + m('Group', esc(x.g || '—')) + lvl(x, w, t, iv) : m('Quality', ok(x.q) ? `<span class="qs q${x.q >= 75 ? 4 : x.q >= 55 ? 3 : x.q >= 35 ? 2 : 1}">${x.q}</span>` : '—') + m('PE', num(x.pe)) + m('MCap', ok(x.mc) ? '₹' + num(x.mc, 0) + ' Cr' : '—') + lvl(x, w, t, iv)}</div>${x.idx && !x.k ? valLink(x.s) : ''}
    </div>`;
  }
  // ---------- indices ----------
  // ---------- F&O stocks: lot size and the capital one lot represents ----------
  const fnoSt = keepSt('fno', { sort: 'cap', asc: true, txt: '' }), FNO_PG = 30; let fnoPg = 0;
  // is the week or month of this close still open? The next weekday of the exchange calendar decides, not the clock
  const forming = (tf, d) => { if (tf === '1d' || !d) return false; const n = window.WFCal ? window.WFCal.next(d) : null; const a = new Date(d + 'T00:00:00Z'), b = new Date((n || new Date(+a + (a.getUTCDay() === 5 ? 3 : 1) * 864e5).toISOString().slice(0, 10)) + 'T00:00:00Z'); if (tf === '1mo') return a.getUTCMonth() === b.getUTCMonth(); const wk = (x) => Math.floor((+x / 864e5 + 3) / 7); return wk(a) === wk(b); };
  const formTag = (tf, d) => (tf === '1d' ? '' : forming(tf, d) ? `<span class="tag tag-warn em-fm">${tf === '1wk' ? 'Week' : 'Month'} still forming</span>` : `<span class="tag tag-fact em-fm">${tf === '1wk' ? 'Week' : 'Month'} finished</span>`);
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
    const cols = [['s', 'Stock', 0], ['lot', `Lot ${m0}`, 1], ['p', 'Close ₹', 1], ['chg', 'Day % (close)', 1], ['cap', 'Est. notional, 1 lot ₹', 1]].concat(m1 ? [['lot1', `Lot ${m1}`, 1], ['cap1', `Est. notional, ${m1} lot ₹`, 1]] : []).concat([['pos', '52w position', 1], ['pe', 'PE', 1], ['mc', 'MCap ₹Cr', 1], ['vl', 'Research status', 0]]);
    const FX = { cap: ['Estimated notional, 1 lot', [['', 'Any'], ['2', 'Up to ₹2 lakh'], ['5', 'Up to ₹5 lakh'], ['10', 'Up to ₹10 lakh'], ['x', 'Above ₹10 lakh']], (x, v) => ok(x.cap) && (v === 'x' ? x.cap > 1e6 : x.cap <= +v * 1e5)],
      kind: ['Type', [['', 'Stocks and indices'], ['s', 'Stocks only'], ['i', 'Indices only']], (x, v) => (v === 'i') === !!x.isIdx],
      lc: ['Lot size', [['', 'Any'], ['y', 'Changing next month']], (x) => x.lchg != null] };
    const FXK = ['cap', 'kind', 'lc'], FUK = ['coh', 'liq', 'ver', 'q', 'pl'];
    const p8 = (v) => (ok(v) ? +(v * 100).toFixed(8) : null);
    const FF = { s: { label: 'Stock', type: 'text', group: 'Contract', get: (x) => x.s, alt: (x) => x.n, eg: 'RELIANCE' },
      lot: numF(`Lot size ${m0}`, 'Contract', (x) => (ok(x.lot) ? x.lot : null), { eg: '500' }), p: numF('Close price', 'Price', (x) => (ok(x.p) ? +x.p.toFixed(2) : null), { unit: '₹', eg: '500', help: 'The last settled close of the share to two decimals, as shown in the table. Not the futures price and not the latest quote.' }),
      chg: numF('Day change at close', 'Price', (x) => p8(x.chg), { unit: '%', eg: '2' }), cap: numF('Estimated notional, 1 lot', 'Contract', (x) => (ok(x.cap) ? x.cap : null), { unit: '₹', eg: '5,00,000', defOp: 'le' }),
      pos: numF('52-week position', 'Price', (x) => p8(x.pos), { unit: '%', eg: '80', help: '0 is the 52-week low, 100 is the 52-week high.' }), pe: numF('PE', 'Company', (x) => (ok(x.pe) ? x.pe : null), { eg: '25', missing: 'No PE (loss-making or unknown)' }),
      mc: numF('Market cap', 'Company', (x) => (ok(x.mc) && x.mc > 0 ? x.mc : null), { unit: '₹ Cr', eg: '5,000', defOp: 'ge', missing: 'Unknown' }),
      lchg: numF('Lot size change next month', 'Contract', (x) => p8(x.lchg), { unit: '%', eg: '-10', missing: 'No change announced', help: 'Next month\'s lot against this month\'s. Empty when the lot is not changing.' }),
      vl: { label: 'Research status', type: 'cat', group: 'Company', options: [...new Set(all.map((x) => x.vl || 'None'))].sort().map((v) => [v, v]), get: (x) => x.vl || 'None' } };
    if (m1) { FF.lot1 = numF(`Lot size ${m1}`, 'Contract', (x) => (ok(x.lot1) ? x.lot1 : null), { eg: '500' }); FF.cap1 = numF(`Estimated notional, ${m1} lot`, 'Contract', (x) => (ok(x.cap1) ? x.cap1 : null), { unit: '₹', eg: '5,00,000', defOp: 'le' }); }
    const pre = () => { const t = fnoSt.txt.trim().toUpperCase(); return all.filter((x) => !t || x.s.includes(t) || (x.n || '').toUpperCase().includes(t)).filter((x) => fpass(fnoSt, FXK, x, FX) && fpass(fnoSt, FUK, uniMap.get(x.key))); };
    const kit = colKit(fnoSt, FF, 'contracts', () => { if (kit.cfg.sort) { fnoSt.sort = kit.cfg.sort.key; fnoSt.asc = kit.cfg.sort.asc; const o = $('#fno-sort'); if (o) o.value = fnoSt.sort + '|' + (fnoSt.asc ? 1 : 0); } if (fnoFb) fnoFb.paint(); draw(); }, () => pre());
    let fnoFb = null;
    const lakh = (v) => (ok(v) ? (v >= 1e7 ? num(v / 1e7, 2) + ' Cr' : num(v / 1e5, 2) + ' L') : '—');
    const draw = () => {
      const k = fnoSt.sort, dir = fnoSt.asc ? 1 : -1;
      const before = pre(), rows = kit.filter(before);
      kit.cfg.sort = FF[k] ? { key: k, asc: fnoSt.asc } : null;
      $('#fno-head').innerHTML = kit.head(cols);
      rows.sort((a, b) => { const va = a[k], vb = b[k]; if (va == null && vb == null) return a.s.localeCompare(b.s); if (va == null) return 1; if (vb == null) return -1; return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir || a.s.localeCompare(b.s); });
      const lotCell = (x) => (ok(x.lot1) ? `${num(x.lot1, 0)}${x.lchg != null ? `<span class="${x.lchg > 0 ? 'neg' : 'pos'} small lotwas" title="Lot size changes from the ${esc(m1)} contract">${x.lchg > 0 ? '▲' : '▼'} was ${num(x.lot, 0)}</span>` : ''}` : '—');
      $('#fno-rows').innerHTML = rows.map((x, i) => `<tr data-s="${esc(x.key || '')}" tabindex="0"><td class="fx"><span class="sym">${esc(x.s)}</span><span class="nm">${esc((x.n || '').slice(0, 28))}${x.isIdx ? ' · index' : ''}</span></td>
        <td class="n">${num(x.lot, 0)}</td><td class="n">${ok(x.p) ? px(x.p) : NA}${LQ(x.key)}</td><td class="n ${x.chg > 0 ? 'pos' : x.chg < 0 ? 'neg' : ''}">${ok(x.chg) ? spct(x.chg, 2) : '—'}</td><td class="n"><b>${ok(x.cap) ? num(x.cap, 0) : '—'}</b></td>
        ${m1 ? `<td class="n">${lotCell(x)}</td><td class="n ${x.lchg != null ? 'chgd' : ''}">${ok(x.cap1) ? num(x.cap1, 0) : '—'}</td>` : ''}
        <td class="n" title="${ok(x.pos) ? '52-week range ' + fmt(x.l52) + ' to ' + fmt(x.h52) : ''}">${ok(x.pos) ? pct(x.pos, 0) : '—'}</td><td class="n">${ok(x.pe) ? num(x.pe) : '—'}</td><td class="n">${ok(x.mc) ? num(x.mc, 0) : '—'}</td>
        <td>${x.v ? vBadge(x) : '<span class="dim">—</span>'}</td></tr>`).join('') || `<tr><td colspan="${cols.length}" class="muted" style="padding:22px">No match.</td></tr>`;
      const key = JSON.stringify([rows.length, rows[0] && rows[0].s, k, fnoSt.asc, fnoSt.txt]); if (key !== fnoSt._key) { fnoSt._key = key; fnoPg = 0; }
      const pages = Math.max(1, Math.ceil(rows.length / FNO_PG)); fnoPg = Math.max(0, Math.min(fnoPg, pages - 1)); const from = fnoPg * FNO_PG, part = rows.slice(from, from + FNO_PG);
      $('#fno-cards').innerHTML = part.map((x) => `<div class="fno-c" data-s="${esc(x.key || '')}" tabindex="0">
        <div class="fno-t"><div><span class="sym">${esc(x.s)}</span><span class="nm" title="${esc(x.n || '')}">${esc((x.n || '').slice(0, 30))}</span></div><div class="fno-p">${ok(x.p) ? `₹<bdi>${px(x.p)}</bdi>` : NA}${ok(x.chg) ? ` <small class="${x.chg >= 0 ? 'pos' : 'neg'}">${spct(x.chg, 2)}</small>` : ''}${LQ(x.key !== undefined ? x.key : x.s)}</div></div>
        <div class="fno-g"><div><em>Lot (${esc(m0)})</em><b>${num(x.lot, 0)}</b></div><div><em>Est. notional, 1 lot</em><b>${ok(x.cap) ? '₹' + lakh(x.cap) : '—'}</b></div>${m1 ? `<div><em>Lot (${esc(m1)})</em><b class="${x.lchg != null ? 'chgd' : ''}">${ok(x.lot1) ? num(x.lot1, 0) : '—'}</b></div><div><em>Est. notional, ${esc(m1)}</em><b class="${x.lchg != null ? 'chgd' : ''}">${ok(x.cap1) ? '₹' + lakh(x.cap1) : '—'}</b></div>` : ''}</div>
        ${x.v ? `<div style="margin-top:6px">${vBadge(x)}</div>` : ''}</div>`).join('') || '<div class="muted">No match.</div>';
      $('#fno-pg').innerHTML = pages < 2 ? '' : `<button class="btn" data-fp="-1" ${fnoPg ? '' : 'disabled'}>Previous</button><span role="status">Showing ${from + 1} to ${from + part.length} of ${rows.length}</span><button class="btn" data-fp="1" ${fnoPg < pages - 1 ? '' : 'disabled'}>Next</button>`;
      $$('#fno-pg [data-fp]').forEach((b) => b.addEventListener('click', () => { const d = +b.dataset.fp; fnoPg += d; draw(); $('#fno-count').scrollIntoView({ block: 'center' }); const n = $(`#fno-pg [data-fp="${d}"]`); if (n) (n.disabled ? $('#fno-pg button:not([disabled])') : n).focus({ preventScroll: true }); }));
      $$('#fno-rows tr[data-s], #fno-cards .fno-c').forEach((el) => { const f = () => { if (el.dataset.s) go(el.dataset.s); }; el.addEventListener('click', f); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
      $('#fno-count').textContent = `${rows.length} of ${all.length} contracts${kit.count() ? ` · ${kit.count()} column filter${kit.count() > 1 ? 's' : ''} on (${before.length - rows.length} more left out)` : ''}`;
      fnoSt._rows = rows;
    };
    const SORTS = [['cap|1', 'Est. notional: low to high'], ['cap|0', 'Est. notional: high to low'], ['s|1', 'Name A to Z'], ['p|0', 'Price: high to low'], ['p|1', 'Price: low to high'], ['lot|0', 'Lot size: high to low'], ['chg|0', 'Day change: best first'], ['chg|1', 'Day change: worst first'], ['pos|1', 'Nearest 52-week low'], ['pos|0', 'Nearest 52-week high'], ['mc|0', 'Market cap: largest'], ['pe|1', 'PE: low to high']].concat(m1 ? [['cap1|1', `Est. notional at ${m1} lot: low to high`], ['lchg|0', 'Lot size changing']] : []);
    app.innerHTML = `
      <div class="hbar"><h1>F&amp;O stocks</h1>
        <input class="hfind" id="fno-txt" type="text" placeholder="Filter by name or symbol…" value="${esc(fnoSt.txt)}" aria-label="Filter">
        <label class="fno-sort">Sort<select id="fno-sort">${SORTS.map(([v, t]) => `<option value="${v}" ${v === fnoSt.sort + '|' + (fnoSt.asc ? 1 : 0) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <span class="sp"></span><button class="hbtn" id="fno-csv">Download CSV</button></div>
      ${PG.head('fno', { d: esc(dShort(pd)), src: esc(F.source), lot: esc(dShort(F.asOf)), stale: F.stale ? ' (the latest read failed, so this is the last good copy)' : '' })}
      ${F.seed || F.stale ? '<p class="note warn">Lot sizes are a stored copy; the latest read failed.</p>' : ''}<p class="small muted" style="margin:0 0 8px">Lot file of ${esc(dShort(F.asOf))}, prices of ${esc(dShort(pd))}.${m1 ? ` ${changing ? `<b>${changing} lot size${changing > 1 ? 's' : ''}</b> change from the ${esc(m1)} contract.` : `No lot size changes from ${esc(m1)}.`}` : ''}</p>
      <p class="fno-m"><b>Contract exposure is different from margin required.</b> The figures below are exposure: the value one lot stands for.</p>
      <div class="tbar"><span id="fno-count" class="muted"></span></div>
      <div class="tablewrap fno-table" id="fno-wrap" data-keep="1" role="region" aria-label="F&amp;O contracts table" tabindex="0"><table class="scr"><thead><tr id="fno-head"></tr></thead><tbody id="fno-rows"></tbody></table></div>
      <div id="fno-cards" class="fno-cards"></div><nav id="fno-pg" class="fno-pg" aria-label="Pages of contracts"></nav>
      <div class="note">“Estimated notional” is the full value one contract represents at the share’s last closing price. It is three different things from what you pay: <b>margin</b> (the amount blocked for a futures position or for selling an option; set daily by the exchange and your broker; <b>unavailable here</b>, no verified source), <b>premium</b> (what buying an option costs: premium × lot size; not shown here) and the <b>futures price</b> (which differs from the share price). It is not “capital required”. Check the margin in your broker’s calculator before trading. Stocks newly added to F&amp;O appear once NSE lists them in its lot file. Research tool only. Not investment advice. No return or profit is guaranteed. Always verify data and use your own judgment.</div>`;
    $('#fno-txt').addEventListener('input', (e) => { fnoSt.txt = e.target.value; draw(); });
    $('#fno-sort').addEventListener('change', (e) => { const [k, a] = e.target.value.split('|'); fnoSt.sort = k; fnoSt.asc = a === '1'; draw(); });
    kit.bind($('#fno-wrap'));
    $('#fno-csv').addEventListener('click', () => {
      const head = ['Symbol', 'Name', `Lot size ${m0}`, 'Close price (underlying share)', 'Day change at close %', 'Estimated notional at underlying close, 1 lot', m1 ? `Lot size ${m1}` : '', m1 ? `Estimated notional at underlying close, ${m1} lot` : '', '52w low', '52w high', 'PE', 'Market cap Rs Cr', 'Research status', 'Price date', 'Lot file read'];
      const lines = (fnoSt._rows || []).map((x) => [x.s, x.n, x.lot, x.p, ok(x.chg) ? (x.chg * 100).toFixed(2) : '', ok(x.cap) ? Math.round(x.cap) : '', m1 ? x.lot1 : '', m1 && ok(x.cap1) ? Math.round(x.cap1) : '', x.l52, x.h52, x.pe, x.mc, x.vl, x.d, F.asOf].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[head.map((h) => `"${h}"`).join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `wavefolio-fno-${F.asOf}.csv`; a.click();
    });
    fnoFb = fbar(fnoSt, FXK.concat(FUK), draw, FX, null, FF, 'c:');
    draw();
  }

  // ---------- trend template + contraction base (Minervini method) and how it fits the wave count ----------
  const VC = window.VCP;
  const vcpSt = keepSt('vcp', { lens: 'PIV', sort: 'q', txt: '' });
  const VCP_NOTE = 'The trend template and the volatility contraction pattern are Mark Minervini’s published method. This is WaveFolio’s own simplified, rule-based reading of it on end-of-day candles. It is not his software, it is not endorsed by him, and it has <b>not been backtested here</b>. It is kept separate from the NEoWave count: neither method changes the other’s result.';
  const vcState = { BO: 'Breakout on volume', BOW: 'Breakout on below-threshold volume', EXT: 'Extended past the pivot', PIV: 'At the pivot', FORM: 'Base still forming' };
  async function vcpPage() {
    app.innerHTML = '<div class="loading">Loading…</div>';
    await uniReady;
    document.title = 'VCP · WaveFolio';
    const all = (universe.stocks || []).filter((x) => x.tt);
    if (!all.length) { app.innerHTML = `<div class="about"><h1>VCP</h1><div class="note warn"><b>Unavailable for now.</b> The trend-template and contraction-base figures are calculated at the daily refresh (3:45 PM IST) and have not been built yet.</div><div class="note">${VCP_NOTE}</div></div>`; return; }
    const S = universe.vcp || {};
    const dates = all.map((x) => x.d).filter(Boolean).sort(), pd = dates.length ? dates[dates.length - 1] : null;
    const shortB = (universe.stocks || []).filter((x) => !x.tt && x.vc), nShort = shortB.length, nS2 = all.filter((x) => x.tt.a).length, nB2 = all.filter((x) => x.tt.a && x.vc).length, nBx = all.filter((x) => !x.tt.a && x.vc).length, volX = (v) => (v.st === 'BO' && v.bv < 1.45 ? num(v.bv, 2) : v.st !== 'BO' && v.bv >= 1.35 && v.bv < 1.5 ? num(v.bv, 2) : num(v.bv, 1)) + '×'; let vcRec = null;
    const LENS = [
      ['PIV', 'At the pivot', (x) => x.vc && x.tt.a && x.vc.st === 'PIV', 'Stage 2 confirmed (trend template 8 of 8), a tightening base, and price within 5% below the pivot.'],
      ['BO', 'Fresh breakouts', (x) => x.vc && x.tt.a && (x.vc.st === 'BO' || x.vc.st === 'BOW'), 'Stage 2 stocks that closed above the pivot within the last 10 sessions and are still within 5% of it. “On volume” means 1.4 times the 50-day average or more on the breakout day.'],
      ['FORM', 'Base forming', (x) => x.vc && x.tt.a && x.vc.st === 'FORM', 'Stage 2 stocks with a tightening base where price is still more than 5% below the pivot.'],
      ['EXT', 'Extended', (x) => x.vc && x.tt.a && x.vc.st === 'EXT', 'Stage 2 stocks already more than 5% past the pivot, or that broke out more than 10 sessions ago. Late for the pattern.'],
      ['S2', 'Stage 2, no base yet', (x) => x.tt.a && !x.vc, 'Trend template 8 of 8 but no tightening base to give a low-risk pivot. A watch list for the next base.'],
      ['NOS2', 'Tightening, not Stage 2', (x) => x.vc && !x.tt.a, 'Pullbacks are contracting, but the trend template does not fully pass. The method only acts on this pattern in a confirmed Stage 2 uptrend.'],
      ['ALL', 'All Stage 2 stocks', (x) => x.tt.a, 'Every stock that passes all eight trend-template checks.'],
    ];
    const SORTS = [['q', 'Base quality'], ['rs', 'Strength rank'], ['ds', 'Closest to pivot'], ['rk', 'Smallest risk to last low'], ['mc', 'Market cap'], ['chg', 'Day change'], ['s', 'Name A to Z']];
    const cmp = { q: (a, b) => ((b.vc ? b.vc.q : -1) - (a.vc ? a.vc.q : -1)) || (b.rs || 0) - (a.rs || 0), rs: (a, b) => (b.rs || 0) - (a.rs || 0), ds: (a, b) => Math.abs(a.vc ? a.vc.ds : 9) - Math.abs(b.vc ? b.vc.ds : 9),
      rk: (a, b) => (a.vc ? a.vc.rk : 9) - (b.vc ? b.vc.rk : 9), mc: (a, b) => (b.mc || 0) - (a.mc || 0), chg: (a, b) => (b.chg || -9) - (a.chg || -9), s: (a, b) => a.s.localeCompare(b.s) };
    const VX = { rs: ['Strength rank', [['', 'Any'], ['80', '80 or more'], ['90', '90 or more']], (x, v) => (x.rs || 0) >= +v],
      fl: ['Cautions', [['', 'Any'], ['n', 'No cautions flagged']], (x) => !(x.vc && x.vc.fl && x.vc.fl.length)],
      bq: ['Base quality', [['', 'Any'], ['3', '3 of 5 or better'], ['4', '4 of 5 or better']], (x, v) => !!x.vc && x.vc.q >= +v] };
    const VXK = ['rs', 'bq', 'fl'], VUK = ['grp', 'coh', 'liq', 'q', 'pl'];
    const v8 = (v) => (ok(v) ? +(v * 100).toFixed(8) : null);
    const VNF = { n_rs: numF('Strength rank', 'Numbers', (x) => (ok(x.rs) ? x.rs : null), { eg: '85', defOp: 'ge' }), n_bq: numF('Base quality', 'Numbers', (x) => (x.vc ? x.vc.q : null), { eg: '4', defOp: 'ge', missing: 'No base' }),
      n_ds: numF('Distance to pivot', 'Numbers', (x) => (x.vc ? v8(x.vc.ds) : null), { unit: '%', eg: '-3', missing: 'No base', help: 'Negative means the close is below the pivot.' }), n_rk: numF('Risk to the last low', 'Numbers', (x) => (x.vc ? v8(x.vc.rk) : null), { unit: '%', eg: '8', defOp: 'le', missing: 'No base' }),
      n_p: numF('Close price', 'Numbers', (x) => (ok(x.p) ? x.p : null), { unit: '₹', eg: '500' }), n_chg: numF('Day change at close', 'Numbers', (x) => v8(x.chg), { unit: '%', eg: '2' }),
      n_mc: numF('Market cap', 'Numbers', (x) => (ok(x.mc) && x.mc > 0 ? x.mc : null), { unit: '₹ Cr', eg: '5,000', defOp: 'ge', missing: 'Unknown' }), n_adv: numF('Traded value a day', 'Numbers', (x) => (ok(x.adv) ? x.adv : null), { unit: '₹ Cr', eg: '5', defOp: 'ge', missing: 'Unknown' }),
      s: { label: 'Stock', type: 'text', group: 'Stock', get: (x) => x.s, alt: (x) => x.n, eg: 'RELIANCE' },
      n_tt: numF('Trend-template checks passed', 'Base', (x) => (x.tt && ok(x.tt.p) ? x.tt.p : null), { eg: '8', defOp: 'ge', help: 'Out of eight.' }),
      n_wk: numF('Base length', 'Base', (x) => { const m = x.vc && /^(\d+)W/.exec(x.vc.fp || ''); return m ? +m[1] : null; }, { unit: 'weeks', eg: '12', missing: 'No base' }),
      n_ct: numF('Number of pullbacks', 'Base', (x) => (x.vc && Array.isArray(x.vc.dp) ? x.vc.dp.length : null), { eg: '3', missing: 'No base' }),
      n_dd: numF('Deepest pullback', 'Base', (x) => (x.vc && Array.isArray(x.vc.dp) && x.vc.dp.length ? Math.max(...x.vc.dp) : null), { unit: '%', eg: '25', defOp: 'le', missing: 'No base' }),
      n_ld: numF('Last pullback', 'Base', (x) => (x.vc && Array.isArray(x.vc.dp) && x.vc.dp.length ? x.vc.dp[x.vc.dp.length - 1] : null), { unit: '%', eg: '6', defOp: 'le', missing: 'No base' }),
      n_dry: numF('Volume, 10-day against 50-day', 'Base', (x) => (x.vc ? v8(x.vc.dry) : null), { unit: '%', eg: '70', defOp: 'le', missing: 'No base', help: 'Below 100 means recent volume is lighter than the 50-day average.' }),
      n_bv: numF('Breakout-day volume', 'Base', (x) => (x.vc && ok(x.vc.bv) ? x.vc.bv : null), { unit: '× 50-day', eg: '1.4', defOp: 'ge', missing: 'No breakout' }) };
    const VCOLS = [['s', 'Stock', 0], ['vst', 'Base state', 0], ['n_p', 'Close ₹', 1], ['n_chg', 'Day %', 1], ['n_tt', 'Template /8', 1], ['n_rs', 'Strength', 1], ['n_wk', 'Base wk', 1], ['n_ct', 'Pullbacks', 1], ['n_dd', 'Deepest %', 1], ['n_ld', 'Last %', 1], ['n_ds', 'To pivot %', 1], ['n_rk', 'Pivot to low %', 1], ['n_dry', 'Vol 10d/50d %', 1], ['n_bq', 'Quality /5', 1], ['n_mc', 'MCap ₹Cr', 1], ['n_adv', 'Traded ₹Cr/day', 1], ['vpf', 'Company earnings', 0], ['vcs', 'Wave confirmation', 0], ['vm', 'Wave method', 0], ['n_sl', 'Short legs', 1], ['vsec', 'Sector', 0]];
    const vw = (x) => { const d = WFS.setup(x); return d ? d.w : x.wd && x.wd.c !== 'NONE' ? x.wd : x.ww && x.ww.c !== 'NONE' ? x.ww : x.wm; };
    Object.assign(VNF, slim(waveFields((x) => x, vw, () => all)), { vst: { label: 'Base state', type: 'cat', group: 'Base', options: [...new Set(all.map((x) => (x.vc ? x.vc.st : '')))].map((c) => [c, c ? vcState[c] || c : 'No base']), get: (x) => (x.vc ? x.vc.st : '') }, vpf: { label: 'Company earnings', type: 'cat', group: 'Stock', options: PFO(), get: (x) => x.pfc || 'NA' }, n_adv: numF('Traded value a day', 'Numbers', (x) => (ok(x.adv) ? x.adv : null), { unit: '₹ Cr', eg: '5', defOp: 'ge', missing: 'Unknown' }) });
    let vcFb = null;
    const vKit = colKit(vcpSt, VNF, 'stocks', () => { if (vcFb) vcFb.paint(); draw(); }, () => all.filter((LENS.find((l) => l[0] === vcpSt.lens) || LENS[0])[2]));
    const draw = () => {
      const L = LENS.find((l) => l[0] === vcpSt.lens) || LENS[0], t = vcpSt.txt.trim().toUpperCase(); saveSt(vcpSt);
      const rows = all.filter(L[2]).filter((x) => !t || x.s.includes(t) || (x.n || '').toUpperCase().includes(t)).filter((x) => fpass(vcpSt, VUK, x) && fpass(vcpSt, VXK, x, VX)).filter((x) => nfPass(vcpSt, VNF, [x]).length).sort((a, b) => cmp[vcpSt.sort](a, b) || a.s.localeCompare(b.s));
      $('#vc-lens').innerHTML = LENS.map((l) => `<button class="chip ${l[0] === vcpSt.lens ? 'on' : ''}" data-l="${l[0]}">${esc(l[1])} <span class="dim">${all.filter(l[2]).length}</span></button>`).join('');
      $('#vc-ls').innerHTML = LENS.map((l) => `<option value="${l[0]}" ${l[0] === vcpSt.lens ? 'selected' : ''}>${esc(l[1])} (${all.filter(l[2]).length})</option>`).join('');
      $$('#vc-lens .chip').forEach((b) => b.addEventListener('click', () => { vcpSt.lens = b.dataset.l; draw(); }));
      $('#vc-what').innerHTML = `<b id="vc-count">${rows.length} stock${rows.length === 1 ? '' : 's'}</b> <span class="muted">${esc(L[1])}: ${esc(L[3])}</span>`;
      const shown = rows.slice(0, 240);
      $$('[data-vm]').forEach((b) => { const on = b.dataset.vm === (vcpSt.mode || 'cards'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      if (vcpSt.mode === 'table') { const g = (k, x) => VNF[k].get(x), n1 = (v, d = 1) => (v == null ? '—' : num(v, d)), tr = vKit.sorted(shown);
        $('#vc-cards').className = ''; $('#vc-cards').innerHTML = tr.length ? `<div class="tablewrap" id="vc-wrap" data-keep="1" tabindex="0" role="region" aria-label="VCP table"><table class="scr vc-table"><thead><tr>${vKit.head(VCOLS)}</tr></thead><tbody>${tr.map((x) => { const v = x.vc;
          return `<tr class="rowlink vc-c" data-s="${esc(x.s)}" tabindex="0" role="link" aria-label="Open ${esc(x.s)}"><td class="fx"><span class="sym">${esc(x.s)}</span><span class="sc-nm">${esc(x.n || '')}</span></td><td>${v ? esc(vcLabel(v)) : 'No base yet'}${x.tt.a ? '' : ' <span class="dim small">(not Stage 2)</span>'}</td><td class="n">${ok(x.p) ? px(x.p) : '—'}</td><td class="n ${x.chg >= 0 ? 'pos' : 'neg'}">${ok(x.chg) ? spct(x.chg, 2) : '—'}</td><td class="n">${n1(g('n_tt', x), 0)}</td><td class="n">${n1(g('n_rs', x), 0)}</td><td class="n">${n1(g('n_wk', x), 0)}</td><td class="n">${n1(g('n_ct', x), 0)}</td><td class="n">${n1(g('n_dd', x), 0)}</td><td class="n">${n1(g('n_ld', x), 0)}</td><td class="n">${n1(g('n_ds', x))}</td><td class="n">${n1(g('n_rk', x))}</td><td class="n">${n1(g('n_dry', x), 0)}</td><td class="n">${n1(g('n_bq', x), 0)}</td><td class="n">${ok(x.mc) && x.mc > 0 ? Math.round(x.mc).toLocaleString('en-IN') : '—'}</td><td class="n">${ok(x.adv) ? num(x.adv, x.adv < 10 ? 2 : 0) : '<span class="dim">—</span>'}</td><td>${pfBadge(x) || '<span class="dim small">Not classified</span>'}</td><td>${wcells.vcs(vw(x))}</td><td>${wcells.vm(vw(x))}</td><td class="n">${wcells.n_sl(vw(x))}</td><td>${wcells.vsec(x)}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="muted" style="padding:18px 4px">No stock fits this view today.</div>';
        vKit.bind($('#vc-wrap'));
        if (rows.length > shown.length) $('#vc-cards').insertAdjacentHTML('beforeend', `<div class="muted small" style="padding:10px 4px">Showing the first ${shown.length} of ${rows.length}. Use the filters to narrow the list.</div>`);
        $$('#vc-cards .vc-c').forEach((el) => { const f = () => { wsWant = 'vcp'; go(el.dataset.s); }; el.addEventListener('click', (e) => { if (!e.target.closest('th,button')) f(); }); el.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
        return; }
      $('#vc-cards').className = 'vc-cards';
      $('#vc-cards').innerHTML = shown.map((x) => { const v = x.vc;
        const e = v && vcRec ? vcRec.get(x.s) : null, fl = v ? VCFL.filter(([k]) => k !== 'F' && (v.fl || '').includes(k)) : [], bo = v && ['BO', 'BOW', 'EXT'].includes(v.st), d = v ? vcRead(v.fp) : '';
        return `<div class="fno-c vc-c v4-vc" data-s="${esc(x.s)}" tabindex="0">
        <div class="fno-t"><div><span class="sym">${esc(x.s)}</span><span class="nm" title="${esc(x.n || '')}">${esc((x.n || '').slice(0, 30))}</span></div><div class="fno-p">${ok(x.p) ? `₹<bdi>${px(x.p)}</bdi>` : NA}${ok(x.chg) ? ` <small class="${x.chg >= 0 ? 'pos' : 'neg'}">${spct(x.chg, 2)}</small>` : ''}${LQ(x.key !== undefined ? x.key : x.s)}</div></div>
        <div class="vc-b">${v ? toneBadge(vcLabel(v), !x.tt.a ? 'neutral' : v.st === 'PIV' || v.st === 'BO' ? 'bull' : v.st === 'EXT' || v.st === 'BOW' ? 'watch' : 'neutral') : toneBadge('No base yet', 'neutral')}${x.tt.a ? '<span class="tag tag-calc">Stage 2</span>' : `<span class="tag tag-fact">Not Stage 2: ${x.tt.p} of ${x.tt.o}</span>`}</div>
        ${v ? `<div class="fno-g">
          <div><em>Pivot</em><b>₹${px(v.pv)}</b><small>close ${pct(Math.abs(v.ds), 1)} ${v.ds >= 0 ? 'above' : 'below'}</small></div><div><em>Last low</em><b>₹${px(v.sp)}</b><small class="${ok(x.p) && x.p < v.sp ? 'neg' : ''}">${ok(x.p) && v.sp > 0 ? (x.p >= v.sp ? 'close ' + pct(x.p / v.sp - 1, 1) + ' above' : 'closed below it: base failed') : '—'}</small></div>
          <div><em>${bo ? 'Breakout-day volume' : 'Volume, last 10 days'}</em><b>${bo ? (ok(v.bv) ? volX(v) : 'Unavailable') : ok(v.dry) ? Math.round(v.dry * 100) + '%' : 'Unavailable'}</b><small>${bo ? 'of 50-day average; 1.4× confirms' : 'of the 50-day average'}</small></div><div><em>Base quality</em><b>${v.q} of 5</b><small>${esc(d)}</small></div></div>
          ${e ? `<p class="v4-c1 small">First closed above ₹${px(e.pv)} on ${esc(dShort(e.d))} at ₹${px(e.c)}.</p>` : ''}${fl.length ? `<p class="v4-c1 small"><b>Caution:</b> ${fl[0][1]}${fl.length > 1 ? ` <span class="dim">and ${fl.length - 1} more</span>` : ''}</p>` : ''}
          <details class="v4-more"><summary>Show the checks</summary>${vcQual(v)}<p class="small">Pullbacks ${v.dp.map((z) => (+z).toFixed(1) + '%').join(' → ')}. Pivot to last low ${pct(v.rk, 1)}. Trend checks ${x.tt.p} of ${x.tt.o}. Strength rank ${ok(x.rs) ? x.rs : 'not known'}. Base code ${esc(v.fp)}.</p>${v.fl ? `<ul class="v4-q">${VCFL.filter(([k]) => v.fl.includes(k)).map(([, n, z]) => `<li><b>${n}.</b> ${z}</li>`).join('')}</ul>` : ''}</details>` : `<div class="fno-g"><div><em>Trend checks</em><b>${x.tt.p} of ${x.tt.o}</b></div><div><em>Strength rank</em><b>${ok(x.rs) ? x.rs : '—'}</b></div></div>`}
        </div>`; }).join('') || '<div class="muted" style="padding:18px 4px">No stock fits this view today.</div>';
      if (rows.length > shown.length) $('#vc-cards').insertAdjacentHTML('beforeend', `<div class="muted small" style="padding:10px 4px">Showing the first ${shown.length} of ${rows.length}. Use the filter box to narrow the list.</div>`);
      $$('#vc-cards .vc-c').forEach((el) => { const f = () => { wsWant = 'vcp'; go(el.dataset.s); }; el.addEventListener('click', (e) => { if (!e.target.closest('details')) f(); }); el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) f(); }); });
    };
    app.innerHTML = `
      <div class="hbar vc-hbar"><h1>VCP</h1>
        <input class="hfind" id="vc-txt" type="text" placeholder="Filter by name or symbol…" value="${esc(vcpSt.txt)}" aria-label="Filter">
        <label class="fno-sort">Sort<select id="vc-sort">${SORTS.map(([v, t]) => `<option value="${v}" ${v === vcpSt.sort ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <div class="seg" role="group" aria-label="Layout"><button data-vm="cards">Cards</button><button data-vm="table">Table</button></div></div>
      <p class="v4-lead"><b>VCP</b> (Volatility Contraction Pattern): pullbacks get smaller as a stock builds a base. <b>Pivot</b>: the price to clear. <b>Last low</b>: where the pattern fails.</p>
      <p class="muted small v4-src">Closes of ${esc(dShort(pd))}: ${num(all.length, 0)} stocks checked, ${num(nS2, 0)} pass all trend checks (Stage 2), ${num(nB2, 0)} of those have a base.</p>
      ${vcpOn() ? '<div id="v4-strip" class="v4-stripbox"></div>' : ''}
      <label class="v4-ls">Show <select id="vc-ls" aria-label="Group of stocks"></select></label><div class="lens v4-lens" id="vc-lens"></div>
      <p class="small" id="vc-what" style="margin:0 0 6px"></p>
 <div id="vc-cards" class="vc-cards"></div>
      <details class="note" id="v4-rec" style="margin-top:14px"><summary><b>How the counts add up</b></summary>
        <div class="tablewrap flat"><table class="scr coh"><thead><tr><th>Group on ${esc(dShort(pd))}</th><th class="n">Stocks</th></tr></thead><tbody>${LENS.filter((l) => ['PIV', 'BO', 'FORM', 'EXT', 'S2'].includes(l[0])).map((l) => `<tr><td>${esc(l[1])}</td><td class="n">${num(all.filter(l[2]).length, 0)}</td></tr>`).join('')}<tr><td><b>All Stage 2 stocks</b> <span class="dim small">the five rows above; each stock is in one of them</span></td><td class="n"><b>${num(nS2, 0)}</b></td></tr><tr><td>Tightening, not Stage 2</td><td class="n">${num(nBx, 0)}</td></tr><tr><td><b>Every tightening base</b> <span class="dim small">${num(nB2, 0)} in Stage 2 + ${num(nBx, 0)} not</span></td><td class="n"><b>${num(nB2 + nBx, 0)}</b></td></tr></tbody></table></div>
        <p class="small">${num((universe.stocks || []).length, 0)} stocks are priced. ${num((universe.stocks || []).length - all.length, 0)} of them have fewer than 222 daily candles, too few for the trend checks, so ${num(all.length, 0)} are checked here.${nShort ? ` ${num(nShort, 0)} of the short-history stocks ${nShort === 1 ? 'has' : 'have'} a tightening base as well; ${nShort === 1 ? 'it is' : 'they are'} not on this page because their trend cannot be checked: ${esc(shortB.slice(0, 12).map((x) => x.s).join(', '))}${nShort > 12 ? ' and more' : ''}.` : ''}${S.bases != null && S.bases !== nB2 + nBx + nShort ? ` The last full scan counted ${num(S.bases, 0)} bases; ${num(Math.abs(S.bases - nB2 - nBx - nShort), 0)} belonged to stocks that have since left NSE’s list.` : ''} <a href="#/sources">Why page totals differ</a>.</p></details>
      <details class="note" style="margin-top:14px"><summary><b>How this page works</b></summary>
        <p class="vc-leg" id="vc-leg"><b>Reading a card.</b> The <b>pivot</b> is the high of the last pullback; under it is how far the last close is from it. The <b>last low</b> is where the pattern fails; under it is how far the last close stands above it. “Pivot to last low” is a different figure: it is measured from the pivot, not from today’s close. <b>Base code</b> such as “14W 22/4 3T” means 14 weeks long, deepest pullback 22%, last pullback 4%, 3 pullbacks. The code rounds to whole percent; the pullbacks are shown with one decimal.</p>
        <p><b>1. Trend first (Stage 2).</b> Eight checks for an established uptrend: price above its 150-day and 200-day averages; 150-day above 200-day; 200-day rising for a month or more; 50-day above both; price above the 50-day; at least 30% above the 52-week low; within 25% of the 52-week high; strength rank 70 or higher.</p>
        <p><b>2. Then the base.</b> From the highest high of the last 65 weeks, each pullback must be smaller than the one before and hold a higher low. Two to six pullbacks, the deepest between 8% and 50%, the last under 10%. One tight range of 10% or less lasting five weeks also counts. The <b>pivot</b> is the high of the last pullback; the <b>last low</b> is where the pattern fails. The base code reads weeks, deepest / last pullback, number of pullbacks: “14W 22/4 3T”. The risk figure beside the last low is measured from the pivot (1 − last low ÷ pivot). A close that is already near the last low has a small distance to failure but is also far from the pivot: both figures are shown so neither is mistaken for the other.</p>
        <p><b>3. Volume.</b> Volume should shrink as the pullbacks tighten and expand on the breakout day (1.4 times the 50-day average or more here).</p>
        <p><b>4. Cautions shown on a card.</b> ${VCFL.filter(([k]) => k !== 'F').map(([, n, d]) => `“${n}”: ${d}`).join(' ')} These describe the chart. None has been shown here to raise the chance of failure.</p>
        <p><b>Quality</b> counts five checks, one point each: the last 10 days’ volume at 80% of the 50-day average or less, volume lower in the last pullback than in the first, pivot to last low 8% or less, three or more pullbacks, and no close under the 200-day average inside the base. It is a count of checks, not a chance of success.</p>
        <p><b>5. Separate from the wave count.</b> This page uses only the rules above. The NEoWave count and its research verdict are a different method and stay on the Screener and on each stock page.</p>
        <p><b>Strength rank</b> is WaveFolio’s own number: each stock’s 12-month return with the latest quarter counted double, ranked 1 to 99 against all NSE stocks here. It is not the IBD RS Rating.</p>
        <p>${VCP_NOTE}</p></details>
      <div class="note">Research tool only. Not investment advice. No return or profit is guaranteed. Always verify data and use your own judgment.</div>`;
    $('#vc-ls').addEventListener('change', (e) => { vcpSt.lens = e.target.value; draw(); });
    $('#vc-txt').addEventListener('input', (e) => { vcpSt.txt = e.target.value; draw(); });
    $('#vc-sort').addEventListener('change', (e) => { vcpSt.sort = e.target.value; draw(); });
    $$('[data-vm]').forEach((b) => b.addEventListener('click', () => { vcpSt.mode = b.dataset.vm; draw(); }));
    vcFb = fbar(vcpSt, VXK.concat(VUK), draw, VX, null, VNF);
    draw();
    if (vcpOn()) { const M = await vcpResults(), R = M && await M.load(getJson), box = $('#v4-strip'); if (box && R) { box.innerHTML = M.strip(R.rec, R.status); if (R.rec) { vcRec = new Map(); for (const e of R.rec.events) if (e.y === 'B' && ok(e.c)) { const u = uniMap.get(e.s); if (u && u.vc && Math.abs(u.vc.pv / e.pv - 1) < 0.0005) vcRec.set(e.s, e); } if (vcRec.size) draw(); } } }
  }
  // "14W 22/4 3T" in words: 14 weeks long, deepest pullback 22%, last pullback 4%, 3 pullbacks
  const vcpOn = () => !!(window.WFVcpOn && window.WFVcpOn()); let vcpMod = null; const vcpResults = () => (vcpMod = vcpMod || import('./v4/vcp-results.mjs').then((m) => { if (!document.getElementById('v4css')) { const l = document.createElement('link'); l.id = 'v4css'; l.rel = 'stylesheet'; l.href = 'v4/v4.css'; document.head.appendChild(l); } return m; }).catch((e) => { console.warn('VCP results:', e); vcpMod = null; return null; }));
  /* the five quality checks one by one. The published row holds the total and four of the inputs; the fifth, volume shrinking through the base, is what is left of the total */
  const vcChecks = (v) => { const k = [ok(v.dry) ? v.dry <= 0.8 : null, null, v.rk <= 0.08, v.dp.length >= 3, !(v.fl || '').includes('U')]; let left = v.q - k.filter((x) => x === true).length; if (left < 0 && v.dry === 0.8) { k[0] = false; left++; } if (left < 0 && v.rk === 0.08) { k[2] = false; left++; } if (left > 1 && v.dry > 0.8 && v.dry < 0.806) { k[0] = true; left--; } k[1] = v.vs !== undefined ? (ok(v.vs) ? v.vs < 1 : null) : left === 1 ? true : left === 0 ? false : null;
    return [['Volume dried up: last 10 days at 80% of the 50-day average or less', k[0], ok(v.dry) ? Math.round(v.dry * 100) + '%' : 'no volume'], ['Volume lower in the last pullback than in the first', k[1], ''], ['Pivot to last low 8% or less', k[2], pct(v.rk, 1)], ['Three or more pullbacks', k[3], String(v.dp.length)], ['Never closed under the 200-day average in this base', k[4], '']]; };
  const vcQual = (v) => `<ul class="v4-q">${vcChecks(v).map(([t, y, x]) => `<li><span class="${y ? 'pos' : y === false ? 'neg' : 'dim'}">${y ? 'Yes' : y === false ? 'No' : 'Not known'}</span> ${t}${x ? ` <span class="dim">(${x})</span>` : ''}</li>`).join('')}</ul>`;
  const vcLabel = (v) => (v.st === 'BOW' && !ok(v.bv) ? 'Breakout, volume unavailable' : vcState[v.st] || v.st);
  const vcRead = (fp) => { const m = /^(\d+)W\s+(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\s+(\d+)T$/.exec(fp || ''); return m ? `${m[1]} wk, ${m[4]} pullback${m[4] === '1' ? '' : 's'}` : (fp || '—'); };
  const vcWords = (v) => { const D = v.depths || [], p = (x) => (x * 100).toFixed(1) + '%'; return `${v.base.weeks} weeks long, ${D.length} pullback${D.length === 1 ? '' : 's'}${D.length ? `, deepest ${p(Math.max(...D))}, last ${p(D[D.length - 1])}` : ''} <span class="dim">(${esc(v.footprint)}, whole percent)</span>`; };
  const VCFL = [['U', 'Dipped below the 200-day average during this base', 'A close was below the 200-day average at some point inside this base. It can still pass all eight trend checks today.'], ['V', 'Closed under 20-day since breakout', 'Price closed under its 20-day average after the breakout.'], ['S', 'Weak close on breakout day', 'Also called a squat: the breakout day closed in the lower half of its range.'], ['X', 'Fell far more than Nifty in this base', 'The deepest pullback was over three times the fall of the Nifty 50 in the same weeks. This is not the 12-month strength rank.'], ['L', 'Loose base', 'Many pullbacks and a dip under the 200-day average, the look of a late base.'], ['T', 'Fast recovery', 'Also called a fast right side: price came back up much faster than it fell, with little time to tighten.'], ['F', 'Flat base', 'One tight range of 10% or less, five weeks or longer.']];
  const vcFlags = (fl) => VCFL.filter(([k]) => (fl || '').includes(k)).map(([k, t, d]) => `<span class="tag ${k === 'F' ? 'tag-fact' : 'tag-warn'}" title="${d}">${t}</span>`).join('');
  let wsWant = null, vcpChart = null; // section to open on the next stock page (set when a stock is opened from the VCP tab)
  // The VCP section of a stock page: daily candles with the base, each pullback and its depth, the pivot, the last low,
  // the 50/150/200-day averages and volume. Pure VCP reading; the wave count is not used here.
  function drawVcpChart() {
    const host = $('#vcpch'), head = $('#vcphead'), leg = $('#vcpleg'); if (!host || !window.LightweightCharts) return;
    if (vcpChart) { try { vcpChart.remove(); } catch { /* already gone */ } vcpChart = null; }
    const L = renderVCP.last, ttl = '<h3>Volatility contraction pattern <span class="dim small">(Mark Minervini’s method, daily candles, settled closes)</span></h3>';
    if (!L || !L.tt) { head.innerHTML = `${ttl}<div class="na">Unavailable: the method needs at least 222 daily candles.</div>`; host.hidden = true; leg.innerHTML = ''; return; }
    host.hidden = false;
    const { b, v, tt, vv } = L, n = b.length, base = v && v.base ? v.base : null, C = base ? base.contractions || [] : [], good = !!(v && v.ok);
    const recI = vcpFrozen && vcpFrozen.s === hashSym() ? b.findIndex((x) => dayOf(x.t) === vcpFrozen.d) : -1, from = Math.max(0, Math.min((base ? base.topI : n - 200) - 70, recI >= 0 ? recI - 40 : n)), T = b.map((x) => Math.floor(x.t / 1000)), dstr = (i) => dayOf(b[i].t);
    const sma = (k, i) => { if (i + 1 < k) return null; let m = 0; for (let j = i - k + 1; j <= i; j++) m += b[j].c; return m / k; };
    head.innerHTML = `${ttl}<div class="vcp-v">${toneBadge(vv[0], vv[1])}${good ? ` <span class="tag tag-calc">${vcWords(v)}</span>` : ''}${tt.all ? ' <span class="tag tag-fact">Stage 2: 8 of 8 checks</span>' : ` <span class="tag tag-warn">Not Stage 2: ${tt.pass} of ${tt.of} checks</span>`}</div><p class="muted small" style="margin:6px 0 8px">${esc(vv[2])}</p>`;
    const LW = window.LightweightCharts, ch = LW.createChart(host, { autoSize: true, layout: { background: { color: 'transparent' }, textColor: TH('--muted'), fontSize: 11 },
      grid: { vertLines: { color: TH('--grid') }, horzLines: { color: TH('--grid') } }, rightPriceScale: { borderColor: TH('--line'), scaleMargins: { top: 0.08, bottom: 0.26 } }, timeScale: { borderColor: TH('--line'), rightOffset: 6 },
      crosshair: { mode: 0 }, localization: { priceFormatter: (x) => px(x) }, handleScroll: { vertTouchDrag: false } });
    vcpChart = ch;
    const cs = ch.addCandlestickSeries({ upColor: '#22c55e', downColor: '#ef4444', borderVisible: false, wickUpColor: '#22c55e', wickDownColor: '#ef4444', priceLineVisible: false });
    cs.setData(b.slice(from).map((x, k) => ({ time: T[from + k], open: x.o, high: x.h, low: x.l, close: x.c })));
    const ln = (color, w, style = 0) => ch.addLineSeries({ color, lineWidth: w, lineStyle: style, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    for (const [k, col] of [[50, '#38bdf8'], [150, '#f59e0b'], [200, '#f87171']]) { const d = []; for (let i = from; i < n; i++) { const m = sma(k, i); if (m != null) d.push({ time: T[i], value: m }); } if (d.length) ln(col, 1).setData(d); }
    if (b.some((x) => x.v > 0)) {
      const vs = ch.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false });
      ch.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
      const inLast = (i) => C.length && i >= C[C.length - 1].hiI;
      vs.setData(b.slice(from).map((x, k) => ({ time: T[from + k], value: x.v || 0, color: inLast(from + k) ? 'rgba(167,139,250,.75)' : x.c >= x.o ? 'rgba(34,197,94,.35)' : 'rgba(239,68,68,.35)' })));
      const va = ch.addLineSeries({ priceScaleId: 'vol', color: '#94a3b8', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }), d = [];
      for (let i = from; i < n; i++) { if (i + 1 < 50) continue; let m = 0; for (let j = i - 49; j <= i; j++) m += b[j].v || 0; d.push({ time: T[i], value: m / 50 }); } va.setData(d);
    }
    const marks = [];
    C.forEach((c, k) => { if (c.loI === c.hiI) return; const a = Math.min(c.hiI, c.loI), z = Math.max(c.hiI, c.loI);
      ln('#a78bfa', 2).setData([{ time: T[a], value: a === c.hiI ? c.hi : c.lo }, { time: T[z], value: z === c.hiI ? c.hi : c.lo }]);
      marks.push({ time: T[c.loI], position: 'belowBar', color: '#a78bfa', shape: 'arrowUp', text: `${k + 1}: −${(c.depth * 100).toFixed(1)}%` }); });
    if (base) marks.push({ time: T[base.topI], position: 'aboveBar', color: TH('--ink'), shape: 'arrowDown', text: 'Base starts' });
    if (good && v.boI >= 0) marks.push({ time: T[v.boI], position: 'aboveBar', color: '#22c55e', shape: 'arrowDown', text: 'Breakout' });
    marks.sort((x, y) => x.time - y.time); if (marks.length) cs.setMarkers(marks);
    if (good) { cs.createPriceLine({ price: v.pivot, color: '#22c55e', lineWidth: 2, lineStyle: 2, axisLabelVisible: true, title: 'Pivot' }); cs.createPriceLine({ price: v.stop, color: '#ef4444', lineWidth: 2, lineStyle: 2, axisLabelVisible: true, title: 'Last low' }); }
    if (vcpFrozen && vcpFrozen.s === hashSym()) { const z = vcpFrozen, g = TH('--muted'); cs.createPriceLine({ price: z.pv, color: g, lineWidth: 2, lineStyle: 3, axisLabelVisible: true, title: 'Pivot then' }); cs.createPriceLine({ price: z.lo, color: g, lineWidth: 2, lineStyle: 3, axisLabelVisible: true, title: 'Last low then' }); const k = b.findIndex((x) => dayOf(x.t) === z.d); if (k >= from) { marks.push({ time: T[k], position: 'aboveBar', color: g, shape: 'circle', text: 'Recorded' }); marks.sort((x, y) => x.time - y.time); cs.setMarkers(marks); } }
    ch.timeScale().fitContent();
    const pc = (x, d = 0) => (ok(x) ? (x * 100).toFixed(d) + '%' : '—');
    leg.innerHTML = `<div class="vcp-key small"><span><i style="background:#a78bfa"></i>Pullbacks, numbered, with depth</span><span><i style="background:#22c55e"></i>Pivot</span><span><i style="background:#ef4444"></i>Last low</span><span><i style="background:#38bdf8"></i>50-day</span><span><i style="background:#f59e0b"></i>150-day</span><span><i style="background:#f87171"></i>200-day average</span><span><i style="background:#94a3b8"></i>50-day average volume</span><span><i style="background:rgba(167,139,250,.75)"></i>Volume in the final range</span></div>
      ${good ? `<div class="vcp-nums">${[['Pivot', px(v.pivot), 'The top of the last, tightest pullback'], ['Last low', px(v.stop), 'The pattern fails below it'], ['Pivot to last low', pc(v.risk, 1), v.risk > 0.08 ? 'Wider than the method’s roughly 8% limit' : 'Within the method’s roughly 8% limit'], ['Price vs pivot', spct(v.dist), esc(v.label)], ['Volume, last 10 days', ok(v.dry) ? pc(v.dry) + ' of 50-day' : '—', ok(v.dry) ? (v.dry <= 0.8 ? 'Dried up' : 'Not dried up') : 'No volume data'], ['Volume, final range', ok(v.volLast) ? pc(v.volLast) + ' of base' : '—', ok(v.volLast) ? (v.volLast <= 0.85 ? 'Quiet' : 'Not quiet yet') : '']].map(([l, x, d]) => `<div><span>${l}</span><b>${x}</b><i class="small dim">${d}</i></div>`).join('')}</div>` : ''}
      ${C.length ? `<div class="tablewrap flat" style="margin-top:10px"><table class="scr coh"><thead><tr><th>Pullback</th><th>From</th><th>To</th><th class="n">High</th><th class="n">Low</th><th class="n">Depth</th><th class="n">Against the one before</th></tr></thead><tbody>${C.map((c, k) => `<tr><td>${k + 1}${c.tight ? ' <span class="dim small">tight range</span>' : ''}</td><td class="muted">${dstr(c.hiI)}</td><td class="muted">${dstr(c.loI)}</td><td class="n">${px(c.hi)}</td><td class="n">${px(c.lo)}</td><td class="n"><b>${pc(c.depth, 1)}</b></td><td class="n ${k && c.depth <= C[k - 1].depth ? 'pos' : k ? 'neg' : ''}">${k ? (c.depth <= C[k - 1].depth ? 'Smaller' : 'Larger') : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small" style="margin:8px 0 0">No base was found in the last 65 weeks, so there are no pullbacks to mark. The chart shows price against its 50, 150 and 200-day averages.</p>'}
      ${v && !v.ok && v.why && v.why.length ? `<div class="note" style="margin-top:10px"><b>Why this is not a valid base:</b> ${esc(v.why.join('; '))}.</div>` : ''}
      ${good && v.notes && v.notes.length ? `<ul class="ul small" style="margin:10px 0 0">${v.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <p class="dim small" style="margin:10px 0 0">A pattern read from closing data, not a back-tested signal and not investment advice. The rules are Mark Minervini’s, stated here in WaveFolio’s own words. The wave count is a separate method and is not used in this section.</p>`;
    try { fitTables(); } catch { /* layout helper */ }
  }
  // the recorded VCP setups of this stock, and the levels of one record drawn as they were on its day
  async function vcpStock(sym) { const box = $('#vcph'); if (!box || !vcpOn()) return; const M = await vcpResults(); if (!M || !box.isConnected) return; const { rec } = await M.load(getJson); if (!box.isConnected) return; const want = hashParts().q.get('vr'), e = rec && want ? rec.events.find((x) => x.id === want) : null; box.innerHTML = M.stockBlock(rec, sym, esc, e ? want : null); box.classList.add('v4-stk');
    if (e) { const h = $('#vcphead'); vcpFrozen = e; if (vcpChart && $('#vcpch') && !$('#vcpch').hidden) drawVcpChart(); if (h) h.insertAdjacentHTML('afterbegin', `<div class="note" id="v4-fz"><b>Showing the record of ${esc(dShort(e.d) + ' ' + e.d.slice(0, 4))}.</b> Dashed grey lines are the pivot (₹${px(e.pv)}) and last low (₹${px(e.lo)}) written down that day. Everything else on the chart is today’s reading. <a href="#v4-want" data-v4go>See the record</a></div>`); const g = $('[data-v4go]'); if (g) g.onclick = (ev) => { ev.preventDefault(); const w = $('#v4-want'); if (w) w.scrollIntoView({ block: 'start' }); }; } else if (want) box.insertAdjacentHTML('afterbegin', '<div class="note warn"><b>That record was not found.</b> The link may be from a test copy.</div>'); }
  let vcpFrozen = null; // the VCP record a link asked for
  let vcpNow = null; // pivot and last low of the stock on screen, drawn on the daily chart
  function renderVCP(sym, A, u) {
    vcpNow = null; renderVCP.last = null; const el = $('#vcpc'); if (!el || !VC) return;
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
      : v.state === 'PIV' ? ['Valid VCP, at the pivot', 'bull', `Stage 2 and a ${v.n}-pullback base. The pattern is confirmed only if price closes above ₹${px(v.pivot)}; it fails below ₹${px(v.stop)}.`]
      : v.state === 'BO' ? ['VCP broken out on volume', 'bull', `Price closed above the pivot at ₹${px(v.pivot)} on ${num(v.boVol, 1)} times average volume. It fails if price falls back below ₹${px(v.stop)}.`]
      : v.state === 'BOW' ? [ok(v.boVol) ? 'VCP broken out, volume below 1.4×' : 'VCP broken out, volume unavailable', 'watch', ok(v.boVol) ? `Price closed above the pivot at ₹${px(v.pivot)} but volume was under 1.4 times average. Volume can arrive a day or two later.` : `Price closed above the pivot at ₹${px(v.pivot)}. Volume for that day is unavailable, so it cannot be confirmed.`]
      : v.state === 'EXT' ? ['VCP extended', 'watch', `Price is already ${spct(v.dist, 1)} past the pivot at ₹${px(v.pivot)}. Late for this pattern.`]
      : ['VCP forming', 'neutral', `Stage 2 and a tightening base, but price is still ${pct(-v.dist, 1)} below the pivot at ₹${px(v.pivot)}.`];
    const mark = (t) => (t.ok === true ? '<span class="pos">✓</span>' : t.ok === false ? '<span class="neg">✗</span>' : '<span class="dim">?</span>');
    const base = v && v.ok ? `
      <table class="levels"><tr><td>Base</td><td>${esc(v.footprint)} <span class="dim small">(${v.base.weeks} weeks, ${v.n} pullback${v.n > 1 ? 's' : ''})</span></td></tr>
      <tr><td>Pullbacks, oldest to latest</td><td>${v.depths.map((d) => pct(d, 1)).join(' → ')}</td></tr>
      <tr><td>State</td><td>${esc(v.label)}</td></tr>
      <tr><td>Pivot (high of the last pullback)</td><td>₹${px(v.pivot)} <span class="dim small">price is ${spct(v.dist, 1)} from it</span></td></tr>
      <tr><td>Last low (pattern fails below)</td><td>₹${px(v.stop)}</td></tr>
      <tr><td>Pivot to last low</td><td class="${v.risk > 0.08 ? 'neg' : ''}">${pct(v.risk, 1)}</td></tr>
      ${ok(v.boVol) ? `<tr><td>Breakout-day volume</td><td>${num(v.boVol, 1)} × the 50-day average</td></tr>` : ''}
      </table>
      ${v.notes.length ? `<ul class="vc-n">${v.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <p class="small" style="margin:8px 0 2px"><b>Quality ${v.quality} of 5</b></p>${vcQual({ dry: v.dry, vs: v.volShrink, rk: v.risk, dp: v.depths, q: v.quality, fl: v.u200 ? 'U' : '' })}<p class="dim small" style="margin:6px 0 0">The pivot and last low are drawn on the daily chart in violet.</p>`
      : `<div class="na">No contraction base on the daily chart${v && v.why && v.why.length ? ': ' + esc(v.why.slice(0, 2).join('; ')) : v ? '' : ': the high is too recent for a base (under 3 weeks) or there is too little history'}.</div>`;
    el.innerHTML = `${head}
      <div class="vc-fit">${toneBadge(vv[0], vv[1])} <span class="tag tag-calc">Calculated</span><p>${esc(vv[2])}</p></div>
      <div class="vc-2"><div><h4>Trend template: ${tt.pass} of ${tt.of}</h4>
        <table class="levels vc-tt">${tt.tests.map((t) => `<tr><td>${mark(t)} ${esc(t.name)}<span class="dim small vc-d">${esc(t.detail)}</span></td></tr>`).join('')}</table></div>
        <div><h4>Contraction base</h4>${base}</div></div>
      <p class="dim small" style="margin:10px 0 0">${VCP_NOTE} Volume figures depend on Yahoo Finance’s NSE volume, which leaves out BSE trades. <a href="#/vcp">All stocks on the VCP page</a></p>
      ${['ALIGN', 'LATE', 'CONF', 'VCP', 'TREND', 'EARLY'].includes(fit.code) ? `<p class="dim small vc-side"><b>Separate note, wave count:</b> ${esc(fit.text)} This comparison is WaveFolio’s own and does not change either result.</p>` : ''}`;
    renderVCP.last = { b, v, tt, vv, sym }; if (view.tab === 'vcp') { drawVcpChart(); if (view.A) wsSay('vcp', sym, view.A); }
    if (!renderVCP.ix && !renderVCP.tried) { renderVCP.tried = 1; fetch('/api/chart?s=' + encodeURIComponent('^NSEI') + '&i=1d').then((r) => r.json()).then((j) => { if (j && j.bars && j.bars.length > 200) { renderVCP.ix = j.bars; if ($('#vcpc') && cleanSym(decodeURIComponent(location.hash.replace(/^#\/?s\//, ''))) === sym) { const keep = vcpNow; renderVCP(sym, A, u); vcpNow = vcpNow || keep; } } }).catch(() => {}); }
  }

  // ---------- EMA Radar ----------
  const EM = window.EMAR;
  let emaData = null, emaSig = null;
  const emaLoad = () => emaData ? Promise.resolve(emaData) : fetch('data/ema.json').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => (emaData = j && j.rows && Object.keys(j.rows).length ? j : { rows: {}, missing: true }));
  const emaSigLoad = () => emaSig ? Promise.resolve(emaSig) : fetch('data/ema-signals.json').then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => (emaSig = j && Array.isArray(j.sig) ? j : { sig: [], started: null, lost: !j }));
  const emaOf = (s) => { const a = emaData && emaData.rows[s]; if (!a) return null; const o = {}; EM.TFS.forEach((tf, i) => { o[tf] = EM.PERIODS.map((n, k) => EM.unpack(a[i][k], n, tf)); }); return o; };
  const EMA_DEF = { tfs: ['1wk'], ns: [100], pct: EM.DEF.pct, atr: EM.DEF.atr, nearOnly: true, sort: 'comp', top: 10, txt: '', scan: '' };
  // Settings and scans saved before the shared filter drawer used one key per filter. They are converted here, so nothing saved is lost.
  function emaNorm(st) {
    const o = Object.assign({}, st || {}), cf = JSON.parse(JSON.stringify(o.cf || {})), put = (k, c) => { if (!cf[k]) cf[k] = c; }, set = (v) => v != null && v !== '' && v !== 'any', n = (v) => v !== '' && v != null && isFinite(+v);
    if (set(o.grp)) put('st', { vals: [String(o.grp)] }); if (set(o.pos)) put('pos', { vals: [String(o.pos)] }); if (set(o.slope)) put('slope', { vals: [String(o.slope)] });
    if (set(o.wdir)) put('wdir', { vals: [String(o.wdir)] }); if (set(o.wave)) put('wave', { vals: [String(o.wave)] }); if (set(o.coh)) put('coh', { vals: [String(o.coh)] });
    if (set(o.liq) && n(o.liq)) put('liq', { vals: ['0', '1', '2'].slice(0, +o.liq + 1) });
    if (o.vol) put('vr', { op: 'ge', a: 1.3 }); if (n(o.minAdv)) put('adv', { op: 'ge', a: +o.minAdv }); if (n(o.minQ)) put('q', { op: 'ge', a: +o.minQ }); if (n(o.minT)) put('touches', { op: 'ge', a: +o.minT });
    ['grp', 'pos', 'slope', 'wdir', 'wave', 'coh', 'liq', 'vol', 'minAdv', 'minQ', 'minT', '_rows', 'cf'].forEach((k) => delete o[k]);
    const r = Object.assign({}, EMA_DEF, o); r.tfs = (r.tfs || ['1wk']).slice(); r.ns = (r.ns || [100]).slice(); r.cf = cf; return r;
  }
  let emaSt = emaNorm(store.get('emaSt', {}));
  const EMA_GRP = { any: null, support: ['AA', 'TA'], bounce: ['BO'], reclaim: ['RB', 'RU'], resist: ['AB', 'TB', 'BR'], breakdown: ['BK'], consol: ['CO'], conflict: ['SC'], aboveFar: ['FA'], belowFar: ['FB'] };
  const EMA_GRPN = { any: 'Any state', support: 'Testing or approaching from above', bounce: 'Bounced from EMA', reclaim: 'Reclaimed EMA', resist: 'Testing or rejecting from below', breakdown: 'Breaking below EMA', consol: 'Consolidating around EMA', conflict: 'EMA slope conflict', aboveFar: 'Above EMA, not near', belowFar: 'Below EMA, not near' };
  const EMA_PRESETS = [
    ['Near 200-day EMA', { tfs: ['1d'], ns: [200] }], ['Near 100-week EMA', { tfs: ['1wk'], ns: [100] }], ['Near 21-month EMA', { tfs: ['1mo'], ns: [21] }], ['Near 50-month EMA', { tfs: ['1mo'], ns: [50] }],
    ['Reclaiming 50-week EMA', { tfs: ['1wk'], ns: [50], grp: 'reclaim', nearOnly: false }], ['Bounced from 200-day EMA', { tfs: ['1d'], ns: [200], grp: 'bounce', nearOnly: false }],
    ['Breaking below 21-month EMA', { tfs: ['1mo'], ns: [21], grp: 'breakdown', nearOnly: false }], ['Above rising 100-week EMA', { tfs: ['1wk'], ns: [100], pos: 'above', slope: 'rising', nearOnly: false, sort: 'dist' }],
    ['Multi-timeframe confluence', { tfs: ['1d', '1wk', '1mo'], ns: [21, 50, 100, 200], sort: 'conf' }],
  ];
  const slopeW = (x) => (x.sl === 1 ? 'rising' : x.sl === -1 ? 'falling' : 'flat');
  const emaName = (x) => `${x.n}-${EM.TFU[x.tf]} EMA`;
  const waveDir = (w) => (!w || !w.c || w.c === 'NONE' || w.c === 'DONE' ? 0 : w.c === 'IMP' ? 0 : w.dr === 'bullish' || w.c === 'BUY' ? 1 : w.dr === 'bearish' ? -1 : 0);
  const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
  // Visible ranking components, each 0 to 100 (null = not available). Liquidity caps the overall priority.
  function emaScore(x, u, conf, hist) {
    const w = u[TFKEY[x.tf]], wd = waveDir(w), bullCtx = x.side === 1, lq = EM.liq(u.adv);
    const c = {
      prox: clamp(100 * (1 - Math.abs(x.dist) / 6)), atr: clamp(100 * (1 - x.atrd / 3)),
      slope: clamp(50 + (bullCtx ? 1 : -1) * x.slopeA * 40), vol: ok(x.vr) ? clamp(x.vr * 50) : null, conf: conf ? conf.score : 0,
      wave: !w || !w.c || w.c === 'NONE' ? null : wd === (bullCtx ? 1 : -1) ? (w.cf === 'H' ? 90 : w.cf === 'M' ? 72 : 55) : wd === 0 ? 40 : 15,
      fund: ok(u.q) ? clamp(u.q) : null, liq: lq.score, regime: universe.regime ? (universe.regime === 'U' ? (bullCtx ? 80 : 35) : universe.regime === 'D' ? (bullCtx ? 30 : 75) : 50) : null, hist: hist ?? null,
    };
    const W = { prox: 1, atr: 1.5, slope: 1, vol: 0.75, conf: 1, wave: 1.5, fund: 1.25, liq: 1.25, regime: 0.5, hist: 1 };
    let s = 0, n = 0; for (const k in W) if (c[k] != null) { s += c[k] * W[k]; n += W[k]; }
    c.total = n ? Math.round(s / n) : null;
    c.pri = c.liq != null && c.liq < 45 ? 'Low (research-only: thin trading)' : c.liq == null ? 'Low (liquidity unknown)' : c.total >= 68 ? 'High' : c.total >= 52 ? 'Medium' : 'Low';
    return c;
  }
  const EMA_COMP = [['prox', 'EMA proximity (%)'], ['atr', 'ATR-normalised proximity'], ['slope', 'EMA slope'], ['vol', 'Volume confirmation'], ['conf', 'Multi-timeframe confluence'], ['wave', 'NeoWave alignment'], ['fund', 'Fundamentals'], ['liq', 'Liquidity'], ['regime', 'Market-regime fit'], ['hist', 'Historical cohort reliability']];
  function emaClass(x, u) {
    const lq = EM.liq(u.adv), wd = waveDir(u[TFKEY[x.tf]]), q = u.q, sup = ['AA', 'TA'].includes(x.st), bnc = ['BO', 'RB', 'RU'].includes(x.st), res = ['AB', 'TB', 'BR'].includes(x.st);
    if (!x.ok) return ['Insufficient evidence', 'neutral'];
    if (lq.i < 0 || lq.i >= 2) return ['Research-only due to liquidity', 'neutral'];
    if (x.st === 'BK') return ['EMA breakdown risk', 'bear'];
    if ((sup || bnc) && wd === 1) return ['EMA + NeoWave alignment', 'bull'];
    if ((sup || bnc) && ok(q) && q < 40) return ['Technical opportunity but weak fundamentals', 'watch'];
    if (sup && ok(q) && q >= 70) return ['Strong fundamentals but unconfirmed technical setup', 'watch'];
    if (bnc && ok(q) && q >= 70) return ['EMA + fundamentals alignment', 'bull'];
    if (bnc) return ['EMA bounce developing', 'watch'];
    if (sup) return ['EMA support watch', 'watch'];
    if (res) return ['EMA resistance watch', 'bear'];
    return ['Insufficient evidence', 'neutral'];
  }
  // Resolved-outcome tally of EMA ledger records
  function emaTally(recs) {
    const t = { n: recs.length, T: 0, I: 0, N: 0, pend: 0 };
    for (const r of recs) { if (r.o === 'T') t.T++; else if (r.o === 'I') t.I++; else if (r.o === 'N') t.N++; else t.pend++; }
    t.res = t.T + t.I; t.acc = t.res ? t.T / t.res : null; t.label = EM.sample(t.res); return t;
  }
  // setups whose monthly input was weekly candles say nothing about the averages, so they do not feed a reliability figure; without the second reading the whole log is used, as before
  let emaGoodL = null, emaGoodOf = null; const emaGood = () => { if (!secondNow || !emaSig) return (emaSig && emaSig.sig) || []; if (emaGoodOf !== emaSig) { emaGoodOf = emaSig; emaGoodL = emaSig.sig.filter((r) => { const a = secondNow.of(r, true, emaSig.asOf); return a.include && a.usable; }); } return emaGoodL; };
  const histScore = (x, u) => { if (!emaSig || !emaSig.sig.length) return null; const ci = EM.cohort(u.mc), tk = { '1d': 'D', '1wk': 'W', '1mo': 'M' }[x.tf]; const t = emaTally(emaGood().filter((r) => r.tf === tk && r.n === x.n && EM.cohort(r.mc) === ci)); return t.res >= 20 ? Math.round(t.acc * 100) : null; };
  const cohBadge = (u) => { const i = EM.cohort(u.mc); return i < 0 ? '<span class="tag tag-fact">Cap unknown</span>' : `<span class="tag tag-fact" title="Market-cap cohort">${EM.COHORTS[i][2]}</span>`; };
  // company earnings category (public/profit.js). Unknown and not-yet-classified are said in words, never shown as a loss or a pass.
  const pfBadge = (u) => { const c = u && u.pfc, C = WFProfit.CATS[c]; if (!C) return '<span class="tag tag-warn" title="The earnings category is worked out at the daily refresh. Until then only the legacy rule (trailing PE above 0) applies.">Earnings not classified yet</span>';
    const extra = c === 'LR' && ok(u.plr) ? ` (${num(u.plr, 1)}% narrower)` : c === 'LI' && ok(u.plr) ? ` (${num(-u.plr, 1)}% wider)` : (c === 'GR' || c === 'DE') && ok(u.pch) ? ` (${u.pch > 0 ? '+' : '−'}${num(Math.abs(u.pch), 1)}%)` : '';
    const el = WFProfit.coreEligible(u);
    return `<span class="tag ${el[0] ? 'tag-fact' : 'tag-warn'}" title="Company earnings: sign and direction from the data provider's statements${u.pas ? ', latest period ' + esc(u.pas) : ''}. Not checked against exchange filings.${el[0] ? '' : ' ' + esc(el[1]) + '.'}">${esc(C[0])}${extra}${el[0] || !C[2] ? '' : ' · not core'}</span>`; };
  const liqBadge = (u) => { const l = EM.liq(u.adv); return `<span class="tag ${l.i >= 2 || l.i < 0 ? 'tag-warn' : 'tag-fact'}" title="Average daily traded value, 20 sessions${ok(u.adv) ? ': ₹' + num(u.adv, 2) + ' Cr' : ''}">${l.label} liquidity</span>`; };

  // ---------- shared filter box: the same market-cap, liquidity, status and score filters on every list page ----------
  const WFS = window.WFScore;
  const UF = { // [label, options, test(universe row, value)]
    grp: ['Universe', [['', 'All stocks'], ['core', 'Core investable'], ['multi', 'Multibagger research'], ['micro', 'Microcap']], (u, v) => !!EM.group(u.mc, u.adv)[v]],
    coh: ['Market-cap band', () => [['', 'Any size']].concat(EM.COHORTS.map((c, i) => [String(i), c[2]])), (u, v) => EM.cohort(u.mc) === +v],
    liq: ['Liquidity', [['', 'Any'], ['0', 'High'], ['1', 'Medium or better'], ['2', 'Low or better'], ['v', 'Very low only']], (u, v) => { const i = EM.liq(u.adv).i; return v === 'v' ? i === 3 : i >= 0 && i <= +v; }],
    ver: ['Research status', [['', 'Any'], ['CONF', 'Confirmed bullish'], ['BULL', 'Any bullish'], ['BEAR', 'Bearish'], ['NONE', 'No tracked setup']], (u, v) => { const c = u.v && u.v.c; return v === 'BULL' ? c === 'CONF' || c === 'DEV' : v === 'NONE' ? !WFS.TRACK[c] : c === v; }],
    q: ['Fundamentals score', [['', 'Any'], ['50', '50 or more'], ['70', '70 or more']], (u, v) => ok(u.q) && u.q >= +v],
    // company earnings lens (public/profit.js): sign and trajectory from the provider's statements; unknown is never a pass
    pl: ['Company earnings', () => [['', 'All companies']].concat(WFProfit.LENSES.filter(([k]) => k !== 'all')), (u, v) => WFProfit.inLens(u, v)],
  };
  // A filter value is '' (any), one value, or a list of values (any of them: OR inside one field, AND across fields).
  const fvals = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const fpass = (st, keys, it, extra = {}) => keys.every((k) => { const vs = fvals(st.f && st.f[k]); if (!vs.length) return true; return !!it && vs.some((v) => !!(extra[k] || UF[k])[2](it, v)); });
  // Column filters for a plain table: the same funnel menu, chips and rules as the Screener and the signal log (colfilter.js).
  // st.cf holds the conditions and st.csort the header sort, so both survive a redraw and a visit to another page in the session.
  // fields every setup list can offer. u: the published row; w: the wave count of the chart in question
  const CFO = [['H', 'High'], ['M', 'Medium'], ['L', 'Low'], ['', 'Not graded']], csOf = (w) => (w && w.cs ? String(w.cs).toLowerCase() : '');
  const waveFields = (uOf, wOf, all) => ({
    vcs: { label: 'Confirmation', type: 'cat', group: 'Wave count', options: () => [...new Set(all().map((r) => csOf(wOf(r))))].sort().map((v) => [v, v ? v[0].toUpperCase() + v.slice(1) : 'None']), get: (r) => csOf(wOf(r)) },
    vm: { label: 'Wave method', type: 'cat', group: 'Wave count', options: [['N', 'NEoWave'], ['E', 'Elliott'], ['', 'No count']], get: (r) => { const w = wOf(r); return w && w.c !== 'NONE' ? (w.m === 'E' ? 'E' : 'N') : ''; } },
    n_sl: numF('Short legs', 'Wave count', (r) => { const w = wOf(r); return w && w.c !== 'NONE' ? w.sl || 0 : null; }, { eg: '0', defOp: 'le', missing: 'No count', help: 'Legs of the count that last only a few candles.' }),
    vsec: { label: 'Sector', type: 'text', group: 'Stock', get: (r) => uOf(r).sec || '', eg: 'Industrials', help: 'Provider classification, collected from 29 Dec 2026. Empty = not recorded yet.' } });
  const slim = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v.options === 'function' ? { ...v, options: v.options() } : v]));
  const wcells = { vcs: (w) => { const c = csOf(w); return c ? esc(c[0].toUpperCase() + c.slice(1)) : '<span class="dim">—</span>'; }, vm: (w) => (w && w.c !== 'NONE' ? (w.m === 'E' ? 'Elliott' : 'NEoWave') : '<span class="dim">—</span>'), n_sl: (w) => (w && w.c !== 'NONE' ? w.sl || 0 : '<span class="dim">—</span>'), vsec: (u) => (u.sec ? esc(u.sec) : '<span class="dim">Not recorded</span>') };
  const VERO = [['CONF', 'Confirmed bullish structure'], ['DEV', 'Bullish setup developing'], ['BEAR', 'Bearish structure']], PFO = () => Object.entries(WFProfit.CATS).map(([k, c]) => [k, c[0]]).concat([['NA', 'Not classified yet']]);
  function colKit(st, fields, noun, redraw, baseRows) {
    st.cf = st.cf || {};
    const cfg = { fields, state: st.cf, sort: st.csort || null, noun, rows: baseRows || (() => []), onChange: () => { saveSt(st); redraw(); }, onSort: () => { st.csort = cfg.sort; saveSt(st); redraw(); } };
    const cmp = (g, dir) => (a, b) => { const va = g(a), vb = g(b), na = va == null || va === '', nb = vb == null || vb === ''; if (na && nb) return 0; if (na) return 1; if (nb) return -1; return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir; };
    return { cfg, head: (cols) => cols.map(([k, t, n], i) => (fields[k] ? CF.th(cfg, k, t, { num: n, fx: i === 0 }) : `<th scope="col" class="${n ? 'n' : ''}">${esc(t)}</th>`)).join(''),
      filter: (rows) => CF.core.apply(rows, fields, st.cf), sorted: (rows, tie) => (cfg.sort && fields[cfg.sort.key] ? rows.slice().sort((a, b) => cmp(fields[cfg.sort.key].sortv || fields[cfg.sort.key].get, cfg.sort.asc ? 1 : -1)(a, b) || (tie ? tie(a, b) : 0)) : rows),
      chips: () => CF.chips(cfg), bind: (...hosts) => hosts.forEach((h) => h && CF.bind(h, cfg)), count: () => Object.keys(st.cf).length };
  }
  const nfPass = (st, nf, list) => (st.cf && Object.keys(st.cf).length ? CF.core.apply(list, nf, st.cf) : list);
  // Filter bar for card-first pages: a "Filters (n)" button that opens the searchable drawer, and removable chips.
  function fbar(st, keys, onChange, extra = {}, before, nf = null, pre = '') {
    st.f = st.f || {}; if (nf) st.cf = st.cf || {};
    const fields = {}, state = {};
    keys.forEach((k) => { const d = extra[k] || UF[k], opts = (typeof d[1] === 'function' ? d[1]() : d[1]).filter(([v]) => v !== ''); fields[k] = { label: d[0], type: 'cat', group: UF[k] && !extra[k] ? 'Stock' : 'This page', options: opts, get: () => '', match: () => true }; });
    if (nf) Object.keys(nf).forEach((k) => { fields[pre + k] = nf[k]; }); // number, text and date fields with the full operator menu; their conditions live in st.cf and the page applies them with nfPass
    const load = () => { Object.keys(state).forEach((k) => delete state[k]); keys.forEach((k) => { const vs = fvals(st.f[k]).map(String); if (vs.length) state[k] = { vals: vs }; }); if (nf) Object.keys(nf).forEach((k) => { if (st.cf[k]) state[pre + k] = st.cf[k]; }); };
    const cfg = { fields, state, sort: null, noun: 'results', onSort: () => {}, onChange: () => { keys.forEach((k) => { const vs = state[k] ? state[k].vals : []; st.f[k] = vs.length > 1 ? vs.slice() : vs[0] || ''; }); if (nf) Object.keys(nf).forEach((k) => { if (state[pre + k]) st.cf[k] = state[pre + k]; else delete st.cf[k]; }); saveSt(st); paint(); onChange(); } };
    const old = $('#fb'); if (old) { if (old.nextElementSibling && old.nextElementSibling.classList.contains('fv')) old.nextElementSibling.remove(); old.remove(); }
    const box = document.createElement('div'); box.className = 'fbar2'; box.id = 'fb';
    const paint = () => { load(); const n = Object.keys(state).length; box.innerHTML = `<button class="btn sm fb-open" type="button" data-drawer aria-haspopup="dialog">${CF.ICON.funnel} Filters (${n})</button>${CF.chips(cfg)}`; };
    CF.bind(box, cfg);
    if (before) before.before(box); else { const hb = $('.hbar', app) || app.firstElementChild; hb.after(box); }
    paint(); if (st.pk) viewsBox(box, st);
    return { paint };
  }
  // named views of one page (filters, sort, layout), kept in this browser only
  function viewsBox(box, st) {
    const d = document.createElement('details'); d.className = 'cf-cols fv'; const all = () => { const o = store.get('views.' + st.pk, {}); return o && typeof o === 'object' ? o : {}; };
    const fill = () => { const V = all(), n = Object.keys(V); d.innerHTML = `<summary class="btn sm">Saved views (${n.length})</summary><div class="cf-colp"><label style="display:block">Name<input type="text" data-vn maxlength="40" style="width:100%"></label><button class="btn sm" type="button" data-vs>Save this view</button>${n.map((k) => `<div style="display:flex;gap:6px"><button class="btn sm" type="button" data-vl="${esc(k)}" style="flex:1;text-align:left">${esc(k)}</button><button class="btn sm" type="button" data-vx="${esc(k)}" aria-label="Delete view ${esc(k)}">✕</button></div>`).join('')}<button class="btn sm" type="button" data-vd>Restore page defaults</button><span class="dim small">Kept in this browser only.</span></div>`; };
    fill(); box.after(d);
    d.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const V = all();
      if (b.dataset.vs != null) { const nm = d.querySelector('[data-vn]').value.trim(); if (!nm) { d.querySelector('[data-vn]').focus(); return; } const o = {}; [...KEEP, ...(st.kx || [])].forEach((k) => { if (st[k] !== undefined) o[k] = JSON.parse(JSON.stringify(st[k])); }); V[nm] = o; store.set('views.' + st.pk, V); fill(); d.open = true; }
      else if (b.dataset.vl != null) { const o = V[b.dataset.vl]; if (!o) return; resetSt(st); Object.assign(st, JSON.parse(JSON.stringify(o))); saveSt(st); route(); }
      else if (b.dataset.vx != null) { delete V[b.dataset.vx]; store.set('views.' + st.pk, V); fill(); d.open = true; }
      else if (b.dataset.vd != null) { resetSt(st); route(); } });
  }

  // ---------- Top setups: the strongest current research setups, ranked by a score whose parts are all shown ----------
  const topSt = keepSt('top', { dir: 1, n: 10, mode: 'cards', f: { grp: 'core', pl: 'core', nrr: '1' } }); // default: reward must cover the assumed slippage and charges
  let topL = null;
  let topTools = null; // the reader's own choice, kept while the page redraws itself
  async function topPage() {
    app.innerHTML = '<div class="loading">Ranking setups…</div>';
    await uniReady; document.title = 'Top setups · WaveFolio';
    const base = (universe.stocks || []).map((u) => ({ u, x: WFS.setup(u) })).filter((o) => o.x);
    const dates = base.map((o) => o.u.d).filter(Boolean).sort(), pd = dates.length ? dates[dates.length - 1] : null;
    const CFN = { H: 'High', M: 'Medium', L: 'Low' };
    const X = {
      st: ['Status', [['', 'Confirmed and developing'], ['c', 'Confirmed only']], (o) => o.u.v.c !== 'DEV'],
      cf: ['Count confidence', [['', 'Any'], ['H', 'High only'], ['M', 'Medium or better']], (o, v) => (v === 'H' ? o.x.cf === 'H' : o.x.cf === 'H' || o.x.cf === 'M')],
      mth: ['Wave method', [['', 'Any'], ['N', 'NEoWave counts only']], (o) => o.x.w.m === 'N'],
      tf: ['Driving chart', [['', 'Any'], ['D', 'Daily'], ['W', 'Weekly'], ['M', 'Monthly']], (o, v) => o.x.tf === v],
      rr: ['Reward to risk, gross (before costs)', [['', 'Any'], ['1', '1 or more'], ['2', '2 or more'], ['3', '3 or more']], (o, v) => ok(o.x.rr) && o.x.rr >= +v],
      nrr: ['Reward to risk, net (after your slippage and charges)', [['', 'Any'], ['1', '1 or more'], ['2', '2 or more'], ['3', '3 or more']], (o, v) => { const n = netOf(o); return !!n && ok(n.net) && n.net >= +v; }],
      lv: ['Levels', [['', 'Only with valid levels'], ['all', 'Include setups without levels']], () => true],
      vcp: ['VCP base', [['', 'Any'], ['y', 'Also has a VCP base in Stage 2']], (o) => !!(o.u.vc && o.u.tt && o.u.tt.a)],
    };
    const PS = Object.assign({ slip: 0.2, cost: 0.25 }, store.get('possize', {})); // the same slippage and charges the position calculator uses
    const netOf = (o) => (o.x.lv ? WFS.net(o.u.p, o.x.inv, o.x.t1, +PS.slip, +PS.cost) : null);
    const f2 = (v) => (ok(v) ? Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
    const UK = ['grp', 'pl', 'coh', 'liq', 'q'], XK = ['st', 'cf', 'mth', 'tf', 'rr', 'nrr', 'lv', 'vcp'];
    const d8 = (a, b) => (ok(a) && ok(b) && b ? +((a - b) / b * 100).toFixed(8) : null);
    const TNF = { n_sc: numF('Setup score', 'Numbers', (o) => o.x.t, { eg: '60', defOp: 'ge' }), n_rr: numF('Reward to risk, gross', 'Numbers', (o) => (ok(o.x.rr) ? o.x.rr : null), { eg: '2', defOp: 'ge', missing: 'No valid levels' }),
      n_nrr: numF('Reward to risk, net', 'Numbers', (o) => { const n = netOf(o); return n && ok(n.net) ? n.net : null; }, { eg: '1.5', defOp: 'ge', missing: 'No valid levels', help: 'After the slippage and charges set in the position calculator.' }),
      n_p: numF('Close price', 'Numbers', (o) => (ok(o.u.p) ? o.u.p : null), { unit: '₹', eg: '500' }), n_mc: numF('Market cap', 'Numbers', (o) => (ok(o.u.mc) && o.u.mc > 0 ? o.u.mc : null), { unit: '₹ Cr', eg: '5,000', defOp: 'ge', missing: 'Unknown' }),
      n_adv: numF('Traded value a day', 'Numbers', (o) => (ok(o.u.adv) ? o.u.adv : null), { unit: '₹ Cr', eg: '5', defOp: 'ge', missing: 'Unknown', help: 'Average of the last 20 sessions.' }),
      n_inv: numF('Invalidation from close', 'Numbers', (o) => (o.x.lv ? d8(o.x.inv, o.u.p) : null), { unit: '%', eg: '-5', missing: 'No valid levels', help: 'Negative for a bullish setup: the invalidation is below the close.' }),
      s: { label: 'Stock', type: 'text', group: 'Stock', get: (o) => o.u.s, alt: (o) => o.u.n, eg: 'RELIANCE' },
      n_t1: numF('Target 1 from close', 'Numbers', (o) => (o.x.lv ? d8(o.x.t1, o.u.p) : null), { unit: '%', eg: '10', defOp: 'ge', missing: 'No valid levels' }), n_q: numF('Fundamental quality', 'Numbers', (o) => (ok(o.u.q) ? o.u.q : null), { eg: '60', defOp: 'ge', missing: 'Not rated' }) };
    Object.assign(TNF, slim({ ...waveFields((o) => o.u, (o) => o.x.w, () => base), vst: { label: 'Research status', type: 'cat', group: 'Setup', options: VERO, get: (o) => o.u.v.c }, vtf: { label: 'Driving chart', type: 'cat', group: 'Setup', options: [['D', 'Daily'], ['W', 'Weekly'], ['M', 'Monthly']], get: (o) => o.x.tf }, vcf: { label: 'Confidence', type: 'cat', group: 'Setup', options: CFO, get: (o) => o.x.cf || '' }, vpf: { label: 'Company earnings', type: 'cat', group: 'Stock', options: PFO(), get: (o) => o.u.pfc || 'NA' } }));
    const rankSort = (a, b) => b.x.t - a.x.t || (b.x.rr || 0) - (a.x.rr || 0) || (b.u.q || 0) - (a.u.q || 0) || (b.u.mc || 0) - (a.u.mc || 0) || a.u.s.localeCompare(b.u.s);
    // the published rank: place in the list as published (default filters), fixed whatever the reader filters or sorts
    const D0 = JSON.parse(topSt._def), pub = new Map(); for (const side of [1, -1]) { const st0 = { ...D0, f: { ...D0.f } }; base.filter((o) => o.x.side === side && (fvals(st0.f.lv).includes('all') || o.x.lv) && fpass(st0, UK, o.u) && fpass(st0, XK.filter((k) => k !== 'lv'), o, X)).sort(rankSort).forEach((o, i) => pub.set(o.u.s, i + 1)); }
    TNF.pr = numF('Published rank', 'Setup', (o) => pub.get(o.u.s) ?? null, { eg: '50', defOp: 'le', missing: 'Not in the published list', help: 'The place in the list with the published default filters. It does not change when you filter or sort.' });
    const pass = (o) => o.x.side === topSt.dir && (fvals(topSt.f.lv).includes('all') || o.x.lv) && fpass(topSt, UK, o.u) && fpass(topSt, XK.filter((k) => k !== 'lv'), o, X);
    const evid = (u) => { if (!topL) return ''; const i = EM.cohort(u.mc); if (i < 0) return ''; const t = topL[i];
      return `<div class="tp-ev small dim">Past signals in the ${EM.COHORTS[i][2]} band: ${t.res >= 20 ? `<b>${pct(t.acc, 0)}</b> reached target 1 before invalidation (${t.T} of ${t.res}, ${t.label})` : `not quoted, only ${t.res} resolved (${t.label})`}</div>`; };
    const TCOLS = [['rk', '#', 1], ['s', 'Stock', 0], ['pr', 'Published rank', 1], ['n_sc', 'Score', 1], ['vst', 'Research status', 0], ['vtf', 'Chart', 0], ['vcf', 'Confidence', 0], ['n_p', 'Close ₹', 1], ['n_inv', 'Invalidation %', 1], ['n_t1', 'Target 1 %', 1], ['n_rr', 'R/R gross', 1], ['n_nrr', 'R/R net', 1], ['n_mc', 'MCap ₹Cr', 1], ['n_adv', 'Traded ₹Cr/day', 1], ['n_q', 'Quality', 1], ['vpf', 'Company earnings', 0], ['vcs', 'Confirmation', 0], ['vm', 'Method', 0], ['n_sl', 'Short legs', 1], ['vsec', 'Sector', 0]];
    let topFb = null;
    const tKit = colKit(topSt, TNF, 'setups', () => { if (topFb) topFb.paint(); draw(); }, () => base.filter(pass));
    const draw = () => {
      const rows = nfPass(topSt, TNF, base.filter(pass)).sort(rankSort);
      const show = rows.slice(0, topSt.n); topSt._rows = show; saveSt(topSt);
      { const c = fvals(topSt.f.tf); $('#tp-now').textContent = `View: ${c.length === 1 ? { D: 'daily', W: 'weekly', M: 'monthly' }[c[0]] + ' charts' : 'all charts'}, top ${topSt.n}, ${topSt.mode === 'table' ? 'table' : 'cards'}. Change or download`; }
      $$('[data-tm]').forEach((b) => { const on = b.dataset.tm === (topSt.mode || 'cards'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      { const side = base.filter((o) => o.x.side === topSt.dir), nl = side.filter((o) => !o.x.lv).length, all0 = fvals(topSt.f.lv).includes('all'), nm = topSt.dir === 1 ? 'bullish' : 'bearish', c = (n) => n.toLocaleString('en-IN'), out = side.length - rows.length, lvOut = all0 ? 0 : nl;
        $('#tp-count').innerHTML = `<b>Showing ${show.length} of ${c(rows.length)} ${nm} setups that match.</b> ${out ? `${c(out)} of ${c(side.length)} are left out: ${[lvOut ? `${c(lvOut)} have no usable levels` : '', out - lvOut ? `${c(out - lvOut)} do not pass the filters` : ''].filter(Boolean).join(' and ')}.` : `None of the ${c(side.length)} are left out.`}`; }
      { const on = [].concat(topSt.f.cf || []).join() === 'M', b = $('#tp-cf'); if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } const lo = show.filter((o) => o.x.cf === 'L').length, n = $('#tp-cfn'); if (n) n.innerHTML = show.length ? `${lo} of the ${show.length} shown have <b>low</b> count confidence.${lo ? ' The score can still be high: confidence is at most 20 of its 100 points, so a low grade costs 16.' : ''}` : ''; }
      if (topSt.mode === 'table') { // the same ranked rows as a table: rank is fixed by the score, a header sort only re-orders the rows on screen
        const ranked = show.map((o, i) => Object.assign(o, { _rk: i + 1 })), tr = tKit.sorted(ranked);
        const pc = (v) => (v == null ? '—' : (v > 0 ? '+' : '') + num(v, 1) + '%');
        $('#tp-list').className = ''; $('#tp-list').innerHTML = tr.length ? `<div class="tablewrap" id="tp-wrap" data-keep="1" tabindex="0" role="region" aria-label="Top setups table"><table class="scr tp-table"><thead><tr>${tKit.head(TCOLS)}</tr></thead><tbody>${tr.map((o) => { const { u, x } = o, n = netOf(o);
          return `<tr class="rowlink tpc" data-s="${esc(u.s)}" data-tf="${x.tf}" data-dir="${x.side}" data-m="${esc(x.w.m || '')}" data-d="${esc(u.d || '')}" data-rk="${o._rk}" tabindex="0" role="link" aria-label="Open ${esc(u.s)}, ${WFS.TFN[x.tf]} setup"><td class="n">${o._rk}</td><td class="fx"><span class="sym">${esc(u.s)}</span><span class="sc-nm">${esc(u.n || '')}</span></td><td class="n">${pub.get(u.s) ?? '<span class="dim">—</span>'}</td><td class="n"><b>${x.t}</b></td><td>${vBadge(u)}</td><td>${WFS.TFN[x.tf]}</td><td>${CFN[x.cf] || 'Unknown'}</td><td class="n">${px(u.p)}</td><td class="n">${x.lv ? pc(d8(x.inv, u.p)) : '—'}</td><td class="n">${x.lv ? pc(d8(x.t1, u.p)) : '—'}</td><td class="n">${ok(x.rr) ? num(x.rr, 2) : '—'}</td><td class="n">${n && ok(n.net) ? `<b class="${n.net >= 1 ? '' : 'neg'}">${num(n.net, 2)}</b>` : '—'}</td><td class="n">${ok(u.mc) && u.mc > 0 ? Math.round(u.mc).toLocaleString('en-IN') : '—'}</td><td class="n">${ok(u.adv) ? num(u.adv, 1) : '—'}</td><td class="n">${ok(u.q) ? u.q : '—'}</td><td>${pfBadge(u) || '<span class="dim small">Not classified</span>'}</td><td>${wcells.vcs(x.w)}</td><td>${wcells.vm(x.w)}</td><td class="n">${wcells.n_sl(x.w)}</td><td>${wcells.vsec(u)}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="note">No setup matches these filters. Loosen them, or check again after the next 3:45 PM refresh.</div>';
        tKit.bind($('#tp-wrap'));
        $$('#tp-list .tpc').forEach((c) => { const st = { tf: c.dataset.tf, dir: +c.dataset.dir, m: c.dataset.m, d: c.dataset.d, src: 'top', rank: +c.dataset.rk }; c.addEventListener('click', (e) => { if (!e.target.closest('th,button')) go(c.dataset.s, st); }); c.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(c.dataset.s, st); }); });
        $$('[data-ttf]').forEach((b) => { const cur = fvals(topSt.f.tf); const on = b.dataset.ttf === '' ? !cur.length : cur.length === 1 && cur[0] === b.dataset.ttf; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
        $$('[data-td]').forEach((b) => b.classList.toggle('on', +b.dataset.td === topSt.dir)); $$('[data-tn]').forEach((b) => b.classList.toggle('on', +b.dataset.tn === topSt.n));
        return;
      }
      $('#tp-list').className = 'tp-list';
      $('#tp-list').innerHTML = show.map((o, i) => { const { u, x } = o, s1 = x.side === 1;
        return `<div class="card tpc" data-s="${esc(u.s)}" data-tf="${x.tf}" data-dir="${x.side}" data-m="${esc(x.w.m || '')}" data-d="${esc(u.d || '')}" data-rk="${i + 1}" tabindex="0" role="link" aria-label="Open ${esc(u.s)}, ${WFS.TFN[x.tf]} setup">
          <div class="tp-top"><span class="tp-rk">${i + 1}</span><div class="tp-id"><span class="sym">${esc(u.s)}</span><span class="sc-nm">${esc(u.n || '')}</span></div><div class="tp-sc" title="Setup score, 0 to 100"><b class="qs q${x.t >= 75 ? 4 : x.t >= 55 ? 3 : x.t >= 35 ? 2 : 1}">${x.t}</b><span class="dim small">score</span></div></div>
          <div class="tp-b">${vBadge(u)} ${waveBadge(x.w)} <span class="tag tag-fact">${WFS.TFN[x.tf]} chart</span> <span class="tag ${x.cf === 'L' ? 'tag-warn' : 'tag-fact'}">${CFN[x.cf] || 'Unknown'} confidence</span> ${cohBadge(u)} ${liqBadge(u)} ${pfBadge(u)}${u.vc && u.tt && u.tt.a ? ' <span class="tag tag-calc">VCP base</span>' : ''}</div>
          <div class="tp-lv">${[['Close ' + dShort(u.d), px(u.p), LQ(u.s)], [s1 ? 'Invalidation' : 'Invalidation (above)', x.lv ? f2(x.inv) : '—', x.lv ? spct((x.inv - u.p) / u.p) + ' from close ' + LD(u.s, x.inv, 'lp') : 'no valid level'], ['Target 1', x.lv ? f2(x.t1) : '—', x.lv ? spct((x.t1 - u.p) / u.p) + ' from close ' + LD(u.s, x.t1, 'lp') : ''], ['Reward to risk', ok(x.rr) ? `${num(x.rr, 2)} gross` : '—', (() => { const n = netOf(o); return !n ? (x.w.ls ? 'target withdrawn: not a possible price' : '') : !ok(n.net) ? 'net unknown: costs not set' : `<b class="${n.net >= 1 ? '' : 'neg'}">${num(n.net, 2)} net</b> after ${PS.slip}% slippage each side and ${PS.cost}% charges`; })()]].map(([l, v, d]) => `<div><span>${l}</span><b>${v}</b>${d ? `<i class="small dim">${d}</i>` : ''}</div>`).join('')}</div>
          <div class="tp-parts">${WFS.PARTS.filter(([k]) => x.c[k] != null).map(([k, l, m]) => `<div title="${esc(l)}: ${x.c[k]} of ${m}"><span>${l}</span><div class="hb"><i class="q${x.c[k] / m >= 0.75 ? 4 : x.c[k] / m >= 0.5 ? 3 : x.c[k] / m >= 0.25 ? 2 : 1}" style="width:${Math.round(x.c[k] / m * 100)}%"></i></div><b>${x.c[k]}/${m}</b></div>`).join('')}</div>
          ${(() => { const n = netOf(o); if (!n) return ''; const up = x.side === 1; return `<details class="small tp-calc"><summary>How the reward to risk is worked out</summary><div class="muted">Reference close ${f2(u.p)} · invalidation ${f2(x.inv)} · target 1 ${f2(x.t1)}.<br>Gross: ${up ? `(${f2(x.t1)} − ${f2(u.p)}) ÷ (${f2(u.p)} − ${f2(x.inv)})` : `(${f2(u.p)} − ${f2(x.t1)}) ÷ (${f2(x.inv)} − ${f2(u.p)})`} = <b>${num(n.gross, 2)}</b>.${ok(n.net) ? `<br>Friction per share: ${f2(u.p)} × (${PS.slip}% + ${PS.slip}% + ${PS.cost}%) = ${f2(n.friction)}. Net loss per share ${f2(n.loss)}, net reward per share ${f2(n.reward)}${n.reward <= 0 ? ' (nothing left after costs)' : ''}. Net: <b>${num(n.net, 2)}</b>.` : ''}<br>Levels are shown to two decimals so the figure can be reproduced; rounded display elsewhere can differ slightly. Change the cost assumptions in the position calculator on any stock page.</div></details>`; })()}
          ${x.w.pn ? `<div class="small muted">${esc(x.w.pn)}${x.w.wl ? ' · now in ' + esc(x.w.wl) : ''}${x.w.cs ? ' · ' + esc(x.w.cs) : ''}</div>` : ''}${evid(u)}</div>`; }).join('') || '<div class="note">No setup matches these filters. Loosen them, or check again after the next 3:45 PM refresh.</div>';
      $$('#tp-list .tpc').forEach((c) => { const st = { tf: c.dataset.tf, dir: +c.dataset.dir, m: c.dataset.m, d: c.dataset.d, src: 'top', rank: +c.dataset.rk }; c.addEventListener('click', () => go(c.dataset.s, st)); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('[data-star]')) go(c.dataset.s, st); }); });
      $$('[data-ttf]').forEach((b) => { const cur = fvals(topSt.f.tf); const on = b.dataset.ttf === '' ? !cur.length : cur.length === 1 && cur[0] === b.dataset.ttf; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      $$('[data-td]').forEach((b) => b.classList.toggle('on', +b.dataset.td === topSt.dir)); $$('[data-tn]').forEach((b) => b.classList.toggle('on', +b.dataset.tn === topSt.n));
      if (typeof fitTables === 'function') try { fitTables(); } catch { /* layout helper */ }
    };
    app.innerHTML = `
      <div class="hbar tp-bar"><h1>Top setups</h1><p class="lead"><span id="tp-count" role="status"></span> <span class="dim">Closes of ${esc(dShort(pd))}.</span></p>
        <div class="seg" role="group" aria-label="Direction"><button data-td="1">Bullish</button><button data-td="-1">Bearish</button></div>
        <details class="tools" id="tp-tools" ${(topTools ?? innerWidth > 760) ? 'open' : ''}><summary><span id="tp-now">View and download</span></summary><div class="tools-in"><div class="seg" role="group" aria-label="Chart the setup is on">${[['', 'All charts'], ['D', 'Daily'], ['W', 'Weekly'], ['M', 'Monthly']].map(([k, l]) => `<button data-ttf="${k}">${l}</button>`).join('')}</div>
        <div class="seg" role="group" aria-label="How many">${[10, 25, 50].map((n) => `<button data-tn="${n}">Top ${n}</button>`).join('')}</div>
        <button class="hbtn" id="tp-cf" type="button" title="Leaves out setups whose wave count is graded Low. The published list and the ranks do not change.">Medium or high confidence only</button>
        <div class="seg" role="group" aria-label="Layout"><button data-tm="cards">Cards</button><button data-tm="table">Table</button></div>
        <span class="sp"></span><button class="hbtn" id="tp-def" title="Back to the published defaults: core investable, earnings rule, net reward to risk of 1 or more">Restore defaults</button><button class="hbtn" id="tp-csv">Download CSV</button></div></details></div>
      ${PG.head('top')}
      <p class="muted small" id="tp-cfn" style="margin:0 0 8px"></p>
      <div id="tp-list" class="tp-list"></div>
      <details class="note" id="tp-why"><summary><b>Why a high score can carry low confidence</b></summary><ul class="ul" style="margin:8px 0 0">
        <li><b>The score adds six parts.</b> Count confidence gives 20, 12 or 4 points, so a low grade costs 16 of 100. A setup can lose those and still reach 84 on status, agreeing charts, reward to risk, fundamentals and liquidity.</li>
        <li><b>The confidence grade is counted separately,</b> on the driving chart only. A count starts at 2, gains 1 when price confirms the pattern, and loses 1 for each guideline not met, for a missing or expired confirmation, for patterns that are often mis-detected (triangles, diametrics, two-swing counts), for an alternate count pointing the other way and for levels that fail a check. 3 is High, 2 Medium, 1 or less Low. One unproven point is enough to drop a new setup to Low. Each stock's own steps are on its page under Technicals.</li>
        <li><b>Which chart drives it:</b> the confirmed chart if there is one, otherwise the first of daily, weekly and monthly that points the same way and has usable levels. An unconfirmed daily count is therefore often the one graded.</li>
        <li><b>Bearish setups</b> have no fundamentals part. Their five parts add to at most 80 of 85 and are rescaled, so the highest bearish score is 94. A bearish structure is one that has not been confirmed as finished, which is why most of them are graded Low.</li>
        <li><b>Ties</b> are broken by reward to risk before costs, then fundamentals, then market cap, then name. Confidence is not used to break a tie.</li>
        <li>None of this is a chance of success. How each grade has done so far is on the <a href="#/performance?tab=accuracy">Performance</a> page, in the original studies.</li></ul></details>
      <details class="note" open><summary><b>How the score is built, and what it is not</b></summary>
        <div class="tablewrap flat" style="margin-top:8px"><table class="scr coh"><thead><tr><th>Part</th><th class="n">Points</th><th>How it is given</th></tr></thead><tbody>
          <tr><td>Research status</td><td class="n">25</td><td>Confirmed bullish structure 25, bearish structure 20, bullish setup developing 12</td></tr>
          <tr><td>Count confidence</td><td class="n">20</td><td>Rule-based grade of the wave count on the driving chart: high 20, medium 12, low 4</td></tr>
          <tr><td>Timeframes agreeing</td><td class="n">15</td><td>Daily, weekly and monthly charts pointing the same way: three 15, two 9, one 4</td></tr>
          <tr><td>Reward to risk</td><td class="n">15</td><td>Distance to target 1 divided by distance to invalidation, from the latest close: 3 or more 15, 2 or more 12, 1 or more 7, less 3</td></tr>
          <tr><td>Fundamentals</td><td class="n">15</td><td>The 0 to 100 fundamentals score × 0.15. Not used for bearish setups, whose other parts are rescaled to 100</td></tr>
          <tr><td>Liquidity</td><td class="n">10</td><td>Average traded value over 20 sessions: ₹50 Cr or more 10, ₹5 Cr or more 8, ₹1 Cr or more 3, less 0</td></tr></tbody></table></div>
        <ul class="ul" style="margin:8px 0 0"><li>The weights are WaveFolio’s own choice. They have <b>not been back-tested</b>, and the score is a ranking aid, not a probability of success.</li>
        <li>From 22 Dec 2026 the score is stored with every new signal on the day it is logged, so the Performance page can later show whether higher scores really did better. Until enough of those resolve, that is unknown.</li>
        <li>Invalidation is the price at which the wave count is wrong. Target 1 is the first objective of the count, not a promise.</li>
        <li>A stock near the top of this list can still fail. Check the chart, the news and the company before acting, and size positions with the risk calculator on the stock page.</li></ul></details>
      <div class="note">Research tool only. Not investment advice. No return or profit is guaranteed. Always verify data and use your own judgment.</div>`;
    $$('[data-td]').forEach((b) => b.addEventListener('click', () => { topSt.dir = +b.dataset.td; draw(); }));
    $$('[data-ttf]').forEach((b) => b.addEventListener('click', () => { topSt.f.tf = b.dataset.ttf; topPage(); }));
    $('#tp-tools > summary').addEventListener('click', () => { topTools = !$('#tp-tools').open; });
    $$('[data-tn]').forEach((b) => b.addEventListener('click', () => { topSt.n = +b.dataset.tn; draw(); }));
    $('#tp-csv').addEventListener('click', () => { const c = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const out = [['Rank', 'Symbol', 'Company', 'Direction', 'Setup score', 'Research status', 'Driving chart', 'Pattern', 'Count confidence', 'Price', 'Invalidation', 'Target 1', 'Reward to risk', 'Fundamentals score', 'Market cap Cr', 'Traded value Cr/day', 'Data date', 'Strategy', 'Basis', 'Row ID', 'Data flag'].map(c).join(',')].concat((topSt._rows || []).map((o, i) => [i + 1, o.u.s, o.u.n, o.x.side === 1 ? 'Bullish' : 'Bearish', o.x.t, o.u.v.l, WFS.TFN[o.x.tf], o.x.w.pn || '', CFN[o.x.cf] || '', o.u.p, o.x.inv, o.x.t1, ok(o.x.rr) ? o.x.rr.toFixed(2) : '', o.u.q, o.u.mc, o.u.adv, o.u.d, 'NeoWave setups, today’s reading', 'Settled close', `top|${o.u.s}|${o.u.d}|${o.x.tf}|${o.x.side === 1 ? 'bull' : 'bear'}`, o.u.mq ? 'Months rebuilt from daily candles' : ''].map(c).join(',')));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/csv' })); a.download = `wavefolio-top-setups-${pd || ''}.csv`; a.click(); });
    $$('[data-tm]').forEach((b) => b.addEventListener('click', () => { topSt.mode = b.dataset.tm; draw(); }));
    $('#tp-cf').addEventListener('click', () => { topSt.f.cf = [].concat(topSt.f.cf || []).join() === 'M' ? '' : 'M'; if (topFb) topFb.paint(); draw(); });
    $('#tp-def').addEventListener('click', () => { resetSt(topSt); topPage(); });
    topFb = fbar(topSt, UK.concat(XK), draw, X, null, TNF);
    draw();
    if (!topL) fetch('data/signals.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then(fixLedger).then(async (L) => { if (!L || !Array.isArray(L.sig)) return; const AS = await second(); if (AS) AS.learn(L);
      const W = AS ? L.sig.filter((r) => { const a = AS.of(r, false, L.asOf); return a.include && a.usable && a.o !== 'U'; }) : L.sig.filter((r) => r.t1 != null && r.inv != null); topL = EM.COHORTS.map((c, i) => emaTally(W.filter((r) => EM.cohort(r.mc ?? (uniMap.get(r.s) || {}).mc) === i))); if ($('#tp-list')) draw(); }).catch(() => { /* evidence line is optional */ });
  }

  async function emaPage() {
    app.innerHTML = '<div class="loading">Loading EMA Radar…</div>'; const mine = pageNo;
    await uniReady; await Promise.all([emaLoad(), emaSigLoad(), second()]);
    if (mine !== pageNo) return; // the reader moved on while the figures were loading: do not draw over the new page
    document.title = 'EMA Radar · WaveFolio';
    if (emaData.missing) { app.innerHTML = `<div class="about"><h1>EMA Radar</h1><div class="note warn"><b>Unavailable for now.</b> The EMA figures are calculated at the daily refresh (3:45 PM IST) and have not been built yet.</div></div>`; return; }
    const stocks = (universe.stocks || []).filter((u) => emaData.rows[u.s] && ok(u.p));
    const waves = [...new Set(stocks.flatMap((u) => [u.wd, u.ww, u.wm].map((w) => w && w.c).filter(Boolean)))].sort();
    const save = () => store.set('emaSt', Object.assign({}, emaSt, { _rows: undefined, _what: undefined, _n: undefined }));
    const draw = () => {
      const o = { pct: +emaSt.pct || EM.DEF.pct, atr: +emaSt.atr || EM.DEF.atr }, t = emaSt.txt.trim().toUpperCase(), all = [], hc = new Map();
      const hist = (x, u) => { const k = x.tf + '|' + x.n + '|' + EM.cohort(u.mc); if (!hc.has(k)) hc.set(k, histScore(x, u)); return hc.get(k); };
      for (const u of stocks) {
        if (t && !(u.s.includes(t) || (u.n || '').toUpperCase().includes(t))) continue;
        const em = emaOf(u.s), conf = EM.confluence(em, o), lq = EM.liq(u.adv);
        for (const tf of emaSt.tfs) for (const x of em[tf]) {
          if (!emaSt.ns.includes(x.n) || !x.ok) continue;
          if (emaSt.nearOnly && !(Math.abs(x.dist) <= o.pct || x.atrd <= o.atr)) continue; // the zone is one explicit rule: inside the % limit OR inside the ATR limit
          const it = { u, x, w: u[TFKEY[tf]], conf, lq, hold: x.held + x.gave ? x.held / (x.held + x.gave) : null }; let sc, cls;
          Object.defineProperty(it, 'sc', { get: () => sc || (sc = emaScore(x, u, conf, hist(x, u))) }); Object.defineProperty(it, 'cls', { get: () => cls || (cls = emaClass(x, u)) });
          all.push(it);
        }
      }
      pool = all; const items = CF.core.apply(all, EF, emaSt.cf); // every filter is applied before ranking and before the "Show top" cut
      const S = { comp: (a, b) => (b.sc.liq >= 45) - (a.sc.liq >= 45) || b.sc.total - a.sc.total, dist: (a, b) => Math.abs(a.x.dist) - Math.abs(b.x.dist), atrd: (a, b) => a.x.atrd - b.x.atrd, slope: (a, b) => b.x.slopeA - a.x.slopeA, vol: (a, b) => (b.x.vr || 0) - (a.x.vr || 0),
        conf: (a, b) => b.conf.score - a.conf.score || b.conf.n - a.conf.n, wave: (a, b) => (b.sc.wave ?? -1) - (a.sc.wave ?? -1), fund: (a, b) => (b.u.q ?? -1) - (a.u.q ?? -1), liq: (a, b) => (b.u.adv || 0) - (a.u.adv || 0),
        hold: (a, b) => (b.hold ?? -1) - (a.hold ?? -1) || b.x.touches - a.x.touches, rr: (a, b) => ((b.w && b.w.rr) || -1) - ((a.w && a.w.rr) || -1) };
      items.sort((a, b) => S[emaSt.sort](a, b) || a.x.atrd - b.x.atrd || a.u.s.localeCompare(b.u.s));
      const top = items.slice(0, +emaSt.top); emaSt._rows = top;
      const what = `${emaSt.tfs.map((t2) => EM.TFN[t2]).join(' + ')} · EMA ${emaSt.ns.join(', ')}`; emaSt._what = what; emaSt._n = items.length;
      // transparent summary of what is on screen
      const nAl = top.filter((i) => waveDir(i.w) === 1).length, nF = top.filter((i) => i.u.q >= 70).length, nL = top.filter((i) => i.lq.i < 0 || i.lq.i >= 2).length, maxA = top.length ? Math.max(...top.map((i) => i.x.atrd)) : null;
      const tk = { '1d': 'D', '1wk': 'W', '1mo': 'M' }, led = emaGood().filter((r) => emaSt.tfs.map((x) => tk[x]).includes(r.tf) && emaSt.ns.includes(r.n));
      const byC = EM.COHORTS.map((c, i) => [c[2], emaTally(led.filter((r) => EM.cohort(r.mc) === i))]).filter(([, t2]) => t2.res >= 20).sort((a, b) => b[1].acc - a[1].acc)[0];
      const lt = emaTally(led);
      $('#em-lead').innerHTML = top.length ? `<b>${top.length} of ${items.length.toLocaleString('en-IN')} matches</b> shown for ${esc(what)}.` : `<b>No stock matches</b> ${esc(what)} with these filters.`;
      $('#em-sum').innerHTML = `<b>Top ${top.length} of ${items.length} matches · ${esc(what)}</b>
        <ul><li>${top.length ? `All ${top.length} are within ${num(maxA, 2)} ATR of the selected average${emaSt.nearOnly ? ` (zone: ${o.pct}% or ${o.atr} ATR)` : ' (distance filter off)'}` : 'No stock matches these filters today'}</li>
        <li>${nAl} of ${top.length} have a bullish NeoWave count on the same timeframe</li><li>${nF} of ${top.length} have a fundamentals score of 70 or more</li><li>${nL} of ${top.length} are low-liquidity, research-only stocks</li>
        <li>EMA setup record for this selection: ${lt.n} setups logged since ${esc(emaSig.started || 'today')}, ${lt.res} resolved (${lt.T} target-first, ${lt.I} invalidation-first), ${lt.pend} pending. ${byC ? `Best cohort so far: ${esc(byC[0])}, ${pct(byC[1].acc, 0)} of ${byC[1].res} resolved (${byC[1].label}).` : '<b>Reliability: Insufficient sample.</b> No cohort has 20 resolved setups yet, so no accuracy is quoted.'}</li></ul>`;
      $$('[data-em]').forEach((b) => { const on = b.dataset.em === (emaSt.mode || 'cards'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      if (emaSt.mode === 'table') { // the same ranked matches as a table; the rank comes from the chosen sort, a header sort only re-orders the rows on screen
        const ECOLS = [['rk', '#', 1], ['s', 'Stock', 0], ['avg', 'Average', 0], ['p', 'Close ₹', 1], ['dist', 'Distance %', 1], ['atrd', 'ATR distance', 1], ['slope', 'Slope', 0], ['st', 'EMA state', 0], ['touches', 'Touches', 1], ['hold', 'Held %', 1], ['vr', 'Volume ×', 1], ['wdir', 'Wave', 0], ['q', 'Fundamentals', 1], ['adv', 'Traded ₹Cr', 1], ['pri', 'Priority', 0], ['pf', 'Earnings', 0]];
        const c = (g, d) => (a, b) => { const va = g(a), vb = g(b), na = va == null || va === '', nb = vb == null || vb === ''; if (na && nb) return 0; if (na) return 1; if (nb) return -1; return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * d; };
        cfg.sort = emaSt.csort || null; cfg.onSort = () => { emaSt.csort = cfg.sort; save(); draw(); };
        const ranked = top.map((it, k) => { it._rk = k + 1; return it; }), rows = cfg.sort && EF[cfg.sort.key] ? ranked.slice().sort(c(EF[cfg.sort.key].sortv || EF[cfg.sort.key].get, cfg.sort.asc ? 1 : -1)) : ranked;
        $('#em-list').className = ''; $('#em-list').innerHTML = rows.length ? `<div class="tablewrap" id="em-wrap" data-keep="1" tabindex="0" role="region" aria-label="EMA Radar table"><table class="scr em-table"><thead><tr>${ECOLS.map(([k, t, n], i) => (EF[k] ? CF.th(cfg, k, t, { num: n, fx: i === 1 }) : `<th scope="col" class="${n ? 'n' : ''}">${esc(t)}</th>`)).join('')}</tr></thead><tbody>${rows.map((it) => { const { u, x, w, sc } = it, st = EM.STATES[x.st];
          return `<tr class="rowlink" data-s="${esc(u.s)}" tabindex="0" role="link" aria-label="Open ${esc(u.s)}"><td class="n">${it._rk}</td><td class="fx"><span class="sym">${esc(u.s)}</span><span class="sc-nm">${esc(u.n || '')}</span></td><td>${esc(EM.TFN[x.tf])} EMA ${x.n} ${formTag(x.tf, u.d)}</td><td class="n">${px(u.p)}</td><td class="n ${x.dist >= 0 ? 'pos' : 'neg'}">${x.dist >= 0 ? '+' : ''}${num(x.dist, 2)}</td><td class="n">${num(x.atrd, 2)}</td><td>${slopeW(x)}</td><td>${esc(st[0].replace('EMA', emaName(x)))}</td><td class="n">${x.touches}</td><td class="n">${it.hold == null ? '—' : num(it.hold * 100, 0)}</td><td class="n">${ok(x.vr) ? num(x.vr, 2) : '—'}</td><td>${esc(WD[waveDir(w)] || '—')}</td><td class="n">${ok(u.q) ? u.q : '—'}</td><td class="n">${ok(u.adv) ? num(u.adv, 1) : '—'}</td><td>${esc(sc.pri.split(' (')[0])}</td><td>${pfBadge(u) || '<span class="dim small">Not classified</span>'}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="muted" style="padding:18px 4px">No stock matches. Widen the distance zone or remove a filter.</div>';
        CF.bind($('#em-wrap'), cfg);
        $$('#em-list tr.rowlink').forEach((r) => { r.addEventListener('click', (e) => { if (!e.target.closest('th,button')) go(r.dataset.s); }); r.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(r.dataset.s); }); });
        return; }
      $('#em-list').className = 'em-list';
      $('#em-list').innerHTML = top.map((it, k) => { const { u, x, w, sc, conf } = it, st = EM.STATES[x.st];
        return `<details class="em-r"><summary>
          <div class="em-h"><span class="em-k">${k + 1}</span><div class="em-n"><span class="sym">${esc(u.s)}</span><span class="nm">${esc((u.n || '').slice(0, 34))}</span></div>
            <div class="em-p">₹<bdi>${px(u.p)}</bdi>${ok(u.chg) ? ` <small class="${u.chg >= 0 ? 'pos' : 'neg'}">${spct(u.chg, 2)}</small>` : ''}${LQ(u.s)}</div></div>
          <div class="em-b">${formTag(x.tf, u.d)}${toneBadge(st[0].replace('EMA', emaName(x)), st[1])}${toneBadge(it.cls[0], it.cls[1])}${conf.label ? `<span class="tag tag-inf">${esc(conf.label)}</span>` : ''}${cohBadge(u)}${liqBadge(u)}</div>
          <div class="em-g"><div><em>${esc(emaName(x))}</em><b>₹${fmt(x.ema)}</b></div><div><em>Distance</em><b class="${x.dist >= 0 ? 'pos' : 'neg'}">${x.dist >= 0 ? '+' : ''}${num(x.dist, 2)}%</b></div><div><em>In ATRs</em><b>${num(x.atrd, 2)}</b></div><div><em>Near because</em><b>${[Math.abs(x.dist) <= emaSt.pct ? 'within ' + emaSt.pct + '%' : '', x.atrd <= emaSt.atr ? 'within ' + emaSt.atr + ' ATR' : ''].filter(Boolean).join(' and ') || 'not in your zone'}</b></div>
            <div><em>EMA slope</em><b>${slopeW(x)}</b></div><div><em>Since last touch</em><b>${x.since == null ? '—' : x.since === 0 ? 'touching now' : x.since + ' ' + EM.TFU[x.tf] + (x.since > 1 ? 's' : '')}</b></div>
            <div><em>Earlier touches</em><b>${x.touches ? `${x.touches}: held ${x.held}, gave way ${x.gave}` : 'none'}</b></div><div><em>Volume vs 20-avg</em><b>${ok(x.vr) ? num(x.vr, 2) + '×' : '—'}</b></div>
            <div><em>Current wave</em><b>${w && w.c && w.c !== 'NONE' ? esc(w.wl ? 'Wave ' + w.wl : w.c) : '—'}</b></div><div><em>Research priority</em><b>${esc(sc.pri.split(' (')[0])}</b></div></div>
          <p class="em-s">${esc(EM.sentence(x))} ${x.side === 1 ? 'The average is a potential support zone, subject to confirmation.' : 'The average is a potential resistance zone, subject to confirmation.'}</p></summary>
          <div class="em-x">
            <div><h4>EMA context</h4><table class="levels"><tr><td>Average</td><td>${esc(EM.TFN[x.tf])} EMA ${x.n} = ₹${fmt(x.ema)}</td></tr><tr><td>Distance</td><td>${num(x.dist, 2)}% · ${num(x.atrd, 2)} ATR</td></tr><tr><td>Slope (10 candles)</td><td>${slopeW(x)} (${num(x.slopeA, 2)} ATR)</td></tr>
              <tr><td>Touches, last ${EM.LOOKN[x.tf]}</td><td>${x.touches} (held ${x.held}, gave way ${x.gave}, unclear ${x.touches - x.held - x.gave})</td></tr><tr><td>Other averages price is near</td><td>${conf.near.filter((y) => y !== x).map((y) => EM.TFN[y.tf][0] + y.n).join(', ') || 'none'}</td></tr></table></div>
            <div><h4>NeoWave context (${esc(EM.TFN[x.tf])})</h4>${w && w.c && w.c !== 'NONE' ? `<table class="levels"><tr><td>Pattern</td><td>${esc(w.pn || w.c)}</td></tr><tr><td>Current wave</td><td>${esc(w.wl || '—')}</td></tr><tr><td>Direction</td><td>${esc(w.dr || '—')}</td></tr><tr><td>Confidence</td><td>${{ H: 'High', M: 'Medium', L: 'Low' }[w.cf] || '—'}</td></tr><tr><td>Confirmation</td><td>${esc(w.cs || '—')}</td></tr><tr><td>Trigger</td><td>${ok(w.tr) ? fmt(w.tr) : '—'}</td></tr><tr><td>Invalidation</td><td>${ok(w.inv) ? fmt(w.inv) : '—'}</td></tr></table><p class="dim small">Alternate counts are on the stock page.</p>` : '<div class="na">No wave count on this timeframe.</div>'}</div>
            <div><h4>Fundamental context</h4>${u.idx ? '<div class="na">Not applicable.</div>' : `<table class="levels"><tr><td>Fundamentals score</td><td>${ok(u.q) ? u.q + ' of 100' : NA}</td></tr><tr><td>PE</td><td>${ok(u.pe) ? num(u.pe) : NA}</td></tr><tr><td>ROE · ROCE</td><td>${pct(u.roe)} · ${pct(u.roce)}</td></tr><tr><td>Sales · profit growth (3y)</td><td>${pct(u.sg)} · ${pct(u.pg)}</td></tr><tr><td>Debt to equity</td><td>${ok(u.de) ? num(u.de, 2) : NA}</td></tr><tr><td>Traded value / day</td><td>${ok(u.adv) ? '₹' + num(u.adv, 2) + ' Cr' : NA}</td></tr><tr><td>Industry comparison, promoter holding, pledge</td><td>${NA}</td></tr></table>`}</div>
            <div><h4>Ranking components</h4><table class="levels">${EMA_COMP.map(([k2, n2]) => `<tr><td>${n2}</td><td>${sc[k2] == null ? '<span class="dim">n/a</span>' : sc[k2]}</td></tr>`).join('')}<tr><td><b>Overall research priority</b></td><td><b>${esc(sc.pri)}</b>${sc.total != null ? ` <span class="dim small">(${sc.total})</span>` : ''}</td></tr></table></div>
          </div>
          <div class="em-a"><a class="btn" href="#/s/${encodeURIComponent(u.s)}">Open stock workspace</a></div></details>`; }).join('') || '<div class="muted" style="padding:18px 4px">No stock matches. Widen the distance zone or remove a filter.</div>';
    };
    const chip = (grp, v, lab, on) => `<button type="button" class="chip ${on ? 'on' : ''}" data-g="${grp}" data-v="${v}" aria-pressed="${on ? 'true' : 'false'}">${lab}</button>`;
    const sel = (id, opts, cur) => `<select id="${id}">${opts.map(([v, t2]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(t2)}</option>`).join('')}</select>`;
    const scans = () => store.get('emaScans', []);
    const SORTS = [['comp', 'Composite research priority'], ['dist', 'Distance from EMA'], ['atrd', 'ATR-normalised distance'], ['slope', 'EMA slope'], ['vol', 'Volume confirmation'], ['conf', 'Multi-timeframe confluence'], ['wave', 'NeoWave alignment'], ['fund', 'Fundamental score'], ['liq', 'Liquidity'], ['hold', 'Earlier touches that held'], ['rr', 'Risk/reward of the wave count']];
    const POS = { above: (x) => x.dist > 0, below: (x) => x.dist < 0, touching: (x) => ['TA', 'TB', 'CO'].includes(x.st), crossing: (x) => ['RB', 'RU', 'BK', 'CO'].includes(x.st) };
    const WD = { 1: 'bullish', '-1': 'bearish', 0: 'neutral' };
    // One list of fields for the drawer, the chips, the count and the CSV. Missing values never pass a numeric test.
    const EF = {
      s: { label: 'Stock', type: 'text', group: 'Stock', get: (r) => r.u.s, alt: (r) => r.u.n, eg: 'TCS' },
      avg: { label: 'Average', type: 'cat', group: 'Moving average', options: EM.TFS.flatMap((tf) => EM.PERIODS.map((n) => [tf + n, `${EM.TFN[tf]} EMA ${n}`])), get: (r) => r.x.tf + r.x.n, sortv: (r) => EM.TFS.indexOf(r.x.tf) * 1000 + r.x.n },
      p: { label: 'Close price', type: 'num', unit: '₹', group: 'Stock', eg: '500', get: (r) => (ok(r.u.p) ? r.u.p : null) },
      pf: { label: 'Company earnings', type: 'cat', group: 'Stock', options: Object.entries(WFProfit.CATS).map(([k, c]) => [k, c[0]]).concat([['NA', 'Not classified yet']]), get: (r) => r.u.pfc || 'NA', help: 'Sign and direction of net profit from the data provider\'s statements. Not checked against exchange filings.' },
      st: { label: 'EMA state', type: 'cat', group: 'Moving average', options: Object.entries(EMA_GRPN).filter(([k]) => k !== 'any'), get: () => '', match: (r, v) => (EMA_GRP[v] || []).includes(r.x.st) },
      pos: { label: 'Price against the EMA', type: 'cat', group: 'Moving average', options: [['above', 'Above'], ['below', 'Below'], ['touching', 'Touching'], ['crossing', 'Crossing']], get: () => '', match: (r, v) => !!POS[v] && POS[v](r.x) },
      slope: { label: 'EMA slope', type: 'cat', group: 'Moving average', options: [['rising', 'Rising'], ['flat', 'Flat'], ['falling', 'Falling']], get: (r) => slopeW(r.x) },
      dist: { label: 'Distance from EMA', type: 'num', unit: '%', group: 'Moving average', eg: '-2', get: (r) => r.x.dist },
      atrd: { label: 'ATR distance', type: 'num', unit: 'ATR', group: 'Moving average', eg: '0.5', get: (r) => r.x.atrd },
      vr: { label: 'Volume vs 20-candle average', type: 'num', unit: '×', group: 'Moving average', eg: '1.3', get: (r) => r.x.vr },
      touches: { label: 'Earlier touches', type: 'num', group: 'Moving average', eg: '3', get: (r) => r.x.touches },
      hold: { label: 'Earlier touches that held', type: 'num', unit: '%', group: 'Moving average', eg: '60', missing: 'no resolved touch', get: (r) => (r.hold == null ? null : +(r.hold * 100).toFixed(6)) },
      wdir: { label: 'NeoWave direction', type: 'cat', group: 'Wave count', options: [['bullish', 'Bullish'], ['bearish', 'Bearish'], ['neutral', 'Neutral or none']], get: (r) => WD[waveDir(r.w)] },
      wave: { label: 'Wave stage', type: 'cat', group: 'Wave count', options: waves.map((w) => [w, w]), get: (r) => (r.w && r.w.c) || '' },
      coh: { label: 'Market-cap band', type: 'cat', group: 'Stock', options: EM.COHORTS.map((c, i) => [String(i), c[2]]), get: (r) => String(EM.cohort(r.u.mc)) },
      mc: { label: 'Market cap', type: 'num', unit: '₹ Cr', group: 'Stock', eg: '5000', get: (r) => r.u.mc },
      liq: { label: 'Liquidity', type: 'cat', group: 'Stock', options: [['0', 'High'], ['1', 'Medium'], ['2', 'Low'], ['3', 'Very low'], ['-1', 'Unknown']], get: (r) => String(r.lq.i) },
      adv: { label: 'Traded value per day', type: 'num', unit: '₹ Cr', group: 'Stock', eg: '5', get: (r) => r.u.adv },
      q: { label: 'Fundamentals score', type: 'num', group: 'Stock', eg: '70', get: (r) => r.u.q },
      cls: { label: 'Classification', type: 'cat', group: 'Research read', options: ['EMA + NeoWave alignment', 'EMA + fundamentals alignment', 'EMA bounce developing', 'EMA support watch', 'EMA resistance watch', 'EMA breakdown risk', 'Technical opportunity but weak fundamentals', 'Strong fundamentals but unconfirmed technical setup', 'Research-only due to liquidity', 'Insufficient evidence'].map((x) => [x, x]), get: (r) => r.cls[0] },
      pri: { label: 'Research priority', type: 'cat', group: 'Research read', options: [['High', 'High'], ['Medium', 'Medium'], ['Low', 'Low']], get: (r) => r.sc.pri.split(' (')[0] },
    };
    let pool = [];
    const cfg = { fields: EF, state: emaSt.cf, sort: null, noun: 'matches', rows: () => pool, onSort: () => {}, onChange: () => { emaSt.scan = ''; save(); ui(); draw(); } };
    const activeTxt = () => Object.keys(emaSt.cf).filter((k) => EF[k]).map((k) => CF.core.describe(EF[k], emaSt.cf[k]));
    const ui = () => {
      Object.keys(emaSt.cf).forEach((k) => { if (!EF[k]) delete emaSt.cf[k]; }); cfg.state = emaSt.cf;
      const mine = scans(), nF = Object.keys(emaSt.cf).length;
      $('#em-f').innerHTML = `
        <div class="em-grps">
          <fieldset class="em-grp"><legend>Which average</legend>
            <div class="em-fr" role="group" aria-label="Timeframe"><span class="em-fl">Timeframe</span>${EM.TFS.map((tf) => chip('tf', tf, EM.TFN[tf], emaSt.tfs.includes(tf))).join('')}</div>
            <div class="em-fr" role="group" aria-label="EMA period"><span class="em-fl">EMA period</span>${EM.PERIODS.map((n) => chip('n', n, n, emaSt.ns.includes(n))).join('')}</div></fieldset>
          <fieldset class="em-grp"><legend>How close to it</legend>
            <div class="em-fr"><label>Within <input id="em-pct" type="number" step="0.1" min="0.1" value="${emaSt.pct}"> %</label><b class="em-or">or</b><label>within <input id="em-atr" type="number" step="0.05" min="0.05" value="${emaSt.atr}"> ATR</label></div>
            <div class="em-fr"><label class="ck"><input id="em-near" type="checkbox" ${emaSt.nearOnly ? 'checked' : ''}> Only stocks inside this zone</label></div>
            <p class="dim small em-hint">Either limit is enough: 2% is close for a volatile stock and far for a quiet one.</p></fieldset>
          <fieldset class="em-grp"><legend>Scan</legend>
            <div class="em-fr"><select id="em-scan" aria-label="Choose a scan"><option value="">Custom (current settings)</option><optgroup label="Built-in scans">${EMA_PRESETS.map(([n], i) => `<option value="p${i}" ${emaSt.scan === 'p' + i ? 'selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>${mine.length ? `<optgroup label="My saved scans">${mine.map((s2) => `<option value="m:${esc(s2.name)}" ${emaSt.scan === 'm:' + s2.name ? 'selected' : ''}>${esc(s2.name)}</option>`).join('')}</optgroup>` : ''}</select></div>
            <div class="em-fr"><button type="button" class="hbtn" id="em-save">Save current as a scan</button><button type="button" class="hbtn" id="em-del" ${emaSt.scan.startsWith('m:') ? '' : 'disabled'}>Delete saved scan</button></div></fieldset>
        </div>
        <div class="em-fr em-tb"><input class="hfind" id="em-txt" type="search" placeholder="Name or symbol" value="${esc(emaSt.txt)}" aria-label="Find a stock in the results">
          <button type="button" class="btn sm fb-open" id="em-fbtn" data-drawer aria-haspopup="dialog">${CF.ICON.funnel} Filters (${nF})</button>
          <label>Sort ${sel('em-sort', SORTS, emaSt.sort)}</label><label>Show ${sel('em-top', [5, 10, 25, 50].map((n) => [n, 'Top ' + n]), emaSt.top)}</label>
          <button type="button" class="hbtn" id="em-csv">Export CSV</button><button type="button" class="hbtn" id="em-reset" title="Back to the starting scan: weekly EMA 100, default zone, no filters">Restore defaults</button></div>
        ${CF.chips(cfg)}`;
      $$('#em-f .chip[data-g]').forEach((b) => b.addEventListener('click', () => { const g = b.dataset.g, v = b.dataset.v, key = g === 'tf' ? 'tfs' : 'ns', val = g === 'tf' ? v : +v, a = emaSt[key], i = a.indexOf(val);
        if (i >= 0) { if (a.length > 1) a.splice(i, 1); } else a.push(val);
        emaSt.scan = ''; save(); ui(); draw(); }));
      const bind = (id, key, f = (v) => v, ev = 'change', keepScan) => $(id).addEventListener(ev, (e) => { emaSt[key] = e.target.type === 'checkbox' ? e.target.checked : f(e.target.value); if (!keepScan && emaSt.scan) { emaSt.scan = ''; $('#em-scan').value = ''; $('#em-del').disabled = true; } save(); draw(); });
      bind('#em-pct', 'pct', (v) => Math.max(0.1, +v || EM.DEF.pct), 'input'); bind('#em-atr', 'atr', (v) => Math.max(0.05, +v || EM.DEF.atr), 'input'); bind('#em-near', 'nearOnly');
      bind('#em-sort', 'sort'); bind('#em-top', 'top', (v) => +v, 'change', true); bind('#em-txt', 'txt', (v) => v, 'input', true);
      $('#em-scan').addEventListener('change', (e) => { const v = e.target.value; if (!v) { emaSt.scan = ''; save(); ui(); return; }
        const src = v[0] === 'p' ? EMA_PRESETS[+v.slice(1)][1] : (scans().find((s2) => 'm:' + s2.name === v) || {}).st; if (!src) return;
        emaSt = emaNorm(JSON.parse(JSON.stringify(src))); emaSt.scan = v; emaSt.txt = ''; save(); ui(); draw(); });
      $('#em-del').addEventListener('click', () => { if (!emaSt.scan.startsWith('m:')) return; store.set('emaScans', scans().filter((s2) => 'm:' + s2.name !== emaSt.scan)); emaSt.scan = ''; save(); ui(); });
      $('#em-reset').addEventListener('click', () => { emaSt = emaNorm({}); save(); ui(); draw(); });
      $('#em-save').addEventListener('click', () => { const f = activeTxt(), name = `${emaSt.tfs.map((t2) => EM.TFN[t2][0]).join('')} EMA ${emaSt.ns.join('/')}${f.length ? ' · ' + f[0] + (f.length > 1 ? ' +' + (f.length - 1) : '') : ''}`.slice(0, 60);
        const a = scans().filter((s2) => s2.name !== name), st = JSON.parse(JSON.stringify(Object.assign({}, emaSt, { _rows: undefined, _what: undefined, _n: undefined, scan: '', txt: '' }))); a.push({ name, st }); store.set('emaScans', a.slice(-12)); emaSt.scan = 'm:' + name; save(); ui(); });
      $('#em-csv').addEventListener('click', () => {
        const head = ['Rank', 'Symbol', 'Name', 'Close', 'Timeframe', 'EMA period', 'EMA value', 'Distance %', 'ATR distance', 'Slope', 'State', 'Classification', 'Candles since touch', 'Earlier touches', 'Held', 'Gave way', 'Volume ratio', 'Wave', 'Wave direction', 'Fundamentals score', 'Market cap Rs Cr', 'Cohort', 'Traded value Rs Cr/day', 'Liquidity', 'Confluence', 'Priority', 'Composite', 'Data date', 'Strategy', 'Basis', 'Row ID', 'Data flag'];
        const qv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, f = activeTxt();
        const meta = [['WaveFolio EMA Radar'], ['Closing candles of', emaData.asOf || ''], ['Averages', emaSt._what || ''], ['Zone', emaSt.nearOnly ? `Within ${emaSt.pct}% OR within ${emaSt.atr} ATR of the average` : 'Distance zone off'], ['Filters (all must hold)', f.length ? f.join(' AND ') : 'None'], ['Search text', emaSt.txt || ''], ['Sorted by', (SORTS.find((x) => x[0] === emaSt.sort) || [])[1] || ''], ['Rows', `${(emaSt._rows || []).length} shown of ${emaSt._n || 0} matching`], ['Note', 'Being near an average is a place to look, not a signal. Research tool only. Not investment advice.'], []];
        const lines = (emaSt._rows || []).map((it, k) => { const { u, x, w } = it, ci = EM.cohort(u.mc); return [k + 1, u.s, u.n, u.p, EM.TFN[x.tf], x.n, x.ema, x.dist, x.atrd, slopeW(x), EM.STATES[x.st][0], it.cls[0], x.since, x.touches, x.held, x.gave, x.vr, w && w.wl, w && w.dr, u.q, u.mc, ci >= 0 ? EM.COHORTS[ci][2] : '', u.adv, it.lq.label, it.conf.label, it.sc.pri, it.sc.total, emaData.asOf, 'EMA Radar, today’s reading', 'Settled close, current week or month included', `radar|${u.s}|${u.d}|${x.tf}|${x.n}|${x.st}`, x.tf === '1mo' && u.mq ? 'Months rebuilt from daily candles' : ''].map(qv).join(','); });
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[...meta.map((m) => m.map(qv).join(',')), head.map(qv).join(','), ...lines].join('\n')], { type: 'text/csv' })); a.download = `wavefolio-ema-radar-${emaData.asOf || ''}.csv`; a.click(); });
    };
    app.innerHTML = `
      <div class="hbar"><h1>EMA Radar</h1><p class="lead" id="em-lead" role="status"></p></div>
      ${PG.head('ema', { d: esc(dShort(emaData.asOf)) })}
      <p class="muted small" style="margin:0 0 8px">${num(stocks.length, 0)} stocks checked.${universe.regime ? ` Nifty 50 is ${universe.regime === 'U' ? 'above a rising' : universe.regime === 'D' ? 'below a falling' : 'mixed against its'} 200-day average.` : ''} A weekly or monthly average changes until its candle is finished; each row says which it is.</p>
      <div class="card em-f" id="em-f"></div>
      <div class="note em-sum" id="em-sum"></div>
      <div class="tbar"><div class="seg" role="group" aria-label="Layout"><button data-em="cards">Cards</button><button data-em="table">Table</button></div></div>
      <div id="em-list" class="em-list"></div>
      <details class="note" style="margin-top:14px"><summary><b>Formulas, states and limits</b></summary>
        <p><b>EMA</b> = close × k + previous EMA × (1 − k), with k = 2 ÷ (period + 1), started from the simple average of the first “period” closes.</p>
        <p><b>Distance %</b> = ((Close − EMA) ÷ EMA) × 100. <b>ATR distance</b> = |Close − EMA| ÷ ATR, where ATR is the 14-candle average true range of the same timeframe. Both are shown because 2% is close for a volatile stock and far for a quiet one. A stock is “near” when it is inside either limit you set (default ${EM.DEF.pct}% or ${EM.DEF.atr} ATR).</p>
        <p><b>Slope</b> = change of the EMA over the last 10 candles, in ATRs: rising above +0.3, falling below −0.3, otherwise flat.</p>
        <p><b>Touch</b> = a candle whose range reaches the average (within a quarter ATR). An earlier touch “held” if the close then moved 1.5 ATR away on the side it came from before closing 1 ATR beyond the other side within 20 candles; it “gave way” if the opposite came first. Look-back: 12 months daily, 2 years weekly, 5 years monthly.</p>
        <p><b>States</b> (fixed at the default zone): approaching, testing, bounced, reclaimed after breakdown, reclaimed from below, below and rejecting, breaking below, consolidating (3 or more crosses in 15 candles), slope conflict (a test from above while the average falls, or from below while it rises), not near, insufficient data. Weekly and monthly states use the candle still forming, so they can change before that candle closes.</p>
        <p><b>Research priority</b> is the weighted average of the visible components. A stock with Low or Very low liquidity is always ranked Low, however close it is. “Historical cohort reliability” stays n/a until that average and market-cap cohort has 20 resolved setups.</p>
        <p><b>Not available</b> (no verified source connected): sector, industry, valuation percentile, promoter pledge, surveillance status, free-float market cap. They are left out of the filters and not estimated.</p></details>
      <div class="note">Research tool only. Not investment advice. No return or profit is guaranteed. Always verify data and use your own judgment.</div>`;
    $$('[data-em]').forEach((b) => b.addEventListener('click', () => { emaSt.mode = b.dataset.em; save(); draw(); }));
    CF.bind($('#em-f'), cfg); ui(); draw();
  }

  const idxStI = keepSt('idx', { f: {} }), idxStC = keepSt('cmd', { f: {} });
  async function indicesPage(cmd) {
    app.innerHTML = '<div class="loading">Loading…</div>';
    await uniReady; if (!cmd && valOn()) { const mine = pageNo; await valNames(); if (mine !== pageNo) return; }
    const all = (universe.indices || []).filter((x) => !!x.k === !!cmd), failed = (universe.stats || {})[cmd ? 'assetFailed' : 'indexFailed'] || [];
    const title = cmd ? 'Commodities and ETFs' : 'Indices';
    if (!all.length) { app.innerHTML = `<div class="about"><h1>${title}</h1><div class="note warn">This data has not been built yet. It is added at the next 3:45 PM IST refresh.</div></div>`; return; }
    const groups = (cmd ? ['Metal prices', 'Gold ETFs', 'Silver ETFs', 'Energy prices', 'Index ETFs'] : ['Broad', 'Sector', 'Thematic', 'Other']).map((g) => [g, all.filter((x) => (x.g || 'Other') === g)]).filter(([, a]) => a.length);
    const idxSt = cmd ? idxStC : idxStI, wv = (x) => x[idxSt.tf || scr.f.tf];
    const IX = { dir: ['Wave direction', [['', 'Any'], ['1', 'Bullish'], ['-1', 'Bearish'], ['0', 'Sideways or no count']], (x, v) => { const w = wv(x), d = w && w.d ? w.d : 0; return d === +v; }],
      cf: ['Count confidence', [['', 'Any'], ['H', 'High only'], ['M', 'Medium or better']], (x, v) => { const w = wv(x), c = w && w.cf; return v === 'H' ? c === 'H' : c === 'H' || c === 'M'; }],
      g: ['Group', () => [['', 'All groups']].concat(groups.map(([g]) => [g, g])), (x, v) => (x.g || 'Other') === v],
      mth: ['Wave method', [['', 'Any'], ['N', 'NEoWave counts only'], ['E', 'Elliott counts only']], (x, v) => { const w = wv(x); return !!w && w.c !== 'NONE' && w.m === v; }] };
    // what a value is quoted in and where it trades: stated from the instrument's group, never guessed per row
    const unitOf = (x) => (!cmd ? 'Index points · NSE index' : /prices$/.test(x.g || '') ? 'US dollars · global futures (COMEX, NYMEX)' : 'Rupees · NSE');
    IX.unit = ['Quoted in and venue', () => [['', 'Any']].concat([...new Set(all.map(unitOf))].map((v) => [v, v])), (x, v) => unitOf(x) === v];
    const IXK = ['g', 'unit', 'dir', 'cf', 'mth'];
    const i8 = (v) => (ok(v) ? +(v * 100).toFixed(8) : null);
    const INF = { n_s: { label: 'Name', type: 'text', group: 'Numbers and text', get: (x) => x.n || x.s, alt: (x) => x.s, eg: 'Nifty' }, n_p: numF('Close', 'Numbers and text', (x) => (ok(x.p) ? x.p : null), { eg: '25,000' }), n_chg: numF('Day change at close', 'Numbers and text', (x) => i8(x.chg), { unit: '%', eg: '1' }),
      n_pos: numF('52-week position', 'Numbers and text', (x) => (x.h52 > x.l52 && ok(x.p) ? +(((x.p - x.l52) / (x.h52 - x.l52)) * 100).toFixed(8) : null), { unit: '%', eg: '80', help: '0 is the 52-week low, 100 is the 52-week high.' }),
      n_rr: numF('Reward to risk on this chart', 'Numbers and text', (x) => { const w = wv(x); return w && ok(w.rr) ? w.rr : null; }, { eg: '2', defOp: 'ge', missing: 'No valid levels' }) };
    Object.assign(INF, { vg: { label: 'Group', type: 'cat', group: 'Numbers and text', options: groups.map(([g]) => [g, g]), get: (x) => x.g || 'Other' }, vu: { label: 'Quoted in and venue', type: 'cat', group: 'Numbers and text', options: [...new Set(all.map(unitOf))].map((v) => [v, v]), get: unitOf }, vd: { label: 'Wave direction', type: 'cat', group: 'Numbers and text', options: [['1', 'Bullish'], ['-1', 'Bearish'], ['0', 'Sideways or no count']], get: (x) => { const w = wv(x); return String(w && w.d ? w.d : 0); } }, vc: { label: 'Confidence', type: 'cat', group: 'Numbers and text', options: CFO, get: (x) => { const w = wv(x); return (w && w.c !== 'NONE' && w.cf) || ''; } } });
    const ICOLS = [['n_s', cmd ? 'Instrument' : 'Index', 0], ['vg', 'Group', 0], ['vu', 'Quoted in · venue', 0], ['n_p', 'Close', 1], ['n_chg', 'Day %', 1], ['n_pos', '52w position %', 1], ['vd', 'Wave direction', 0], ['vc', 'Confidence', 0], ['n_rr', 'R/R', 1]];
    let idxFb = null;
    const iKit = colKit(idxSt, INF, cmd ? 'instruments' : 'indices', () => { if (idxFb) idxFb.paint(); drawI(); }, () => all.filter((x) => fpass(idxSt, IXK, x, IX)));
    const drawI = () => {
      saveSt(idxSt);
      $$('[data-im]').forEach((b) => { const on = b.dataset.im === (idxSt.mode || 'cards'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      if (idxSt.mode === 'table') { const rows = iKit.sorted(nfPass(idxSt, INF, all.filter((x) => fpass(idxSt, IXK, x, IX)))), g = (k, x) => INF[k].get(x), n1 = (v, d = 1) => (v == null ? '—' : num(v, d));
        $('#idx-body').innerHTML = rows.length ? `<div class="tablewrap" id="idx-wrap" data-keep="1" tabindex="0" role="region" aria-label="${title} table"><table class="scr idx-table"><thead><tr>${iKit.head(ICOLS)}</tr></thead><tbody>${rows.map((x) => { const w = wv(x), d = w && w.d ? w.d : 0;
          return `<tr class="rowlink scard" data-s="${esc(x.s)}" tabindex="0" role="link" aria-label="Open ${esc(x.n || x.s)}"><td class="fx"><span class="sym">${esc(x.n || x.s)}</span>${cmd ? '' : valLink(x.s)}</td><td>${esc(x.g || 'Other')}</td><td class="small">${esc(unitOf(x))}</td><td class="n">${ok(x.p) ? px(x.p) : '—'}</td><td class="n ${x.chg >= 0 ? 'pos' : 'neg'}">${ok(x.chg) ? spct(x.chg, 2) : '—'}</td><td class="n">${n1(g('n_pos', x), 0)}</td><td>${!w || w.c === 'NONE' ? 'No count' : d === 1 ? 'Bullish' : d === -1 ? 'Bearish' : 'Sideways'}</td><td>${w && w.cf ? ({ H: 'High', M: 'Medium', L: 'Low' }[w.cf] || '—') : '—'}</td><td class="n">${n1(g('n_rr', x), 2)}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="note">Nothing matches these filters.</div>';
        iKit.bind($('#idx-wrap'));
        $$('#idx-body .scard').forEach((c) => { c.addEventListener('click', (e) => { if (!e.target.closest('th,button,a')) go(c.dataset.s); }); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('a')) go(c.dataset.s); }); });
        return; }
      $('#idx-body').innerHTML = groups.map(([g, a]) => [g, nfPass(idxSt, INF, a.filter((x) => fpass(idxSt, IXK, x, IX)))]).filter(([, a]) => a.length).map(([g, a]) => `<h2 class="idx-h">${g === 'Broad' ? 'Broad market' : g === 'Sector' ? 'Sectors' : /prices$/.test(g) ? g + ' (global futures, US dollars)' : /ETFs$/.test(g) ? g + ' (NSE, rupees)' : g}</h2><div class="cards">${a.map(card).join('')}</div>`).join('') || '<div class="note">Nothing matches these filters.</div>';
      $$('#idx-body .scard').forEach((c) => { c.addEventListener('click', (e) => { if (e.target.closest('[data-star],a')) return; go(c.dataset.s); }); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('[data-star],a')) go(c.dataset.s); }); });
      $$('#idx-body [data-star]').forEach((b) => b.addEventListener('click', () => { const s = b.dataset.star; watch.has(s) ? watch.delete(s) : watch.add(s); saveWatch(); drawI(); }));
    };
    app.innerHTML = `
      <div class="hbar"><h1>${title}</h1>
        <div class="seg" role="group" aria-label="Wave chart timeframe">${[['wd', 'Daily'], ['ww', 'Weekly'], ['wm', 'Monthly']].map(([k, t]) => `<button data-tf="${k}" class="${scr.f.tf === k ? 'on' : ''}">${t}</button>`).join('')}</div>
        <div class="seg" role="group" aria-label="Layout"><button data-im="cards">Cards</button><button data-im="table">Table</button></div>
        <span class="sp"></span><span class="muted small">${all.length} ${cmd ? 'instruments' : 'indices'} · ${esc(datesOf(all))}</span></div>
      ${PG.head(cmd ? 'commodities' : 'indices')}${!cmd && valOn() ? '<p><a class="btn" href="#/ix">All indices and their stocks</a></p>' : ''}
      <div id="idx-body"></div>
      ${all.some((x) => x.po) ? `<p class="dim small">${all.filter((x) => x.po).length} ${cmd ? 'instruments' : 'indices'} carry a price only, with no daily history from the feed: ${all.filter((x) => x.po).map((x) => esc(x.n || x.s)).join(', ')}. Each shows the feed’s latest figure and its own date. If that date is today, the figure is not a final close. They have no wave count.</p>` : ''}
      ${failed.length ? `<div class="note">No data from the price feed today for: ${failed.map(esc).join(', ')}. ${NA} rather than estimated.</div>` : ''}`;
    $$('[data-tf]').forEach((b) => b.addEventListener('click', () => { scr.f.tf = b.dataset.tf; $$('[data-tf]').forEach((x) => x.classList.toggle('on', x === b)); drawI(); }));
    $$('[data-im]').forEach((b) => b.addEventListener('click', () => { idxSt.mode = b.dataset.im; drawI(); }));
    idxFb = fbar(idxSt, IXK, drawI, IX, null, INF);
    drawI();
  }
  // settled closes of a list: one date when they agree, a range when venues or holidays differ; price-only rows are counted apart
  function datesOf(a) { const s = a.filter((x) => !x.po).map((x) => x.d).filter(Boolean).sort(), q = a.filter((x) => x.po).length; if (!s.length) return q ? 'latest prices only' : 'no dates'; const lo = s[0], hi = s[s.length - 1], n = s.filter((d) => d !== hi).length; return (lo === hi ? `closes of ${dShort(hi)}` : `closes to ${dShort(hi)}, ${n} older (oldest ${dShort(lo)})`) + (q ? `; ${q} with a latest price only` : ''); }
  const FLAB = { status: 'Status', dir: 'Direction', wl: 'Wave', fam: 'Family', cs: 'Confirmation', cf: 'Confidence', trMax: 'Trigger within %', invMax: 'Invalidation within %', rrMin: 'Min R/R', qMin: 'Min quality', mcMin: 'Min MCap', mcMax: 'Max MCap', peMax: 'Max PE', pbMax: 'Max PB', roeMin: 'Min ROE %', roceMin: 'Min ROCE %', deMax: 'Max D/E', sgMin: 'Min sales 3y %', pgMin: 'Min profit 3y %', omMin: 'Min op. margin %', fcf: 'Free cash flow', posMin: '52w pos min %', posMax: '52w pos max %' };
  function drawChips(wlOnly) {
    const el = $('#chips'); if (!el) return;
    const pr = PRESETS.find((p) => p.id === scr.f.preset), n = Object.keys(scr.cf).length;
    const fn = $('#scr-fn'); if (fn) fn.textContent = `Filters (${n})`;
    const ug = uniGate(wlOnly), cx = uniConflict(wlOnly), hid = scr.view === 'table' ? Object.keys(scr.cf).filter((k) => COLS.some((c) => c.k === k) ? !(scr.cols || COLS.filter((c) => !c.opt).map((c) => c.k)).includes(k) && k !== 's' : true) : [];
    el.innerHTML = (hasF() && ug.gate ? '<button class="fchip" data-clr="uni" title="Show every listed company">Companies: PE above 0 ✕</button>' : '') + (hasF() && !ug.gate && ug.why && !wlOnly ? `<span class="fchip" id="uni-why">All companies, because of ${esc(ug.why)}</span>` : '')
      + (pr ? `<button class="fchip" data-clr="preset" title="Remove this scan">Scan: ${esc(pr.t)} ✕</button>` : '') + CF.chips(scrCfg) + (hid.length ? `<span class="dim small" id="scr-hid">${hid.length} filter${hid.length > 1 ? 's are' : ' is'} on a column that is not shown: ${hid.map((k) => esc(SF[k].label)).join(', ')}</span>` : '')
      + (cx ? `<div class="note warn" id="uni-cx" role="status" style="flex:1 1 100%"><b>These two conditions work against each other:</b> “${esc(cx.a)}” and “${esc(cx.b)}”. A company with a loss or no earnings figure has no positive PE. <button class="btn sm" type="button" data-cxfix="${cx.fix}">Remove the PE condition</button> <button class="btn sm" type="button" data-cxfix="pf">Remove the earnings condition</button> <span class="dim">Your other filters stay.</span></div>` : '')
      + (() => { const c = scr.cf.pe; if (ug.gate || !c || peNeedsPositive(c) || !['lt', 'le', 'between'].includes(c.op) || peNotPositive(c)) return ''; const k = filtered(wlOnly).filter((x) => x.pe <= 0).length; return k ? `<span class="dim small" id="pe-neg">${k.toLocaleString('en-IN')} of these have a negative PE, which means a loss, not a low price.</span>` : ''; })();
    el.hidden = !el.innerHTML;
    $$('[data-cxfix]', el).forEach((b) => b.addEventListener('click', () => { const k = b.dataset.cxfix; if (k === 'pf') { delete scr.cf.pf; delete scr.cf.plr; delete scr.cf.strict; } else { if (k !== 'uni') delete scr.cf.pe; if (k !== 'pe') scr.f.uni = 'auto'; } scr.page = 0; drawRows(wlOnly); }));
    $$('[data-clr]', el).forEach((b) => b.addEventListener('click', () => { if (b.dataset.clr === 'uni') scr.f.uni = 'all'; else scr.f.preset = ''; scr.page = 0; screenerPage(wlOnly); }));
  }
  const wlOnlyNow = () => /^#\/watchlist/.test(location.hash);
  function downloadCSV(rows) {
    const head = ['Symbol', 'Company', 'Close', 'Close date', 'Day change at close %', 'Latest quote', 'Quote change %', 'Quote last trade (IST)', 'Quote mode', 'Market cap (Rs Cr)', 'PE', 'PB', 'ROE %', 'ROCE %', 'Debt/Equity', 'Sales 3y %', 'Profit 3y %', 'Quality score', 'Earnings category', 'Earnings period end', 'Loss reduction %', 'Better quarters', 'Stricter recovery screen', 'Sector', 'Average traded value (Rs Cr a day)', 'Daily wave', 'Weekly wave', 'Monthly wave', 'Research status', 'Trigger', 'Invalidation', 'Target 1', 'R/R', 'Data date'];
    const now = Date.now(); let held = 0;
    const p = (v) => (ok(v) ? (v * 100).toFixed(2) : ''), w = (x) => (x ? `${x.pn || x.l} (${x.dr || ''}, ${x.cs || ''})` : '');
    const lines = rows.map((x) => { const s = selW(x) || {}; const q = pxMode === 'close' ? null : LIVE.get(x.s), qm = q ? WQ.mode(q, now) : null; if (q) held++; return [x.s, x.n, x.p, x.d, p(x.chg), q ? q.p : '', q ? p(q.chg) : '', q && ok(q.t) ? WQ.istDay(q.t) + ' ' + WQ.clock(q.t, true) : '', qm ? qm.short : '', x.mc, x.pe, x.pb, p(x.roe), p(x.roce), x.de, p(x.sg), p(x.pg), x.q, x.pfc ? WFProfit.label(x.pfc) : 'Not classified', x.pas || '', x.plr, x.pqi, (x.pfb || []).includes('strict-improving-losses') ? 'Passes' : 'No', x.sec || '', x.adv, w(x.wd), w(x.ww), w(x.wm), x.v ? x.v.l : '', s.tr, s.inv, s.t1, s.rr, x.d].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','); });
    const qv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, act = Object.keys(scr.cf).map((k) => CF.core.describe(SF[k], scr.cf[k])), pr = PRESETS.find((q) => q.id === scr.f.preset);
    const older = rows.filter((x) => x.d && closeDay() && x.d < closeDay()).length;
    const meta = [['WaveFolio screen'], ['Price basis', 'Settled close. Rows are matched, ordered and counted on the Close column only.'], ['Close date (list cutoff)', closeDay() || ''], ['Rows with an older close date', older], ['List built (IST)', universe.built ? WQ.istDay(Date.parse(universe.built)) + ' ' + WQ.clock(Date.parse(universe.built), true) : ''], ['Exported (IST)', WQ.istDay(now) + ' ' + WQ.clock(now, true)],
      ['Latest quote coverage', pxMode === 'close' ? 'Switched off' : `${held} of ${rows.length} rows (quotes are held only for rows that were on screen; blank = not held, never zero)`], ['Latest quotes read (IST)', held && live.at ? WQ.clock(live.at, true) : ''], ['Quote source', 'Yahoo Finance quote feed; it can lag the exchange and is not an exchange feed'], ['Wave columns use the chart', { wd: 'Daily', ww: 'Weekly', wm: 'Monthly' }[scr.f.tf]], ['Companies', uniGate(wlOnlyNow()).gate ? 'Trailing PE above 0' : wlOnlyNow() ? 'Watchlist' : 'All listed companies'], ['Earnings category', 'Classified from provider statements, not from exchange filings; ' + WFProfit.VERSION], ['Scan', pr ? pr.t : 'None'], ['Filters (all must hold)', act.length ? act.join(' AND ') : 'None'], ['Rows', rows.length], ['Units', 'Percentages in percent; market cap in INR crore. Blank = unavailable, never zero.'], []].map((m) => m.map(qv).join(',')).join('\n');
    const blob = new Blob(['\ufeff' + meta + '\n' + head.join(',') + '\n' + lines.join('\n')], { type: 'text/csv' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `wavefolio-screen-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- alerts ----------
  function evalAlerts(sym, price, asOf) {
    let changed = false;
    alerts.forEach((a) => {
      if (sym && a.sym !== sym) return;
      const px = sym ? price : uniMap.get(a.sym)?.p, when = sym ? asOf : (universe.built ? Date.parse(universe.built) : null);
      if (!ok(px)) return;
      a.lastPrice = px; a.checked = when || Date.now(); a.ran = Date.now(); a.src = sym ? 'page' : 'list'; a.srcDay = sym ? null : (uniMap.get(a.sym) || {}).d || null;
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
    const all = alerts.slice().sort((a, b) => (a.status === 'fired' ? 0 : 1) - (b.status === 'fired' ? 0 : 1) || b.created - a.created);
    const SN = { fired: 'Fired', stale: 'Stale', pending: 'Pending' };
    const AF = { sym: { label: 'Stock', type: 'text', group: 'Alert', get: (a) => a.sym, eg: 'TCS' }, type: { label: 'Condition', type: 'cat', group: 'Alert', options: [['above', 'At or above a price'], ['below', 'At or below a price'], ['near', 'Within 3% of a price']], get: (a) => (a.type === 'above' || a.type === 'below' ? a.type : 'near') },
      level: numF('Alert price', 'Alert', (a) => (ok(a.level) ? a.level : null), { unit: '₹', eg: '500' }), status: { label: 'Status', type: 'cat', group: 'Alert', options: Object.entries(SN), get: (a) => (SN[a.status] ? a.status : 'pending') },
      last: numF('Price it was checked against', 'Alert', (a) => (ok(a.lastPrice) ? a.lastPrice : null), { unit: '₹', eg: '500', missing: 'Not checked yet' }), created: { label: 'Created', type: 'date', group: 'Alert', get: (a) => new Date(a.created + 19800000).toISOString().slice(0, 10) }, why: { label: 'Why', type: 'text', group: 'Alert', get: (a) => a.label || '', eg: 'target' }, ran: { label: 'Check last ran', type: 'date', group: 'Alert', get: (a) => { const t = a.ran || a.checked; return t ? new Date(t + 19800000).toISOString().slice(0, 10) : ''; } } };
    const ACOLS = [['sym', 'Stock', 0], ['type', 'Condition', 0], ['why', 'Why', 0], ['status', 'Status', 0], ['last', 'Price it was checked against', 1], ['ran', 'Check last ran', 0], ['created', 'Created', 0], ['x', '', 0]];
    const alSt = alertsPage.st || (alertsPage.st = keepSt('alerts', {}));
    const drawA = () => { if (!all.length) return; const rows = kitA.sorted(kitA.filter(all));
      $('#al-head').innerHTML = kitA.head(ACOLS); $('#al-chips').innerHTML = kitA.chips() + `<span class="dim small" id="al-count">${rows.length} of ${all.length} alerts</span>`;
      $('#al-rows').innerHTML = rows.map((a) => `<tr><td><a href="#/s/${encodeURIComponent(a.sym)}"><b class="mono">${esc(a.sym)}</b></a></td><td>${alertText(a)}</td><td class="muted">${esc(a.label)}</td>
        <td>${toneBadge(a.status === 'fired' ? 'Fired' : a.status === 'stale' ? 'Stale' : 'Pending', a.status === 'fired' ? 'buy' : a.status === 'stale' ? 'neutral' : 'watch')}${a.status === 'fired' ? ` <span class="dim small">at ₹${fmt(a.firedPrice)}</span>` : ''}</td>
        <td class="n">${ok(a.lastPrice) ? '₹' + fmt(a.lastPrice) : '—'}<span class="dim small al-src">${a.src === 'page' ? 'last settled close on the stock page' : a.srcDay ? 'close of ' + dShort(a.srcDay) + ' (list)' : 'closing price from the list'}</span></td><td class="muted">${a.ran ? dt(a.ran, true) : a.checked ? dt(a.checked, true) : 'Not yet'}</td><td class="muted">${dt(a.created)}</td><td><button class="btn" data-del="${a.id}">Remove</button></td></tr>`).join('') || '<tr><td colspan="8" class="muted" style="padding:22px">No alert matches these filters. Remove one above.</td></tr>';
      $$('[data-del]').forEach((b) => b.addEventListener('click', () => { alerts = alerts.filter((a) => a.id !== b.dataset.del); saveAlerts(); alertsPage(); })); };
    const kitA = colKit(alSt, AF, 'alerts', drawA, () => all);
    app.innerHTML = `<div class="hero"><div><h1>Alerts</h1><p>Price levels you saved on stock pages. They live in this browser only and are checked only while WaveFolio is open in it. Nothing is sent: no push notification, email or message, and nothing runs when the site is closed.</p></div></div>
      ${all.length ? `<div id="al-chips"></div><div class="tablewrap" id="al-wrap"><table class="scr cf-t"><thead><tr id="al-head"></tr></thead><tbody id="al-rows"></tbody></table></div>` : '<div class="note"><b>No alerts yet.</b> Open a stock and press “Create alert”.</div>'}
      ${all.length ? `<p class="small" id="al-sum">${all.length} saved: ${all.filter((a) => a.status === 'fired').length} fired, ${all.filter((a) => a.status !== 'fired' && a.status !== 'stale').length} waiting, ${all.filter((a) => a.status === 'stale').length} older than 45 days. Compared with settled closes only, so a level crossed during today’s session does not fire until the close.</p>` : ''}
      <div class="note warn" id="al-honest"><b>What these alerts can and cannot do.</b> A check runs only when this browser opens WaveFolio: the list’s closing price (list built ${universe.built ? dt(universe.built, true) : '—'}) is compared with your level, and again with the last settled close when you open that stock’s page. Intraday quotes, day highs and day lows are <b>not</b> evaluated. So a level that was touched during a session and closed back on the other side, or was reached on a day you did not open the site and then reversed, <b>can be missed</b>. “Pending” means “not reached at any close this browser has checked”, not “never reached”. Do not rely on this page to watch a level.</div>
      <div class="note"><b>Pending</b> = not reached at a checked close. <b>Fired</b> = condition met at the close shown. <b>Stale</b> = pending for more than 45 days.<br>
      <b>Not available yet</b> (they need a server that runs when the site is closed, and verified news feeds): alerts on wave-count changes, timeframe-alignment changes, earnings, concalls, order-book updates, score changes and PE thresholds.</div>`;
    alerts.forEach((a) => { if (a.status === 'fired') a.seen = true; }); saveAlerts();
    kitA.bind($('#al-wrap'), $('#al-chips')); drawA();
  }

  // ---------- stock workspace: sticky sections ----------
  const WS_TABS = [['ov', 'Overview'], ['tech', 'Technicals'], ['vcp', 'VCP'], ['fund', 'Fundamentals'], ['ema', 'EMA Radar'], ['news', 'News & Filings'], ['perf', 'Performance'], ['audit', 'Audit']];
  function wsTab(t, sym, A, noScroll) {
    if (!WS_TABS.some(([k]) => k === t)) t = 'ov';
    view.tab = t; store.set('wsTab', t);
    $$('#ws [data-sec]').forEach((el) => { el.hidden = !el.dataset.sec.split(' ').includes(t); });
    $$('#wsnav button').forEach((b) => { const on = b.dataset.t === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); if (on && b.scrollIntoView && !noScroll) b.scrollIntoView({ block: 'nearest', inline: 'center' }); });
    wsSay(t, sym, view.A || A);
    if (t === 'tech') renderTF(sym, view.A || A); // the chart needs its real width, so it is drawn when the section is shown
    if (t === 'perf') renderStockPerf(sym, A);
    if (t === 'vcp') drawVcpChart();
    try { fitTables(); } catch { /* layout helper */ }
    if (!noScroll) { const n = $('#wsnav'); if (n && n.getBoundingClientRect().top <= (parseFloat(n.style.top) || 0) + 1) n.scrollIntoView({ block: 'start' }); }
  }
  // the one thing to take from the open section, built only from figures already on this page
  let wsFund = null, wsPerf = null;
  function wsSay(t, sym, A) {
    const el = $('#ws-say'); if (!el) return; const o = A.overall, NM = { bullish: 'up', bearish: 'down', sideways: 'sideways', transitional: 'not settled' };
    const S = { ov: () => `${o.label}. ${alignSay(o)}.`,
      tech: () => TFS.map((tf) => { const x = A.res[tf], p = x && x.primary; return `${NW.TF[tf].name}: ${p ? `${NM[p.direction] || 'not settled'} (${p.name || p.structure})` : x && x.error ? 'insufficient history' : 'no active count'}`; }).join('. ') + '.',
      vcp: () => { const c = renderVCP.last; return c && c.sym === sym ? `${c.vv[0].replace(/\.$/, '')}. ${c.tt.pass} of ${c.tt.of} long-term uptrend checks pass. This is separate from the wave count.` : 'Too little daily history to look for a tightening base. This is separate from the wave count.'; },
      fund: () => (wsFund && wsFund.s === sym ? wsFund.x : 'Reported company figures. They do not say when a price will move.'),
      ema: () => { const n = stockEma(A)['1d'].filter((x) => x.ok).sort((p, q) => p.atrd - q.atrd)[0]; return n ? `The close is ${num(Math.abs(n.dist), 2)}% ${n.dist >= 0 ? 'above' : 'below'} its nearest daily average, the ${n.n}-day. Being near an average is not a signal.` : 'Insufficient history for a daily average.'; },
      news: () => 'Headlines only. WaveFolio does not judge them, and they do not change the verdict.',
      perf: () => (wsPerf && wsPerf.s === sym ? wsPerf.x : 'What happened after each signal recorded for this stock.'),
      audit: () => 'How the count was made, from which candles, and what is missing. An automated rule engine made it; no analyst has reviewed it.' };
    el.textContent = (S[t] || S.ov)();
  }
  const dayOf = (t) => new Date(t + 19800e3).toISOString().slice(0, 10);
  function stockEma(A) { const ch = {}; TFS.forEach((tf, i) => { const c = A.charts[i]; ch[tf] = c && !c.error ? c.bars : []; }); return EM.all(ch); }
  function stockAdv(A) { const b = ((A.charts[0] || {}).bars || []).slice(-20).filter((x) => x.v > 0); return b.length >= 10 ? b.reduce((m, x) => m + x.c * x.v, 0) / b.length / 1e7 : null; }
  // nearest average on each timeframe, one short line each
  function emaLines(em, sym) {
    return TFS.map((tf) => { const a = em[tf].filter((x) => x.ok).sort((p, q) => p.atrd - q.atrd)[0]; if (!a) return `<div><em>${EM.TFN[tf]}</em><b class="dim">Insufficient data</b></div>`;
      return `<div><em>${EM.TFN[tf]} · nearest EMA ${a.n}</em><b>${num(a.atrd, 2)} ATR ${a.dist >= 0 ? 'above' : 'below'} at the close (${a.dist >= 0 ? '+' : ''}${num(a.dist, 2)}%), ${slopeW(a)}</b><span class="dim small">${esc(EM.STATES[a.st][0])}${sym ? ' ' + LD(sym, a.ema, 'pl') : ''}</span></div>`; }).join('');
  }
  function renderWorkspace(sym, A, u, daily, isIdx, kind) {
    const em = stockEma(A), conf = EM.confluence(em), adv = isIdx && kind !== 'etf' ? null : stockAdv(A), lq = EM.liq(adv), ci = EM.cohort(u.mc), o = A.overall;
    const src = A.res[o.from] || TFS.map((t) => A.res[t]).find((r) => !r.error), p = src && src.primary, lv = p && p.check && p.check.ok ? p.levels : {};
    const fr = freshness(daily, kind, isIdx), nb = TFS.map((t, i) => { const ch = A.charts[i], qy = ch && ch.quality; return `${NW.TF[t].name} ${ch && ch.bars ? ch.bars.length : 0}${qy && qy.rebuilt ? ' (' + (/daily/.test(qy.basis) ? 'rebuilt from daily' : /approx/.test(qy.basis) ? 'approximate' : 'merged') + ')' : ''}${qy && qy.check && !qy.check.ok ? ' ⚠' : ''}`; }).join(' · ');
    const F = (l, v, cls = '') => `<div class="${cls}"><em>${l}</em><b>${v}</b></div>`;
    const facts = [
      F('NSE symbol', esc(sym)), F('Sector', `<span class="js-sec">${isIdx ? 'Not applicable' : NA}</span>`), F('Industry', `<span class="js-ind">${isIdx ? 'Not applicable' : NA}</span>`),
      F('Market cap', ok(u.mc) ? '₹' + num(u.mc, 0) + ' Cr' : isIdx ? 'Not applicable' : NA), F('Market-cap cohort', ci >= 0 ? EM.COHORTS[ci][2] : isIdx ? 'Not applicable' : NA), F('Free-float market cap', isIdx ? 'Not applicable' : NA),
      F('Liquidity', ok(adv) ? `${lq.label} <span class="dim small">₹${num(adv, adv < 10 ? 2 : 0)} Cr/day</span>` : isIdx ? 'Not applicable' : NA), F('Data quality', `${esc(fr.k)} <span class="dim small">candles: ${nb}</span>`),
    ].join('');
    const hf = $('#wsfacts'); if (hf) hf.innerHTML = facts;
    const es = $('#emastrip'); if (es) es.innerHTML = `<div class="ws-el"><span class="eyebrow">EMA status</span>${conf.label ? `<span class="tag tag-inf">${esc(conf.label)}</span>` : '<span class="dim small">price is not near any of the 12 averages</span>'}</div><div class="ws-eg">${emaLines(em, sym)}</div>`;
    const mon = (o.change || []).slice(0, 4);
    const ov = $('#ovc'); if (ov) ov.innerHTML = `<h3>Overview</h3>
      <div class="ws-facts ws-of">${facts}</div>
      <div class="ws-2">
        <div><h4>Verdict in one place</h4><table class="levels">
          <tr><td>Research verdict</td><td>${toneBadge(o.label, o.tone)}</td></tr><tr><td>Timeframes</td><td>${alignSay(o)}</td></tr>
          <tr><td>Primary trigger</td><td>${ok(lv.trigger) && p && !p.stage1 ? fmt(lv.trigger) + ` <span class="dim small">${esc(src.name || '')}</span>` : p && p.stage1 && !p.done ? 'Already confirmed' : noLevel(p)}</td></tr>
          <tr><td>Wave fails at</td><td>${ok(lv.invalidation) ? fmt(lv.invalidation) + ` <span class="dim small">${esc(src.name || '')}</span>` : noLevel(p)}</td></tr></table>
          <div id="mt-box"></div><h4 style="margin-top:14px">What to monitor next</h4>${mon.length ? `<ul class="vc-n">${mon.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : `<div class="na">Nothing specific: no active count with levels.</div>`}</div>
        <div><h4>Key fundamentals</h4>${isIdx ? '<div class="na">Not applicable to an index, commodity or fund.</div>' : `<table class="levels">
          <tr><td>Fundamentals score</td><td>${ok(u.q) ? u.q + ' of 100' : NA}</td></tr><tr><td>PE</td><td>${ok(u.pe) ? num(u.pe) : NA}</td></tr><tr><td>ROE · ROCE</td><td>${pct(u.roe)} · ${pct(u.roce)}</td></tr>
          <tr><td>Sales · profit growth, 3 years</td><td>${pct(u.sg)} · ${pct(u.pg)}</td></tr><tr><td>Debt to equity</td><td>${ok(u.de) ? num(u.de, 2) : NA}</td></tr></table>`}
          <h4 style="margin-top:14px">Latest material event</h4><div id="ovnews" class="small muted">${isIdx ? 'Not applicable.' : 'Loading the latest headline…'}</div></div>
      </div>`;
    // EMA Radar section for this stock
    const ec = $('#emac'); if (ec) {
      const row = (x) => (!x.ok ? `<tr><td>EMA ${x.n || ''}</td><td colspan="7" class="dim">Insufficient data${x.need ? ` (needs ${x.need} candles, has ${x.have})` : ''}</td></tr>`
        : `<tr><td><b>EMA ${x.n}</b></td><td class="n">${fmt(x.ema)}</td><td class="n ${x.dist >= 0 ? 'pos' : 'neg'}">${x.dist >= 0 ? '+' : ''}${num(x.dist, 2)}%</td><td class="n">${LD(sym, x.ema, 'pl')}</td><td class="n">${num(x.atrd, 2)}</td><td>${slopeW(x)}</td><td>${toneBadge(EM.STATES[x.st][0], EM.STATES[x.st][1])}</td><td>${x.touches ? `${x.touches}: held ${x.held}, gave way ${x.gave}` : 'none'}${x.since != null ? ` <span class="dim small">${x.since === 0 ? 'touching now' : `last ${x.since} candle${x.since > 1 ? 's' : ''} ago`}</span>` : ''}</td></tr>`);
      const nearS = conf.near.slice().sort((p2, q2) => p2.atrd - q2.atrd).slice(0, 3);
      ec.innerHTML = `<h3>EMA Radar · ${esc(sym)}</h3>
        <p class="small" style="margin:0 0 8px">${conf.label ? `<span class="tag tag-inf">${esc(conf.label)}</span> ` : ''}${nearS.length ? nearS.map((x) => esc(EM.sentence(x))).join(' ') + ' An average is a potential support or resistance zone, subject to confirmation.' : 'Price is not near any of the twelve averages (default zone: 1.5% or 0.75 ATR).'}</p>
        ${TFS.map((tf) => `<h4>${EM.TFN[tf]}</h4><div class="tablewrap flat"><table class="scr ema-t"><thead><tr><th>Average</th><th class="n">Value</th><th class="n">Close vs EMA</th><th class="n">Latest quote vs EMA</th><th class="n">ATR distance</th><th>Slope</th><th>State</th><th>Touches, last ${EM.LOOKN[tf]}</th></tr></thead><tbody>${em[tf].map(row).join('')}</tbody></table></div>`).join('')}
        <p class="dim small" style="margin:8px 0 0"><span class="tag tag-calc">Calculated</span> Close vs EMA = (last settled close − EMA) ÷ EMA × 100. Latest quote vs EMA uses the same frozen EMA and the latest quote, when one dated today is held; it is a reference only and does not change the state shown. ATR distance = |Close − EMA| ÷ 14-candle ATR of that timeframe. Calculated in your browser from the candles on this page (${esc(EM.VERSION)}). <a href="#/ema">Open the EMA Radar for all stocks</a></p>`;
    }
    wsSticky();
    return { em, conf, adv };
  }
  // the section bar sticks just under the site header where that header is itself sticky (desktop), and at the very top on phones
  function wsSticky() { const n = $('#wsnav'), tp = $('.top'); if (!n) return; const h = tp && getComputedStyle(tp).position === 'sticky' ? tp.offsetHeight : 0; n.style.top = h + 'px'; n.style.scrollMarginTop = h + 'px'; }
  window.addEventListener('resize', () => wsSticky());
  // this stock's own signal history, with a replay of what the chart looked like on the signal day
  async function renderStockPerf(sym, A) {
    const el = $('#sperf'); if (!el || el.dataset.done === sym) return; el.dataset.done = sym;
    el.innerHTML = '<h3>Signal history</h3><div class="muted">Loading…</div>';
    let j; try { j = await getJSON(`${API}/signals?s=${encodeURIComponent(sym)}`); } catch (e) { el.dataset.done = ''; el.innerHTML = `<h3>Signal history</h3><div class="note">Signal log: ${NA} (${esc(e.message)}).</div>`; return; }
    fixLedger(j); // same dated correction as the Performance page: impossible levels are counted as no levels
    const W = (j.sig || []).slice().sort((a, b) => b.d.localeCompare(a.d)), E = ((j.ema && j.ema.sig) || []).slice().sort((a, b) => b.d.localeCompare(a.d));
    const AS = await second(), sa = (r, ema) => (AS ? AS.of(r, ema, (ema ? j.ema && j.ema.asOf : j.asOf) || closeDay()) : null), note = (a) => (a && a.why.length ? `<span class="dim small" style="display:block;white-space:normal;min-width:180px">${esc(AS.words(a))}.</span>` : ''); if (AS) AS.learn(j); if (!el.isConnected || el.dataset.done !== sym) return;
    const tw = emaTally(W.filter((r) => r.t1 != null && r.inv != null)), te = emaTally(E);
    wsPerf = { s: sym, x: tw.n ? `${tw.n} wave signal${tw.n > 1 ? 's' : ''} with levels recorded: ${tw.T} reached the target first, ${tw.I} invalidated first, ${tw.pend} still open.${tw.res < 20 ? ' Too few finished to judge the method on this stock.' : ''}` : 'No wave signal with levels has been recorded for this stock yet.' }; if (view.tab === 'perf') wsSay('perf', sym, A);
    const line = (name, t) => `<tr><td>${name}</td><td class="n">${t.n}</td><td class="n pos">${t.T}</td><td class="n neg">${t.I}</td><td class="n">${t.pend}</td><td>${t.res >= 20 ? pct(t.acc, 0) + ` of ${t.res}` : `not quoted (${t.res} resolved)`}</td></tr>`;
    const rc = (v) => `<td class="n ${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${ok(v) ? spct(v) : '<span class="dim">pending</span>'}</td>`;
    const out = (r) => (r.o === 'T' ? '<span class="pos">Target first</span>' : r.o === 'I' ? '<span class="neg">Invalidation first</span>' : r.o === 'N' ? 'No follow-through' : '<span class="dim">Pending</span>');
    const since = (a) => (a.rl == null ? `<td class="n"><span class="dim">${esc(AS.SHORT[a.follow])}</span></td>` : rc(a.rl).replace('</td>', `<span class="dim small" style="display:block">${a.how === 'prices' ? 'from the two prices, ' : 'to '}${esc(a.pxD || a.thru || '')}</span></td>`));
    const TFL = { D: 'Daily', W: 'Weekly', M: 'Monthly' };
    const byTf = ['D', 'W', 'M'].map((tf) => line(`Wave setups from the ${TFL[tf].toLowerCase()} count`, emaTally(W.filter((r) => r.tf === tf && r.t1 != null && r.inv != null)))).join('');
    el.innerHTML = `<h3>Signal history · ${esc(sym)}</h3>
      <div class="tablewrap flat"><table class="scr"><thead><tr><th>Group</th><th class="n">Signals</th><th class="n">Target first</th><th class="n">Invalidation first</th><th class="n">Pending</th><th>Target first among resolved</th></tr></thead><tbody>${line('<b>NeoWave research signals</b>', tw)}${byTf}${line('<b>EMA setups</b>', te)}</tbody></table></div>
      <p class="dim small" style="margin:6px 0 12px">One stock rarely has enough resolved signals for a meaningful percentage, so the share reaching target first is quoted only from 20 resolved. It is an event frequency, not a profit or a win rate. Pending signals are not counted as wins or losses. Wave log since ${esc(j.started || '—')}; EMA log since ${esc((j.ema && j.ema.started) || 'the next refresh')}.</p>
      <h4>NeoWave signals</h4>${W.length ? `<div class="tablewrap flat"><table class="scr"><thead><tr><th>Date</th><th>Setup</th><th class="n">Reference</th><th class="n">Last price</th><th class="n">1 day</th><th class="n">1 week</th><th class="n">1 month</th><th class="n">Since</th><th>Outcome</th><th>Replay</th></tr></thead><tbody>${W.map((r) => `<tr><td class="muted">${esc(r.d)}</td><td>${esc((PK[r.k] || [r.k])[0])}${r.i ? ' <span class="dim small">start cohort</span>' : ''}</td><td class="n">${fmt(r.p)}</td><td class="n">${ok((uniMap.get(r.s) || {}).p) ? fmt(uniMap.get(r.s).p) : '<span class="dim">—</span>'}</td>${rc(r.r1)}${rc(r.r5)}${rc(r.r21)}${AS ? since(sa(r, false)) : rc(r.rl)}<td>${r.t1 == null ? '<span class="dim">no levels</span>' : out(r)}${note(sa(r, false))}</td><td><button class="btn sm" data-replay="${esc(r.d)}">Replay</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="na">No research signal has been logged for this stock.</div>'}
      <h4 style="margin-top:14px">EMA setups</h4>${E.length ? `<div class="tablewrap flat"><table class="scr"><thead><tr><th>Date</th><th>Setup</th><th class="n">Reference</th><th class="n">ATR dist.</th><th class="n">Since</th><th class="n">5 days</th><th class="n">21 days</th><th class="n">63 days</th><th class="n">Worst move against</th><th>Outcome</th><th>Replay</th></tr></thead><tbody>${E.map((r) => `<tr><td class="muted">${esc(r.d)}</td><td>${esc(EM.STATES[r.k][0].replace('EMA', TFL[r.tf] + ' EMA ' + r.n))}</td><td class="n">${fmt(r.p)}</td><td class="n">${num(r.ad, 2)}</td>${AS ? since(sa(r, true)) : rc(r.nb ? r.rl : null)}${rc(r.r5)}${rc(r.r21)}${rc(r.r63)}<td class="n neg">${ok(r.dd) && r.nb ? pct(r.dd, 1) : '—'}</td><td>${out(r)}${note(sa(r, true))}</td><td><button class="btn sm" data-replay="${esc(r.d)}">Replay</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="na">No EMA setup has been logged for this stock yet. Logging began with the EMA Radar; setups are written from the following refresh onward.</div>'}
      <p class="dim small" style="margin:10px 0 0">Replay redraws the chart using only candles up to the signal date, with today’s engine version. It shows what the data looked like then; it cannot restore an older engine’s exact count.</p>`;
    $$('#sperf [data-replay]').forEach((b) => b.addEventListener('click', () => startReplay(sym, A, b.dataset.replay)));
    try { fitTables(); } catch { /* layout helper */ }
    if (pctOn()) pctStock(sym, el, j);
    if (vcpOn()) vcpHistory(sym, el);
    stockExits(sym, el);
  }
  async function pctStock(sym, el, j) { const box = document.createElement('div'); box.className = 'pq pq-stk'; el.prepend(box); const P = await pctLoad(); if (!P || !box.isConnected) return; const C = await pctParts(P, j.sig || [], (j.ema && j.ema.sig) || []); if (box.isConnected) await P[0].stockBlock(box, sym, C); }
  async function vcpHistory(sym, el) { const box = document.createElement('div'); el.appendChild(box); const M = await vcpResults(); if (!M) return; const { rec } = await M.load(getJson); if (!box.isConnected) return; box.className = 'v4-stk'; box.innerHTML = M.stockBlock(rec, sym, esc).replace('<h3>VCP results for this stock</h3>', '<h4 style="margin-top:16px">VCP setups and breakouts</h4>'); }
  // the simulated exits of this stock's own logged signals, from the published comparison (same trades, same formulas); a custom stop runs here on the same candles
  async function stockExits(sym, el) {
    if ((window.WFSwitch || {}).exitChoices === false) return; const box = document.createElement('div'); box.id = 'sx'; el.appendChild(box); box.innerHTML = '<h4 style="margin-top:16px">Exits compared on this stock</h4><div class="muted">Loading…</div>';
    const [X, BK, XP, XS, XB] = await Promise.all([getJson('data/exit-research.json'), getJson('data/exit-books.json'), import('./exit-plan.mjs').catch(() => null), import('./exit-sim.mjs').catch(() => null), import('./exit-books.mjs').catch(() => null)]); if (!box.isConnected) return;
    const H = '<h4 style="margin-top:16px">Exits compared on this stock</h4>', rows = X && X.rows ? X.rows.filter((r) => r.s === sym) : []; if (!XP || !XS || !X || !X.rows) { box.innerHTML = H + '<div class="na">Unavailable: the exit comparison has not been published yet.</div>'; return; }
    if (!rows.length) { box.innerHTML = H + '<div class="na">This stock has no new bullish signal in the exit comparison. The comparison covers bullish signals logged since tracking began; bearish signals are not traded in it.</div>'; return; }
    let id = 'wave', pctv = 6, P = null; const SN = { NF: 'No fill', NR: 'Not run', O: 'Open', S: 'Stopped', T: 'Target', X: 'Time exit' }, idx = (k) => X.policies.indexOf(k);
    const tradeOf = async (r, k, pc) => { if (!r.tr) return null; if (k === 'wave-close') return (BK && BK.closeTrades && BK.closeTrades[r.id]) || null; if (k !== 'custom') return r.tr[idx(k)] || null; if (!P) P = await getJson('data/exit-paths.json'); const b = XB && XB.pathMap(P, r.id); if (!b || !(pc > 0 && pc < 100)) return null; return XB.tuple(XS.simulate(b, { inv: r.inv, t1: r.t1, atr: r.atr }, { type: 'fixed', pct: pc }, X.rules)); };
    const W3 = (r) => (r.st === 'I' ? 'Invalidated ' + esc(r.br ? r.br.d : '') + (r.br && r.br.wick ? ' (wick only)' : '') : r.st === 'T' ? 'Target first' : r.st === 'O' ? 'Open' : r.t1 == null ? 'No levels' : 'Waiting');
    const draw = async () => { const T = await Promise.all(rows.map((r) => tradeOf(r, id, pctv))); if (!box.isConnected) return; const foc = document.activeElement && document.activeElement.id; const D = '<span class="dim">—</span>', pc = (v) => (ok(v) ? `<span class="${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${spct(v, 2)}</span>` : D);
      const st = (r) => { if (!r.en || !r.en.px) return null; return XP.exitPlan({ entry: r.en.px, inv: r.inv, t1: r.t1, atr: r.atr, adv: r.adv, cap: 1e6, risk: 1, slip: X.rules.costs.slippagePctEachSide, cost: X.rules.costs.roundTripChargesPct }, id, pctv); };
      box.innerHTML = `${H}<div class="psz"><label style="flex:1 1 260px">Exit<select id="sx-id">${XP.CHOICES.map((c) => `<option value="${c.id}" ${c.id === id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>${id === 'custom' ? `<label>Stop, % below entry<input id="sx-pct" type="number" inputmode="decimal" min="0.1" max="99" step="0.1" value="${pctv ?? ''}"></label>` : ''}</div>
        <div class="tablewrap flat"><table class="scr" id="sx-t"><thead><tr><th>Signal date</th><th>Chart</th><th class="n">Entry fill</th><th class="n">Target 1</th><th class="n">Wave invalidation</th><th class="n">Simulated stop</th><th class="n">R/R before costs</th><th class="n">R/R after costs</th><th>Trade</th><th class="n">Net result</th><th class="n">Worst dip</th><th class="n">Best rise</th><th>The wave itself</th></tr></thead><tbody>${rows.map((r, i) => { const t = T[i], q = st(r); return `<tr><td>${esc(r.d)}</td><td>${esc({ D: 'Daily', W: 'Weekly', M: 'Monthly' }[r.tf] || '—')}</td><td class="n">${r.en && r.en.px ? px(r.en.px) : '<span class="dim">no fill</span>'}</td><td class="n">${ok(r.t1) ? px(r.t1) : D}</td><td class="n">${ok(r.inv) ? px(r.inv) : D}</td><td class="n">${q && q.stop != null ? px(q.stop) : q ? `<span class="dim" title="${esc(q.why)}">none</span>` : D}</td><td class="n">${q && q.gross != null ? num(q.gross, 2) : D}</td><td class="n">${q && q.net != null ? num(q.net, 2) : D}</td><td>${t ? SN[t[0]] : r.tr ? 'Unavailable' : 'Not simulated yet'}${t && t[15] === 1 ? ' <span class="tag tag-warn">sale waiting for the next open</span>' : ''}</td><td class="n">${t ? pc(t[1]) : D}</td><td class="n">${t ? pc(t[2]) : D}</td><td class="n">${t ? pc(t[3]) : D}</td><td>${W3(r)}</td></tr>`; }).join('')}</tbody></table></div>
        <p class="dim small">Simulated trades from the same comparison as the Performance page, to the close of ${esc((BK && BK.sessions && BK.sessions[BK.sessions.length - 1]) || X.asOf || (X.built || '').slice(0, 10))}. Net of ${num(X.rules.costs.slippagePctEachSide, 1)}% slippage each side and ${num(X.rules.costs.roundTripChargesPct, 2)}% charges. A wider exit never changes whether the wave failed. One stock says nothing about which exit is better.</p>`;
      const sx = $('#sx-id'); sx.addEventListener('change', () => { id = sx.value; draw(); }); const ip = $('#sx-pct'); if (ip) ip.addEventListener('change', () => { pctv = +ip.value; draw(); }); if (foc === 'sx-id') sx.focus(); try { fitTables(); } catch { /* layout helper */ } };
    draw();
  }
  function startReplay(sym, A, date) {
    const charts = A.charts.map((c) => (c.error ? c : Object.assign({}, c, { bars: c.bars.filter((x) => dayOf(x.t) <= date) }))), res = {};
    charts.forEach((c, k) => { const tf = TFS[k]; try { res[tf] = c.error ? A.res[tf] : c.bars.length >= 60 ? NW.analyze(c.bars, tf) : { error: 'Not enough history on that date', name: NW.TF[tf].name, interval: tf }; } catch (e) { res[tf] = { error: e.message, name: NW.TF[tf].name, interval: tf }; } });
    let overall; try { overall = NW.overall(res); } catch { overall = A.overall; }
    view.A = { charts, res, overall }; view.replay = date; view.scen = 0;
    if (res[view.tf].error) view.tf = TFS.find((t) => !res[t].error) || view.tf;
    wsTab('tech', sym, A);
    const bar = $('#replaybar'); if (bar) { bar.hidden = false; bar.innerHTML = `<b>Replay: chart as of the close of ${esc(date)}.</b> Later candles are hidden and the count is recalculated on the earlier data with today’s engine. <button class="btn sm" id="rp-x">Back to today</button>`; $('#rp-x').addEventListener('click', () => { view.A = null; view.replay = null; bar.hidden = true; renderTF(sym, A); }); }
  }

  // ---------- stock page ----------
  const view = { tf: prefs.tf, scen: 0, ov: Object.assign({ labels: true, swings: true, cloud: false, ma: true, vol: true, fib: true, levels: true }, store.get('overlays', {})), log: null };
  const scenarios = (r) => [r.primary, ...(r.alternates || [])].filter(Boolean);
  // Does this page (candles fetched now) stand on the same session as the list (snapshot built at the last refresh)?
  // Each cause gets its own sentence: an older or newer session, a rebuilt day, a changed candle, a different engine.
  function syncNote(sym, u, daily, A) {
    const q = daily.quality || {}, pageD = daily.asOf || (daily.lastBar ? WQ.istDay(daily.lastBar) : null), out = [];
    if ((q.repaired || []).length) out.push(['', `<b>Rebuilt candle.</b> The provider’s daily row for ${q.repaired.map((x) => dShort(x.d)).join(', ')} was empty. It has been rebuilt from that session’s own intraday candles (open, high, low and volume from them; close: ${esc(q.repaired[0].close)}). Nothing was estimated.`]);
    if ((q.missing || []).length) out.push(['warn', `<b>No candle for ${q.missing.map(dShort).join(', ')}.</b> The provider has a dated row with no prices and no intraday candles for it. Either the stock did not trade that day, or the provider has not published the session yet; this page cannot tell which. The chart, counts and levels here do not include that date.`]);
    if (u && u.d && pageD) {
      const lv = u.v && u.v.l, same = u.v && u.v.c === A.overall.code;
      if (pageD < u.d) out.push(['warn', `<b>This page is on older data than the list.</b> Its last accepted candle is ${dShort(pageD)}; the list was calculated on the close of ${dShort(u.d)}${lv ? `, where the verdict was “${esc(lv)}”` : ''}. The provider is not supplying the ${dShort(u.d)} session to this page at the moment. The verdict below is as of ${dShort(pageD)} and is not a current confirmation.`]);
      else if (pageD > u.d) out.push(['', `<b>This page is one step ahead of the list.</b> It includes the session of ${dShort(pageD)}; the list still shows the close of ${dShort(u.d)}${lv && !same ? ` (verdict there: “${esc(lv)}”)` : ''} and catches up at its next refresh.`]);
      else if (lv && !same) {
        const why = [];
        if (universe.engine && universe.engine !== NW.VERSION) why.push(`the list was built by ${esc(universe.engine)} and this page runs ${esc(NW.VERSION)}`);
        if (NW.config().duration !== 'baseline') why.push('an experimental duration policy is switched on in this tab');
        if (ok(u.p) && ok(daily.price) && Math.abs(daily.price / u.p - 1) > 0.0005) why.push(`the provider now gives a different close for ${dShort(u.d)} (${px(daily.price)} here, ${px(u.p)} in the list)`);
        if (ok(u.nb) && u.nb !== daily.bars.length) why.push(`the daily series differs (${daily.bars.length.toLocaleString('en-IN')} accepted candles here, ${u.nb.toLocaleString('en-IN')} when the list was built)`);
        if ((q.repaired || []).length) why.push('a candle on this page was rebuilt from intraday candles, so its high, low or close can differ slightly from what the list saw');
        out.push(['warn', `<b>Same closing date, different verdict.</b> List: “${esc(lv)}”. This page: “${esc(A.overall.label)}”. Both are as of ${dShort(u.d)}. ${why.length ? 'Reason found: ' + why.join('; ') + '.' : 'No difference in engine version, close or candle count was found; the provider has probably revised an earlier candle (high or low) since the list was built.'} Treat the verdict as unsettled until the next refresh.`]);
      }
    }
    return out.map(([c, t]) => `<div class="note ${c} syncn">${t}</div>`).join('');
  }
  async function stockPage(sym) {
    await uniReady; await clearLoad(); if (hashSym() !== sym) return;
    const u = uniMap.get(sym) || { s: sym };
    document.title = `${sym} · WaveFolio`;
    if (u.po) { app.innerHTML = `<div class="about"><div class="shead"><div><h1>${esc(u.n)}</h1><div class="sub">Index${u.g ? ' · ' + esc(u.g) : ''} · <b class="mono">${esc(sym)}</b> · values are index points</div>
      <div class="price"><bdi>${px(u.p)}</bdi>${ok(u.chg) ? `<small class="${u.chg >= 0 ? 'pos' : 'neg'}">${spct(u.chg, 2)}</small>` : ''}</div><div class="sub small">Last value of ${esc(u.d || '—')} · Source: Yahoo Finance</div><div class="sub small lqline">${LQ(u.s, 'big')}</div></div></div>
      <div class="note warn"><b>Chart and wave count: ${NA}.</b> Yahoo Finance gives this index a current value but no price history, so there is nothing to count waves on. No chart is drawn rather than an estimated one. <a href="#/indices">Back to all indices</a></div></div>`; valTabs(sym); return; }
    app.innerHTML = `<div class="loading">Analysing ${esc(sym)} on daily, weekly and monthly charts…</div>`;
    let A;
    try { A = await analyzeAll(sym); } catch (e) { app.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    if (hashSym() !== sym) return;
    const daily = A.charts.find((c) => !c.error);
    if (!daily) { app.innerHTML = `<div class="err">Could not load <b>${esc(sym)}</b>: ${esc(A.charts[0].error)}. Check the NSE symbol (for example <b>M&amp;M</b>, <b>BAJAJ-AUTO</b>). <a href="#/">Back to the screener</a></div>`; return; }
    view.link = setupLink();
    const vq = TFLINK[hashParts().q.get('v')]; view.userTf = !!vq; // v = the chart being viewed, kept in the address so a shared link reopens the same chart
    view.tf = vq && !A.res[vq].error ? vq : view.link && !A.res[view.link.tf].error ? view.link.tf : TFS.includes(prefs.tf) && !A.res[prefs.tf].error ? prefs.tf : TFS.find((t) => !A.res[t].error) || '1d'; view.scen = 0; view.log = null;
    if (structOn()) { structTemp = !!hashParts().q.get('sx'); Object.assign(structSt, clearChart() ? V3.pref(store) : store.get('structure', null) || { preset: 'waves' }); tempOv = null; if (structTemp) { structSt.preset = 'combined'; if (clearChart()) { Object.assign(structSt, { more: false, failed: false }); structSt.layers = { ...V3.pref({ get: () => null }).layers }; tempOv = { p: 'combined', o: { ...V3.OVERLAYS.combined, labels: false } }; } if (!wsWant) wsWant = 'tech'; } } // a Pattern Radar link shows the setup for this visit; the saved choice is not changed
    if (valOn() && hashParts().q.get('val')) wsWant = 'ov'; // a company opened from Value Radar opens on its valuation
    if (vcpOn() && hashParts().q.get('vr')) wsWant = 'vcp'; // a VCP record opens the VCP section
    if (view.link && !wsWant) wsWant = 'tech'; // a ranked link opens on the chart of that setup; the remembered section is not changed
    const prev = daily.prevClose, chg = prev ? (daily.price - prev) / prev : null;
    const kind = kindOf(u, sym), isIdx = !!u.idx || !!kind || sym.startsWith('^') || /^NIFTY/.test(sym), cur = kind === 'cmd' ? '$' : kind === 'etf' || !isIdx ? '₹' : '';
    const name = (isIdx && u.n) || daily.name || u.n || sym, fr = freshness(daily, kind, isIdx);
    const lo = daily.low52, hi = daily.high52, p52 = hi > lo ? Math.min(1, Math.max(0, (daily.price - lo) / (hi - lo))) : null;
    const short = TFS.filter((t) => A.res[t].error);
    evalAlerts(sym, daily.price, daily.lastBar);
    const changes = recordAudit(sym, A);
    const sync = syncNote(sym, u, daily, A);
    app.innerHTML = `
      <div class="shead ws">
        <div>
          <h1>${esc(name)}</h1>
          <div class="sub">${kind === 'cmd' ? `Commodity · global futures contract <b class="mono">${esc(sym)}</b> · price in US dollars, not the MCX rupee price` : kind === 'etf' ? `ETF on NSE · <b class="mono">${esc(sym)}</b> · ${esc(u.g || '')} · price in rupees per unit` : isIdx ? `Index${u.g ? ' · ' + esc(u.g) : ''} · <b class="mono">${esc(sym)}</b> · values are index points, not rupees` : `NSE: <b class="mono">${esc(sym)}</b> · <span id="secind">Sector and industry: ${NA}</span>${ok(u.mc) ? ` · Market cap ₹${num(u.mc, 0)} Cr <span class="dim">(list data)</span>` : ''}`}</div>
          <div class="price" title="Last settled close: the basis of the chart, the wave count and every level on this page">${cur}<bdi>${px(daily.price)}</bdi><small class="${chg != null ? (chg >= 0 ? 'pos' : 'neg') : ''}">${chg != null ? spct(chg, 2) : ''}</small><span class="px-b">close ${esc(dShort(daily.asOf || WQ.istDay(daily.lastBar)))}</span></div>
          <div class="sub small lqline">${LQ(sym, 'big')}</div>
          ${isIdx ? '' : '<div id="why" class="why" hidden></div>'}
          <div class="sub small">${toneBadge(fr.k, fr.cls)} <span class="tag tag-fact">Observed</span> Closing price of ${dt(daily.lastBar)} (end of day, not a live quote) · Source: Yahoo Finance</div>
          ${p52 != null ? `<div class="range52"><div class="bar"><div class="dot" style="left:calc(${(p52 * 100).toFixed(1)}% - 2px)"></div></div><div class="lbl"><span>52w low ${fmt(lo)}</span><span>52w high ${fmt(hi)}</span></div></div>` : ''}
          <div class="actions"><button class="btn" id="star">${watch.has(sym) ? '★ In watchlist' : '☆ Add to watchlist'}</button><button class="btn" id="mkalert">Create alert</button></div>
          <div id="alertbox" hidden></div>
          <div class="ws-facts ws-hf" id="wsfacts"></div>
        </div>
        <div class="card verdict" id="verdict"></div>
      </div>
      ${sync}
      ${short.length ? `<div class="note warn">Not enough price history for: ${short.map((t) => NW.TF[t].name).join(', ')} (${esc(A.res[short[0]].error)}). This is normal for a recently listed stock. Those timeframes are left out of the verdict.</div>` : ''}
      <div class="align al-${A.overall.align.color}" id="align"><b>${A.overall.align.color === 'green' ? '●' : A.overall.align.color === 'red' ? '▲' : '◆'} ${esc(A.overall.align.label)}</b><span>${esc(A.overall.align.text)}</span>${/^Mixed/.test(A.overall.align.label) ? `<span class="al-why">${MIXSAY}</span>` : ''}</div>
      <div class="card ws-ema" id="emastrip"></div>
      <nav class="wsnav" id="wsnav" role="tablist" aria-label="Stock sections">${WS_TABS.map(([k, t]) => `<button role="tab" data-t="${k}">${esc(t)}</button>`).join('')}</nav>
      <p class="ws-say" id="ws-say" role="status"></p>
      <div id="ws">
      ${valOn() && !isIdx ? '<div class="card" id="vlp" data-sec="ov" style="margin-bottom:16px"><h3>Is it cheaper than usual?</h3><div class="muted">Loading…</div></div>' : ''}<div class="card" id="ovc" data-sec="ov"></div>
      <div class="card" id="wc-ov" style="margin-top:16px" data-sec="ov"></div>
      <div class="note warn" id="replaybar" data-sec="tech" hidden></div>
      <div class="tfsum" id="tfsum" data-sec="ov tech"></div>
      <div class="main2" data-sec="tech">
        <div class="card" id="chartcard">
          <div class="charthead">
            <div id="setupbar" class="note" role="status" hidden></div>
            <div class="tabs" id="tabs" role="tablist">${TFS.map((t) => `<button role="tab" data-t="${t}" ${A.res[t].error ? 'disabled' : ''}>${NW.TF[t].name}</button>`).join('')}</div>
            <div class="scen" id="scen"></div>
            <div class="ctools">${clearChart() ? '<details class="dd" id="c-lay"><summary class="btn sm">Layers</summary><div class="sx-lay" id="c-layb"></div></details><button class="btn sm" id="c-fit" hidden title="Show the whole selected shape">Fit setup</button>' : ''}<button class="btn sm" id="c-reset" title="Reset zoom">Reset view</button><button class="btn sm" id="c-png" title="Save the chart as an image">Export image</button><button class="btn sm" id="c-full" title="Fullscreen">Fullscreen</button></div>
          </div>
          <div class="toggles" id="toggles">
            ${[['labels', 'Wave labels'], ['swings', 'Swings'], ['levels', 'Levels'], ['ma', 'EMA 21 / 50 / 100 / 200'], ['vol', 'Volume'], ['cloud', 'Ichimoku'], ['fib', 'Fibonacci (last wave)']].map(([k, t]) => `<label><input type="checkbox" data-ov="${k}" ${view.ov[k] ? 'checked' : ''}> ${t}</label>`).join('')}
            <label><input type="checkbox" id="tg-log"> Log scale</label>
          </div>
          <div class="hover" id="hover">Move over the chart for date, OHLC, volume and indicator values.</div>
          <div id="chart"></div>
          <div class="legend" id="c-legend">
            <span><i style="background:#22d3ee"></i>Selected count</span><span><i style="background:#64748b"></i>Swings</span>
            <span><i style="background:#fbbf24"></i>Confirmation line / trigger</span><span><i style="background:#f87171"></i>Invalidation</span>
            <span><i style="background:#4ade80"></i>Targets</span>${EMAS.map(([n, c0]) => { const c = emaCol(c0); return `<span><i style="background:${c};height:3px"></i><b style="color:${c}">EMA ${n}</b></span>`; }).join('')}
          </div>
          <p class="dim small" style="margin:8px 0 0">Wave count: generated by algorithm (${esc(NW.VERSION)}). Not analyst-reviewed. Not available for the wave count: RSI, channels drawn from the wave legs (such as a 2-4 line channel), combinations joined by more than one X wave, and re-labelling by hand. No expert has validated the counts.${structOn() ? ' The channels in “Chart structure” are a separate, automatic reading of the same candles; they are not wave channels and change no count.' : ''}</p>
        </div>
        <div class="grid side" style="align-content:start">
          <div class="card" id="scenario"></div>
          <div class="card" id="levels"></div>
          <div class="card" id="risk"></div>
        </div>
      </div>
      <div class="card" id="winsp" style="margin-top:16px" data-sec="tech"></div>
      <div class="card" id="vcpx" data-sec="vcp"><div id="vcphead"></div><div id="vcpch" class="vcpch"></div><div id="vcpleg"></div></div>${vcpOn() ? '<div class="card" id="vcph" data-sec="vcp"></div>' : ''}
      <div class="card" id="vcpc" style="margin-top:16px" data-sec="vcp"></div>
      <div class="card" id="rules" style="margin-top:16px" data-sec="tech"></div>
      <div class="card" id="pivots" style="margin-top:16px" data-sec="tech"></div>
      ${isIdx ? '' : `<div class="card" id="about" data-sec="fund"><h3>About the company</h3><div class="muted">Loading…</div></div>`}
      <div class="card" id="fund" style="margin-top:16px" data-sec="fund"><h3>Fundamentals</h3><div class="muted">Loading…</div></div>
      <div class="card" style="margin-top:16px" data-sec="fund"><h3>Not available on WaveFolio</h3>
        <p class="muted small" style="margin:0">No verified source is connected for these, so they are left empty and not estimated: industry and peer comparison, historical valuation bands, ownership and shareholding pattern, promoter pledge, governance flags, corporate actions, and sector-specific ratios such as NIM and NPA for banks. The official exchange pages are linked under News &amp; Filings.</p></div>
      <div class="card" id="emac" data-sec="ema"></div>
      ${isIdx ? '' : `<div class="card" id="news" data-sec="news"><h3>News</h3><div class="muted">Loading…</div></div>`}
      <div class="card" id="filings" style="margin-top:16px" data-sec="news"><h3>Filings, concalls and order book</h3>
          <p class="muted small" style="margin-top:0">No verified source is connected for exchange filings, earnings dates, concall summaries, management guidance, order book totals, shareholding, corporate actions or bulk deals, so none are shown and no materiality is judged. Use the official pages:</p>
          <div class="links">
            <a target="_blank" rel="noopener" href="https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(sym)}">NSE quote and filings</a>
            <a target="_blank" rel="noopener" href="https://www.bseindia.com/corporates/ann.html">BSE announcements</a>
            <a target="_blank" rel="noopener" href="https://www.screener.in/company/${encodeURIComponent(sym)}/consolidated/">Screener.in (concall documents)</a>
            <a target="_blank" rel="noopener" href="https://www.tradingview.com/chart/?symbol=NSE%3A${encodeURIComponent(sym)}">TradingView chart</a>
          </div>
      </div>
      <div class="card" id="sperf" data-sec="perf"></div>
      <div class="card" id="audit" data-sec="audit"></div>
      <div class="card" id="notes" style="margin-top:16px" data-sec="audit"></div>
      <div class="card" style="margin-top:16px" data-sec="audit"><h3>Sources, versions and gaps</h3>
        <table class="levels"><tr><td>Prices and volume</td><td>Yahoo Finance, settled closes, last candle ${dt(daily.lastBar)}</td></tr>
        <tr><td>Wave engine</td><td>${esc(NW.VERSION)}</td></tr><tr><td>VCP detector</td><td>${esc(window.VCP ? window.VCP.VERSION : '—')}</td></tr><tr><td>EMA radar</td><td>${esc(EM.VERSION)}</td></tr>
        <tr><td>Fundamentals</td><td>Yahoo Finance statements, calculated by WaveFolio</td></tr><tr><td>News</td><td>Google News India and Yahoo Finance headlines</td></tr>
        <tr><td>Missing</td><td>Free-float market cap, filings, ownership, pledge, peers, concalls</td></tr></table>
        <p class="dim small" style="margin:8px 0 0">Your notes, watchlist and alerts are your own assumptions and stay in this browser. <a href="#/sources">All data sources</a></p></div>
      </div>`;
    $('#star').addEventListener('click', (e) => { watch.has(sym) ? watch.delete(sym) : watch.add(sym); saveWatch(); e.target.textContent = watch.has(sym) ? '★ In watchlist' : '☆ Add to watchlist'; });
    $('#mkalert').addEventListener('click', () => alertBox(sym, A, daily));
    $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { view.tf = b.dataset.t; view.userTf = true; view.scen = 0; view.log = null; renderTF(sym, view.A || A); } });
    $('#scen').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { view.scen = +b.dataset.k; renderTF(sym, view.A || A); } });
    $$('[data-ov]').forEach((c) => c.addEventListener('change', () => { const o = ovNow(); o[c.dataset.ov] = c.checked; if (!clearChart() || structSt.preset === 'waves') store.set('overlays', view.ov); else if (structTemp) tempOv = { p: structSt.preset, o }; else store.set('overlays.' + structSt.preset, o); renderTF(sym, view.A || A, true); }));
    $('#tg-log').addEventListener('change', (e) => { view.log = e.target.checked; renderTF(sym, view.A || A, true); });
    $('#c-reset').addEventListener('click', () => renderTF(sym, view.A || A));
    $('#c-full').addEventListener('click', () => { const el = $('#chartcard'); if (document.fullscreenElement) document.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen(); });
    $('#c-png').addEventListener('click', () => { if (!activeChart) return; const cv = activeChart.takeScreenshot(), a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = `${sym}-${view.tf}-wavefolio.png`; a.click(); });
    view.A = null; view.replay = null; const WS = renderWorkspace(sym, A, u, daily, isIdx, kind); vcpFrozen = null; renderVCP(sym, A, u); wsSay(view.tab, sym, A); vcpStock(sym); { const m = $('#mt-box'); if (m) { m.innerHTML = methodTable(sym, A, u); $$('[data-mt]', m).forEach((a) => { a.onclick = (e) => { e.preventDefault(); const t = $(`#wsnav [data-t="${a.dataset.mt}"]`); if (t) t.click(); }; }); structLine(); } } renderTFSummary(sym, A); renderTF(sym, A); renderVerdict(A, null, daily); renderAudit(sym, A, changes);
    if ($('#vlp')) { const z = $('#vlp'), mine = pageNo; valLoad().then((M) => { if (mine !== pageNo) return; if (!M) return z.remove(); return M.stock(valCtx(mine), z, sym).catch((e) => { console.warn('value panel:', e); z.remove(); }); }); } else valTabs(sym);
    $('#wsnav').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) wsTab(b.dataset.t, sym, A); });
    { const sec = hashParts().q.get('sec'), want = wsWant || (WS_TABS.some(([k]) => k === sec) ? sec : null), prev = store.get('wsTab', 'ov'); wsWant = null; wsTab(want || prev, sym, A, true); if (want) store.set('wsTab', prev); if (structTemp && clearChart() && !restoring) toChart(); } // a jump from the VCP tab does not change the remembered section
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
        <div class="tfhead"><span class="tfn">${r.name}</span><span class="wb wb-${d}"><i aria-hidden="true">${ICON[d]}</i>${d[0].toUpperCase() + d.slice(1)}</span></div>
        <div class="mthline">${r.method === 'EW' ? '<b class="mth mth-e">Elliott Wave</b> <span class="dim small">No clean NEoWave count here, so classic Elliott rules are used.</span>' : `<b class="mth mth-n">NEoWave</b> <span class="dim small" title="Counts only the checks this engine implements (listed in the rule register and in the rule table below), not every rule in the source books. Straight wave lines are required.">${esc(ruleCoverage(p))}</span>`}</div>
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
        <p class="tftext"><b>Next:</b> ${esc(nextSay(p))}</p>
        <button class="linkbtn" data-t="${t}">View full count →</button>
      </div>`;
    }).join('');
    $$('.tfcard[data-t]').forEach((c) => { const f = () => { view.tf = c.dataset.t; view.userTf = true; view.scen = 0; view.log = null; renderTF(sym, view.A || A); $('#chartcard').scrollIntoView({ behavior: 'smooth', block: 'start' }); }; c.addEventListener('click', f); c.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
  }

  // the engine's own word for the timeframes, followed by which chart says what
  // a level the count does not give is said in words, never as a dash
  const nextSay = (p) => String(p.next || '').replace(/Next: target \d at —;/, 'No active target;').replace(/(target \d) at —/g, 'no active $1').replace(/\(— now;/, '(no level now;');
  const MIXSAY = 'Mixed means the charts do not all point the same way, or one has no settled direction yet. The verdict rests on the chart it names and does not have all three behind it.';
  const alignSay = (o) => { const w = { bullish: 'up', bearish: 'down', sideways: 'sideways', transitional: 'not settled' }, m = {}; String(o.align.text || '').replace(/(Monthly|Weekly|Daily) (\w+)/g, (x, n, d) => { m[n] = w[d] || d; }); const k = ['Daily', 'Weekly', 'Monthly'].filter((n) => m[n]); return `${/^Mixed/.test(o.align.label) ? 'Mixed' : esc(o.align.label)}${k.length ? `: ${k.map((n) => `${n.toLowerCase()} ${m[n]}`).join(', ')}` : ''}`; };
  const noLevel = (p) => (!p ? 'None: no reliable count' : p.done ? 'None: this pattern has finished' : /expired/.test(p.confirm || '') ? 'None: the confirmation window has closed' : 'None: this count gives no level');
  // four methods, four questions: they can disagree without one of them being wrong
  function methodTable(sym, A, u) {
    const o = A.overall, em = stockEma(A), c = renderVCP.last, near = em['1d'].filter((x) => x.ok).sort((p, q) => p.atrd - q.atrd)[0], b0 = A.charts[0] && A.charts[0].bars, day = b0 && b0.length ? dShort(WQ.istDay(b0[b0.length - 1].t)) : '—';
    const rows = [['Waves', 'All three charts', `${esc(o.label)}. ${alignSay(o)}`, 'tech'], ['Chart shapes', 'Daily', '<span id="mt-sx" class="dim">See the chart</span>', 'tech']];
    if (c) rows.push(['VCP', 'Daily, months', `${esc(c.vv[0])}. ${c.tt.pass} of ${c.tt.of} trend checks pass`, 'vcp']);
    rows.push(['Averages', 'Daily', near ? `${num(Math.abs(near.dist), 2)}% ${near.dist >= 0 ? 'above' : 'below'} the ${near.n}-day average` : 'Insufficient history', 'ema']);
    return `<h4>What each method says, closes of ${esc(day)}</h4><div class="tablewrap flat" id="mt"><table class="levels"><tbody>${rows.map(([a, h, v, t]) => `<tr><td><b>${a}</b><span class="dim small" style="display:block">${h}</span></td><td>${v} <a href="#" class="small" data-mt="${t}" aria-label="Why: ${a}">Why?</a></td></tr>`).join('')}</tbody></table></div><p class="small muted">These answer different questions over different periods, so they can disagree.</p>`;
  }
  function renderVerdict(A, f, daily) {
    const o = A.overall, sc = f && !f.error ? f.scorecard : null;
    const good = sc && (sc.grade === 'Strong' || sc.grade === 'Good');
    const cls = o.code === 'CONF' ? (sc ? (good ? 'Actionable confirmed setup, for further research' : 'Technical setup only: fundamentals are weak') : 'Confirmed technical setup')
      : o.code === 'DEV' || o.code === 'WATCH' ? (good ? 'Watchlist setup' : 'Watchlist setup (technical only)')
      : o.code === 'BEAR' ? 'Avoid for now' : o.code === 'NODATA' ? 'Avoid / insufficient evidence' : good ? 'Research candidate (no wave setup yet)' : 'No setup';
    const src = A.res[o.from] || A.res['1d'] && !A.res['1d'].error && A.res['1d'] || TFS.map((t) => A.res[t]).find((r) => !r.error);
    const p = src && src.primary, lv = p && p.check.ok ? p.levels : {};
    const vsym = String(daily.symbol || '').replace(/\.NS$/, '');
    const loading = f === null, isIdx = /^\^|^NIFTY/.test(daily.symbol || ''), cur = /=F$/.test(daily.symbol || '') ? '$' : isIdx ? '' : '₹';
    $('#verdict').innerHTML = `
      <div class="vtop"><span class="eyebrow">Research verdict</span><span class="dim small">not a buy or sell recommendation</span></div>
      <div class="vbig t-${o.tone} bg-${o.tone}">${esc(o.label)}</div>
      <div class="vcls">${esc(cls)}${o.method === 'NEO' ? ' <b class="mth mth-n">NEoWave</b>' : o.method === 'EW' ? ' <b class="mth mth-e">Elliott Wave</b>' : o.method === 'MIXED' ? ' <b class="mth mth-n">NEoWave</b><b class="mth mth-e">Elliott Wave</b>' : ''}</div>
      <p class="vtext">${esc(o.text)}</p>
      <dl class="vgrid">
        <div><dt>Fundamental score</dt><dd>${loading ? '<span class="dim">loading…</span>' : sc && sc.total != null ? `<b>${sc.total}/100</b> ${esc(sc.grade)} <span class="dim">· ${esc(sc.dims.filter((d) => d.score != null).sort((a, b) => b.score - a.score).slice(0, 1).map((d) => 'best: ' + d.name.toLowerCase()).join(''))}${sc.dims.some((d) => d.score != null && d.score < 50) ? ', weak: ' + esc(sc.dims.filter((d) => d.score != null && d.score < 50).map((d) => d.name.toLowerCase()).join(', ')) : ''}</span>` : isIdx ? 'Not applicable (index)' : NA}</dd></div>
        <div><dt>Wave view</dt><dd>${p ? `${esc(src.name)}: ${esc(p.name)}, <span class="cf cf-${p.confidence}">${p.confidence}</span> confidence, ${p.confirm}` : 'No rule-valid count'}</dd></div>
        <div><dt>Timeframes</dt><dd><span class="al-dot al-${o.align.color}"></span>${alignSay(o)}</dd></div>
        <div><dt>${p && p.dir ? esc(src.name) + (p.dir === 1 ? ' bullish' : ' bearish') + ' trigger' : 'Trigger'}</dt><dd>${p && ok(lv.trigger) && !p.stage1 ? `${cur}${fmt(lv.trigger)} <span class="dim">(${spct(lv.trigger / daily.price - 1)} from the close of ${esc(dShort(daily.asOf || WQ.istDay(daily.lastBar)))}${LD(vsym, lv.trigger, 'lp').replace('class="ld"', 'class="ld ld-sep"')}; ${p.dir === 1 ? 'only a close above confirms the bullish count' : 'only a close below confirms the bearish count'})</span><div class="note warn small ltouch" data-ltouch="${esc(vsym)}" data-lv="${lv.trigger}" data-side="${p.dir === 1 ? 'above' : 'below'}" data-name="the trigger (which needs a close beyond it to count)" hidden></div>` : p && p.stage1 && !p.done ? 'Already triggered' : noLevel(p)}</dd></div>
        <div><dt>Invalidation${p && p.dir && ok(lv.invalidation) ? ' of the ' + (p.dir === 1 ? 'bullish' : 'bearish') + ' count' : ''}</dt><dd>${p && ok(lv.invalidation) ? `${cur}${fmt(lv.invalidation)} <span class="dim">(${spct(lv.invalidation / daily.price - 1)} from the close of ${esc(dShort(daily.asOf || WQ.istDay(daily.lastBar)))}${LD(vsym, lv.invalidation, 'lp').replace('class="ld"', 'class="ld ld-sep"')}; tested on the high or low)</span><div class="note warn small ltouch" data-ltouch="${esc(vsym)}" data-lv="${lv.invalidation}" data-side="${p.dir === 1 ? 'below' : 'above'}" data-name="the invalidation level" hidden></div>` : noLevel(p)}</dd></div>
        <div><dt>Next review</dt><dd>${p ? esc(nextSay(p)) : 'When a new swing forms.'}</dd></div>
      </dl>
      ${(() => { const e = o.evidence; if (!e) return '';
        if (sc && sc.total != null) { const dm = sc.dims.filter((d) => d.score != null).sort((a, b) => b.score - a.score); wsFund = { s: vsym, x: `Fundamental score ${sc.total} of 100 (${sc.grade}).${dm.length > 1 ? ` Strongest: ${dm[0].name.toLowerCase()}; weakest: ${dm[dm.length - 1].name.toLowerCase()}.` : ''} It rates the reported accounts, not the share price.` }; if (view.tab === 'fund') wsSay("fund", vsym, view.A || A); }
        const fund = sc && sc.total != null ? `Fundamental score ${sc.total}/100 (${sc.grade}), calculated from the provider’s annual figures` : null;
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
    if (clearOn()) structLine();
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
      ${live && p.dir === 1 && window.WFSwitch && window.WFSwitch.exitChoices !== false ? `<div class="psz" id="ps-exitrow"><label style="flex:1 1 260px">Exit to size against<select id="ps-exit"></select></label><label id="ps-pctl" hidden>Stop, % below entry<input id="ps-pct" type="number" inputmode="decimal" min="0.1" max="99" step="0.1"></label></div>` : ''}
      ${live ? `<div class="psz"><label>Capital ₹<input id="ps-cap" type="number" min="0" step="10000" value="${ps.cap}"></label><label>Max risk %<input id="ps-risk" type="number" min="0" max="100" step="0.25" value="${ps.risk}"></label><label>Slippage %<input id="ps-slip" type="number" min="0" step="0.05" value="${ps.slip}"></label><label>Charges % (round trip)<input id="ps-cost" type="number" min="0" step="0.05" value="${ps.cost}"></label></div><div id="ps-out" class="small"></div>
      <p class="dim small" style="margin:6px 0 0"><span class="tag tag-user">Your assumption</span> Capital, risk, slippage and charges are your inputs, saved in this browser. Entry is the ${ck.entryIs}. The exit starts as the invalidation of the selected count; another choice applies to this stock and chart in this tab only, and changes no list, score, count or saved record. Earnings dates, correlation with your other holdings and taxes are not included. This is arithmetic, not a recommendation to take the position.</p>` : '<div class="na">Unavailable: the selected count has no live entry and invalidation to size against.</div>'}`;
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
    // ---- other exits: the same formulas as the exit comparison on the Performance page
    const xKey = 'wf.exit.' + hashSym() + '.' + (TFBACK[view.tf] || '') + (view.scen ? '.' + view.scen : ''); let XP = null, xsel = { id: 'wave', pct: 6 }; try { Object.assign(xsel, JSON.parse(sessionStorage.getItem(xKey) || '{}')); } catch { /* private mode */ }
    const atrRs = () => (XP && XP.W ? XP.W.wilderAtr(db) : null), lastD = db.length ? dayOf(db[db.length - 1].t) : '—';
    const plan = () => (XP ? XP.exitPlan({ entry: ck.entry, inv: lv.invalidation, t1: lv.t1 ?? null, atr: atrRs(), adv, ...ps }, xsel.id, xsel.pct) : null);
    const drawPlan = () => { if (!XP || p.dir !== 1 || xsel.id === 'wave') return; const q = plan(), a = atrRs(), row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`, inr = (v) => '₹' + num(v, 0);
      $('#ps-out').innerHTML = `<table class="levels" id="ps-plan">${row('Entry assumed', `₹${px(q.entry)} <span class="dim">(${esc(ck.entryIs)})</span>`)}${row('Target 1', q.t1 ? '₹' + px(q.t1) : '<span class="dim">none ahead</span>')}${row('Wave invalidation (the count fails here, whatever exit is chosen)', '₹' + px(lv.invalidation))}${row('Stop under the chosen exit', q.stop == null ? `<b class="bk-unk">None</b> <span class="dim">${esc(q.why)}</span>` : `<b>₹${px(q.stop)}</b> <span class="dim">(${pct(q.dist, 1)} below entry)</span>`)}
        ${/^atr/.test(q.id) ? row('ATR used', a == null ? '<span class="dim">Unavailable: fewer than 15 daily candles</span>' : `₹${px(a)} <span class="dim">(14 periods, daily candles, up to ${esc(lastD)}; the comparison freezes it at entry)</span>`) : ''}${row('Risk budget', inr(q.budget))}
        ${q.stop == null ? row('Shares, reward to risk, loss', '<b class="bk-unk">Not defined</b> <span class="dim">unknown, not zero</span>') : row('Loss per share at the stop, after slippage and charges', '₹' + px(q.perShare)) + row('Shares', `<b>${q.qty.toLocaleString('en-IN')}</b>`) + row('Position value', `${inr(q.value)} <span class="dim">(${pct(ps.cap ? q.value / ps.cap : 0, 0)} of capital)</span>`) + row('Reward to risk to target 1', q.gross == null ? '<span class="dim">no target ahead</span>' : `${num(q.gross, 2)} before costs, <b>${num(q.net, 2)}</b> after`) + row('Loss at the stop', inr(q.atStop)) + row('Loss if the sale fills 5% beyond the stop', inr(q.stressed)) + row('Loss if no sale is possible at all', inr(q.allLost)) + row('Share of an average day’s trading', q.part == null ? '<b class="bk-unk">Unknown</b>' : pct(q.part, 2))}</table>
        ${q.qty === 0 ? '<div class="note warn">With these inputs not even one share fits inside the risk limit.</div>' : ''}${q.notes.length ? `<div class="note warn" style="margin-top:6px">${q.notes.map(esc).join(' ')}</div>` : ''}<p class="dim small">Simulated exit, for research. ${esc(q.version)}.</p>`; };
    const calcAll = () => { calc(); drawPlan(); const c = $('#ps-pctl'); if (c) c.hidden = xsel.id !== 'custom'; };
    ['cap', 'risk', 'slip', 'cost'].forEach((k) => $('#ps-' + k).addEventListener('input', calcAll)); calcAll();
    if ($('#ps-exit')) (async () => { try { const [M, W] = await Promise.all([import('./exit-plan.mjs'), import('./exit-sim.mjs')]); XP = { ...M, W }; } catch { const x = $('#ps-exitrow'); if (x) x.remove(); return; }
      const sx = $('#ps-exit'), pc = $('#ps-pct'); if (!sx || !el.isConnected) return; sx.innerHTML = XP.CHOICES.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join(''); if (!XP.CHOICES.some((c) => c.id === xsel.id)) xsel.id = 'wave'; sx.value = xsel.id; pc.value = xsel.pct;
      const keep = () => { try { if (xsel.id === 'wave') sessionStorage.removeItem(xKey); else sessionStorage.setItem(xKey, JSON.stringify(xsel)); } catch { /* private mode */ } calcAll(); const b = $('#bk-add'); if (b && b.dataset.done) { b.textContent = 'Update in the paper basket'; delete b.dataset.done; } };
      sx.addEventListener('change', () => { xsel.id = sx.value; keep(); }); pc.addEventListener('input', () => { xsel.pct = pc.value === '' ? null : +pc.value; keep(); }); calcAll(); })();
    { const host = $('#ps-out'); if (host && p.dir === 1 && ck.v && ck.v.stopOk) { const wrap = document.createElement('p'); wrap.className = 'small'; wrap.style.margin = '10px 0 0';
      wrap.innerHTML = `<button class="btn" id="bk-add" type="button">Add to paper basket</button> <span class="dim">This size is for one stock on its own. The <a href="#/basket">paper basket</a> checks it against one capital balance with your other positions.</span>`; host.after(wrap);
      $('#bk-add').addEventListener('click', () => { if ($('#bk-add').dataset.done) { location.hash = '#/basket'; return; } const B = basketLoad(), sym = hashSym(), sec = ($('.js-sec') || {}).textContent || '', known = sec && !/unavailable|not applicable|loading/i.test(sec);
        const it = { s: sym, tf: TFBACK[view.tf], dir: 1, ref: ck.entry, inv: lv.invalidation, t1: lv.t1 ?? null, sector: known ? sec.trim() : '', adv: ok(adv) ? adv : null, d: (uniMap.get(sym) || {}).d || '' };
        // the chosen exit travels with the setup: which count, which rule, and the assumptions behind it. The wave's own invalidation is kept beside the simulated stop.
        const q = plan(); Object.assign(it, { sid: `${sym}|${it.tf}|${view.scen || 0}|${it.d}`, winv: lv.invalidation, pol: 'wave', polName: 'Original wave invalidation', asm: { entryIs: ck.entryIs, slip: ps.slip, cost: ps.cost } }); if (q && q.id !== 'wave') { it.inv = q.stop; it.pol = q.id; it.polName = q.name; it.polV = q.version; if (/^atr/.test(q.id)) it.asm.atr = atrRs(); }
        const i = B.items.findIndex((x) => x.s === sym && x.tf === it.tf); if (i >= 0) B.items[i] = it; else B.items.push(it); store.set('basket', B);
        $('#bk-add').textContent = 'Added. Open the paper basket'; $('#bk-add').dataset.done = '1'; }); } }
  }

  // Wave inspector: one row per leg of the selected count, with the evidence behind it. Clicking a row frames those candles.
  const DUR_MODES = [['baseline', 'Baseline (shipped): no minimum'], ['similar', 'Similar durations: adjacent legs within one third'], ['min2', 'Detailed: at least 2 intervals'], ['min3', 'Detailed: at least 3'], ['min5', 'Balanced: at least 5'], ['min8', 'Balanced: at least 8'], ['min10', 'Conservative: at least 10'], ['min15', 'Conservative: at least 15']];
  // Course-informed checks for the selected count: its own block under the inspector, plus a short line on Overview.
  function renderCourse(sym, r, p, bars, c, A) {
    const UI = window.WFCourseUI, host = $('#winsp'); if (!UI || !host) return;
    let el = $('#wc-host'); if (!el) { el = document.createElement('div'); el.id = 'wc-host'; host.appendChild(el); }
    const hi = A && A.res ? TFS.slice(TFS.indexOf(view.tf) + 1).map((t) => { const x = A.res[t]; return x && !x.error && x.primary ? { tf: NW.TF[t].name, text: `${x.primary.name}, ${x.primary.direction}` } : null; }).filter(Boolean) : [];
    try { UI.render({ el, ov: $('#wc-ov'), sym, p: p && p.P ? p : null, bars, tf: view.tf, NW, quality: c && c.quality, higher: hi, scenarios: scenarios(r), done: () => { try { fitTables(); } catch { /* layout helper */ } },
      frame: (a, z) => { if (activeChart) { const pad = Math.max(6, Math.round((z - a) * 0.8)); activeChart.timeScale().setVisibleLogicalRange({ from: a - pad, to: z + pad }); } },
      openTech: () => { try { wsTab('tech', sym, A); } catch { /* section switch */ } } }); } catch (e) { el.innerHTML = `<div class="na">Course-informed checks are unavailable for this count (${esc(String(e.message || e))}).</div>`; }
    try { fitTables(); } catch { /* layout helper */ }
  }
  function renderInspector(sym, r, p, bars, c) {
    const el = $('#winsp'); if (!el) return;
    const mode = NW.config().duration, q = c && c.quality;
    const head = `<h3>Wave inspector <span class="dim small">· ${esc(r.name)} chart${p ? ' · ' + esc(p.name) : ''}</span></h3>`;
    const exp = `<details class="note" style="margin-top:10px"><summary><b>Research preview: duration policy</b> <span class="dim small">${mode === 'baseline' ? 'baseline in use' : 'EXPERIMENTAL setting in use'}</span></summary>
      <p class="small" style="margin:8px 0">The shipped engine sets no minimum leg length. These alternatives are hypotheses under test, not wave rules, and none is validated. Choosing one re-runs the counts on stock pages in this browser tab until you reload, and is not saved; lists, scores and the signal log always use the baseline.</p>
      <label class="small">Policy <select id="wi-mode">${DUR_MODES.map(([v, t]) => `<option value="${v}" ${v === mode ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label></details>`;
    const wire = () => { const m = $('#wi-mode'); if (m) m.addEventListener('change', () => { NW.setConfig({ duration: m.value }); route(); }); };
    if (!p || !p.legsInfo) { el.innerHTML = `${head}<div class="na">${p ? 'Leg details are not available for this alternate.' : 'No reliable count on this chart' + (mode !== 'baseline' ? ' under the selected experimental policy' : '') + '.'}</div>${exp}`; wire(); return; }
    const L = p.legsInfo, unit = view.tf === '1d' ? 'sessions' : view.tf === '1wk' ? 'weeks' : 'months';
    const tr = (x) => (x == null ? '—' : x >= 1 / 3 ? `${num(x, 2)}` : `<b class="neg">${num(x, 2)}</b>`);
    el.innerHTML = `${head}
      ${mode !== 'baseline' ? `<div class="note warn"><b>Experimental duration policy in use: ${esc((DUR_MODES.find(([v]) => v === mode) || [0, mode])[1])}.</b> Model: ${esc(NW.VERSION)} + duration:${esc(mode)}. Not validated; stock pages in this tab only, until reload.</div>` : ''}
      ${p.weakLeg ? `<div class="note warn"><b>Short-leg warning.</b> ${esc(p.weakLeg.text.charAt(0).toUpperCase() + p.weakLeg.text.slice(1))}. By the similarity-and-balance guideline the shorter leg may belong to a smaller degree, so this count is held at Low confidence and cannot produce a confirmed verdict.</div>` : p.shortLegs ? `<div class="note"><b>${p.shortLegs} short leg${p.shortLegs > 1 ? 's' : ''}</b> (1 to 4 intervals), in proportion to the neighbouring legs. Flagged for attention, not rejected.</div>` : ''}
      <div class="tablewrap flat"><table class="scr coh wi"><thead><tr><th>Leg</th><th>Start</th><th>End</th><th class="n">Elapsed intervals</th><th class="n">Bars incl. both ends</th><th class="n">Calendar days</th><th class="n">Move</th><th class="n">ATR multiple</th><th class="n">Time vs neighbour</th><th>End pivot known from</th><th>Note</th></tr></thead><tbody>
      ${L.map((x) => `<tr class="wi-r ${x.short ? 'wi-s' : ''}" data-a="${x.i0}" data-z="${x.i1}" tabindex="0" title="Show these candles on the chart"><td><b>${esc(x.label)}</b>${x.short ? ' <span class="tag tag-warn">short</span>' : ''}</td><td class="muted">${x.d0} · ${fmt(x.p0)}</td><td class="muted">${x.d1} · ${fmt(x.p1)}</td><td class="n"><b>${x.iv}</b> <span class="dim small">${x.iv === 1 ? unit.replace(/s$/, '') : unit}</span></td><td class="n">${x.bars}</td><td class="n">${x.calDays}</td><td class="n ${x.move > 0 ? 'pos' : 'neg'}">${spct(x.move)}</td><td class="n">${ok(x.atrMult) ? num(x.atrMult, 1) + '×' : '—'}</td><td class="n">${tr(x.timeRatio)}${x.ratioText ? ` <span class="dim small">${esc(x.ratioText)} vs ${esc(x.ratioWith)}</span>` : ''}</td><td class="muted">${x.knownD ? x.knownD + (x.knownHow && x.knownHow !== 'base swing size' ? ` <span class="dim small">${/next pivot/.test(x.knownHow) ? 'fixed by the next pivot' : 'at this count’s swing size'}</span>` : '') : '<span class="tag tag-warn">still moving</span>'}</td><td class="small">${esc(x.note || '')}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="dim small" style="margin:8px 0 0">Elapsed intervals = end bar number minus start bar number, counted in traded ${unit}, never calendar days: two neighbouring candles are 1 interval and 2 bars. Time vs neighbour = shorter ÷ longer duration of the adjacent pair with the lowest ratio, shown with the two interval counts and the leg it was measured against. The shorter leg of a pair fails similarity and balance when it is strictly under one third of the longer one (3 × shorter &lt; longer; exactly one third passes). ATR multiple = the move in % ÷ the 14-bar ATR % at the start of the leg. “Known from” is the first bar on which price had reversed from the pivot by the base swing size, or, if this count was found on a finer swing size, by that size; a pivot that never reversed that far by itself is dated by the next pivot of the count, which fixes it. Only the last pivot can be “still moving”: nothing has reversed from it yet. Confirmation is tested on the ${view.tf === '1d' ? 'daily' : view.tf === '1wk' ? 'weekly' : 'monthly'} close against a line that moves each bar; invalidation is tested on the high or low. State: <b>${esc(p.confirm)}</b>${p.winLeft && p.confirm === 'unconfirmed' ? `, ${p.winLeft} more bar${p.winLeft === 1 ? '' : 's'} in the confirmation window` : ''}. Confidence: <b>${esc(p.confidence)}</b> (${esc((p.confidenceWhy || []).join('; '))}).${q ? ` Input: ${esc(barsNote(c))}${q.check && !q.check.ok ? ' · <b class="neg">data check failed: ' + esc(q.check.issues.join('; ')) + '</b>' : ''}.` : ''}</p>${exp}`;
    wire();
    $$('#winsp tr.wi-r').forEach((row) => { const f = () => { $$('#winsp tr.wi-r').forEach((x) => x.classList.toggle('on', x === row)); if (activeChart) { const a = +row.dataset.a, z = +row.dataset.z, pad = Math.max(6, Math.round((z - a) * 0.8)); activeChart.timeScale().setVisibleLogicalRange({ from: a - pad, to: z + pad }); const cc = $('#chartcard'); if (cc && cc.scrollIntoView) cc.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }; row.addEventListener('click', f); row.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
    try { fitTables(); } catch { /* layout helper */ }
  }
  function renderTF(sym, A, keepRange) {
    const r = A.res[view.tf], c = A.charts[TFS.indexOf(view.tf)], bars = c.bars;
    if (r.error) {
      const msg = `<div class="note warn"><b>Insufficient data.</b> ${esc(r.error)} on the ${esc(r.name)} chart (${bars ? bars.length : 0} bars; the engine needs at least 60). No wave count, levels or verdict are produced. Only the price history is shown.</div>`;
      $('#scen').innerHTML = ''; $('#tg-log').checked = false;
      if (bars && bars.length > 1) { const dc = drawChart(bars, { ich: { sa: [], sb: [] }, pivots: [] }, null, false, false); if (structOn()) structChart(sym, A, dc, () => renderTF(sym, A, true)); }
      $('#scenario').innerHTML = `<h3>${esc(r.name)} scenario</h3>${msg}`;
      $('#levels').innerHTML = `<h3>Levels</h3><div class="na">Unavailable: no count to derive levels from.</div>`;
      $('#rules').innerHTML = `<h3>NEoWave rule validation</h3><div class="na">Not enough data to test any rule.</div>`;
      renderRisk(A, r, null);
      $('#pivots').innerHTML = `<h3>Swing pivots</h3><div class="na">Unavailable.</div>`; { const w = $('#winsp'); if (w) w.innerHTML = '<h3>Wave inspector</h3><div class="na">Unavailable: no count on this chart.</div>'; }
      const nk0 = 'note.' + sym; $('#notes').innerHTML = `<h3>Your analyst notes · ${esc(sym)}</h3><textarea id="note" placeholder="Saved in this browser only.">${esc(store.get(nk0, ''))}</textarea>`;
      $('#note').addEventListener('input', (e) => store.set(nk0, e.target.value));
      return;
    }
    $$('#tabs button').forEach((b) => { b.classList.toggle('on', b.dataset.t === view.tf); b.setAttribute('aria-selected', b.dataset.t === view.tf); });
    $$('#tfsum .tfcard').forEach((x) => x.classList.toggle('on', x.dataset.t === view.tf));
    const sc = scenarios(r), p = sc[view.scen] || null, primary = sc[0];
    { // keep the address in step with the chart on screen: the ranked setup stays in tf/dir/m/d, the chart being viewed goes in v
      const hp = hashParts(), k0 = view.link, want = (k0 ? view.tf !== k0.tf : view.userTf) ? TFBACK[view.tf] : null;
      if (hp.path === 's/' + encodeURIComponent(sym) || hp.path === 's/' + sym) { if (want) hp.q.set('v', want); else hp.q.delete('v'); const qs = hp.q.toString(), nh = '#/' + hp.path + (qs ? '?' + qs : ''); if (nh !== location.hash) try { history.replaceState(null, '', nh); } catch { /* address unchanged */ } } }
    { const sb = $('#setupbar'), k = view.link; if (sb) { if (!k) sb.hidden = true; else { sb.hidden = false;
      const SRC = { top: 'Top setups', perf: 'the signal log', scr: 'the Screener' }, nm = `${NW.TF[k.tf].name} ${k.dir === 1 ? 'bullish' : k.dir === -1 ? 'bearish' : ''} setup`, from = `${SRC[k.src] || 'a list'}${k.rank ? ', rank ' + k.rank : ''}${k.d ? ', list of ' + esc(k.d) : ''}`;
      const lastD = bars && bars.length ? new Date(bars[bars.length - 1].t + 19800e3).toISOString().slice(0, 10) : '', same = view.tf === k.tf, cur = primary && primary.dir;
      const older = k.d && lastD && k.d < lastD && view.tf === '1d';
      const msg = !same ? `You are now viewing the <b>${esc(NW.TF[view.tf].name)}</b> chart, which is a different setup from the one you opened (${esc(nm)}). Levels, risk figures and the calculator below follow the chart on screen. <a href="#" id="sb-back">Return to the ${esc(NW.TF[k.tf].name)} setup</a>`
        : view.scen > 0 ? `You opened the ${esc(nm)} from ${from}. You are viewing an <b>alternate count</b>, not the ranked one.`
        : !primary ? `You opened the ${esc(nm)} from ${from}, but this chart has <b>no count now</b>. The ranked setup is not available and nothing has been put in its place.`
        : k.dir && cur !== k.dir ? `You opened the ${esc(nm)} from ${from}, but the ${esc(NW.TF[k.tf].name)} count on screen now points the other way. The ranked setup is <b>no longer available</b>; what is shown is the current count, not a substitute for it.`
        : `Showing the <b>${esc(nm)}</b> you opened from ${from}.${older ? ' Candles after that list date are now included, so levels can differ from the list.' : ''}`;
      sb.className = 'note' + (same && primary && !(k.dir && cur !== k.dir) && view.scen === 0 ? '' : ' warn'); sb.innerHTML = msg;
      const bk = $('#sb-back'); if (bk) bk.addEventListener('click', (e) => { e.preventDefault(); view.tf = k.tf; view.scen = 0; view.log = null; renderTF(sym, A); }); } } }
    $('#scen').innerHTML = sc.map((s, k) => `<button data-k="${k}" class="${k === view.scen ? 'on' : ''} ${k ? 'alt' : ''}" title="${esc(s.name)}">${k ? (s.impAlt ? '1-5 alternate' : 'Alternate ' + k) : 'Primary'}${s.method === 'EW' ? '<b class="mth mth-e">EW</b>' : '<b class="mth mth-n">NW</b>'}</button>`).join('');
    const useLog = view.log ?? view.tf === '1mo'; $('#tg-log').checked = useLog;
    { const only = structOn() && structSt.preset === 'structure', dc = drawChart(bars, only ? { ...r, pivots: [] } : r, only ? null : p, useLog, keepRange); if (structOn()) structChart(sym, A, dc, () => renderTF(sym, A, true)); }
    const isAlt = view.scen > 0, b = isAlt ? null : r.bias, close = r.close;
    const lv = p && p.check.ok ? p.levels : {}, ck = p ? p.check : null;
    const up = p && p.dir === 1;
    $('#scenario').innerHTML = `<h3>${r.name} scenario · ${isAlt ? 'alternate ' + view.scen : 'primary count'}</h3>
      ${p ? `
      <div class="schead"><b>${esc(p.name)}</b>${p.method === 'EW' ? '<b class="mth mth-e" title="Classic Elliott Wave rules">Elliott Wave</b>' : '<b class="mth mth-n" title="All NEoWave rules, straight clean wave lines">NEoWave</b>'}<span class="wb wb-${p.direction}"><i aria-hidden="true">${ICON[p.direction]}</i>${p.direction}</span>${window.WFLearn ? `<a class="small lhelp" href="#/learn/${window.WFLearn.lessonFor(p.name)}">What is a ${esc(p.name.toLowerCase())}?</a>` : ''}</div>
      <p class="nowbox"><span>Current wave</span>${esc(p.waveLabel)} <em class="dim">· ${esc(p.now || '')}</em></p>
      <dl class="sgrid">
        <div><dt>Bias</dt><dd>${b ? esc(b.label) : (p.dir === 1 ? 'Conditional bullish' : p.dir === -1 ? 'Conditional bearish' : 'Neutral')}</dd></div>
        <div><dt>Confidence</dt><dd><span class="cf cf-${p.confidence}">${p.confidence}</span></dd></div>
        <div><dt>Confirmation</dt><dd><span class="cs cs-${p.confirm}">${p.confirm}</span></dd></div>
        <div><dt>Risk / reward</dt><dd>${ok(ck.rr) ? `${num(ck.rr, 2)} to ${ck.rrTo} <span class="dim">from ${ck.entryIs}</span>` : '<span class="dim">not calculated</span>'}</dd></div>
      </dl>
      <p class="st"><span class="tag tag-inf">Model inference</span><b>What has happened.</b> ${esc(p.text)}</p>
      <p class="st"><span class="tag tag-inf">Model inference</span><b>What must happen next.</b> ${esc(nextSay(p))}</p>
      <p class="st"><span class="tag tag-calc">Calculated</span><b>Why this confidence.</b> ${esc(p.confidenceWhy.join('; '))}. This is a rule-based grade, not a probability.</p>${p.confidenceTally ? `<details class="small" id="cf-tally"><summary>How the grade adds up: ${p.confidenceTally.total} = ${esc(p.confidence)}</summary><table class="levels">${p.confidenceTally.steps.map(([t, v]) => `<tr><td>${esc(t)}</td><td>${typeof v === 'number' ? (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) : esc(v)}</td></tr>`).join('')}<tr><td><b>Total</b> <span class="dim">(${esc(p.confidenceTally.bands)})</span></td><td><b>${p.confidenceTally.total}</b></td></tr></table></details>` : ''}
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
    renderInspector(sym, r, p, bars, c);
    renderCourse(sym, r, p, bars, c, A);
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
    do { d.setUTCDate(d.getUTCDate() + 1); } while (!window.WFQuote.isSessionDay(d.toISOString().slice(0, 10)));
    return d.getTime() / 1000;
  }
  const EMAS = [[21, '#f472b6'], [50, '#a78bfa'], [100, '#fb923c'], [200, '#e2e8f0']];
  const emaCol = (c) => (c === '#e2e8f0' ? TH('--ink') : c); // the 200-period line follows the theme's ink colour
  // Exponential moving average, seeded with the simple average of the first n closes.
  const ema = (bars, n) => { const out = [], k = 2 / (n + 1); let s = 0, e = null; for (let i = 0; i < bars.length; i++) { if (i < n) { s += bars[i].c; e = i === n - 1 ? s / n : null; } else e = bars[i].c * k + e * (1 - k); out.push(e); } return out; };
  const sma = (bars, n) => { const out = []; let s = 0; for (let i = 0; i < bars.length; i++) { s += bars[i].c; if (i >= n) s -= bars[i - n].c; out.push(i >= n - 1 ? s / n : null); } return out; };
  const dedupe = (pts) => { const out = []; for (const x of pts) { if (out.length && out[out.length - 1].time >= x.time) continue; out.push(x); } return out; };
  function drawChart(bars, r, p, useLog, keepRange) {
    const el = $('#chart'), ov = ovNow(), CL = clearChart(), tight = CL && window.innerWidth <= 640, cv2 = CL && structSt.preset !== 'waves', side = []; if (CL) { $('#chartcard').classList.add('v3c'); clearTools(ov); const hv = $('#hover'); if (tight && hv && /^Move over/.test(hv.textContent)) hv.textContent = 'Touch the chart for the values of a day.'; }
    let range = null;
    if (activeChart) { if (keepRange) range = activeChart.timeScale().getVisibleLogicalRange(); activeChart.remove(); }
    const ch = LW.createChart(el, {
      autoSize: true, layout: { background: { color: 'transparent' }, textColor: TH('--muted'), fontSize: 11 },
      grid: { vertLines: { color: TH('--grid') }, horzLines: { color: TH('--grid') } },
      rightPriceScale: { borderColor: TH('--line'), mode: useLog ? 1 : 0, scaleMargins: { top: cv2 ? 0.13 : 0.08, bottom: ov.vol ? 0.2 : 0.06 } }, timeScale: { borderColor: TH('--line'), rightOffset: 8 },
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
      for (const [n, color0] of EMAS) { const color = emaCol(color0);
        const e = ema(bars, n); emas.push([n, color, e]);
        if (bars.length < n) continue;
        // the tag on the price axis names each line, so they can be told apart without the legend
        ch.addLineSeries({ color, lineWidth: n >= 100 ? 2 : 1, priceLineVisible: false, lastValueVisible: !tight, title: 'EMA ' + n, crosshairMarkerVisible: false })
          .setData(e.map((v, i) => (v == null ? null : { time: T[i], value: v })).filter(Boolean));
      }
    }
    if (ov.cloud) {
      const ft = T.slice(); while (ft.length < r.ich.sa.length) ft.push(nextTime(ft[ft.length - 1], view.tf));
      const mk = (arr, color) => line(color).setData(arr.map((v, i) => (v == null ? { time: ft[i] } : { time: ft[i], value: v })));
      mk(r.ich.sa, 'rgba(74,222,128,.55)'); mk(r.ich.sb, 'rgba(248,113,113,.55)');
    }
    if (ov.swings && r.pivots?.length) line('rgba(100,116,139,.8)', 1, 2).setData(dedupe(NW.cleanPath(bars, [...r.pivots, r.live].filter(Boolean)).map((q) => ({ time: T[q.i], value: q.p }))));
    if (CL) for (const [n, , e] of emas) if (e[e.length - 1] != null) side.push(['EMA ' + n, e[e.length - 1]]);
    const markers = [], pivAt = new Map(); let wave = null;
    if (p && cv2) { // the primary wave path in a lighter hand: small diamonds and its letters, drawn by the structure layer so that no word covers another
      wave = { pts: p.P.map((q, k) => { const nb = p.P[k + 1] || p.P[k - 1]; pivAt.set(q.i, p.labels[k]); return [q.i, q.p, ov.labels ? p.labels[k] : '', nb ? q.p > nb.p : true]; }), live: p.livePt && p.livePt.i > p.P[p.P.length - 1].i ? [p.livePt.i, p.livePt.p] : null }; if (wave.live) pivAt.set(p.livePt.i, p.liveLabel + ' (running)'); if (!ov.labels) wave = null; }
    if (p && !cv2) {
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
    }
    if (p) {
      const lv = p.check.ok ? p.levels : {}; for (const [n, v] of [['Target 2', lv.t2], ['Target 1', lv.t1], ['Wave trigger', p.stage1 ? null : lv.trigger], ['Wave invalidation', lv.invalidation]]) if (ok(v) && v > 0) side.push([n, v]);
      if (ov.levels) {
        if (p.line) {
          const [a, b] = p.line, last = bars.length - 1, at = (j) => a.p + (b.p - a.p) / Math.max(1, b.i - a.i) * (j - a.i);
          const end = Math.min(last, Math.max(b.i, p.end) + Math.max(10, Math.round((p.end - a.i) * 0.8))), v = at(end);
          if (v > 0) line('#fbbf24', 1, 2).setData([{ time: T[a.i], value: a.p }, { time: T[end], value: v }]);
        }
        const pl = (price, color, title, style = 2) => { if (ok(price) && price > 0) cs.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: !tight, title: tight ? '' : title }); };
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
    return { ch, cs, wave, levels: side, kept: !!range };
  }
  // where the overlay switches live, and what each shows in the chart view on screen. Waves only on a computer keeps its open row.
  function clearTools(ov) { const t = $('#toggles'), b = $('#c-layb'), sc = $('#scen'), st = structSt.preset, small = window.innerWidth <= 640, fold = small || st !== 'waves'; if (!t || !b) return;
    if (!$('#c-lay2')) { b.innerHTML = '<div id="c-lay1"></div><div id="c-lay2"></div>'; } if (fold) { $('#c-lay1').append(t); if (small) $('#c-lay1').append(sc, $('#c-png')); } else if (t.parentNode.id === 'c-lay1') $('#sx-bar') ? $('#sx-bar').after(t) : $('#chartcard .charthead').after(t);
    $('#c-lay').hidden = !fold; $('#c-lay2').hidden = st === 'waves'; $$('[data-ov]').forEach((c) => { c.checked = !!ov[c.dataset.ov]; const off = st === 'structure' && ['labels', 'swings', 'levels', 'fib'].includes(c.dataset.ov); c.disabled = off; c.parentNode.title = off ? 'Belongs to the wave count: choose Waves only or Combined' : ''; });
    const L = $('#c-legend'); if (L) { if (!L.dataset.o) L.dataset.o = L.innerHTML; const s = (c, x, n) => `<span><i class="${c}" ${x || ''}></i>${n}</span>`; L.innerHTML = st === 'waves' ? L.dataset.o : s('lg-sel', '', 'Selected shape') + s('lg-pro', '', 'Its line carried forward') + s('lg-sup', '', 'Support band') + s('lg-res', '', 'Resistance band') + (st === 'combined' && ov.labels ? s('lg-wave', '', 'Wave path') : '') + (ov.ma ? EMAS.map(([n, c0]) => { const c = emaCol(c0); return `<span><i style="background:${c};height:${n >= 100 ? 3 : 2}px"></i>EMA ${n}</span>`; }).join('') : '') + (st === 'combined' && ov.levels ? s('', 'style="background:#f87171"', 'Wave invalidation') + s('', 'style="background:#4ade80"', 'Wave targets') : ''); } }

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
    const src = `Source: Yahoo Finance fundamentals${f.reportCurrency && f.reportCurrency !== 'INR' ? `, reported in ${esc(f.reportCurrency)} and converted at ₹${num(f.fx, 2)}` : ''} · annual period ending ${fy || '—'} · fetched ${dt(f.fetchedAt, true)} · consolidated or standalone, and the filing date, are not stated by the provider · not reconciled with the exchange filing`;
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
        ${f.quarters.slice(-8).reverse().map((h) => `<tr><td>${esc(h.period.slice(0, 7))}</td><td class="n">${cr(h.revenue)}</td><td class="n">${fin ? '—' : cr(h.ebit)}</td><td class="n">${cr(h.netIncome)}</td><td class="n">${ok(h.netIncome) && h.revenue ? pct(h.netIncome / h.revenue) : '—'}</td></tr>`).join('')}</tbody></table></div><p class="dim small">Yahoo keeps only the last few quarters, and some may be missing.</p>` : `<div class="note">${NA}: no quarterly statements returned for this company.</div>`,
      'Earnings trend': (() => { const pc = WFProfit.classify(WFProfit.fromFund(f, new Date().toISOString().slice(0, 10))), C = WFProfit.CATS[pc.cat], el = WFProfit.coreEligible({ pfc: pc.cat, pfb: pc.badges, pe: f.pe });
        const BL = { consistent: 'Profitable in each of the last three financial years and the trailing year', 'early-recovery-watch': 'Early recovery watch: latest quarter profitable while the trailing year is still a loss', 'one-off-gain-excluded': 'A one-off gain is in the trailing profit (PE is also shown without it)', 'profit-not-from-operations': 'Net profit while operating profit was zero or negative: the profit did not come from operations', 'negative-net-worth': 'Negative net worth', 'dilution-over-10pct': 'Share count up more than 10% in a year (dilution)', 'revenue-falling': 'Revenue fell in the latest financial year', 'strict-improving-losses': 'Passes the strict improving-losses screen' };
        const RES = { pass: '<span class="ok">✓ pass</span>', fail: '<span class="bad">✗ fail</span>', na: '<span class="dim">N/A</span>' };
        return `<div class="kv" id="pf-kv">${K('Category', `<span class="tag ${C[2] ? 'tag-fact' : 'tag-warn'}">${esc(C[0])}</span>`, WFProfit.RULES.order.join(' | '))}${K('Core list', el[0] ? 'Eligible' : 'Outside (research only)', el[1])}
          ${K(pc.curAsOf ? 'Net profit, 12 months to ' + String(pc.curAsOf).slice(0, 7) : 'Net profit, trailing 12 months', ok(pc.cur) ? '₹' + cr(pc.cur) + ' Cr' : NA, pc.curAsOf ? 'Period ending ' + pc.curAsOf + '. This decides profit or loss.' : '')}${K('Trend: later period', ok(pc.trendCur) ? '₹' + cr(pc.trendCur) + ' Cr' : NA, pc.basis || 'No comparable period')}${K('Trend: earlier period', ok(pc.prior) ? '₹' + cr(pc.prior) + ' Cr' : NA, 'The direction (growing, declining, narrowing) comes from these two')}
          ${K('Loss reduction', ok(pc.lossReductionPct) ? num(pc.lossReductionPct, 2) + '%' : 'n/a', '100 × (earlier loss − current loss) ÷ earlier loss; only when both periods are losses')}${K('Profit change', ok(pc.profitChangePct) ? (pc.profitChangePct > 0 ? '+' : '−') + num(Math.abs(pc.profitChangePct), 1) + '%' : 'n/a', 'Only when both periods are profits; never across a change of sign')}
          ${K('Quarters better than a year earlier', pc.qCompared ? `${pc.qImproved} of ${pc.qCompared}` : NA, 'Each quarter against the same quarter of the year before')}</div>
          <p class="small muted" id="pf-why">${el[0] ? '' : `<b>Why it is outside the core list:</b> ${esc(el[1])}. The wave analysis is still shown; it is research only. `}${pc.why ? esc(pc.why) + ' ' : ''}<b>Basis:</b> ${esc(pc.basis || 'no comparable period available')}.</p>
          ${pc.badges.length ? `<ul class="checks" id="pf-badges">${pc.badges.map((b) => `<li><span>${esc(BL[b] || b)}</span></li>`).join('')}</ul>` : ''}
          <div class="dim-card" style="margin-top:10px" id="pf-strict"><div class="dhead"><b>${pc.strict.lender ? 'Improving-losses screen for banks and lenders (opt-in research)' : 'Strict improving-losses screen (opt-in research)'}</b><span class="qs q${pc.strict.pass ? 4 : 1}">${pc.strict.applicable === false ? 'not applied' : pc.strict.pass ? 'passes' : 'does not pass'}</span></div>
            ${pc.strict.applicable === false ? `<p class="small muted">${esc(pc.strict.why)}</p>` : `<ul class="checks">${pc.strict.tests.map((t) => `<li><span>${RES[t.res]} ${esc(t.label)}</span><span class="muted">${esc(t.detail)}</span></li>`).join('')}</ul>${pc.strict.lender ? `<p class="small muted">${esc(pc.strict.why)}</p>` : ''}<div class="dim small">A test that cannot be run is N/A and the screen is not passed. A negative PE is never treated as cheap.</div>`}</div>
          ${fin ? '' : `<div class="kv" id="pf-cash" style="margin-top:10px">${K('Cash position', esc(pc.cash.state), 'Latest financial year, from the data provider. Burn is negative ' + (pc.cash.basis || 'cash flow') + '.')}${K('Cash burn in the year', pc.cash.burn == null ? NA : pc.cash.burn > 0 ? '₹' + cr(pc.cash.burn) + ' Cr' : 'None', pc.cash.basis || '')}${K('Cash and equivalents', ok(pc.cash.cash) ? '₹' + cr(pc.cash.cash) + ' Cr' : NA, 'Balance-sheet date of the latest financial year')}${K('Years of cash at this burn', ok(pc.cash.runwayYears) ? num(pc.cash.runwayYears, 1) : pc.cash.burn === 0 ? 'n/a' : NA, 'Cash ÷ burn. Assumes the burn does not change and no money is raised.')}${K('Interest cover', ok(pc.cash.interestCover) ? num(pc.cash.interestCover, 1) + '×' : NA, 'Operating profit ÷ interest expense, latest financial year. Below 1 means interest was not covered by operations.')}${K('Debt change in the year', ok(pc.cash.debtChange) ? (pc.cash.debtChange > 0 ? '+' : pc.cash.debtChange < 0 ? '−' : '') + '₹' + cr(Math.abs(pc.cash.debtChange)) + ' Cr' : NA, 'Total debt, latest year against the year before')}</div>`}
          <p class="dim small">Rules: ${esc(WFProfit.VERSION)}. Source: data provider statements, not exchange filings. <b>Not known here:</b> ${pc.unknown.map(esc).join(', ')}, exceptional items, promoter pledging. Check the company’s own filings before relying on this: ${(() => { const m = /^#\/s\/([^?]+)/.exec(location.hash), y = m ? decodeURIComponent(m[1]) : ''; return /^[A-Z0-9&-]+$/.test(y) && uniMap.has(y) && !(uniMap.get(y) || {}).idx; })() ? `<a id="pf-filing" href="https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(decodeURIComponent(/^#\/s\/([^?]+)/.exec(location.hash)[1]))}" target="_blank" rel="noopener">this company’s NSE page (announcements and financial results)</a> or the ` : 'the '}<a href="https://www.nseindia.com/companies-listing/corporate-filings-financial-results" target="_blank" rel="noopener">NSE financial results page</a>.</p>`; })(),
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
    if (pr && pr.sector) $$('.js-sec').forEach((e) => { e.textContent = pr.sector; }); if (pr && pr.industry) $$('.js-ind').forEach((e) => { e.textContent = pr.industry; });
    const on = $('#ovnews'); if (on) on.innerHTML = news.length ? `<a target="_blank" rel="noopener" href="${esc(news[0].link)}">${esc(news[0].title)}</a> <span class="dim small">${esc(news[0].publisher || '')} · ${istTime(news[0].t)}</span><div class="dim small">Newest headline of the last 30 days. WaveFolio does not judge how material it is.</div>` : 'No headline in the last 30 days.';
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
      <div id="src-sum" class="src-sum"><div class="loading">Counting…</div></div>
      <div class="tablewrap"><table class="src"><thead><tr><th>Item</th><th>Source</th><th>Refresh</th><th>Quality</th><th>Notes</th></tr></thead><tbody>
      ${row('Stock candles (stock page)', 'Yahoo Finance chart API', 'Read when you open the page. A candle dated today is left out until 3:45 PM IST', toneBadge('End-of-day', 'neutral'), 'Settled candles only, so counts do not change during the session. 3:45 PM is when today’s candle is first <b>accepted</b>; it is not proof that the provider’s close is final, and a later correction by the provider is picked up at the next read. If the provider sends a dated row with no prices, the candle is rebuilt from that day’s own 15-minute candles and marked “Rebuilt candle”; if that is not possible the day is reported as missing. No candle is ever invented.')}
      ${row('Screener list (closes, ratios, wave badges)', 'Calculated at build time from Yahoo data', 'A refresh is attempted every weekday at 3:45 PM IST, and on each site update', toneBadge('End-of-day', 'neutral'), `List built: ${universe.built ? dt(universe.built, true) : '—'}. Each row carries its own closing date, because one refresh can hold different dates for different stocks. Filters, sorting, ranks and exports use these closes only. A stale answer from the provider never replaces a newer close already published. Rows that are older, rebuilt, missing a day or corrected are listed in <a href="/data/exceptions.json">the exceptions file</a>${universe.dataCheck ? ` (${Object.values(universe.dataCheck.counts || {}).reduce((a, b) => a + (+b || 0), 0).toLocaleString('en-IN')} at the last full refresh)` : ''}.`)}
      ${row('Three different times', 'Shown separately wherever they matter', '—', toneBadge('Read me', 'neutral'), '<b>Close date</b>: the session a settled close belongs to. <b>Built or calculated</b>: when this site last read and processed it (list: at the refresh; stock page: when you opened it). <b>Quote time</b>: the trade time the provider attaches to an intraday quote, shown next to when your browser received it. They are never merged into one “updated” time.')}
      ${row('NSE stock list', 'NSE archives (EQUITY_L.csv), series EQ, BE, BZ', 'Each build', toneBadge('End-of-day', 'neutral'), 'Every listed equity is kept. The Screener opens on companies with a trailing PE above 0; choose “All companies” there to see every one. The Coverage table below shows each page’s total.')}
      ${row('Financial statements and ratios', 'Yahoo Finance fundamentals time series', 'Fetched on page load; cached 6 hours', toneBadge('Reported', 'neutral'), 'Annual and recent quarterly figures as standardised by Yahoo. They have not been reconciled with the exchange filing. The feed does not say whether a figure is consolidated or standalone, when it was filed, or which items are exceptional. USD reporters are converted to INR. Can differ from annual reports, especially for banks and after mergers.')}
      ${row('Wave counts, confidence, levels', `${esc(NW.VERSION)} running in your browser`, 'Recalculated on every visit', toneBadge('Model output', 'watch'), 'Algorithmic. Not reviewed by an analyst. Confidence is a rule-based grade, not a probability.')}
      ${row('Old Nifty 50 backtest (historical)', 'Our own test: Nifty 50, 10 years, daily candles', 'One-time (Dec 2026), on an earlier engine version', toneBadge('Historical', 'watch'), 'Kept for the record only. It was run before the current engine and has not been repeated, so it says nothing about today’s counts. The Performance page is the forward record.')}
      ${row('Index ticker at the top of each page', 'Yahoo Finance quote feed', 'This site asks every 20 seconds, 9:10 AM to 3:50 PM IST', toneBadge('Follows the feed', 'watch'), '20 seconds is how often this site asks, not how often the provider updates. Labelled RECENT when the provider’s quote time is under 3 minutes old, DELAYED up to 20 minutes, STALE beyond that, CLOSED outside the session. Never live or real-time: this is not an exchange-certified feed.')}
      ${row('Latest quote beside a stock’s close', 'Yahoo Finance quote feed (batched)', 'This site asks every 25 seconds, 9:15 AM to 3:35 PM IST, for the rows on screen only', toneBadge('Follows the feed', 'watch'), 'The second part of the site that moves during the day. Shown only when “Close + latest quote” is chosen in the status bar. Each quote carries the provider’s trade time and the time your browser received it. It never changes a filter, sort order, rank, wave count, signal or export basis, and a quote that arrives late or out of order is dropped. “Distance now” to a level is measured from this quote to the same frozen level and is marked provisional; a level touched intraday is a <b>provisional touch</b> until a settled candle confirms it.')}
      ${row('Fundamentals tab (scores, lenses, traits)', 'Calculated in your browser from the screener list', 'Every weekday at 3:45 PM IST', toneBadge('Model output', 'watch'), 'Scores are percentile ranks against the other rated NSE companies, built on four to five years of accounts. A ranking of past numbers, not a forecast. Method and research sources are on the Fundamentals page.')}
      ${row('Market open / closed', 'NSE holiday circulars for 2026 and 2027, and the 9:15 to 15:30 IST session', 'Kept in the site; updated when NSE publishes a year', toneBadge('Calendar', 'neutral'), `Weekends, the exchange’s published holidays and its special sessions are followed (${Object.entries(WFCal.SOURCE).map(([y, v]) => `${y}: ${esc(v)}`).join('; ')}). A closure announced at short notice is not known in advance, so “open” is shown only once trades dated today are seen. A refresh is not a session: on a holiday the list keeps the last close and is not called late.`)}
      ${row('Indices, ETFs and commodities', 'Yahoo Finance', 'Indices and ETFs with the daily refresh; commodity futures trade into the night', toneBadge('Per instrument', 'neutral'), 'Each of these shows its own last-trade date. Commodity futures (MCX hours run to late evening) and global indices do not follow the 9:15 to 3:30 NSE session, so their “close” is the provider’s latest settled daily bar, which may be a different date from the stocks.')}
      ${row('Sector and industry', 'Yahoo Finance company profile', 'Collected once per stock at the daily refresh, from 29 Dec 2026', toneBadge('Provider classification', 'neutral'), `Not the exchange’s own classification. Recorded so far for <span id="src-sec">…</span> stocks. It is stored with new signals only; older signals stay “Not recorded”.`)}
      ${row('Nifty 500 Total Return Index', '—', '—', '<span class="na">Not connected</span>', 'Sold by subscription. The site can read a licensed file once one is set up; until then nothing here says whether a list beat the market.')}
      ${row('Shareholding, concalls, order book, bank ratios, corporate actions, estimates', '—', '—', '<span class="na">Unavailable</span>', 'No verified source connected. Links to NSE and BSE are provided on each stock page.')}
      </tbody></table></div>
      <h2 id="coverage">Coverage and data health</h2>
      <div id="cov"><div class="loading">Counting…</div></div>
      ${vcpOn() ? '<h2 id="vcp-job">VCP record: the daily job</h2><p class="muted">Whether the job ran, which closes it used, and how many setups it follows. A working job and enough results are two different things.</p><div id="src-vcp"><div class="loading">Loading…</div></div>' : ''}
      ${valOn() ? '<h2 id="src-value">Index lists and Value Radar</h2><div id="src-val"><div class="loading">Counting…</div></div>' : ''}<h2>Using the data</h2><p class="muted">Yahoo Finance data is for personal use. If this site is opened to the public or used commercially, replace <code>netlify/shared/yahoo.mjs</code> with a licensed vendor; the rest of the site reads only from that adapter.</p></div>`;
    if (valOn()) valLoad().then((M) => { const z = $('#src-val'); if (!z) return; if (!M) { z.innerHTML = '<p>Could not be loaded just now.</p>'; return; } uniReady.then(() => M.sources(valCtx(pageNo), z)).then(() => { if (hashParts().q.get('at') === 'value') { const h2 = $('#src-value'); if (h2) h2.scrollIntoView({ block: 'start' }); } }); });
    coverageCard(); if (vcpOn()) vcpResults().then(async (M) => { const R = M && await M.load(getJson), z = $('#src-vcp'); if (z) z.innerHTML = R ? M.healthBox({ ...R, big: true }) : '<p>The record could not be loaded just now.</p>'; });
    if (hashParts().q.get('at') === 'vcp-job') setTimeout(() => { const z = $('#vcp-job'); if (z) z.scrollIntoView({ block: 'start' }); }, 400);
  }
  // Coverage and data health: every list page counts a different set of stocks, for a stated reason. This table shows each
  // denominator, its rule and what is left out, all counted from the same published list.
  // which stock is in which set, by id: PE above 0 (A), rated on Fundamentals (B), has the quality score used on lists (Q)
  function bridgeSets(S) {
    let L = []; try { L = rateAll().list; } catch { L = []; } const B = new Set(L.map((r) => r.x.s)), A = new Set(S.filter((x) => x.pe > 0).map((x) => x.s)), Q = new Set(S.filter((x) => ok(x.q)).map((x) => x.s));
    const why = (x) => (B.has(x.s) ? null : !(x.pe > 0) ? 'No positive trailing PE' : !ok(x.p) ? 'No price' : !(x.mc > 0) ? 'Market cap unknown' : !(x.pe >= 3) ? 'PE under 3 (probable one-off gain)' : x.de < 0 || x.pb < 0 ? 'Negative net worth' : 'Too few ratios to score');
    return { A, B, Q, why };
  }
  function bridge(S) {
    const { A, B, Q, why } = bridgeSets(S), nf = (v) => v.toLocaleString('en-IN'), both = S.filter((x) => A.has(x.s) && Q.has(x.s)).length, W = {}; S.forEach((x) => { if (A.has(x.s) && !B.has(x.s)) { const k = why(x); W[k] = (W[k] || 0) + 1; } });
    const out = Object.values(W).reduce((a, b) => a + b, 0), r = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="n">${v}</td></tr>`, stray = S.filter((x) => B.has(x.s) && !A.has(x.s)).length;
    return `<h3 id="bridge" style="margin-top:16px">Why the profitable, rated and scored totals differ</h3>
      <div class="tablewrap flat"><table class="scr coh" id="br-t"><thead><tr><th>Step</th><th class="n">Companies</th></tr></thead><tbody>
      ${r('<b>Trailing PE above 0</b> (Screener starting view)', '<b>' + nf(A.size) + '</b>')}${Object.entries(W).sort((a, b) => b[1] - a[1]).map(([k, v]) => r('− ' + esc(k), nf(v))).join('')}${r('<b>= Rated and ranked on Fundamentals</b>', '<b>' + nf(B.size) + '</b>')}${r('Check: first line − removed − rated', nf(A.size - out - B.size + stray))}
      ${r('<b>Trailing PE above 0</b>', '<b>' + nf(A.size) + '</b>')}${r('− without a quality score (too few figures)', nf(A.size - both))}${r('+ no positive PE, but enough provider figures for a quality score', nf(Q.size - both))}${r('<b>= Has a quality score</b> (“Quality” on lists; the research funnel’s fundamentals row)', '<b>' + nf(Q.size) + '</b>')}</tbody></table></div>
      <p class="dim small">A quality score only means the provider had enough figures. Loss-making companies can have one. It does not make a company eligible for the default Top list. <button class="btn sm" id="br-csv" type="button">Download the list by company</button></p>`;
  }
  async function coverageCard() {
    const el = $('#cov'); if (!el) return; await uniReady; await emaLoad();
    { const z = $('#src-sec'); if (z) z.textContent = `${(universe.stocks || []).filter((x) => x.sec).length.toLocaleString('en-IN')} of ${(universe.stocks || []).length.toLocaleString('en-IN')}`; }
    const S = universe.stocks || [], n = (f) => S.filter(f).length, N = S.length, ix = (universe.indices || []).length;
    const priced = n((x) => ok(x.p)), prof = n((x) => x.pe > 0), nonPos = n((x) => ok(x.p) && !(x.pe > 0));
    const rated = n((x) => ok(x.p) && x.mc > 0 && x.pe >= 3 && !(x.de < 0) && !(x.pb < 0));
    const tt = n((x) => x.tt), s2 = n((x) => x.tt && x.tt.a), emaN = emaData && emaData.rows ? S.filter((x) => emaData.rows[x.s] && ok(x.p)).length : null;
    const wave = n((x) => x.v && x.v.c && x.v.c !== 'NODATA'), tracked = n((x) => x.v && WFS.TRACK[x.v.c]);
    const dates = S.map((x) => x.d).filter(Boolean).sort(), last = dates.length ? dates[dates.length - 1] : null, stale = last ? n((x) => x.d && x.d < last) : 0;
    const noMc = n((x) => !(x.mc > 0)), noAdv = n((x) => !ok(x.adv)), noQ = n((x) => !ok(x.q)), fin = n((x) => x.fin);
    const row = (a, b, c, d) => `<tr><td><b>${a}</b></td><td class="n">${b == null ? NA : b.toLocaleString('en-IN')}</td><td>${c}</td><td class="small">${d}</td></tr>`;
    { const q = $('#src-sum'), g = (v) => (v == null ? 'unavailable' : v.toLocaleString('en-IN')); let rt = null; try { rt = rateAll().list.length; } catch { /* shown as unavailable */ } if (q) q.innerHTML = `<h2>At a glance</h2><p>Closes of <b>${esc(dShort(last))}</b>, updated ${universe.built ? dt(universe.built, true) : 'not yet'}.${stale ? ` ${g(stale)} stocks have an older close.` : ''} ${(universe.stats || {}).failed ? g(universe.stats.failed) + ' could not be read at the last full refresh.' : 'No stock failed at the last full refresh.'}</p><div class="tablewrap flat"><table class="scr coh"><thead><tr><th>Group</th><th class="n">Stocks</th><th>Why it is smaller</th></tr></thead><tbody>${[['Listed on NSE and tracked', N, 'Everything starts here'], ['With a closing price', priced, `${g(N - priced)} have no price data`], ['Positive PE (Screener start)', prof, `${g(N - prof)} make a loss or have no earnings figure`], ['Rated on Fundamentals', rt, 'Needs PE of 3 or more, positive net worth and enough figures'], ['Checked on VCP', tt, `${g(priced)} priced − ${g(priced - tt)} with fewer than 222 daily candles = ${g(tt)}`], ['With a wave count', wave, 'The rest have no reliable count'], ['Ranked on Top setups, before filters', tracked, 'Only bullish or bearish setups are ranked']].map(([a, b, c]) => `<tr><td>${a}</td><td class="n"><b>${g(b)}</b></td><td class="small">${c}</td></tr>`).join('')}</tbody></table></div><p class="small muted">These are counts of stocks on one date and change with every refresh, as companies list, leave or report. Signals are a different count: one stock can have several. <a href="#/performance">Performance</a> counts signals, and only those with usable levels can be decided. Prices come from Yahoo Finance and can be late, missing or corrected later.</p>`; }
    el.innerHTML = `<p class="muted small" style="margin:0 0 8px">${toneBadge('End of day', 'neutral')} <span class="tag tag-calc">Calculated</span> in your browser from the published list (built ${universe.built ? dt(universe.built, true) : '—'}; latest closing date ${esc(last || '—')}). The pages show different totals because each one needs different inputs. Nothing missing is treated as zero or as a pass.</p>
      <div class="tablewrap"><table class="src"><thead><tr><th>Set</th><th class="n">Stocks</th><th>Rule</th><th>Left out, and why</th></tr></thead><tbody>
      ${row('Listed equities read from NSE', N, 'NSE equity list, series EQ, BE and BZ', 'ETFs, indices and commodities are separate (' + ix + ' instruments on their own pages)')}
      ${row('With a closing price', priced, 'The price feed returned daily candles', (N - priced).toLocaleString('en-IN') + ' with no price data (shown as unavailable)')}
      ${row('Trailing PE above 0 (Screener starting view)', prof, 'The provider’s trailing twelve-month PE is above 0. This is not the same as reported profit', nonPos.toLocaleString('en-IN') + ' priced stocks have no positive PE: a loss, or no earnings figure. The earnings categories below tell the two apart. “All companies” on the Screener shows them')}
      ${S.some((x) => x.pfc) ? row('Provider-reported profitable, or a recent turnaround', n((x) => WFProfit.coreEligible(x)[0]), 'Classified from provider statements (' + esc(WFProfit.VERSION) + '). This is what the default Top list and the paper basket use', Object.entries(S.filter((x) => !WFProfit.coreEligible(x)[0]).reduce((m, x) => { const k = x.pfc ? WFProfit.label(x.pfc) : 'Not classified'; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(k)} ${v.toLocaleString('en-IN')}`).join(' · ')) : ''}
      ${row('Eligible for a Fundamentals rating', rated, 'Price, market cap, PE of 3 or more, positive net worth', 'PE under 3 is left out as a probable one-off gain; negative net worth is left out. ' + fin.toLocaleString('en-IN') + ' lenders are ranked among themselves')}
      ${(() => { let got = null; try { got = rateAll().list.length; } catch { got = null; } return row('Rated and ranked on Fundamentals', got, 'Eligible, and enough ratios to score profitability, growth and valuation, plus strength or cash generation (not needed for lenders)', got == null ? 'Unavailable' : (rated - got).toLocaleString('en-IN') + ' eligible stocks have too few ratios in the feed and are not ranked. This is the total the Fundamentals page shows'); })()}
      ${row('Checked on VCP', tt, 'At least 222 daily candles for the trend template', (priced - tt).toLocaleString('en-IN') + ' priced stocks have too little history. ' + s2.toLocaleString('en-IN') + ' pass all eight Stage 2 checks')}
      ${row('On EMA Radar', emaN, 'Has price and EMA figures (any PE)', 'Not limited by earnings, which is why this total is large')}
      ${row('With a wave count', wave, 'A rule-valid count on at least one timeframe', (priced - wave).toLocaleString('en-IN') + ' priced stocks have no reliable count')}
      ${row('In a tracked research setup', tracked, 'Verdict is confirmed bullish, developing bullish or bearish', 'These are the stocks ranked on Top setups and logged on Performance')}
      ${row('Closing date older than the latest', stale, 'Stock did not trade on ' + esc(last || '—') + ', or its refresh failed', 'Suspended or illiquid stocks, and source errors (' + ((universe.stats || {}).failed ?? '—') + ' failed at the last full refresh)')}
      ${row('Market cap unknown', noMc, '', 'Kept in lists, shown as “Cap unknown”, excluded from cohort tables')}
      ${row('Traded value unknown', noAdv, '', 'Liquidity shown as unknown; never ranked as liquid')}
      ${row('Fundamentals score unavailable', noQ, '', 'Shown as a dash; contributes 0 points to the setup score and is labelled as missing')}
      </tbody></table></div>
      ${bridge(S)}
      <p class="dim small" style="margin:8px 0 0">Three different things are easy to mix up: a trailing PE above 0 (one ratio from the provider), an earnings category (sign and direction of net profit in the provider’s statements), and a score (a ranking among rated companies). The date each company’s results were published is not in this feed, so none of them is point-in-time. Exceptional items are not removed.</p>`;
    $('#br-csv').addEventListener('click', () => { const F = bridgeSets(S), q1 = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + [['WaveFolio: which company is in which set'], ['Close date', closeDay() || ''], ['Symbol', 'Company', 'PE', 'Trailing PE above 0', 'Has a quality score', 'Rated on Fundamentals', 'Why not rated', 'Earnings category']].map((r) => r.map(q1).join(',')).concat(S.map((x) => [x.s, x.n, x.pe, F.A.has(x.s) ? 'Yes' : 'No', F.Q.has(x.s) ? 'Yes' : 'No', F.B.has(x.s) ? 'Yes' : 'No', F.why(x) || '', x.pfc ? WFProfit.label(x.pfc) : 'Not classified'].map(q1).join(','))).join('\n')], { type: 'text/csv' })); a.download = `wavefolio-coverage-${closeDay() || 'list'}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
    try { fitTables(); } catch { /* layout helper */ }
  }
  // ---------- live performance ----------
  const PK = { CONF: ['Confirmed bullish structure', 'buy'], DEV: ['Bullish setup developing', 'bull'], BEAR: ['Bearish structure', 'bear'] };
  const perf = { k: '', origin: 'new', side: 'bull', txt: '', sort: 'd', asc: false, page: 0, per: 50, view: store.get('pfView', 'sig') };
  const PFV = [['rank', 'Ranked portfolios', 'The daily Top 10, 25 and 50 lists held as paper books from the next session. This is the only place that speaks about the ranked lists.'], ['sig', 'Signal analysis', 'Every logged signal, grouped: outcomes, fixed-horizon returns, exits, recovery after a failed count, and cohorts. Not the ranked lists.'], ['log', 'Signal log', 'One row per logged signal, with column filters and a CSV download.'], ['all', 'All on one page', 'The three views one after another.']];
  // ---------- cohort reliability: NeoWave signals and EMA setups, never mixed invisibly ----------
  const COST_RT = 0.003; // assumed round-trip cost and slippage (0.30%), disclosed wherever a net figure is shown
  const cohReg = []; // record lists behind each cohort row, so a click can list the companies
  function cohRow(name, recs, note) {
    const t = emaTally(recs), ci = cohReg.push({ name: String(name).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), recs }) - 1;
    return `<tr class="cohr" data-ci="${ci}" tabindex="0" role="button" aria-expanded="false" title="Show the companies and signals in this group"><td><span class="cohx" aria-hidden="true">▸</span> ${name}${note ? ` <span class="dim small">${note}</span>` : ''}</td><td class="n">${t.n.toLocaleString('en-IN')}</td><td class="n">${t.res}</td><td class="n pos">${t.T}</td><td class="n neg">${t.I}</td><td class="n">${t.pend}${t.N ? ` <span class="dim small">+${t.N} no follow-through</span>` : ''}</td>
      <td class="n">${t.res >= 20 ? `<b>${pct(t.acc, 0)}</b> <span class="dim small">${t.T} of ${t.res}</span>` : `<span class="dim">not quoted (${t.res} resolved)</span>`}</td><td>${t.label}</td></tr>`;
  }
  const cohTable = (title, rows, foot) => `<div class="card cohc"><h3>${title}</h3><div class="tablewrap flat"><table class="scr coh"><thead><tr><th>Group</th><th class="n">Signals</th><th class="n">Resolved</th><th class="n">Target first</th><th class="n">Invalidation first</th><th class="n">Pending</th><th class="n">Target first among resolved</th><th>Reliability</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>${foot ? `<p class="dim small" style="margin:8px 0 0">${foot}</p>` : ''}</div>`;
  // Companies and signals behind one cohort row: what the signal was, entry price, price now, levels, outcome
  const cohSt = { sort: 'd', asc: false, all: false };
  function cohDetail(card, ci) {
    const g = cohReg[ci]; let box = card.querySelector('.cohd');
    if (!box) { box = document.createElement('div'); box.className = 'cohd'; card.appendChild(box); }
    const TFL = { D: 'Daily', W: 'Weekly', M: 'Monthly', '1d': 'Daily', '1wk': 'Weekly', '1mo': 'Monthly' };
    const rows = g.recs.map((r) => { const u = uniMap.get(r.s) || {}, isE = r.ir != null || r.e != null, dir = r.sd === 1 || r.sd === -1 ? r.sd : r.k === 'BEAR' ? -1 : 1;
      const t1 = isE ? (ok(r.tr) ? r.p * r.tr : null) : r.t1, inv = isE ? (ok(r.ir) ? r.p * r.ir : null) : r.inv;
      const now = ok(u.p) ? u.p : null, raw = ok(now) && ok(r.p) && r.p ? now / r.p - 1 : null;
      return { r, u, isE, dir, t1, inv, now, raw, ret: ok(raw) ? raw * dir : null, s: r.s, d: r.d, p: r.p, o: r.o || (t1 == null ? 'Z' : 'P') }; });
    const k = cohSt.sort, m = cohSt.asc ? 1 : -1;
    rows.sort((x, y) => { const va = x[k], vb = y[k]; if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1; return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * m || x.s.localeCompare(y.s); });
    const nCo = new Set(rows.map((x) => x.s)).size, LIM = 60, show = cohSt.all ? rows : rows.slice(0, LIM);
    const cols = [['s', 'Stock'], ['k', 'Signal given'], ['d', 'Signal date'], ['p', 'Reference price'], ['now', 'Price now'], ['ret', 'Result so far'], ['t1', 'Target 1'], ['inv', 'Invalidation'], ['o', 'Outcome']];
    const sig = (x) => x.isE ? `${toneBadge((EM.STATES[x.r.k] || [x.r.k])[0], x.dir === 1 ? 'bull' : 'bear')} <span class="dim small">EMA ${x.r.n} ${TFL[x.r.tf] || ''}</span>`
      : `${toneBadge((PK[x.r.k] || [x.r.k, 'neutral'])[0], (PK[x.r.k] || [0, 'neutral'])[1])}${x.r.tf ? ` <span class="dim small">${TFL[x.r.tf] || esc(x.r.tf)}</span>` : ''}${x.r.i ? ' <span class="dim small" title="Already in this state when tracking began">start cohort</span>' : ''}`;
    box.innerHTML = `<div class="cohd-h"><b>${esc(g.name)}</b><span class="muted small">${nCo.toLocaleString('en-IN')} ${nCo === 1 ? 'company' : 'companies'} · ${rows.length.toLocaleString('en-IN')} signal${rows.length === 1 ? '' : 's'}</span><span class="sp"></span><button class="btn sm" data-x="csv">CSV</button><button class="btn sm" data-x="close">Close</button></div>
      ${rows.length ? `<p class="dim small" style="margin:0 0 8px">Reference price is the close on the signal date, not a trade. Price now is the latest settled close${universe.asOf ? ' (' + esc(universe.asOf) + ')' : ''}. “Result so far” is the move from the reference price to now, counted in the direction of the signal: for a bearish signal a fall in price is shown as a gain. Tap a row to open the stock.</p>
      <div class="tablewrap flat"><table class="scr cohdt"><thead><tr>${cols.map(([c, t], i) => `<th data-k="${c}" tabindex="0" class="${i >= 3 && i <= 7 ? 'n' : ''} ${cohSt.sort === c ? 'sorted' : ''}">${t}</th>`).join('')}</tr></thead><tbody>
      ${show.map((x) => `<tr data-s="${esc(x.s)}" tabindex="0"><td><span class="sym">${esc(x.s)}</span> <span class="nm">${esc((x.u.n || '').slice(0, 26))}</span></td><td>${sig(x)}</td><td class="muted">${esc(x.d || '')}</td><td class="n">${ok(x.p) ? fmt(x.p) : NA}</td>
        <td class="n">${ok(x.now) ? `${fmt(x.now)} <span class="dim small">${spct(x.raw)}</span>` : NA}</td><td class="n ${x.ret > 0 ? 'pos' : x.ret < 0 ? 'neg' : ''}">${ok(x.ret) ? `${spct(x.ret)} <span class="dim small">${x.ret > 0 ? 'in favour' : x.ret < 0 ? 'against' : ''}</span>` : NA}</td>
        <td class="n">${ok(x.t1) ? fmt(x.t1) : '<span class="dim">none</span>'}</td><td class="n">${ok(x.inv) ? fmt(x.inv) : '<span class="dim">none</span>'}</td>
        <td>${x.o === 'T' ? `<span class="pos">Target 1 reached first</span> <span class="dim small">${esc(x.r.od || '')}</span>` : x.o === 'I' ? `<span class="neg">Invalidation hit first</span> <span class="dim small">${esc(x.r.od || '')}</span>` : x.o === 'N' ? '<span class="muted">No follow-through</span>' : x.o === 'Z' ? '<span class="dim">No levels</span>' : '<span class="muted">Pending</span>'}</td></tr>`).join('')}
      </tbody></table></div>${rows.length > show.length ? `<p style="margin:8px 0 0"><button class="btn sm" data-x="all">Show all ${rows.length.toLocaleString('en-IN')} signals</button></p>` : ''}` : '<p class="muted" style="margin:0">No signal has been logged in this group yet.</p>'}`;
    box.querySelectorAll('tbody tr[data-s]').forEach((tr) => { tr.addEventListener('click', () => go(tr.dataset.s)); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('[data-star]')) go(tr.dataset.s); }); });
    box.querySelectorAll('th[data-k]').forEach((th) => { const f = () => { const c = th.dataset.k === 'k' ? 's' : th.dataset.k; if (cohSt.sort === c) cohSt.asc = !cohSt.asc; else { cohSt.sort = c; cohSt.asc = c === 's'; } cohDetail(card, ci); }; th.addEventListener('click', f); th.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });
    const q = (x) => box.querySelector(`[data-x="${x}"]`);
    if (q('all')) q('all').addEventListener('click', () => { cohSt.all = true; cohDetail(card, ci); });
    q('close').addEventListener('click', () => { box.remove(); card.querySelectorAll('tr.cohr').forEach((tr) => { tr.classList.remove('on'); tr.setAttribute('aria-expanded', 'false'); }); });
    q('csv').addEventListener('click', () => { const c = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, f = (v, d = 2) => (ok(v) ? v.toFixed(d) : '');
      const out = [['Group', 'Symbol', 'Company', 'Signal', 'Timeframe', 'Signal date', 'Reference price (not a trade)', 'Price now', 'Price change %', 'Result in signal direction %', 'Target 1', 'Invalidation', 'Outcome', 'Outcome date', 'Record ID', 'Strategy', 'Basis', 'Data flag', 'Price now date', 'Log closes to'].map(c).join(',')].concat(rows.map((x) => [g.name, x.s, x.u.n || '', x.isE ? (EM.STATES[x.r.k] || [x.r.k])[0] + ' (EMA ' + x.r.n + ')' : (PK[x.r.k] || [x.r.k])[0], TFL[x.r.tf] || x.r.tf || '', x.d, f(x.p), f(x.now), f(ok(x.raw) ? x.raw * 100 : null), f(ok(x.ret) ? x.ret * 100 : null), f(x.t1), f(x.inv), { T: 'Target 1 first', I: 'Invalidation first', N: 'No follow-through', Z: 'No levels', P: 'Pending' }[x.o], x.r.od || '', x.isE ? `ema|${x.s}|${x.d}|${x.r.tf}${x.r.n}|${x.r.k}` : `nw|${x.s}|${x.d}|${x.r.k}`, x.isE ? 'EMA setups' : 'NeoWave signals', 'Original log, every origin and direction', x.r.mq ? 'Monthly input was weekly candles' : '', x.u.d || '', closeDay() || ''].map(c).join(',')));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/csv' })); a.download = 'wavefolio-cohort.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
    if (typeof fitTables === 'function') try { fitTables(); } catch { /* layout helper */ }
  }
  // Forward record of the archived Top lists (data/top-forward.json). Separate from the signal log: this is a paper book that takes
  // each day's ranked list at the next session's open. Shown as insufficient evidence until the pre-set counts are reached.
  // Exit research (data/exit-research.json, written at each full refresh): one entry, many predeclared exits, and what price
  // did after the wave failed. Three records kept apart: the wave's own result, the simulated trade, the later price path.
  const exitSt = { grp: 'all', cut: 'all' };
  const exitName = (id) => (id === 'wave' ? 'Original wave invalidation' : id === 'time' ? 'Target or time, no price stop' : id.startsWith('fixed-') ? 'Fixed ' + id.slice(6) + '% stop' : id.startsWith('atr-') ? 'ATR × ' + id.slice(4) + ' stop' : id);
  async function perfExit() {
    const el = $('#pf-exit'); if (!el) return; let X = null;
    try { const r = await fetch('data/exit-research.json', { cache: 'no-cache' }); if (r.ok) X = await r.json(); } catch { /* not published yet */ }
    if (!el.isConnected) return; // the reader left this page while the file was loading
    const head = `<h2 class="cohh">Signal analysis: exits and recovery <small class="muted" style="font-weight:400">simulations on daily candles for new bullish signals; separate from the ranked lists above</small></h2>`;
    if (!X || X.pending || !X.summary) { el.innerHTML = `${head}<div class="note warn" id="px-none"><b>Not worked out yet.</b> ${esc((X && X.note) || 'Exit research is worked out at the next full refresh (3:45 PM IST on trading days).')}</div>`; return; }
    const sc = X.scope, R = X.rules, pcs = (v, d = 2) => (ok(v) ? (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v) * 100, d) + '%' : '<span class="dim">—</span>'), nn = (v) => (ok(v) ? Math.round(v).toLocaleString('en-IN') : '—');
    const PN = exitName;
    const GR = [['all', 'Confirmed and developing'], ['confirmed', 'Confirmed only'], ['developing', 'Developing only']], CUT = [['all', 'All invalidations'], ['wickOnly', 'Wick only (close stayed above)'], ['closeBreach', 'Closed at or below the level']];
    let XS = null; try { XS = await import('./exit-sim.mjs'); } catch { /* the breakdowns and the custom stop need this module; the published tables do not */ }
    if (!el.isConnected) return; // the reader left this page while the file was loading
    // "by|<group key>|<group name>": one group of a breakdown the refresh worked out (cap band, chart, method, confidence, earnings and so on)
    const byOf = (v) => { const m = /^by\|([^|]+)\|(.*)$/.exec(v || ''); return m ? { key: m[1], name: m[2] } : null; };
    const byOpts = (B, cnt, cur) => Object.entries(B || {}).filter(([k]) => k !== 'status').map(([k, g]) => `<optgroup label="${esc(g.label)}">${g.groups.map((x) => `<option value="${esc('by|' + k + '|' + x.name)}" ${cur === 'by|' + k + '|' + x.name ? 'selected' : ''}>${esc(x.name)} (${nn(x[cnt])})</option>`).join('')}</optgroup>`).join('');
    const inGrp = (r) => { const b = byOf(exitSt.grp); if (b) return !!XS && !!XS.GROUPS[b.key] && XS.GROUPS[b.key][1](r) === b.name; return exitSt.grp === 'all' || (exitSt.grp === 'confirmed' ? r.k === 'CONF' : r.k === 'DEV'); };
    const XK = ['policy', 'signals', 'noFill', 'notRun', 'filled', 'open', 'stopped', 'target', 'time', 'meanNetAll', 'medianNetAll', 'closed', 'meanNetClosed', 'profitFactor', 'meanMae', 'meanMfe', 'meanRAll', 'ambiguous', 'openAfterWaveFailed'];
    const PT = [['', 'All exit types'], ['wave', 'Original wave invalidation'], ['fixed', 'Fixed percentage stops'], ['atr', 'ATR stops'], ['time', 'Target or time']];
    const slipR = R.costs.slippagePctEachSide / 100, chgR = R.costs.roundTripChargesPct / 100, rupee = (v) => (ok(v) ? (v < 0 ? '−' : '') + '₹' + Math.round(Math.abs(v)).toLocaleString('en-IN') : '<span class="dim">—</span>');
    // net reward to risk of one exit at its own fill: reward and risk each after the assumed slippage and charges
    const netRR = (entry, stop, t1) => { if (!(ok(entry) && ok(stop) && ok(t1) && stop < entry && t1 > entry)) return null; const buy = entry * (1 + slipR), up = t1 * (1 - slipR) - buy - entry * chgR, dn = buy - stop * (1 - slipR) + entry * chgR; return dn > 0 ? up / dn : null; };
    const summ1 = (trades) => { const f = trades.filter((t) => t.state !== 'no-fill' && t.state !== 'not-run'), cl = f.filter((t) => t.state !== 'open'), mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null), med = (a) => { if (!a.length) return null; const z = [...a].sort((x, y) => x - y), m = z.length >> 1; return z.length % 2 ? z[m] : (z[m - 1] + z[m]) / 2; };
      return { signals: trades.length, noFill: trades.filter((t) => t.state === 'no-fill').length, filled: f.length, open: f.filter((t) => t.state === 'open').length, stopped: f.filter((t) => t.state === 'stopped').length, target: f.filter((t) => t.state === 'target').length, time: f.filter((t) => t.state === 'time').length,
        meanNetAll: mean(f.map((t) => t.net)), medianNetAll: med(f.map((t) => t.net)), closed: cl.length, meanNetClosed: mean(cl.map((t) => t.net)), meanRAll: mean(f.map((t) => t.r).filter(ok)), meanMae: mean(f.map((t) => t.mae)), meanMfe: mean(f.map((t) => t.mfe)), ambiguous: f.filter((t) => t.ambiguous).length, openAfterWaveFailed: f.filter((t) => t.waveFailedWhileOpen).length }; };
    let PATHS = null;
    const runCustom = async (pct) => { // any stop size, re-run in this browser on the same candles the refresh used
      if (!XS) return { err: 'The simulator could not be loaded in this browser.' };
      if (!(ok(pct) && pct > 0 && pct < 100)) return { err: 'Type a stop between 0 and 100 percent, for example 6.' };
      if (!PATHS) { try { const r = await fetch('data/exit-paths.json', { cache: 'no-cache' }); if (r.ok) PATHS = await r.json(); } catch { /* reported below */ } }
      if (!PATHS || !PATHS.rows) return { err: 'The candle paths for this study are not published yet. They are written by the next full refresh.' };
      const cal = PATHS.calendar || [], trades = [], pf = [];
      for (const r of X.rows) { const path = PATHS.rows[r.id]; if (!r.tr || !path || !inGrp(r)) continue; const bars = path.map((b) => ({ d: cal[b[0]] || null, o: b[1], h: b[2], l: b[3], c: b[4] }));
        const t = XS.simulate(bars, { inv: r.inv, t1: r.t1, atr: r.atr }, { type: 'fixed', pct }, R); trades.push(t);
        if (t.state !== 'no-fill' && t.state !== 'not-run') pf.push({ id: r.id, s: r.s, k: r.k, score: r.sc, ed: t.entryDate, xd: t.exitDate, entry: t.entry, stop: t.stop, net: t.net, open: t.state === 'open' }); }
      return { pct, sum: summ1(trades), cap: XS.portfolioRun(pf, 'capital', R), risk: XS.portfolioRun(pf, 'risk', R) };
    };
    const draw = () => {
      const gb = byOf(exitSt.grp), cb = byOf(exitSt.cut), hz = R.recoveryHorizons || [];
      const S0 = gb ? ((((X.summaryBy || {})[gb.key] || {}).groups || []).find((g) => g.name === gb.name) || {}).summary || [] : X.summary[exitSt.grp] || [];
      const RC = cb ? ((((X.recoveryBy || {})[cb.key] || {}).groups || []).find((g) => g.name === cb.name) || {}).summary || {} : X.recovery[exitSt.cut] || {};
      const closedMax = Math.max(0, ...S0.map((p) => p.closed || 0)), xs = exitSt.xs;
      const S = S0.filter((p) => !exitSt.pt || p.policy === exitSt.pt || p.policy.startsWith(exitSt.pt + '-')).slice();
      if (xs && XK.includes(xs.k)) S.sort((a, b) => { const va = xs.k === 'policy' ? PN(a.policy) : a[xs.k], vb = xs.k === 'policy' ? PN(b.policy) : b[xs.k]; if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1; return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * (xs.asc ? 1 : -1); });
      el.innerHTML = `${head}
      <div class="note warn" id="px-warn"><b>Simulation, not a result.</b> ${nn(sc.records)} new bullish signals on ${nn(sc.stocks)} stocks over ${sc.dates.length} signal dates (${esc(sc.dates[0] || '')} to ${esc(sc.dates[sc.dates.length - 1] || '')}). ${closedMax < 100 ? 'No exit policy has 100 closed trades with a full holding period yet, so <b>no policy can be called better than another</b>.' : ''} Open trades are marked to the last close. Rules ${esc(R.version)}.</div>
      <p class="small muted" id="px-scope" style="margin:6px 0"><b>Where the ${nn(sc.records)} go:</b> ${nn(sc.noLevels)} without usable levels + ${nn(sc.awaitingNextSession)} awaiting their first session + ${nn(sc.noCandles)} without candles + ${nn(sc.studied)} studied. <b>The wave itself</b> (its own touch rule, unchanged by any stop): ${nn(sc.targetFirst)} target first + ${nn(sc.invalidatedFirst)} invalidated first + ${nn(sc.open)} open = ${nn(sc.studied)}. ${sc.ledgerDisagrees ? `<b class="neg">${nn(sc.ledgerDisagrees)} records disagree with the signal log.</b>` : 'This recount agrees with the signal log on every record.'}</p>
      ${(() => { const U = universe.stocks || [], w0 = (X.summary.all || [])[0] || {}, any = (x) => [x.wd, x.ww, x.wm].some((w) => w && w.c && w.c !== 'NONE'), trk = (x) => x.v && ['CONF', 'DEV', 'BEAR'].includes(x.v.c);
        const rows = [['Stocks in the published list', U.length, 'Every NSE stock the refresh could read. Delisted and renamed stocks are not tracked point in time (no security master).'], ['with a price history long enough for a wave count on at least one chart', U.filter(any).length, ''], ['with a quality score from provider statements (loss-makers included)', U.filter((x) => ok(x.q)).length, 'Not the same as the companies ranked on the Fundamentals page: <a href="#/sources">the bridge is on Data sources</a>'], ['with provider-reported profit or a recent turnaround', U.filter((x) => WFProfit.coreEligible(x)[0]).length, 'The earnings rule of the default Top list'], ['with an earnings category', U.filter((x) => x.pfc).length, 'Written by the full refresh; 0 means the refresh has not run on this version yet'], ['in a tracked research status today', U.filter(trk).length, 'Confirmed, developing or bearish'],
          ['New bullish signals in the ledger (the scope of this study)', sc.records, `${nn(sc.stocks)} stocks, ${sc.dates.length} signal dates`], ['− without usable levels', sc.noLevels, ''], ['− awaiting their first session', sc.awaitingNextSession, ''], ['− without candles', sc.noCandles, ''], ['= studied', sc.studied, ''], ['− not filled at the next open (gap beyond a level, or no trade)', w0.noFill, ''], ['= simulated fills', w0.filled, 'The same for every exit']];
        return `<details class="note" id="px-bridge" style="margin:6px 0"><summary><b>From every stock to a simulated fill</b> <span class="dim small">each step with its own count</span></summary><div class="tablewrap flat" style="margin-top:8px"><table class="scr coh" id="px-bridge-t"><thead><tr><th>Step</th><th class="n">Count</th><th>Note</th></tr></thead><tbody>${rows.map(([l, v, n]) => `<tr><td>${esc(l)}</td><td class="n">${nn(v)}</td><td class="muted small">${/<a href/.test(n) ? n : esc(n)}</td></tr>`).join('')}</tbody></table></div><p class="dim small">The first six rows describe the list as published today; the ledger rows describe the signals logged since tracking began, so the two parts are not a single subtraction.</p></details>`; })()}
      <div class="card cohc"><h3>Exit comparison <small class="muted" style="font-weight:400">same signals, same next-session entry, same target and costs; only the exit differs</small></h3>
        <label class="fno-sort">Signals<select id="px-grp">${GR.map(([v, t]) => `<option value="${v}" ${v === exitSt.grp ? 'selected' : ''}>${t}</option>`).join('')}${byOpts(X.summaryBy, 'signals', exitSt.grp)}</select></label>
        <label class="fno-sort">Exit type<select id="px-pt">${PT.map(([v, t]) => `<option value="${v}" ${v === (exitSt.pt || '') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="fno-sort">Sort<select id="px-xs"><option value="">Published order</option>${XK.slice(1).map((k, i) => { const nm = ['Signals', 'No fill', 'Not run', 'Filled', 'Open', 'Stopped', 'Target', 'Time exit', 'Mean net, all filled', 'Median net, all filled', 'Closed', 'Mean net, closed', 'Profit factor', 'Mean worst dip', 'Mean best rise', 'Mean result in R', 'Same-candle doubt', 'Open after wave failed'][i]; return `<option value="${k}|0" ${xs && xs.k === k && !xs.asc ? 'selected' : ''}>${nm}: high to low</option><option value="${k}|1" ${xs && xs.k === k && xs.asc ? 'selected' : ''}>${nm}: low to high</option>`; }).join('')}</select></label>
        <span class="muted small" id="px-n">${S.length} of ${S0.length} exits shown${xs ? ' · sorted by a column (select its heading again to reverse)' : ' · select a column heading to sort'}</span>
        <div class="tablewrap flat" role="region" aria-label="Exit comparison" tabindex="0"><table class="scr coh wi" id="px-t"><thead><tr><th>Exit policy</th><th class="n">Signals</th><th class="n">No fill</th><th class="n">Not run</th><th class="n">Filled</th><th class="n">Open</th><th class="n">Stopped</th><th class="n">Target</th><th class="n">Time exit</th><th class="n" title="Open trades marked to the last close">Mean net, all filled</th><th class="n">Median net, all filled</th><th class="n">Closed</th><th class="n">Mean net, closed</th><th class="n" title="Gains divided by losses among closed trades. Undefined without a losing trade.">Profit factor</th><th class="n" title="Largest fall below the entry while the trade was open">Mean worst dip</th><th class="n" title="Largest rise above the entry while the trade was open">Mean best rise</th><th class="n" title="Each trade measured in units of its own planned risk (entry to stop), open trades marked to the last close. This is the equal-planned-risk view: every trade risks the same amount, so tight stops carry larger positions.">Mean result in R, all filled</th><th class="n">Same-candle doubt</th><th class="n" title="Wave already failed, simulated trade still open">Open after wave failed</th></tr></thead><tbody>
        ${S.map((p) => `<tr data-pol="${esc(p.policy)}" class="cohr ${exitSt.pol === p.policy ? 'on' : ''}" tabindex="0" role="button" aria-expanded="${exitSt.pol === p.policy}" title="List the simulated trades under this exit"><td>${esc(PN(p.policy))}</td><td class="n">${nn(p.signals)}</td><td class="n">${nn(p.noFill)}</td><td class="n">${nn(p.notRun)}</td><td class="n">${nn(p.filled)}</td><td class="n">${nn(p.open)}</td><td class="n">${nn(p.stopped)}</td><td class="n">${nn(p.target)}</td><td class="n">${nn(p.time)}</td><td class="n">${pcs(p.meanNetAll)}</td><td class="n">${pcs(p.medianNetAll)}</td><td class="n">${nn(p.closed)}</td><td class="n">${pcs(p.meanNetClosed)}</td><td class="n">${ok(p.profitFactor) ? num(p.profitFactor, 2) : '<span class="dim" title="No losing closed trade, or none closed">undefined</span>'}</td><td class="n">${pcs(p.meanMae)}</td><td class="n">${pcs(p.meanMfe)}</td><td class="n">${ok(p.meanRAll) ? (p.meanRAll > 0 ? '+' : p.meanRAll < 0 ? '−' : '') + num(Math.abs(p.meanRAll), 2) + ' R' : '<span class="dim">—</span>'}</td><td class="n">${nn(p.ambiguous)}</td><td class="n">${nn(p.openAfterWaveFailed)}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="dim small">Net figures are after ${num(R.costs.slippagePctEachSide, 1)}% slippage each side and ${num(R.costs.roundTripChargesPct, 2)}% round-trip charges (assumptions). “Closed” trades this early are mostly the quick stops and quick targets, so their averages say little about the policy. “Not run” means the stop could not be formed, for example no ATR before entry. A wider stop changes only the simulated trade; it never changes whether the wave failed.</p>
        <details class="small"><summary>Rules used</summary><ul><li>${esc(R.entry)}</li><li>${esc(R.target)}</li><li>${esc(R.gaps)}</li><li>${esc(R.sameBar)}</li><li>${esc(R.atr)}</li><li>${esc(R.timeOnly)}</li></ul></details>
        <button class="btn" id="px-csv">Download CSV</button>
        <p class="small muted" style="margin:8px 0 0"><b>Two ways to size the same trades.</b> “Mean net” treats every trade as the same amount of capital. “Mean result in R” treats every trade as the same planned loss, so a 3% stop carries a position more than six times the size of a 20% stop. Neither view sizes a portfolio: liquidity, sector and cash limits are in the paper basket, not here. <b>Tap a row to list its trades.</b></p>
        ${(() => { const pi = X.policies.indexOf(exitSt.pol); if (pi < 0) return ''; const SN = { NF: 'No fill', NR: 'Not run', O: 'Open', S: 'Stopped', T: 'Target', X: 'Time exit' }, kOk = (r) => exitSt.grp === 'all' || (exitSt.grp === 'confirmed' ? r.k === 'CONF' : r.k === 'DEV');
          const list = X.rows.filter((r) => r.tr && inGrp(r)).map((r) => ({ r, t: r.tr[pi] })).filter((o) => !exitSt.pst || o.t[0] === exitSt.pst).sort((a, b) => (a.t[1] ?? 9) - (b.t[1] ?? 9) || a.r.s.localeCompare(b.r.s));
          const per = 25, pages = Math.max(1, Math.ceil(list.length / per)); exitSt.pp = Math.min(exitSt.pp || 0, pages - 1); const shown = list.slice(exitSt.pp * per, exitSt.pp * per + per);
          return `<div class="cohd" id="px-d"><div class="tbar"><button class="btn sm" id="px-back" type="button">‹ Back to the comparison</button><b>${esc(PN(exitSt.pol))}</b><label class="fno-sort">Trade state<select id="px-pst"><option value="">All states</option>${Object.entries(SN).map(([v, t]) => `<option value="${v}" ${v === exitSt.pst ? 'selected' : ''}>${t}</option>`).join('')}</select></label><span class="sp"></span><span class="muted small" id="px-dn">${nn(list.length)} trades · worst first</span><button class="btn sm" id="px-dp" ${exitSt.pp ? '' : 'disabled'}>‹ Prev</button><span class="muted small">Page ${exitSt.pp + 1} of ${pages}</span><button class="btn sm" id="px-dx" ${exitSt.pp >= pages - 1 ? 'disabled' : ''}>Next ›</button></div>
            <div class="tablewrap flat" role="region" aria-label="Simulated trades" tabindex="0"><table class="scr coh wi" id="px-dt"><thead><tr><th>Stock</th><th>Signal date</th><th>Setup</th><th class="n">Signal close</th><th class="n">Entry fill</th><th class="n" title="This exit's own stop price at this fill">Stop</th><th class="n" title="Reward to risk of this exit at its own fill: target 1 against this stop, before costs, then after the assumed slippage and charges. The wave's own figure is never reused for a wider stop.">R/R gross · net</th><th>Trade state</th><th class="n">Net</th><th class="n">Worst dip</th><th class="n" title="The worst dip on a position of Rs 10 lakh in whole shares at the fill. A test size, not a size to use.">Worst dip on ₹10 lakh</th><th class="n">Best rise</th><th class="n">Sessions</th><th class="n">R</th><th>The wave itself</th></tr></thead><tbody>
            ${shown.map(({ r, t }) => `<tr><td><a href="#/s/${encodeURIComponent(r.s)}"><b class="mono">${esc(r.s)}</b></a></td><td>${esc(r.d)}</td><td>${r.k === 'CONF' ? 'Confirmed' : 'Developing'}</td><td class="n">${num(r.ref, 2)}</td><td class="n">${r.en && r.en.px ? num(r.en.px, 2) : '<span class="dim">no fill</span>'}</td><td class="n">${ok(t[11]) ? t[11].toFixed(2) : '<span class="dim">none</span>'}</td><td class="n">${ok(t[12]) ? `${t[12].toFixed(2)} · ${(() => { const n = netRR(r.en && r.en.px, t[11], r.t1); return n == null ? '—' : n.toFixed(2); })()}` : '<span class="dim">—</span>'}</td><td>${SN[t[0]] || t[0]}${t[6] ? ' <span class="tag tag-warn" title="Stop and target were both inside one daily candle; the stop is assumed first">same candle</span>' : ''}${t[9] ? ' <span class="tag tag-warn">Original count invalidated · simulated trade still open</span>' : ''}</td><td class="n">${pcs(t[1])}</td><td class="n">${pcs(t[2])}</td><td class="n">${r.en && r.en.px && ok(t[2]) ? rupee(Math.floor(1e6 / (r.en.px * (1 + slipR))) * r.en.px * t[2]) : '<span class="dim">—</span>'}</td><td class="n">${pcs(t[3])}</td><td class="n">${nn(t[4])}</td><td class="n">${ok(t[5]) ? num(t[5], 2) : '—'}</td><td>${r.st === 'I' ? `Invalidated ${esc(r.br ? r.br.d : '')}${r.br && r.br.wick ? ' (wick only)' : ''}${r.br && r.br.gap ? ' (gap)' : ''}` : r.st === 'T' ? 'Target first' : 'Open'}</td></tr>`).join('') || '<tr><td colspan="15" class="muted" style="padding:18px">No trade in this state.</td></tr>'}
            </tbody></table></div></div>`; })()}</div>
      <div class="card cohc" id="px-q"><h3>How far trades moved against and in favour <small class="muted" style="font-weight:400">spread across filled trades, not just the average</small></h3>
        <div class="tablewrap flat" role="region" aria-label="Excursion spread" tabindex="0"><table class="scr coh wi"><thead><tr><th>Exit policy</th><th class="n">Filled</th>${['10th', '25th', 'Median', '75th', '90th'].map((q) => `<th class="n">Worst dip, ${q}</th>`).join('')}${['10th', '25th', 'Median', '75th', '90th'].map((q) => `<th class="n">Best rise, ${q}</th>`).join('')}</tr></thead><tbody>
        ${S.map((p) => `<tr><td>${esc(PN(p.policy))}</td><td class="n">${nn(p.filled)}</td>${(p.maeQ || [null, null, null, null, null]).map((v) => `<td class="n">${pcs(v)}</td>`).join('')}${(p.mfeQ || [null, null, null, null, null]).map((v) => `<td class="n">${pcs(v)}</td>`).join('')}</tr>`).join('')}
        </tbody></table></div><p class="dim small">${S[0] && S[0].maeQ ? 'Measured from the entry fill while the simulated trade was open, on daily highs and lows. On the exit candle the true extreme is not knowable from daily data, so the figure is the stop or target price reached.' : 'The spread is added by the first full refresh after this version goes live.'}</p></div>
      <div class="card cohc" id="px-sel"><h3>Selection versus entry <small class="muted" style="font-weight:400">what the pick did, and what the next-session entry cost</small></h3>
        ${(() => { const V = X.selection && (X.selection[exitSt.grp] || (gb ? X.selection.all : null)); if (!V) return '<p class="small muted">Worked out by the first full refresh after this version goes live.</p>';
          return `<div class="tablewrap flat" role="region" aria-label="Selection versus entry" tabindex="0"><table class="scr coh wi" id="px-st"><thead><tr><th>Measure</th><th class="n">Trades</th><th class="n">Mean</th><th class="n">Median</th><th>Reading</th></tr></thead><tbody>
            <tr><td>Selection: latest close against the signal-day close</td><td class="n">${nn(V.n)}</td><td class="n">${pcs(V.meanSelection)}</td><td class="n">${pcs(V.medianSelection)}</td><td class="muted">${nn(V.positiveSelection)} of ${nn(V.n)} are above their signal close</td></tr>
            <tr><td>Entry: next-session fill against the signal-day close</td><td class="n">${nn(V.n)}</td><td class="n">${pcs(V.meanEntryGap)}</td><td class="n">${pcs(V.medianEntryGap)}</td><td class="muted">${nn(V.paidUp)} of ${nn(V.n)} were filled above the signal close; ${nn(V.noFill)} more were not filled at all</td></tr>
            <tr><td>From the fill: latest close against the entry fill</td><td class="n">${nn(V.n)}</td><td class="n">${pcs(V.meanFromFill)}</td><td class="n">${pcs(V.medianFromFill)}</td><td class="muted">what an executable entry has seen so far, before costs</td></tr>
            <tr><td>Against the market (Nifty 500 total return)</td><td class="n">—</td><td class="n">Unavailable</td><td class="n">Unavailable</td><td class="muted">No verified total-return index source is connected, so whether selection <b>added value</b> over the market cannot be answered yet.</td></tr></tbody></table></div><p class="dim small">${esc(V.note)}</p>`; })()}</div>
      <div class="card cohc" id="px-pf"><h3>Portfolio test of each exit <small class="muted" style="font-weight:400">one ₹1 crore paper book per exit: cash, slots and whole shares</small></h3>
        ${(() => { const PF = X.portfolio, PR = X.portfolioRules; if (!PF || !PR) return '<p class="small muted">Worked out by the first full refresh after this version goes live.</p>'; const md = exitSt.pm === 'risk' ? 'risk' : 'capital';
          return `<label class="fno-sort">Position size<select id="px-pm"><option value="capital" ${md === 'capital' ? 'selected' : ''}>Equal capital: ₹10 lakh each</option><option value="risk" ${md === 'risk' ? 'selected' : ''}>Equal planned risk: ₹1 lakh to the stop</option></select></label>
          <div class="tablewrap flat" role="region" aria-label="Portfolio test" tabindex="0"><table class="scr coh wi" id="px-pft"><thead><tr><th>Exit policy</th><th class="n">Candidates</th><th class="n">Taken</th><th class="n" title="No free slot among the 10">Skipped, no slot</th><th class="n">Skipped, no cash</th><th class="n" title="A position in the same stock was still open">Skipped, already held</th><th class="n">Closed</th><th class="n">Still open</th><th class="n">Realised ₹</th><th class="n" title="Open positions marked to the latest close, net of assumed exit costs">Open, marked ₹</th><th class="n">Final value ₹</th><th class="n">Return</th><th class="n" title="Secondary figure. Largest fall from a peak on closed trades only. Falls inside open trades are not in this figure; see the daily accounts below.">Closed trades only: largest fall</th><th class="n">Longest run of losses</th><th class="n" title="Total bought divided by the capital">Turnover</th></tr></thead><tbody>
          ${PF.filter((x) => !exitSt.pt || x.policy === exitSt.pt || x.policy.startsWith(exitSt.pt + '-')).map((x) => { const v = x[md]; return !v ? `<tr><td>${esc(PN(x.policy))}</td><td colspan="14" class="muted">Left out: this exit has no price stop, so equal planned risk is not defined</td></tr>` : `<tr data-pfp="${esc(x.policy)}"><td>${esc(PN(x.policy))}</td><td class="n">${nn(v.candidates)}</td><td class="n">${nn(v.taken)}</td><td class="n">${nn(v.skipped.noSlot)}</td><td class="n">${nn(v.skipped.noCash)}</td><td class="n">${nn(v.skipped.sameStock)}</td><td class="n">${nn(v.closed)}</td><td class="n">${nn(v.stillOpen)}</td><td class="n">${rupee(v.realised)}</td><td class="n">${rupee(v.openMarked)}</td><td class="n">${rupee(v.finalEquity)}</td><td class="n">${pcs(v.returnPct)}</td><td class="n">${pcs(-v.maxDrawdownClosed)}</td><td class="n">${nn(v.worstLosingStreak)}</td><td class="n">${ok(v.turnover) ? num(v.turnover, 2) + '×' : '—'}</td></tr>`; }).join('')}
          </tbody></table></div>
          <p class="dim small">${esc(PR.order)} ${esc(md === 'risk' ? PR.equalRisk : PR.equalCapital)} ${esc(PR.marks)} Sector and liquidity limits are not applied in this table; the limited books below apply them. Against a total-return index: <b>Unavailable</b> (no licensed source). Rules ${esc(PR.version)}. <b>This is a simulation with a few sessions of data: it is not a result and no exit can be called better from it.</b></p>`; })()}
        <div class="tbar" id="px-cs" style="margin-top:10px"><label class="fno-sort">Try another stop size<input id="px-cp" type="number" inputmode="decimal" min="0.1" max="99" step="0.1" placeholder="e.g. 6" value="${ok(exitSt.cp) ? exitSt.cp : ''}" style="width:90px" aria-describedby="px-ch"> %</label><button class="btn sm" id="px-cgo" type="button">Run</button><span class="muted small" id="px-ch">Fixed percentage below the fill. Runs here on the same candles, signals, entry, target and costs.</span></div>
        <div id="px-cr" aria-live="polite">${exitSt.cres ? (exitSt.cres.err ? `<div class="note warn">${esc(exitSt.cres.err)}</div>` : (() => { const c = exitSt.cres, u = c.sum; return `<div class="tablewrap flat" role="region" aria-label="Custom stop result" tabindex="0"><table class="scr coh wi" id="px-ct"><thead><tr><th>Exit</th><th class="n">Signals</th><th class="n">No fill</th><th class="n">Filled</th><th class="n">Open</th><th class="n">Stopped</th><th class="n">Target</th><th class="n">Mean net, all filled</th><th class="n">Median net</th><th class="n">Closed</th><th class="n">Mean net, closed</th><th class="n">Mean result in R</th><th class="n">₹1 crore book, equal capital</th><th class="n">₹1 crore book, equal risk</th></tr></thead><tbody><tr><td>Fixed ${num(c.pct, 2)}% stop (your input)</td><td class="n">${nn(u.signals)}</td><td class="n">${nn(u.noFill)}</td><td class="n">${nn(u.filled)}</td><td class="n">${nn(u.open)}</td><td class="n">${nn(u.stopped)}</td><td class="n">${nn(u.target)}</td><td class="n">${pcs(u.meanNetAll)}</td><td class="n">${pcs(u.medianNetAll)}</td><td class="n">${nn(u.closed)}</td><td class="n">${pcs(u.meanNetClosed)}</td><td class="n">${ok(u.meanRAll) ? num(u.meanRAll, 2) + ' R' : '—'}</td><td class="n">${rupee(c.cap.finalEquity)} <span class="dim small">${nn(c.cap.taken)} taken</span></td><td class="n">${rupee(c.risk.finalEquity)} <span class="dim small">${nn(c.risk.taken)} taken</span></td></tr></tbody></table></div><p class="dim small">Your own stop size is an exploration after the fact. It is not one of the exits registered before the data was seen, and it must not be used to pick a “best” stop.</p>`; })()) : ''}</div></div>
      <div class="card cohc" id="px-ai"><h3>What each exit did with the failed waves <small class="muted" style="font-weight:400">only the signals whose original count was invalidated</small></h3>
        ${X.afterInvalidation ? `<div class="tablewrap flat" role="region" aria-label="Exits on invalidated waves" tabindex="0"><table class="scr coh wi" id="px-ait"><thead><tr><th>Exit policy</th><th class="n">Invalidated signals</th><th class="n">Filled</th><th class="n" title="The simulated trade outlived the count">Still open</th><th class="n">Stopped</th><th class="n" title="Reached the old target 1 after the count had failed">Reached old target</th><th class="n">Time exit</th><th class="n">Mean net, all filled</th><th class="n">Median net</th></tr></thead><tbody>${X.afterInvalidation.map((p) => `<tr><td>${esc(PN(p.policy))}</td><td class="n">${nn(p.signals)}</td><td class="n">${nn(p.filled)}</td><td class="n">${nn(p.open)}</td><td class="n">${nn(p.stopped)}</td><td class="n">${nn(p.target)}</td><td class="n">${nn(p.time)}</td><td class="n">${pcs(p.meanNetAll)}</td><td class="n">${pcs(p.medianNetAll)}</td></tr>`).join('')}</tbody></table></div><p class="dim small">A trade that stays open under a wider stop is still a trade on a count that failed. The count is not re-validated by a later recovery.</p>` : '<p class="small muted">Worked out by the first full refresh after this version goes live.</p>'}</div>
      <div class="card cohc" id="px-win"><h3>Evaluation windows <small class="muted" style="font-weight:400">fixed before any result; a signal is judged only when its window has fully passed</small></h3>
        ${X.windows ? `<div class="tablewrap flat" role="region" aria-label="Evaluation windows" tabindex="0"><table class="scr coh wi" id="px-wt"><thead><tr><th>Chart of the setup</th><th class="n">Window, sessions</th><th class="n">Signals studied</th><th class="n">Window complete</th><th class="n">Still pending</th></tr></thead><tbody>${[['D', 'Daily'], ['W', 'Weekly'], ['M', 'Monthly']].flatMap(([k, t]) => (X.windows[k] || []).map((w) => `<tr><td>${t}</td><td class="n">${w.sessions}</td><td class="n">${nn(w.signals)}</td><td class="n">${nn(w.mature)}</td><td class="n">${nn(w.pending)}</td></tr>`)).join('')}</tbody></table></div><p class="dim small">Daily setups are judged at 5, 10 and 20 sessions, weekly at 20, 40 and 60, monthly at 63, 126 and 252. Until a window is complete for at least 100 signals, no result is quoted for it.</p>` : '<p class="small muted">Worked out by the first full refresh after this version goes live.</p>'}</div>
      <div class="card cohc"><h3>Recovery after invalidation <small class="muted" style="font-weight:400">what price did after the wave first failed; a description, never a profit</small></h3>
        <label class="fno-sort">Which invalidations<select id="px-cut">${CUT.map(([v, t]) => `<option value="${v}" ${v === exitSt.cut ? 'selected' : ''}>${t}</option>`).join('')}${byOpts(X.recoveryBy, 'events', exitSt.cut)}</select></label>
        <p class="small muted" id="px-inv" style="margin:6px 0">${nn(sc.invalidatedFirst)} invalidation-first events on ${nn(sc.invalidatedStocks)} stocks (one stock can fail more than once): ${nn(sc.wickOnlyBreaches)} wick only, ${nn(sc.invalidatedFirst - sc.wickOnlyBreaches)} closed at or below the level; ${nn(sc.gapBreaches)} opened through it. The failed count stays failed in every row below.</p>
        <div class="tablewrap flat" role="region" aria-label="Recovery after invalidation" tabindex="0"><table class="scr coh wi" id="px-r"><thead><tr><th>Sessions after the breach</th><th class="n">Events</th><th class="n" title="Events with that many sessions already traded">Mature</th><th class="n">Pending</th><th class="n">Missing candles</th><th class="n" title="A high at or above the simulated entry price at any time in the window">Touched entry again</th><th class="n" title="A close at or above the entry at any time in the window">Closed back above entry</th><th class="n">Above entry on the last day</th><th class="n" title="A high at or above the signal-day close, the original reference price">Touched the signal close again</th><th class="n">Reached original target 1</th><th class="n" title="Mature events with no high back at the entry price inside the window">Not back at entry</th><th class="n" title="Among events that did return: sessions from the breach to the first high at or above the entry">Median sessions to return</th><th class="n" title="Lowest low before the first return to entry (or in the whole window if none), against the breach price">Median worst fall first</th><th class="n" title="Highest high in the window against the breach price">Median best rise</th>${(R.declineSteps || []).map((d) => `<th class="n" title="A low at least ${d}% below the breach price">Fell ${d}% more</th>`).join('')}</tr></thead><tbody>
        ${hz.map((N) => { const r = RC[N] || {}, of = (v) => (r.mature ? `${nn(v)} <span class="dim">of ${nn(r.mature)}</span>` : '<span class="dim">pending</span>'); return `<tr data-hz="${N}"><td>${N} sessions</td><td class="n">${nn(r.eligible)}</td><td class="n">${nn(r.mature)}</td><td class="n">${nn(r.pending)}</td><td class="n">${nn(r.missing)}</td><td class="n">${of(r.entryTouch)}</td><td class="n">${of(r.entryClose)}</td><td class="n">${of(r.aboveEntryOnDayN)}</td><td class="n">${of(r.refTouch)}</td><td class="n">${of(r.t1Touch)}</td><td class="n">${r.notRecovered == null ? '<span class="dim">—</span>' : of(r.notRecovered)}</td><td class="n">${r.mature && ok(r.medianSessionsToEntry) ? num(r.medianSessionsToEntry, 1) : '<span class="dim">—</span>'}</td><td class="n">${r.mature ? pcs(r.medianWorstBeforeRecovery) : '<span class="dim">—</span>'}</td><td class="n">${r.mature ? pcs(r.medianBestAfterBreach) : '<span class="dim">—</span>'}</td>${(R.declineSteps || []).map((d) => `<td class="n">${of((r.declines || {})[d])}</td>`).join('')}</tr>`; }).join('')}
        </tbody></table></div>
        <p class="dim small">Counts are shown with their own denominator and no percentage until a window has 30 mature events. A pending window is never counted as a failure. The path starts on the session after the breach, because a daily candle does not show what happened after the breach on the same day. Further falls are measured from the breach price, not from the entry.</p></div>`;
      $$('#px-t tr[data-pol]').forEach((tr) => { const f = () => { exitSt.pol = exitSt.pol === tr.dataset.pol ? '' : tr.dataset.pol; exitSt.pp = 0; exitSt.pst = ''; draw(); const d = $('#px-d'); if (d) d.scrollIntoView({ block: 'nearest' }); }; tr.addEventListener('click', f); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } }); });
      if ($('#px-back')) { $('#px-back').addEventListener('click', () => { const was = exitSt.pol; exitSt.pol = ''; draw(); const tr = $(`#px-t tr[data-pol="${was}"]`); if (tr) tr.focus(); });
        $('#px-pst').addEventListener('change', (e) => { exitSt.pst = e.target.value; exitSt.pp = 0; draw(); }); $('#px-dp').addEventListener('click', () => { exitSt.pp--; draw(); }); $('#px-dx').addEventListener('click', () => { exitSt.pp++; draw(); }); }
      $('#px-grp').addEventListener('change', (e) => { exitSt.grp = e.target.value; exitSt.cres = null; draw(); }); $('#px-cut').addEventListener('change', (e) => { exitSt.cut = e.target.value; draw(); });
      $('#px-pt').addEventListener('change', (e) => { exitSt.pt = e.target.value; draw(); });
      $('#px-xs').addEventListener('change', (e) => { const [k, a] = e.target.value.split('|'); exitSt.xs = k ? { k, asc: a === '1' } : null; draw(); });
      $$('#px-t thead th').forEach((th, i) => { const k = XK[i]; if (!k) return; th.tabIndex = 0; th.setAttribute('role', 'button'); th.setAttribute('aria-sort', xs && xs.k === k ? (xs.asc ? 'ascending' : 'descending') : 'none'); th.style.cursor = 'pointer'; if (xs && xs.k === k) th.classList.add('sorted');
        const f = () => { exitSt.xs = exitSt.xs && exitSt.xs.k === k ? (exitSt.xs.asc ? { k, asc: false } : null) : { k, asc: true }; draw(); }; th.addEventListener('click', f); th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(); } }); });
      if ($('#px-pm')) $('#px-pm').addEventListener('change', (e) => { exitSt.pm = e.target.value; draw(); });
      if ($('#px-cgo')) { const go2 = async () => { const v = parseFloat($('#px-cp').value); exitSt.cp = ok(v) ? v : null; $('#px-cr').innerHTML = '<p class="muted small">Running…</p>'; exitSt.cres = await runCustom(v); draw(); const c = $('#px-cs'); if (c) c.scrollIntoView({ block: 'nearest' }); }; $('#px-cgo').addEventListener('click', go2); $('#px-cp').addEventListener('keydown', (e) => { if (e.key === 'Enter') go2(); }); }
      $('#px-csv').addEventListener('click', () => {
        const H = ['id', 'stock', 'signal_date', 'kind', 'chart', 'reference_close', 'invalidation', 'target1', 'wave_result', 'breach_date', 'breach_price', 'breach_gap', 'breach_wick_only', 'entry_date', 'entry_price', 'not_studied_or_no_fill', ...X.policies.flatMap((p) => [p + '_state', p + '_net_pct', p + '_worst_dip_pct', p + '_best_rise_pct', p + '_sessions', p + '_exit_date', p + '_stop', p + '_rr_gross']), 'input_flag'];
        const q = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v)), p100 = (v) => (ok(v) ? +(v * 100).toFixed(2) : '');
        const lines = X.rows.map((r) => [r.id, r.s, r.d, r.k, r.tf, r.ref, r.inv, r.t1, r.st || '', r.br ? r.br.d : '', r.br ? r.br.px : '', r.br ? r.br.gap : '', r.br ? r.br.wick : '', r.en && r.en.d ? r.en.d : '', r.en && r.en.px ? r.en.px : '', r.x || (r.en && r.en.nf) || '', ...X.policies.flatMap((_, i) => (r.tr ? [r.tr[i][0], p100(r.tr[i][1]), p100(r.tr[i][2]), p100(r.tr[i][3]), r.tr[i][4], r.tr[i][10] || '', r.tr[i][11] ?? '', r.tr[i][12] ?? ''] : ['', '', '', '', '', '', '', ''])), r.d <= '2026-12-22' && (uniMap.get(r.s) || {}).mq ? 'Monthly input was weekly candles' : ''].map(q).join(','));
        const meta = [`"WaveFolio exit research (simulation, not a result)","rules ${R.version}","built ${X.built}","scope: new bullish signals","strategy: NeoWave signals","basis: original log, including signals marked in input_flag","entry_price is a simulated fill at the next open; reference_close is the close on the signal day","net after ${R.costs.slippagePctEachSide}% slippage each side and ${R.costs.roundTripChargesPct}% charges","states: NF no fill, NR not run, O open, S stopped, T target, X time exit; wave_result: T target first, I invalidated first, O open"`];
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + meta.join('\n') + '\n' + H.join(',') + '\n' + lines.join('\n')], { type: 'text/csv' })); a.download = `wavefolio-exit-research-${String(X.built).slice(0, 10)}.csv`; a.click(); });
    };
    draw();
  }
  // Blind review pack: prepared for an independent analyst. Showing it here is not a claim that anyone has reviewed anything.
  // daily accounts, limits, paired exits, benchmark and confidence study: drawn by perf-books.mjs from data/exit-books.json
  const bookSt = keepSt('books', { mode: 'capital', cf: {} });
  Object.assign(bookSt, store.get('booksView', {}));
  const getJson = async (u) => { try { const r = await fetch(u, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch { return null; } };
  async function perfBooks(L) {
    const el = $('#pf-books'); if (!el) return; let M = null; const [BK, X] = await Promise.all([getJson('data/exit-books.json'), getJson('data/exit-research.json')]);
    try { M = await import('./perf-books.mjs'); } catch { /* reported below */ }
    if (!el.isConnected) return;
    if (!M) { el.innerHTML = '<div class="note warn">The daily accounts could not be loaded in this browser.</div>'; return; }
    M.drawBooks(el, { BK, X, sig: (window.WFSwitch || {}).confidenceStudy === false ? null : L.sig, st: bookSt, PN: exitName, esc, num, keep: () => { const { mode, book, pol, cside, cdim } = bookSt; store.set('booksView', { mode, book, pol, cside, cdim }); }, more: { confidence: true } });
    const t = $('#px-pf .dim'); if (BK && BK.books && t && !$('#px-pf-see')) t.insertAdjacentHTML('beforebegin', '<p class="small" id="px-pf-see"><b>Falls inside open trades are not in this table.</b> The largest fall of the whole book, valued every day, is in “Daily accounts and portfolio limits” below; use that one to judge risk.</p>');
  }
  async function perfReview() {
    const el = $('#pf-rev'); if (!el) return; let P = null;
    try { const r = await fetch('data/review-pack.json', { cache: 'no-cache' }); if (r.ok) P = await r.json(); } catch { /* not published yet */ }
    if (!el.isConnected) return; // the reader left this page while the file was loading
    const head = `<h2 class="cohh">Independent review pack <small class="muted" style="font-weight:400">chart windows for a human wave analyst to label blind</small></h2>`;
    if (!P || P.pending || !Array.isArray(P.sheet)) { el.innerHTML = `${head}<div class="note warn" id="rv-none"><b>Not prepared yet.</b> ${esc((P && P.note) || 'The review pack is prepared at the next full refresh (3:45 PM IST on trading days).')}</div>`; return; }
    const C = P.counts, R = P.rules, TF = { D: 'Daily', W: 'Weekly', M: 'Monthly' }, q = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
    const save = (name, lines) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv' })); a.download = name; a.click(); };
    el.innerHTML = `${head}
      <div class="note warn" id="rv-status"><b>Prepared, not reviewed.</b> ${C.windows} of ${C.target} windows are ready${C.short ? ` (${C.short} short: the ledger does not hold enough distinct stock-and-chart windows yet)` : ''}: ${C.signal} from the signal ledger and ${C.control} control windows where the engine tracked no setup. <b>${P.status.labelled} have been labelled by an independent reviewer.</b> Until a named human analyst labels them, the wave counts on this site have no expert validation, and a label produced by an AI model is not one.</div>
      <div class="card cohc"><div class="tablewrap flat" role="region" aria-label="Review pack composition" tabindex="0"><table class="scr coh wi" id="rv-t"><thead><tr><th>Chart</th><th>Research status on the window end date</th><th class="n">Windows in the pack</th></tr></thead><tbody>
        ${Object.entries(C.byGroup).map(([g, n]) => { const [tf, k] = g.split('|'); return `<tr><td>${TF[tf] || esc(tf)}</td><td>${(PK[k] || [k])[0]}</td><td class="n">${n}</td></tr>`; }).join('')}
        <tr><td>Daily</td><td>Control: no tracked setup</td><td class="n">${C.control}</td></tr><tr><td><b>Total</b></td><td></td><td class="n"><b>${C.windows}</b></td></tr></tbody></table></div>
        <p class="small muted" style="margin:8px 0"><b>How the windows were chosen.</b> ${esc(R.selection)}</p>
        <p class="small muted" style="margin:8px 0"><b>What the reviewer is asked for each window.</b> ${R.ask.map(esc).join('; ')}.</p>
        <p class="small muted" style="margin:8px 0"><b>How agreement will be scored.</b> ${esc(R.scoring)}</p>
        <div class="tbar"><button class="btn" id="rv-sheet" type="button">Download the reviewer sheet (blind)</button><button class="btn" id="rv-key" type="button">Download the answer key</button></div>
        <p class="dim small">${esc(R.blind)} The reviewer charts each window in their own software from the stock, chart and dates given; nothing from this site is shown to them. Rules ${esc(R.version)}, prepared ${esc(String(P.built).slice(0, 10))}.</p></div>`;
    $('#rv-sheet').addEventListener('click', () => save(`wavefolio-review-sheet-${String(P.built).slice(0, 10)}.csv`, [`"WaveFolio blind review sheet","${R.version}","Label each window from your own chart. Do not open the answer key or the WaveFolio stock page first."`, ['window', 'stock', 'chart', 'window_start', 'window_end', 'pattern', 'current_wave', 'direction', 'invalidation_price', 'first_target_price', 'confidence', 'leg_out_of_proportion_yes_no', 'comments', 'reviewer_name', 'date_labelled'].join(',')].concat(P.sheet.map((x) => [x.code, x.s, TF[x.tf] || x.tf, x.from, x.to, '', '', '', '', '', '', '', '', '', ''].map(q).join(',')))));
    $('#rv-key').addEventListener('click', (e) => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Select again to confirm: a reviewer who sees the key is no longer blind'; return; } delete b.dataset.sure; b.textContent = 'Download the answer key';
      save(`wavefolio-review-answer-key-${String(P.built).slice(0, 10)}.csv`, [`"WaveFolio review ANSWER KEY: do not give to a reviewer before their labels are returned","${R.version}"`, ['window', 'kind', 'signal_id', 'status', 'method', 'stage', 'side', 'invalidation', 'target1', 'confidence', 'degree', 'pivots', 'origin', 'outcome'].join(',')].concat(P.key.map((k) => [k.code, k.kind, k.id, k.status, k.method, k.stage, k.side, k.inv, k.t1, k.confidence, k.degree, k.pivots ? k.pivots.map((v) => v.join(' ')).join(' | ') : '', k.origin, k.outcome].map(q).join(',')))); });
  }
  async function perfForward() {
    const el = $('#pf-fwd'); if (!el) return; let F = null, A = null;
    try { const [a, b] = await Promise.all([fetch('data/top-forward.json', { cache: 'no-cache' }), fetch('data/top-history.json', { cache: 'no-cache' })]); if (a.ok) F = await a.json(); if (b.ok) A = await b.json(); } catch { /* not published yet */ }
    if (!el.isConnected) return; // the reader left this page while the file was loading
    { const rk = $('#pf-rank'), day = A && Array.isArray(A.days) && A.days.length ? A.days[A.days.length - 1] : null, nn = (v) => (ok(v) ? v.toLocaleString('en-IN') : '—');
      if (rk) rk.innerHTML = !day ? '' : (() => { const X = day.bull.excluded || {}, ch = day.policies && day.policies['profitable-core v1'], CX = ch ? ch.bull.excluded || {} : null, RN = { notTracked: 'Not in a tracked research status', otherDirection: 'Setup points the other way', notCore: 'Not core investable (size or traded value)', earningsNotEligible: 'Earnings not eligible (loss-making, break-even, unknown or not classified)', noValidLevels: 'No valid levels', rewardToRiskUnder1: 'Net reward to risk under 1' };
        const keys = Object.keys(RN).filter((k) => k in X || (CX && k in CX)), sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
        return `<div class="card cohc"><h3>How the ${esc(day.d)} bullish list was reached <small class="muted" style="font-weight:400">every stock is counted once, at the first rule that removes it</small></h3>
          <div class="tablewrap flat" role="region" aria-label="Ranked list reconciliation" tabindex="0"><table class="scr coh wi" id="pf-rank-t"><thead><tr><th>Step</th><th class="n">Original policy (${esc(day.rules || '')})</th><th class="n">Profitable-core policy${ch ? '' : ' (starts at the next refresh)'}</th></tr></thead><tbody>
          <tr><td>Stocks in the universe</td><td class="n">${nn(day.universe)}</td><td class="n">${ch ? nn(day.universe) : '—'}</td></tr>
          ${keys.map((k) => `<tr><td>− ${RN[k]}</td><td class="n">${k in X ? nn(X[k]) : '<span class="dim">rule not in this policy</span>'}</td><td class="n">${CX ? (k in CX ? nn(CX[k]) : '—') : '—'}</td></tr>`).join('')}
          <tr><td><b>Eligible and ranked</b></td><td class="n"><b>${nn(day.bull.eligible)}</b></td><td class="n"><b>${ch ? nn(ch.bull.eligible) : '—'}</b></td></tr>
          <tr><td>of which archived (the first 50)</td><td class="n">${nn(day.bull.list.length)}</td><td class="n">${ch ? nn(ch.bull.list.length) : '—'}</td></tr>
          <tr><td>Check: universe − removed − eligible</td><td class="n">${nn(day.universe - sum(X) - day.bull.eligible)}</td><td class="n">${ch ? nn(day.universe - sum(CX) - ch.bull.eligible) : '—'}</td></tr></tbody></table></div>
          <p class="dim small">The original policy is kept unchanged as the control and its archived lists are never rewritten. The profitable-core policy adds one rule (earnings verified profitable or a recent turnaround) and is archived under its own name from its first day; its paper book is separate and neither is merged into the other. ${F && F.challengers && F.challengers['profitable-core v1'] ? 'Its forward book is in the downloadable record under “challengers”.' : 'Its forward book starts on the session after its first archived list.'} A zero on the check row means every stock is accounted for.</p></div>`; })(); }
    const nDays = A && Array.isArray(A.days) ? A.days.length : 0, head = `<h2 class="cohh">Ranked lists: forward record <small class="muted" style="font-weight:400">a paper book of the daily Top 10, 25 and 50, separate from the signal log below</small></h2>`;
    if (!F || !F.books || !F.summary) { el.innerHTML = `${head}<div class="note warn" id="pf-fwd-none"><b>Insufficient evidence: no forward result exists yet.</b> ${nDays ? nDays + ' daily list' + (nDays > 1 ? 's have' : ' has') + ' been archived' : 'The first daily list is archived at the next 3:45 PM IST refresh'}; a position can only be opened on the session after a list is archived. Nothing here is simulated backwards from today's ranking.</div>`; return; }
    const R = F.rules || {}, pcs = (v, d = 2) => (ok(v) ? (v > 0 ? '+' : '') + num(v * 100, d) + '%' : '<span class="dim">—</span>'), books = (R.books || [10, 25, 50]).map((n) => F.summary[n]).filter(Boolean);
    const any = books[0] || {}, suff = books.some((b) => b.evidence !== 'insufficient'), bn = Object.keys(any.benchmarks || {});
    const row = (l, f, tip) => `<tr><td${tip ? ` title="${esc(tip)}"` : ''}>${l}</td>${books.map((b) => `<td class="n">${f(b)}</td>`).join('')}</tr>`;
    el.innerHTML = `${head}
      <div class="note ${suff ? '' : 'warn'}" id="pf-fwd-ev"><b>${suff ? 'The pre-set sample counts are reached for at least one book.' : 'Insufficient evidence.'}</b> ${any.days || 0} trading day${any.days === 1 ? '' : 's'} recorded since ${esc(F.started || '—')}; the counts fixed in advance are ${(any.need || {}).days || 60} days and ${(any.need || {}).closed || 100} closed positions per book. ${suff ? '' : 'The figures below are a running record, not a result, and support no conclusion about returns.'} Forward only: every position was opened after its list was archived. Not independently verified.</div>
      <div class="tablewrap flat" role="region" aria-label="Forward record of the ranked lists" tabindex="0"><table class="scr coh wi" id="pf-fwd-t"><thead><tr><th>Measure</th>${books.map((b) => `<th class="n">Top ${b.size}</th>`).join('')}</tr></thead><tbody>
      ${row('Evidence', (b) => (b.evidence === 'insufficient' ? '<span class="tag tag-warn">Insufficient</span>' : '<span class="tag tag-fact">Counts reached</span>'))}
      ${row('Listed · entered · open', (b) => `${b.listed} · ${b.entered} · ${b.open}`)}
      ${row('Closed: target · invalidation · time limit', (b) => `${b.closed}: ${b.target} · ${b.invalidation} · ${b.timeExit}`)}
      ${row('No fill · skipped · possible corporate action', (b) => `${b.noFill} · ${b.skipped} · ${b.corporateAction}`, 'No fill: did not trade, or opened beyond a level. Skipped: already held or no free slot.')}
      ${row('Net result per closed position, average (expectancy)', (b) => pcs(b.netMean))}${row('Net result per closed position, median', (b) => pcs(b.netMedian))}
      ${row('Share of closed positions with a gain', (b) => (ok(b.winShare) ? num(b.winShare * 100, 0) + '%' : '<span class="dim">—</span>'))}${row('Average gain · average loss', (b) => `${pcs(b.avgWin)} · ${pcs(b.avgLoss)}`)}
      ${row(clearOn() ? 'Return if shares could be split, net of assumed costs' : 'Book return, net of assumed costs', (b) => pcs(b.bookReturn))}${row('Largest fall from a peak, whole book valued daily', (b) => `<b>${pcs(b.maxDrawdown)}</b>`, 'The starting capital is the first peak. Open positions are valued at each close.')}
      ${row('Average share of the book invested', (b) => (ok(b.avgExposure) ? num(b.avgExposure * 100, 0) + '%' : '<span class="dim">—</span>'))}${row('New positions per slot per day (turnover)', (b) => (ok(b.turnover) ? num(b.turnover, 3) : '<span class="dim">—</span>'))}
      ${row('Positions larger than 5% of a day\'s traded value', (b) => b.liquidityFlag)}
      ${bn.map((k) => row(esc(k) + ' over the same days', (b) => pcs(b.benchmarks[k]))).join('')}${bn.map((k) => row('Book minus ' + esc(k), (b) => pcs(b.excess[k]))).join('')}
      </tbody></table></div>
      <div id="pf-fwd-nav"></div>
      <p class="dim small">Entry: ${esc(R.entry || '')} Exit: ${esc(R.exit || '')} Costs: ${R.costs ? R.costs.slippagePctEachSide + '% slippage each side and ' + R.costs.roundTripChargesPct + '% round-trip charges, assumed' : ''}. ${esc(R.benchmark || '')} Losing positions and unfilled entries stay in the record. <a href="data/top-forward.json" download>Download the full record</a> · <a href="data/top-history.json" download>the archived lists</a>.</p>`;
    // the same record as a whole-share account of ₹1 crore, with the dates of its worst fall and a daily download
    try { const M = await import('./exit-books.mjs'); if (!el.isConnected) return; const box = $('#pf-fwd-nav'), sizes = (R.books || [10, 25, 50]).filter((n) => F.books[n]), days = [...new Set(sizes.flatMap((n) => F.books[n].pos.flatMap((p) => (p.dr || []).map((x) => x[0]))))].sort(); if (!box || !days.length) return;
      const V = sizes.map((n) => ({ n, v: M.rankedNav(F.books[n], n, days) })), rs = (v) => '₹' + Math.round(v).toLocaleString('en-IN');
      box.innerHTML = `<h3>Daily account of ₹1 crore in each list <small class="muted" style="font-weight:400">${esc(days[0])} to ${esc(days[days.length - 1])}, whole shares</small></h3><div class="tablewrap flat" role="region" aria-label="Daily account of the ranked lists" tabindex="0"><table class="scr coh wi" id="pf-fwd-nt"><thead><tr><th>List</th><th class="n">Positions</th><th class="n">Value at the last close</th><th class="n">Return</th><th class="n">Largest daily fall</th><th>Peak to low</th><th>Recovery</th><th class="n">Average invested</th><th class="n">Missing marks</th><th>Daily values</th></tr></thead><tbody>${V.map(({ n, v }) => { const s = v.stats, z = v.rows[v.rows.length - 1]; return `<tr><td>Top ${n}</td><td class="n">${v.positions}</td><td class="n">${rs(z.nav)}</td><td class="n">${pcs(s.returnPct)}</td><td class="n"><b>${pcs(s.maxDrawdown)}</b></td><td>${s.maxDrawdown ? `${esc(s.peakDate === 'start' ? 'Start' : s.peakDate)} to ${esc(s.troughDate)}` : 'No fall yet'}</td><td>${s.maxDrawdown ? (s.recoveredOn ? 'Recovered ' + esc(s.recoveredOn) : 'Still under water') : '—'}</td><td class="n">${ok(v.exposureAvg) ? num(v.exposureAvg * 100, 0) + '%' : '—'}</td><td class="n">${v.staleMarks}</td><td><button class="btn sm" type="button" data-fnav="${n}">CSV</button></td></tr>`; }).join('')}</tbody></table></div><p class="dim small">Each list has its own ₹1 crore, split into 10, 25 or 50 equal parts. Built from the stored daily returns, which are after costs. ${clearOn() ? 'This whole-share account is the main figure. The table above treats shares as divisible; “Paper portfolios” shows the difference step by step.' : 'The table above treats shares as divisible, so its return can differ slightly.'} No sector or liquidity limit is applied; these are research accounts, not a cleared portfolio.</p>`;
      box.querySelectorAll('[data-fnav]').forEach((b) => b.addEventListener('click', () => { const { v } = V.find((x) => x.n === +b.dataset.fnav), m = [['WaveFolio forward record, daily values (paper book)'], ['List', 'Top ' + b.dataset.fnav], ['Rules', R.version || ''], ['Data cutoff', days[days.length - 1]], ['Not investment advice']]; m.start = 1e7; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + M.navCsv(v.rows, m)], { type: 'text/csv' })); a.download = `wavefolio-top${b.dataset.fnav}-daily-values.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }));
    } catch { /* the published table above does not depend on this */ }
  }
  async function perfCohorts(L) {
    const el = $('#pf-coh'); if (!el) return; await emaSigLoad(); cohReg.length = 0;
    const est = { n: 0, none: 0 };
    const W = L.sig.filter((r) => r.t1 != null && r.inv != null).map((r) => { const u = uniMap.get(r.s) || {}; if (r.mc == null && u.mc != null) est.n++; if (r.mc == null && u.mc == null) est.none++; return Object.assign({}, r, { mc: r.mc ?? u.mc ?? null, adv: r.adv ?? u.adv ?? null }); });
    const E = emaSig.sig || [];
    const grp = (a) => { const g = (f) => a.filter((r) => f(EM.group(r.mc, r.adv))); return { all: a, core: g((x) => x.core), micro: g((x) => x.micro), multi: g((x) => x.multi) }; };
    const gw = grp(W), ge = grp(E), align = E.filter((r) => r.w && (r.sd === 1 ? r.w.endsWith('+') : r.w.endsWith('-')));
    const byCoh = (a) => EM.COHORTS.map((c, i) => cohRow(c[2], a.filter((r) => EM.cohort(r.mc) === i))).concat([cohRow('Market cap unknown', a.filter((r) => EM.cohort(r.mc) < 0))]);
    const byLiq = (a) => EM.LIQ.map((c, i) => cohRow(`${c[1]} liquidity <span class="dim small">${i === 0 ? '≥ ₹50 Cr/day' : i === 1 ? '₹5–50 Cr/day' : i === 2 ? '₹1–5 Cr/day' : 'under ₹1 Cr/day'}</span>`, a.filter((r) => EM.liq(r.adv).i === i))).concat([cohRow('Traded value unknown', a.filter((r) => EM.liq(r.adv).i < 0))]);
    // which cohort drags, which has the strongest evidence: only among cohorts with 20 or more resolved
    const verdict = (a, what) => { const c = EM.COHORTS.map((x, i) => [x[2], emaTally(a.filter((r) => EM.cohort(r.mc) === i))]).filter(([, t]) => t.res >= 20); if (c.length < 2) return `${what}: no two market-cap cohorts have 20 resolved signals yet, so the weakest and strongest cohort cannot be named.`;
      const lo = c.slice().sort((p, q) => p[1].acc - q[1].acc)[0], hi = c.slice().sort((p, q) => q[1].res - p[1].res)[0]; return `${what}: lowest share reaching target first is ${lo[0]} (${pct(lo[1].acc, 0)} of ${lo[1].res}); largest resolved sample is ${hi[0]} (${hi[1].res} resolved, ${pct(hi[1].acc, 0)}, ${hi[1].label}). A larger sample is not validation: every signal here is at most a few sessions old.`; };
    // EMA setup cards
    const keys = [...new Set(E.map((r) => r.tf + '|' + r.n + '|' + (r.sd === 1 ? 'B' : 'S')))].sort();
    const TFL = { D: 'Daily', W: 'Weekly', M: 'Monthly' };
    const cards = keys.map((k) => { const [tf, n, sd] = k.split('|'), a = E.filter((r) => r.tf === tf && r.n === +n && (r.sd === 1 ? 'B' : 'S') === sd), t = emaTally(a), r21 = a.map((r) => r.r21).filter(ok);
      const coh = EM.COHORTS.map((c, i) => [c[2], emaTally(a.filter((r) => EM.cohort(r.mc) === i))]).filter(([, x]) => x.n);
      const avg = r21.length ? r21.reduce((x, y) => x + y, 0) / r21.length : null;
      return `<div class="card pfcard"><div class="pf-h"><b>EMA ${n} ${TFL[tf]} ${sd === 'B' ? 'bounce / reclaim' : 'breakdown / rejection'} setup</b><span class="muted">${t.res >= 20 ? pct(t.acc, 0) + ' target-first' : 'accuracy not quoted'}</span></div>
        <div class="small">${t.n} signals generated · ${t.res} resolved · <span class="pos">${t.T} target-first</span> · <span class="neg">${t.I} invalidation-first</span> · ${t.pend} unresolved${t.N ? ` · ${t.N} no follow-through` : ''}</div>
        <div class="small muted" style="margin-top:4px">After 21 days: ${r21.length ? `average ${spct(avg)} before costs, ${spct(avg - COST_RT)} after an assumed 0.30% (n = ${r21.length})` : 'no setup is 21 trading days old yet'}</div>
        <div class="small" style="margin-top:6px">${coh.map(([nm, x]) => `${nm}: ${x.res >= 20 ? pct(x.acc, 0) + ` of ${x.res}` : `${x.res} resolved of ${x.n}`}`).join(' · ')}</div>
        <div class="small" style="margin-top:6px">Reliability: <b>${t.label}</b></div></div>`; }).join('');
    el.innerHTML = `<h2 class="cohh">Reliability by cohort</h2>
      <p class="muted small" style="margin:0 0 10px">Small companies stay in the research universe, but their results are shown in their own rows so they cannot quietly pull the headline number up or down. <b>These tables count the original log</b>, every origin and both directions, including signals whose monthly input was weekly candles; the Accuracy tab opens on the quality-checked records. <b>Tap any row to list the companies in it</b>, with the signal each one gave, the entry price, the price now and the outcome. The share reaching target first is quoted only where 20 or more signals are resolved; pending signals are never counted as wins or losses. <b>Core-investable</b> = market cap of ₹1,000 Cr or more and ₹1 Cr or more traded per day. <b>Microcap</b> = under ₹500 Cr. <b>Multibagger research</b> = ₹100–5,000 Cr.</p>
      ${cohTable('Headline groups', [cohRow('<b>NeoWave setups</b>, all universe', gw.all), cohRow('NeoWave, core-investable', gw.core), cohRow('NeoWave, microcap', gw.micro), cohRow('NeoWave, multibagger research', gw.multi),
        cohRow('<b>EMA setups</b>, all universe', ge.all), cohRow('EMA, core-investable', ge.core), cohRow('EMA, microcap', ge.micro), cohRow('EMA, multibagger research', ge.multi), cohRow('EMA + NeoWave alignment', align, 'EMA setups whose wave count on the same timeframe pointed the same way that day')],
        `${est.n ? `<b>Market cap used for grouping:</b> ${(W.length - est.n - (clearOn() ? est.none : 0)).toLocaleString('en-IN')} of these ${W.length.toLocaleString('en-IN')} NeoWave signals carry the market cap recorded on the signal day; the other ${est.n.toLocaleString('en-IN')} (logged before 21 Dec 2026) did not store it and are placed by TODAY’S market cap, which is a proxy and can put a stock in a cohort it was not in on the signal day.${clearOn() && est.none ? ` ${est.none.toLocaleString('en-IN')} have no market cap on either day and are in “Market cap unknown”.` : ''} The “MCap at signal” filter in the signal log never uses the proxy: it treats those signals as “Not recorded”. ` : ''}EMA setups are logged from ${esc(emaSig.started || 'the next refresh')}; the first day only sets the baseline, so setups appear from the following refresh.`)}
      ${cohTable('NeoWave setups by market-cap cohort', byCoh(W))}
      ${cohTable('NeoWave setups by liquidity', byLiq(W))}
      ${cohTable('EMA setups by market-cap cohort', byCoh(E))}
      ${cohTable('EMA setups by liquidity', byLiq(E))}
      ${cohTable('EMA setups by timeframe', ['D', 'W', 'M'].map((tf) => cohRow(TFL[tf], E.filter((r) => r.tf === tf))))}
      <div class="note">${esc(verdict(W, 'NeoWave'))} ${esc(verdict(E, 'EMA'))}</div>
      ${cards ? `<h2 class="cohh">EMA setups</h2><div class="pfsum">${cards}</div>` : '<div class="note">No EMA setup has been logged yet. A setup is written when a stock changes into one of five states (bounced, reclaimed after breakdown, reclaimed from below, breaking below, below and rejecting) against one of the twelve averages.</div>'}
      <details class="note"><summary><b>EMA setup rules</b></summary><ul class="ul" style="margin:8px 0 0">
        <li><b>Entry:</b> the closing price on the day the state first appears. One open setup per stock, average and direction; a same-day rebuild cannot add a second one.</li>
        <li><b>Weekly and monthly setups:</b> the average is worked out on weekly or monthly candles, and the newest candle includes the week or month that is still running. So a monthly setup is read, and can change, at every daily refresh; it does not wait for the month to end. How the average is made and how often the setup is checked are two different things.</li>
        <li><b>Checking afterwards:</b> every setup is followed on daily closes, from the first trading session after its signal day. Until that session has closed it is shown as waiting, never as 0%.</li>
        <li><b>Invalidation:</b> 1 ATR beyond the average, on the wrong side. <b>Target:</b> twice that distance from entry. Stored as ratios of the entry price, so splits and bonuses do not move them.</li>
        <li><b>Outcome:</b> target first, invalidation first (both on one day counts as invalidation), or no follow-through after 126 trading days. Returns are also read at 1, 5, 21, 63 and 126 trading days.</li>
        <li><b>Stored on the day:</b> price, average, distance, ATR distance, slope, volume ratio, wave stage of that timeframe, fundamentals score, market cap, traded value, market regime. Records are not rewritten later.</li>
        <li><b>Limits:</b> weekly and monthly states use the candle still forming. Costs are not in the outcome; where a net return is shown it subtracts an assumed 0.30% round trip. Free-float market cap, sector and industry are unavailable.</li></ul></details>`;
    if (!el.dataset.w) { el.dataset.w = 1; const open = (tr) => { const card = tr.closest('.cohc'), was = tr.classList.contains('on'); $$('#pf-coh tr.cohr.on').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-expanded', 'false'); }); $$('#pf-coh .cohd').forEach((x) => x.remove()); if (was) return; tr.classList.add('on'); tr.setAttribute('aria-expanded', 'true'); cohSt.all = false; cohDetail(card, +tr.dataset.ci); const b = card.querySelector('.cohd'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
      el.addEventListener('click', (e) => { const tr = e.target.closest('tr.cohr'); if (tr) open(tr); });
      el.addEventListener('keydown', (e) => { const tr = e.target.closest('tr.cohr'); if (tr && e.target === tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(tr); } }); }
    if (typeof fitTables === 'function') try { fitTables(); } catch { /* layout helper */ }
  }

  // ---------- paper basket: several research setups against one capital balance (local, opt-in, no orders) ----------
  const basketLoad = () => { const b = store.get('basket', null) || {}; return { cfg: Object.assign({}, window.WFBasket.DEF, { slip: 0.2, cost: 0.25 }, b.cfg || {}), items: Array.isArray(b.items) ? b.items : [], holdings: Array.isArray(b.holdings) ? b.holdings : [], pending: Array.isArray(b.pending) ? b.pending : [] }; };
  const bkSt = { cf: {} };
  async function basketPage() {
    await uniReady; document.title = 'Paper basket · WaveFolio';
    const WB = window.WFBasket, inr = (v) => (ok(v) ? '₹' + Math.round(v).toLocaleString('en-IN') : '—'), f2 = (v) => (ok(v) ? Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
    // days to exit: never round a positive figure down to zero
    const pcOf = (v) => { const c = +basketLoad().cfg.capital; return ok(v) && c > 0 ? num((v / c) * 100, 1) + '% of capital' : ''; };
    const days = (v) => (!ok(v) ? 'Unknown' : v <= 0 ? '0' : v < 0.01 ? 'under 0.01' : v < 10 ? num(v, 2) : num(v, 1));
    const FIELDS = [['capital', 'Capital, ₹', 100000], ['reserved', 'Cash kept aside, ₹', 10000], ['perName', 'Most per stock, ₹', 10000], ['sectorPct', 'Most per sector, % of capital', 1], ['lossPct', 'Loss budget if every invalidation is hit, % of capital', 0.5], ['partPct', 'Most of a day\'s traded value, %', 0.5], ['slip', 'Slippage each side, %', 0.05], ['cost', 'Round-trip charges, %', 0.05]];
    const draw = () => { const B = basketLoad(), cap = B.cfg.capital;
      // traded value for a holding comes from the published list when the symbol is known there; otherwise it stays unknown
      const hold = B.holdings.map((h) => Object.assign({}, h, { adv: ok(h.adv) ? h.adv : (uniMap.get(h.s) || {}).adv ?? null }));
      // core portfolio candidates only: a setup outside the earnings rule is listed but not sized unless the box is ticked
      const outCore = B.items.filter((x) => { const u = uniMap.get(x.s); return u && !WFProfit.coreEligible(u)[0]; }), used = B.cfg.allowNonCore ? B.items : B.items.filter((x) => !outCore.includes(x));
      const R = WB.allocate(B.cfg, used, hold, B.pending), E = R.existingTotals, P = R.proposed, C = R.combined, hasH = B.holdings.length > 0;
      const pc = (v) => (ok(v) && cap > 0 ? ` <span class="dim">(${num(v / cap * 100, 2)}%)</span>` : '');
      const UNK = '<b class="bk-unk">Unknown</b>', cell = (v, atLeast) => (v == null ? UNK + (ok(atLeast) && atLeast > 0 ? ` <span class="dim small">at least ${inr(atLeast)} from the positions that have a level</span>` : '') : `<b class="${v > 0 ? 'neg' : ''}">${inr(v)}</b>${pc(v)}`);
      const stressTxt = num((1 - B.cfg.stress) * 100, 0), itOf = (l) => used.find((x) => x.s === l.s && (x.tf || '') === (l.tf || ''));
      app.innerHTML = `<div class="about bk"><div class="hbar"><h1>Paper basket</h1><span class="tag tag-warn">Simulation · research only</span><span class="sp"></span></div>
        ${PG.head('basket')}
        ${B.items.length || hasH ? `<div class="bk-sum" id="bk-sum"><div><span>Capital</span><b>${inr(B.cfg.capital)}</b></div><div><span>Put to work</span><b>${inr(R.deployed)}</b><small>${pcOf(R.deployed)}</small></div><div><span>Cash left</span><b>${inr(R.cashLeft)}</b><small>${pcOf(R.cashLeft)}</small></div><div><span>Loss if every level is hit</span><b>${C.lossAtInv == null ? 'Unknown' : inr(C.lossAtInv)}</b><small>${C.lossAtInv == null ? 'a level is missing' : pcOf(C.lossAtInv)}</small></div><div><span>Entry costs</span><b>${inr(R.entryCosts)}</b></div></div>` : ''}
        <div class="card"><h3>Your limits <span class="dim small">all editable; nothing leaves this browser</span></h3><div class="bk-f">${FIELDS.map(([k, l, st]) => `<label>${l}<input type="number" inputmode="decimal" min="0" step="${st}" data-bk="${k}" value="${B.cfg[k] ?? ''}"></label>`).join('')}
          <label>Order of allocation<select data-bk="order"><option value="listed" ${B.cfg.order === 'listed' ? 'selected' : ''}>As listed below</option><option value="risk" ${B.cfg.order === 'risk' ? 'selected' : ''}>Smallest distance to invalidation first</option></select></label></div>
          <p class="dim small">Charges vary by broker, segment and date and are your assumption here; stamp duty, taxes on gains and impact cost beyond the slippage figure are not modelled. An empty limit makes the assessment incomplete.</p></div>
        ${hasH && E.unknownInv ? `<div class="note warn" id="bk-exunk"><b>Existing portfolio risk unknown — assessment incomplete.</b> ${E.unknownInv} of ${E.count} holdings have no usable invalidation, so the loss they could cause is not known. It is shown as Unknown below and is never counted as zero. Add a quantity, current price and your own invalidation for each holding to complete it.</div>` : ''}
        ${R.warnings.filter((w) => !/^Existing portfolio risk unknown/.test(w)).map((w) => `<div class="note warn">${esc(w)}</div>`).join('')}${!R.complete ? '<div class="note warn" id="bk-inc"><b>Assessment incomplete.</b> At least one input is missing. This is not a clearance.</div>' : ''}
        <div class="card"><h3>Risk: what you hold, what these setups add, and both together</h3>
          <div class="tablewrap flat" role="region" aria-label="Portfolio risk" tabindex="0"><table class="scr coh wi bk-r"><thead><tr><th>Scenario</th><th class="n">Existing holdings</th><th class="n">Proposed setups</th><th class="n">Whole portfolio</th></tr></thead><tbody>
          <tr><td>Value</td><td class="n">${inr(E.value)}${pc(E.value)}</td><td class="n">${inr(P.value)}${pc(P.value)}</td><td class="n"><b>${inr(C.value)}</b>${pc(C.value)}</td></tr>
          <tr id="bk-r-inv"><td>Loss if every position exits exactly at its invalidation</td><td class="n">${hasH ? cell(E.lossAtInv, E.knownAtInv) : '<span class="dim">no holdings entered</span>'}</td><td class="n">${cell(P.lossAtInv)}</td><td class="n">${cell(C.lossAtInv, C.atLeastAtInv)}</td></tr>
          <tr id="bk-r-bey"><td>Loss if every exit fills ${stressTxt}% beyond the invalidation</td><td class="n">${hasH ? cell(E.lossBeyond, E.knownBeyond) : '<span class="dim">no holdings entered</span>'}</td><td class="n">${cell(P.lossBeyond)}</td><td class="n">${cell(C.lossBeyond, C.atLeastBeyond)}</td></tr>
          <tr id="bk-r-str"><td>Loss on existing holdings under your own stress falls</td><td class="n">${hasH ? cell(E.lossStress, E.knownStress) : '<span class="dim">no holdings entered</span>'}</td><td class="n"><span class="dim">not applicable</span></td><td class="n"><span class="dim">see the column on the left</span></td></tr>
          <tr id="bk-r-nof"><td>Loss if no exit is possible at all</td><td class="n">${hasH ? cell(E.lossNoFill) : '<span class="dim">no holdings entered</span>'}</td><td class="n">${cell(P.lossNoFill)}</td><td class="n">${cell(C.lossNoFill)}</td></tr>
          <tr><td>Share of your loss budget used (${ok(R.lossBudget) ? inr(R.lossBudget) : 'not set'})</td><td class="n" colspan="3">${R.budgetUsedPct == null ? UNK + ' <span class="dim small">a holding has no invalidation, or no budget is set</span>' : `<b class="${R.budgetUsedPct > 1 ? 'neg' : ''}">${num(R.budgetUsedPct * 100, 1)}%</b>`}</td></tr></tbody></table></div>
          <table class="levels bk-t" style="margin-top:10px">
          <tr><td>Cash available before these setups</td><td>${inr(R.cashStart)}</td></tr><tr><td>Asked for, one stock at a time</td><td>${inr(R.wantedValue)}${R.overAllocated ? ' <b class="neg">more than the cash available</b>' : ''}</td></tr>
          <tr><td>Deployed after limits</td><td><b>${inr(R.deployed)}</b>${pc(R.deployed)}</td></tr><tr><td>Entry slippage and charges</td><td>${inr(R.entryCosts)}</td></tr><tr><td>Cash left</td><td>${inr(R.cashLeft)}</td></tr>
          <tr><td>Total exposure including holdings and pending orders</td><td>${ok(R.exposurePct) ? num(R.exposurePct * 100, 1) + '% of capital' : '—'}</td></tr>
          <tr><td>Sectors</td><td id="bk-div">${R.diversified == null ? 'Unknown for at least one position: no statement about diversification' : R.diversified + ' sector' + (R.diversified === 1 ? '' : 's') + ' (a count, not a measure of how alike the stocks move)'}</td></tr></table>
          <p class="dim small">"Proposed" is only what the setups below would add. "Whole portfolio" adds what you already hold. These are scenarios, not maximum losses: an invalidation is a research boundary, and a gap, a halt or a price band can put the real exit well beyond it, with all positions falling together.</p></div>
        <div class="card"><h3>What you already hold <span class="dim small">counts against the same capital, limits and loss budget</span></h3>
          ${hasH ? `<div class="tablewrap flat" role="region" aria-label="Existing holdings" tabindex="0"><table class="scr coh wi"><thead><tr><th>Stock</th><th>Sector</th><th class="n">Quantity</th><th class="n">Price</th><th class="n">Average cost</th><th class="n">Value</th><th class="n">Gain or loss so far</th><th class="n">Your invalidation</th><th class="n">Loss at invalidation</th><th class="n">Your stress fall</th><th class="n">Loss under stress</th><th class="n">Days to exit at your cap</th><th>Notes</th><th></th></tr></thead><tbody>
          ${R.existing.lines.map((l, i) => `<tr><td><b class="mono">${esc(l.s)}</b></td><td>${esc(l.sector || 'Unknown')}</td><td class="n">${l.qty != null ? l.qty.toLocaleString('en-IN') : '—'}</td><td class="n">${f2(l.price)}</td><td class="n">${f2(l.avg)}</td><td class="n">${inr(l.value)}</td><td class="n ${l.pnl > 0 ? 'pos' : l.pnl < 0 ? 'neg' : ''}">${ok(l.pnl) ? inr(l.pnl) : '—'}</td><td class="n">${f2(l.inv)}</td><td class="n">${l.lossAtInv == null ? UNK : inr(l.lossAtInv)}</td><td class="n">${l.stressPct != null ? num(l.stressPct, 0) + '%' : '—'}</td><td class="n">${l.lossStress == null ? UNK : inr(l.lossStress)}</td><td class="n">${days(l.exitDays)}</td><td class="small">${l.notes.map(esc).join('; ') || '<span class="dim">none</span>'}</td><td><button class="btn sm" type="button" data-rh="${i}" aria-label="Remove holding ${esc(l.s)}">Remove</button></td></tr>`).join('')}
          </tbody></table></div>` : '<div class="na">No holdings entered. Without them the figures above describe the proposed setups only.</div>'}
          <div class="bk-f"><label>Symbol<input id="bh-s" maxlength="20" autocomplete="off"></label><label>Quantity (shares)<input id="bh-q" type="number" min="0" step="1" inputmode="numeric"></label><label>Current price, ₹ <span class="dim">(empty: the list's close)</span><input id="bh-p" type="number" min="0" step="0.05" inputmode="decimal"></label><label>Average cost, ₹ (optional)<input id="bh-a" type="number" min="0" step="0.05" inputmode="decimal"></label><label>Sector (optional)<input id="bh-sec" maxlength="40" autocomplete="off"></label><label>Your invalidation, ₹ (optional)<input id="bh-i" type="number" min="0" step="0.05" inputmode="decimal"></label><label>Your stress fall, % (optional)<input id="bh-st" type="number" min="0" max="100" step="1" inputmode="decimal"></label><label>Or value only, ₹ <span class="dim">(risk stays unknown)</span><input id="bh-v" type="number" min="0" step="1000" inputmode="decimal"></label><button class="btn" id="bh-add" type="button">Add holding</button></div>
          <p class="dim small" id="bh-msg">The invalidation and stress fall are your own assumptions; the site does not supply them for holdings. A holding entered as a value only keeps its risk Unknown.</p></div>
        <div class="card"><h3>Setups in the basket <span class="dim small">${B.items.length} added</span></h3>${outCore.length ? `<div class="note warn" id="bk-earn"><b>${outCore.length} setup${outCore.length > 1 ? 's are' : ' is'} outside the core earnings rule</b> (loss-making, break-even, unknown or unsupported earnings): ${outCore.map((x) => `${esc(x.s)} (${esc(WFProfit.label((uniMap.get(x.s) || {}).pfc))})`).join(', ')}. ${B.cfg.allowNonCore ? 'You have chosen to size them anyway, as research.' : '<b>Not sized and not counted in the totals below</b>: only core candidates are allocated.'} <label style="display:block;margin-top:6px"><input type="checkbox" id="bk-allow" ${B.cfg.allowNonCore ? 'checked' : ''}> Size these as well (research only, my choice)</label></div>` : ''}${B.items.length ? `<div class="tablewrap flat" role="region" aria-label="Paper basket lines" tabindex="0"><table class="scr coh wi"><thead><tr><th>Stock</th><th>Chart</th><th>Exit chosen</th><th class="n">Reference</th><th class="n">Wave invalidation</th><th class="n">Level the loss is measured to</th><th class="n">Shares</th><th class="n">Value</th><th class="n">Loss at invalidation</th><th class="n">Share of a day's traded value</th><th class="n">Days to exit at your cap</th><th>What limited it</th><th></th></tr></thead><tbody>
          ${R.lines.map((l) => `<tr data-bl="${esc(l.s)}|${esc(l.tf)}"><td><a href="#/s/${encodeURIComponent(l.s)}${l.tf ? '?tf=' + l.tf : ''}"><b class="mono">${esc(l.s)}</b></a></td><td>${esc({ D: 'Daily', W: 'Weekly', M: 'Monthly' }[l.tf] || '')}</td><td class="small">${esc((itOf(l) || {}).polName || 'Original wave invalidation')}${(itOf(l) || {}).pol === 'wave-close' ? ' <span class="dim">(sold at the next open, price uncertain)</span>' : ''}</td><td class="n">${f2(l.ref)}</td><td class="n">${f2((itOf(l) || {}).winv ?? l.inv)}</td><td class="n">${l.inv == null ? UNK : f2(l.inv)}</td><td class="n"><b>${l.qty.toLocaleString('en-IN')}</b>${ok(l.wanted) && l.wanted !== l.qty ? ` <span class="dim small">of ${l.wanted.toLocaleString('en-IN')}</span>` : ''}</td><td class="n">${inr(l.value)}</td><td class="n">${l.qty ? inr(l.lossAtInv) : '—'}</td><td class="n">${ok(l.advShare) ? (l.advShare > 0 && l.advShare < 0.0005 ? 'under 0.1%' : num(l.advShare * 100, 1) + '%') : 'Unknown'}</td><td class="n">${l.qty ? days(l.exitDays) : '—'}</td><td class="small">${[...l.binding, ...l.notes].map(esc).join('; ') || '<span class="dim">nothing: full size</span>'}</td><td><button class="btn sm" type="button" data-rm="${esc(l.s)}|${esc(l.tf)}" aria-label="Remove ${esc(l.s)} from the paper basket">Remove</button></td></tr>`).join('')}
          </tbody></table></div><p class="dim small">Traded value is the 20-session average of close × volume from the site's daily candles. It says nothing about spread, order-book depth or circuit limits, which are unknown here. Mixed timeframes are different horizons held together.</p>` : '<div class="na">Nothing added yet. Open a stock, go to Technicals, and use "Add to paper basket" under the position calculator.</div>'}</div>
        <p class="small"><button class="btn" id="bk-clear" type="button">Empty the basket</button> <span class="dim">Research tool only. Not investment advice. No return or profit is guaranteed. Always verify data and use your own judgment.</span></p></div>`;
      if (B.items.length) { // hides rows only: every total above is worked out before this and includes every setup
        const F = { s: { label: 'Stock', type: 'text', group: 'Setup', get: (l) => l.s, eg: 'TCS' }, tf: { label: 'Chart', type: 'cat', group: 'Setup', options: [['D', 'Daily'], ['W', 'Weekly'], ['M', 'Monthly']], get: (l) => l.tf || '' }, ex: { label: 'Exit chosen', type: 'cat', group: 'Setup', options: [...new Set(R.lines.map((l) => (itOf(l) || {}).polName || 'Original wave invalidation'))].map((v) => [v, v]), get: (l) => (itOf(l) || {}).polName || 'Original wave invalidation' },
          q: numF('Shares', 'Size', (l) => l.qty, { eg: '1', defOp: 'ge' }), v: numF('Value', 'Size', (l) => l.value, { unit: '₹', eg: '1,00,000', defOp: 'ge' }), loss: numF('Loss at the chosen level', 'Risk', (l) => (l.qty ? l.lossAtInv : null), { unit: '₹', eg: '10,000', missing: 'Not sized or unknown' }), part: numF('Share of traded value', 'Risk', (l) => (ok(l.advShare) ? +(l.advShare * 100).toFixed(8) : null), { unit: '%', eg: '5', missing: 'Unknown' }), days: numF('Days to exit', 'Risk', (l) => (ok(l.exitDays) ? l.exitDays : null), { eg: '1', defOp: 'ge', missing: 'Unknown' }) };
        const box = document.createElement('div'); box.className = 'fbar2'; box.id = 'bk-fb'; const tw = $$('.bk .tablewrap').find((t) => t.querySelector('[data-bl]')); if (tw) tw.before(box);
        const paint = () => { const show = new Set(CF.core.apply(R.lines, F, bkSt.cf).map((l) => l.s + '|' + (l.tf || ''))), n = Object.keys(bkSt.cf).length; $$('[data-bl]').forEach((r) => { r.hidden = !show.has(r.dataset.bl); r.style.display = r.hidden ? 'none' : ''; });
          box.innerHTML = `<button class="btn sm fb-open" type="button" data-drawer aria-haspopup="dialog">${CF.ICON.funnel} Filters (${n})</button>${CF.chips(cfg)}${n ? `<span class="dim small" id="bk-fn">Showing ${show.size} of ${R.lines.length} setups. The totals above always include all of them.</span>` : ''}`; };
        const cfg = { fields: F, state: bkSt.cf, sort: null, noun: 'setups', rows: () => R.lines, onSort: () => {}, onChange: () => paint() }; CF.bind(box, cfg); paint(); }
      $$('[data-bk]').forEach((el) => el.addEventListener('change', () => { const B2 = basketLoad(), k = el.dataset.bk; B2.cfg[k] = k === 'order' ? el.value : el.value === '' ? null : Math.max(0, +el.value); store.set('basket', B2); setTimeout(draw, 0); }));
      $$('[data-rm]').forEach((el) => el.addEventListener('click', () => { const B2 = basketLoad(), [s2, tf] = el.dataset.rm.split('|'); B2.items = B2.items.filter((x) => !(x.s === s2 && (x.tf || '') === tf)); store.set('basket', B2); draw(); }));
      $$('[data-rh]').forEach((el) => el.addEventListener('click', () => { const B2 = basketLoad(); B2.holdings.splice(+el.dataset.rh, 1); store.set('basket', B2); draw(); }));
      if ($('#bk-allow')) $('#bk-allow').addEventListener('change', (e) => { const B2 = basketLoad(); B2.cfg.allowNonCore = !!e.target.checked; store.set('basket', B2); draw(); });
      $('#bh-add').addEventListener('click', () => { const g = (id) => { const v = $(id).value; return v === '' ? null : +v; }, s2 = cleanSym($('#bh-s').value || ''), u = uniMap.get(s2);
        const q = g('#bh-q'), p = g('#bh-p') ?? (u && ok(u.p) ? u.p : null), v = g('#bh-v'), msg = $('#bh-msg');
        if (!s2) { msg.textContent = 'Enter a symbol.'; return; }
        const h = { s: s2, sector: ($('#bh-sec').value || '').trim().slice(0, 40) };
        if (q > 0 && p > 0) Object.assign(h, { qty: q, price: p, avg: g('#bh-a') > 0 ? g('#bh-a') : null, inv: g('#bh-i') > 0 ? g('#bh-i') : null });
        else if (v > 0) h.value = v; else { msg.textContent = q > 0 ? 'No price is known for this symbol: enter the current price.' : 'Enter a quantity (and a price), or a value.'; return; }
        const st = g('#bh-st'); if (st > 0 && st <= 100) h.stressPct = st;
        const B2 = basketLoad(); B2.holdings.push(h); store.set('basket', B2); draw(); });
      $('#bk-clear').addEventListener('click', () => { const B2 = basketLoad(); B2.items = []; store.set('basket', B2); draw(); });
      try { fitTables(); } catch { /* layout helper */ }
    };
    draw();
  }

  // size and traded value kept beside the signal logs (scripts/signal-facts.mjs); absent = nothing kept yet
  let factsP = null; const sigFacts = () => (factsP = factsP || (async () => { const X = await getJson('data/signal-facts/index.json'); if (!X || !X.rules) return null; const M = await Promise.all((X.months || []).map((m) => getJson(`data/signal-facts/${m}.json`))), all = Object.assign({}, ...M.filter(Boolean)); return (ema, r) => all[ema ? `ema|${r.s}|${r.d}|${r.tf}${r.n}|${r.k}` : `nw|${r.s}|${r.d}|${r.k}`] || null; })());
  // ---------- Performance by the reader's own percentages (public/pct/). Switched off, none of it is loaded and the pages below are exactly as they were.
  // Value Radar and the stocks of every index (public/value/). With the switch off nothing of it is loaded, drawn or linked.
  let valMod = null, valCat = null; const valLoad = () => (valMod = valMod || (async () => { if (!document.getElementById('valcss')) { const l = document.createElement('link'); l.id = 'valcss'; l.rel = 'stylesheet'; l.href = 'value/value.css'; const done = new Promise((r) => { l.onload = l.onerror = r; }); document.head.appendChild(l); await done; } const M = await import('./value/page.mjs'); valCat = valCat || await import('./value/catalogue.mjs'); return M; })().catch((e) => { console.warn('value radar:', e); valMod = null; return null; }));
  const valNames = async () => { if (valOn() && !valCat) try { valCat = await import('./value/catalogue.mjs'); } catch { /* the pages work without the links */ } return valCat; };
  const valCtx = (mine) => ({ app, universe, getJson, store, CF, q: hashParts().q, isCurrent: () => mine === pageNo });
  async function valuePage(h) { const mine = pageNo; app.innerHTML = '<div class="loading">Loading…</div>'; await uniReady; const M = await valLoad(); if (mine !== pageNo) return; if (!M || !universe.stocks || !universe.stocks.length) { app.innerHTML = '<div class="about"><h1>Value Radar</h1><div class="note warn"><b>Unavailable right now.</b> The stock list or this page could not be loaded, so nothing is shown. Reload the page to try again.</div></div>'; return; }
    const c = valCtx(mine); let id = h.startsWith('ix/') ? h.slice(3) : ''; try { id = decodeURIComponent(id); } catch { /* shown as an unknown index */ } const x = id && valCat.byId.get(id); document.title = `${x ? x.name + ' stocks' : h === 'ix' ? 'All indices' : id ? 'Index' : 'Value Radar'} · WaveFolio`; if (h === 'ix') return M.directory(c); return M.mount({ ...c, path: id }); }
  // Chart and Stocks tabs above the chart of an index
  async function valTabs(sym) { if (!valOn()) return; const M = await valLoad(); if (!M || hashSym() !== sym || !/^#\/s\//.test(location.hash)) return; const x = valCat.bySym.get(sym), h = app.firstElementChild; if (!x || !h || app.querySelector('.vl-ixt')) return; const d = document.createElement('div'); d.className = 'vl vl-ixt'; d.innerHTML = M.tabs(x, 'chart'); app.prepend(d); }
  const valLink = (s) => { const x = valOn() && valCat && valCat.bySym.get(s); return x ? `<a class="vl-ixv" href="#/ix/${x.id}">${valCat.hasBasket(x) ? 'View stocks' : 'What it measures'}</a>` : ''; };
  const pctOn = () => !!((window.WFSwitch || {}).pctPerf && clearOn()); let pctMod = null, pctDb = null;
  const pctLoad = () => (pctMod = pctMod || (async () => { if (!document.getElementById('pctcss')) { const l = document.createElement('link'); l.id = 'pctcss'; l.rel = 'stylesheet'; l.href = 'pct/pct.css'; const done = new Promise((r) => { l.onload = l.onerror = r; }); document.head.appendChild(l); await done; } return Promise.all([import('./pct/page.mjs'), import('./pct/model.mjs')]); })().catch((e) => { console.warn('percentage results:', e); pctMod = null; return null; }));
  async function pctParts(page, sig, ema) { const [V, facts, AS, db] = await Promise.all([vcpOn() ? vcpResults().then((m) => m && m.load(getJson)) : null, (window.WFSwitch || {}).signalFacts ? sigFacts() : null, second(), pctDb && pctDb.index ? pctDb : page[0].load({ getJson })]); pctDb = db;
    return { rows: page[1].rowsOf({ nw: sig, ema, vcp: V && V.rec, assess: AS, uni: uniMap, facts, PK, EM }), db, pending: db.pending, store, esc, CF, EM, WFProfit: window.WFProfit, cal: window.WFCal, getJson, fit: () => { try { fitTables(); } catch { /* layout helper */ } } }; }
  const lastSession = () => { const c = window.WFCal; if (!c || !c.prev) return null; const n = new Date(Date.now() + 19800000), d = n.toISOString().slice(0, 10), late = n.getUTCHours() * 60 + n.getUTCMinutes() >= 975; return c.isSession(d) && late ? d : c.prev(d); };
  async function perfPage() {
    app.innerHTML = '<div class="loading">Loading signal log…</div>'; const mine = pageNo;
    let L = null, lost = false;
    try { const r = await fetch('data/signals.json', { cache: 'no-cache' }); if (r.ok) L = fixLedger(await r.json()); else lost = r.status !== 404; } catch { lost = true; }
    await uniReady;
    if (mine !== pageNo) return; // the reader moved to another page while the log was loading: do not draw over it
    if (lost && clearOn()) { app.innerHTML = '<div class="about"><h1>Performance</h1><div class="note warn"><b>Unavailable right now.</b> The signal log could not be read, so no figure is shown. Nothing has been lost: the log is stored with the site. Reload the page to try again.</div></div>'; return; }
    if (!L || !Array.isArray(L.sig) || !L.sig.length) {
      app.innerHTML = `<div class="about"><h1>Signal performance record</h1><div class="note warn"><b>No signals logged yet.</b> Tracking starts at the next 3:45 PM IST refresh. From then on every bullish and bearish setup is recorded with its date and closing price, and its returns after 1 day, 1 week and 1 month are filled in as the days pass.</div></div>`;
      return;
    }
    const PCT = pctOn() ? await pctLoad() : null; if (mine !== pageNo) return;
    if (PCT && PCT[0].wants(hashParts().q)) { await emaSigLoad(); const C = await pctParts(PCT, L.sig, emaSig.sig || []); if (mine !== pageNo) return; await PCT[0].mount({ ...C, app, q: hashParts().q, lastSession, isCurrent: () => mine === pageNo }); return; }
    const med = (a) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
    const stat = (rows, key) => { const v = rows.map((r) => r[key]).filter(ok); const w = v.filter((x) => x > 0), l = v.filter((x) => x <= 0), sum = (a) => a.reduce((x, y) => x + y, 0);
      return { n: v.length, win: v.length ? w.length / v.length : null, avg: v.length ? sum(v) / v.length : null, med: med(v), aw: w.length ? sum(w) / w.length : null, al: l.length ? sum(l) / l.length : null, pf: l.length && sum(l) < 0 ? sum(w) / -sum(l) : null }; };
    const MINN = 30; // below this many finished observations a percentage is noise
    const HZ = [['r1', '1 day'], ['r5', '1 week'], ['r21', '1 month']];
    // How a record entered the log. The three origins are mutually exclusive: start cohort (already in the state when tracking began),
    // re-count (a fresh count logged for an idea that was already open) and new (everything else).
    const originOf = (r) => (r.i ? 'start' : r.rc ? 'recount' : 'new');
    const ORG = [['new', 'New signals'], ['start', 'Start cohort'], ['recount', 'Re-counts'], ['', 'All origins']], SIDE = [['bull', 'Bullish (cash investor view)'], ['bear', 'Bearish (research only)'], ['', 'Both directions']];
    const inScope = (r) => (!perf.origin || originOf(r) === perf.origin) && (!perf.side || (perf.side === 'bull' ? r.sd === 1 : r.sd === -1));
    let aOf = () => null; const chk = (r) => (perf.checked ? aOf(r) : null); // the second reading of a record (public/assess.mjs); null = not loaded or switched off
    const base = () => L.sig.filter((r) => inScope(r) && (perf.checked && aOf(r) ? aOf(r).include : !perf.noFlag || !r.mq));
    const oOf = (r) => { const a = chk(r); return a ? a.o : r.o || (r.t1 == null || r.inv == null ? 'Z' : 'P'); }, lvOf = (r, k) => { const a = chk(r); return a && a.level === 'restated' ? a[k] : r[k]; };
    const nFlag = L.sig.filter((r) => r.mq).length;
    const nInit = L.sig.filter((r) => r.i).length;
    const mat = (st, N) => `<span class="pf-mat">measured ${st.n.toLocaleString('en-IN')} of ${N.toLocaleString('en-IN')} · ${(N - st.n).toLocaleString('en-IN')} pending</span>`;
    const cell = (st, N) => (!st.n ? `<b class="dim">Pending</b><span>No signal is old enough yet</span>${mat(st, N)}`
      : st.n < MINN ? `<b class="dim" style="font-size:14px">Insufficient sample</b><span>only ${st.n} signal${st.n > 1 ? 's' : ''}: not statistically meaningful</span>${mat(st, N)}`
      : `<b class="${st.win >= 0.5 ? 'pos' : 'neg'}">${pct(st.win, 0)}</b><span>share with a gain · n = ${st.n.toLocaleString('en-IN')}</span>${mat(st, N)}<span>expectancy ${spct(st.avg)} · median ${spct(st.med)}</span><span>avg win ${spct(st.aw)} · avg loss ${spct(st.al)}${ok(st.pf) ? ' · profit factor ' + num(st.pf, 2) : ''}</span>`);
    const CFN = { H: 'High', M: 'Medium', L: 'Low' };
    const pc = (v) => (ok(v) ? +(v * 100).toFixed(8) : null); // percent as a number; 8 decimals removes binary noise so 10% is exactly 10
    const SIGNED = 'Signed by signal direction: after a bearish signal a fall in price is a gain. Enter 10 to mean 10%. A return that is still pending never matches a number.';
    // The provider's daily candles do not contain this signal's own session, so its price was never followed. A stored 0 there is not a return.
    const noFollow = (r) => r.n === 0 && r.ld === r.d && r.d < (closeDay() || '');
    const retF = (key, label, sess) => ({ label, type: 'num', unit: '%', group: 'Returns', eg: '10', missing: 'Pending', get: (r) => pc(r[key]), help: (sess ? sess + ' after the signal date. ' : '') + SIGNED });
    const F = {
      s: { label: 'Stock', type: 'text', group: 'Signal', get: (r) => r.s, alt: (r) => (uniMap.get(r.s) || {}).n, eg: 'TCS' },
      dir: { label: 'Signal direction', type: 'cat', group: 'Signal', options: [['1', 'Bullish'], ['-1', 'Bearish']], get: (r) => r.sd, help: 'Bullish covers both “developing” and “confirmed” setups. Use the Setup field to separate them.' },
      k: { label: 'Setup', type: 'cat', group: 'Signal', options: Object.entries(PK).map(([k, [n]]) => [k, n]), get: (r) => r.k },
      d: { label: 'Signal date', type: 'date', group: 'Signal', get: (r) => r.d, sessions: (r) => r.n ?? 0 },
      tf: { label: 'Driving chart', type: 'cat', group: 'Signal', options: [['D', 'Daily'], ['W', 'Weekly'], ['M', 'Monthly'], ['', 'Not recorded']], get: (r) => r.tf || '' },
      mcs: { label: 'MCap at signal', type: 'num', unit: '₹ Cr', group: 'Size', eg: '5,000', defOp: 'ge', missing: 'Not recorded', get: (r) => (ok(r.mc) ? r.mc : null), help: 'Market cap stored on the signal day, in ₹ crore. Older signals did not store it; they are “Not recorded” and are never filled in from today’s value.', presets: [['5,000 and above', { op: 'ge', a: 5000 }], ['1,000 to under 5,000', { op: 'between', a: 1000, b: 4999.99 }], ['Under 1,000', { op: 'lt', a: 1000 }], ['Not recorded', { op: 'missing' }]] },
      mcn: { label: 'Current MCap', type: 'num', unit: '₹ Cr', group: 'Size', eg: '5,000', defOp: 'ge', missing: 'Unavailable', get: (r) => { const m = (uniMap.get(r.s) || {}).mc; return ok(m) ? m : null; }, help: 'Today’s market cap, not the value on the signal day.' },
      r1: retF('r1', '1 day return', '1 trading session'), r5: retF('r5', '1 week return', '5 trading sessions'), r21: retF('r21', '1 month return', '21 trading sessions'), rl: { ...retF('rl', 'Since signal', ''), missing: 'Unavailable', get: (r) => { const a = aOf(r); return a ? pc(a.rl) : noFollow(r) ? null : pc(r.rl); } },
      raw: { label: 'Raw price change', type: 'num', unit: '%', group: 'Returns', eg: '-12', missing: 'Pending', get: (r) => { const a = aOf(r); return a ? (ok(a.rl) ? pc(a.rl * (r.sd || 1)) : null) : ok(r.rl) && !noFollow(r) ? pc(r.rl * (r.sd || 1)) : null; }, help: 'Plain change in the share price since the signal, not adjusted for direction. A fall from 100 to 88 is −12 here and +12 in “Since signal” for a bearish signal.' },
      n: { label: 'Sessions elapsed', type: 'num', group: 'Signal', eg: '21', get: (r) => r.n ?? 0 },
      p: { label: 'Entry price', type: 'num', unit: '₹', group: 'Prices', eg: '500', get: (r) => (ok(r.p) ? r.p : null) },
      pn: { label: 'Latest price', type: 'num', unit: '₹', group: 'Prices', eg: '500', missing: 'Unavailable', get: (r) => { const v = (uniMap.get(r.s) || {}).p; return ok(v) ? v : null; } },
      sc: { label: 'Score at signal', type: 'num', group: 'At signal', eg: '75', defOp: 'ge', missing: 'Not recorded', get: (r) => (ok(r.sc) ? r.sc : null) },
      pf: { label: 'Company earnings at signal', type: 'cat', group: 'At signal', options: Object.entries(WFProfit.CATS).map(([k, c]) => [k, c[0]]).concat([['x', 'Not recorded']]), get: (r) => r.pf || 'x', help: 'The earnings category on the day the signal was logged. Recorded from the first refresh after 24 Dec 2026; older signals read Not recorded and are never filled in from today\'s figures.' },
      cf: { label: 'Confidence at signal', type: 'cat', group: 'At signal', options: [['H', 'High'], ['M', 'Medium'], ['L', 'Low'], ['x', 'Not recorded']], get: (r) => r.cf || 'x' },
      out: { label: 'Outcome', type: 'cat', group: 'Result', options: [['T', 'Target 1 reached first'], ['I', 'Invalidation hit first'], ['P', 'Open (neither yet)'], ['Z', 'No levels'], ['U', 'Cannot be scored']], get: oOf },
      mq: { label: 'Data flag', type: 'cat', group: 'Signal', options: [['1', 'Monthly input was weekly candles'], ['0', 'No known issue']], get: (r) => (r.mq ? '1' : '0'), help: 'Signals logged before the 22 Dec 2026 fix for stocks whose monthly chart was really weekly candles. They are kept, only marked.' },
      life: { label: 'Lifecycle', type: 'cat', group: 'Result', options: [['a', 'Setup still active'], ['e', 'Setup ended']], get: (r) => (r.x ? 'e' : 'a') },
    };
    const P3 = clearOn() ? await import('./v3/perf.mjs').catch((e) => { console.warn('performance view:', e); return null; }) : null; if (mine !== pageNo) return; if (P3) { await emaSigLoad(); if (mine !== pageNo) return; P3.adopt(hashParts().q, perf); }
    const vcpM = P3 && vcpOn() ? await vcpResults() : null, facts = P3 && ((window.WFSwitch || {}).signalFacts || vcpM) ? await sigFacts() : null; if (mine !== pageNo) return;
    const COLS = [['s', 'Stock'], ['dir', 'Direction'], ['k', 'Setup'], ['d', 'Signal date'], ['mcs', 'MCap at signal', 1], ['mcn', 'Current MCap', 1], ['p', 'Entry price', 1], ['pn', 'Latest price', 1], ['r1', '1 day', 1], ['r5', '1 week', 1], ['r21', '1 month', 1], ['rl', 'Since signal', 1], ['raw', 'Raw change', 1], ['n', 'Sessions', 1], ['tf', 'Chart'], ['sc', 'Score', 1], ['cf', 'Confidence'], ['out', 'Outcome'], ['life', 'Lifecycle'], ['mq', 'Data flag']];
    let DEF_COLS = ['s', 'dir', 'd', 'mcs', 'r21', 'rl', 'out'];
    if (P3) { // Signal history in the second presentation: levels, and one return column whose period the reader chooses
      perf.retK = perf.retK || 'rl'; const lev = (key, label) => ({ label, type: 'num', unit: '₹', group: 'Prices', eg: '500', missing: 'No usable level', get: (r) => (ok(r[key]) ? r[key] : null) }); Object.assign(F, { t1: { ...lev('t1', 'Target'), get: (r) => { const v = lvOf(r, 't1'); return ok(v) ? v : null; } }, inv: { ...lev('inv', 'Wave invalidation'), get: (r) => { const v = lvOf(r, 'inv'); return ok(v) ? v : null; } }, ret: { ...F.rl, label: 'Return shown', get: (r) => F[perf.retK].get(r) } });
      F.p.label = 'Reference price'; F.pn.label = 'Last price'; const T = Object.fromEntries(COLS.map((x) => [x[0], x])); T.p[1] = 'Reference'; T.pn[1] = 'Last price'; COLS.splice(0, COLS.length, ...['s', 'd', 'k', 'dir', 'p', '+t1', '+inv', 'pn', 'out', '+ret', 'mcs', 'mcn', 'r1', 'r5', 'r21', 'rl', 'raw', 'n', 'tf', 'sc', 'cf', 'life', 'mq'].map((k) => ({ '+t1': ['t1', 'Target', 1], '+inv': ['inv', 'Invalidation', 1], '+ret': ['ret', 'Return', 1] }[k] || T[k]))); DEF_COLS = ['s', 'd', 'k', 'dir', 'p', 't1', 'inv', 'pn', 'out', 'ret']; }
    const A0 = P3 ? await second() : null; if (mine !== pageNo) return; if (A0) { A0.learn(L); }
    const AS = A0 && { ...A0, of: (r, ema) => A0.of(r, ema, ema ? emaSig.asOf || L.asOf : L.asOf) };
    if (!AS) perf.checked = undefined; else { aOf = (r) => AS.of(r, false);
      Object.assign(F, { fu: { label: 'Price followed', type: 'cat', group: 'Result', options: Object.entries(AS.FOLLOW), get: (r) => aOf(r).follow }, thru: { label: 'Evaluated to', type: 'date', group: 'Result', get: (r) => aOf(r).thru, sessions: () => 0 }, lev: { label: 'Level check', type: 'cat', group: 'Result', options: Object.entries(AS.LEVEL), get: (r) => aOf(r).level } }); COLS.push(['fu', 'Followed'], ['thru', 'Evaluated to'], ['lev', 'Level check']); }
    if (!perf.cf) { perf.cf = {}; perf.csort = null; perf.cols = [store.get('pfCols')].map((v) => (Array.isArray(v) ? v : DEF_COLS))[0].filter((k) => F[k]); if (!perf.cols.includes('s')) perf.cols.unshift('s'); }
    const cfg = { fields: F, state: perf.cf, sort: perf.csort, noun: 'signals', rows: () => base(), onChange: () => { perf.page = 0; draw(); }, onSort: () => { perf.csort = cfg.sort; draw(); } };
    const rcell = (v) => (v == null ? '<span class="dim">pending</span>' : `<span class="${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${(v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(Math.abs(Math.abs(v) - Math.round(Math.abs(v))) < 0.05 && Math.abs(v) !== Math.round(Math.abs(v)) ? 2 : 1)}%</span>`);
    const NR = '<span class="dim">Not recorded</span>';
    const CELL = {
      s: (r) => `${r.mq ? '<span class="t-watch" title="Data flag: logged when this stock’s monthly chart was really weekly candles" aria-label="Data flag">⚑ </span>' : ''}<span class="sym">${esc(r.s)}</span><span class="nm" title="${esc((uniMap.get(r.s) || {}).n || '')}">${esc(((uniMap.get(r.s) || {}).n || '').slice(0, 26))}</span>`,
      dir: (r) => (r.sd === 1 ? '<span class="pos">▲ Bullish</span>' : '<span class="neg">▼ Bearish</span>'),
      k: (r) => `${toneBadge(PK[r.k][0], PK[r.k][1])}${r.i ? ' <span class="dim small" title="Already in this state when tracking began, so the real start of the setup is earlier">start cohort</span>' : ''}${r.rc ? ' <span class="dim small" title="The earlier count was invalidated, so the waves were re-counted and logged again with new levels">re-count</span>' : ''}`,
      d: (r) => `<span class="muted">${esc(r.d)}</span>`, tf: (r) => ({ D: 'Daily', W: 'Weekly', M: 'Monthly' }[r.tf] || NR),
      mcs: (r) => (ok(r.mc) ? Math.round(r.mc).toLocaleString('en-IN') : NR), mcn: (r) => { const m = F.mcn.get(r); return m == null ? '<span class="dim">Unavailable</span>' : Math.round(m).toLocaleString('en-IN'); },
      p: (r) => fmt(r.p), pn: (r) => (F.pn.get(r) == null ? '<span class="dim">Unavailable</span>' : fmt(F.pn.get(r))),
      r1: (r) => rcell(F.r1.get(r)), r5: (r) => rcell(F.r5.get(r)), r21: (r) => rcell(F.r21.get(r)), rl: (r) => rcell(F.rl.get(r)), raw: (r) => rcell(F.raw.get(r)),
      n: (r) => String(r.n ?? 0),
      sc: (r) => (ok(r.sc) ? `<span class="qs q${r.sc >= 75 ? 4 : r.sc >= 55 ? 3 : r.sc >= 35 ? 2 : 1}" title="Setup score on the signal day${r.scp ? ': ' + WFS.PARTS.filter(([k]) => r.scp[k] != null).map(([k, l, m]) => `${l} ${r.scp[k]}/${m}`).join(', ') : ''}">${r.sc}</span>` : NR),
      cf: (r) => (r.cf ? CFN[r.cf] : NR),
      out: (r) => (chk(r) && ['Z', 'U'].includes(oOf(r)) ? `<span class="dim" title="${esc(AS.words(aOf(r)))}">${oOf(r) === 'U' ? 'Cannot be scored' : aOf(r).level === 'conflict' ? 'Levels not usable' : 'No levels'}</span>` : r.o === 'T' ? `<span class="pos">✓ Target 1 hit</span> <span class="dim small">${esc(r.od)}</span>` : r.o === 'I' ? `<span class="neg">✕ Invalidated</span> <span class="dim small">${esc(r.od)}</span>` : r.t1 == null ? '<span class="dim">No levels</span>' : '<span class="muted">Open</span>'),
      life: (r) => `<span class="muted small">${r.x ? 'Ended ' + esc(r.x) : 'Still active'}</span>`,
      mq: (r) => (r.mq ? '<span class="t-watch" title="Logged before the 22 Dec 2026 fix, when this stock’s monthly chart was really weekly candles">⚑ Monthly input was weekly</span>' : '<span class="dim">None</span>'),
    };
    const NL = '<span class="dim">None</span>'; if (P3) Object.assign(CELL, { t1: (r) => (F.t1.get(r) == null ? NL : fmt(F.t1.get(r))), inv: (r) => (F.inv.get(r) == null ? NL : fmt(F.inv.get(r))), fu: (r) => esc(AS.FOLLOW[aOf(r).follow]), thru: (r) => `<span class="muted">${esc(aOf(r).thru || '')}</span>`, lev: (r) => esc(AS.LEVEL[aOf(r).level]), rl: (r) => (F.rl.get(r) == null && aOf(r) ? `<span class="dim">${esc(AS.SHORT[aOf(r).follow])}</span>` : rcell(F.rl.get(r))), ret: (r) => `${perf.retK === 'rl' ? CELL.rl(r) : rcell(F.ret.get(r))}<small class="dim" style="display:block">${perf.retK === 'rl' ? (F.rl.get(r) == null ? '' : aOf(r) ? (aOf(r).how === 'prices' ? 'from the two prices, ' : 'to ') + esc(aOf(r).pxD || aOf(r).thru || '') : 'to ' + esc(r.ld || L.asOf || '')) : 'after ' + HZ.find(([k]) => k === perf.retK)[1]}</small>` });
    let v3 = null; const draw = () => {
      const all = base(); if (v3) v3.changed();
      { // accounting: the parts must add up to the whole, in full view
        const by = (f) => all.filter(f).length, kinds = Object.entries(PK).map(([k, [name]]) => [name, by((r) => r.k === k)]), T = by((r) => oOf(r) === 'T'), I = by((r) => oOf(r) === 'I'), O = by((r) => oOf(r) === 'P'), Z = by((r) => oOf(r) === 'Z'), Q = by((r) => oOf(r) === 'U');
        const ksum = kinds.reduce((m, x) => m + x[1], 0), okk = ksum === all.length && T + I + O + Z + Q === all.length, nn = (v) => v.toLocaleString('en-IN');
        const fresh = by((r) => originOf(r) === 'new'), st0 = by((r) => originOf(r) === 'start'), rc = by((r) => originOf(r) === 'recount'), sess = Math.max(0, ...all.map((r) => r.n || 0));
        $('#pf-acct').innerHTML = `<b>${nn(all.length)} signals</b> on ${nn(new Set(all.map((r) => r.s)).size)} stocks across ${nn(new Set(all.map((r) => r.d)).size)} signal dates, prices to the close of ${esc(L.asOf || '—')} = ${kinds.map(([n2, v]) => `${nn(v)} ${esc(n2.toLowerCase())}`).join(' + ')}. <b>Outcomes:</b> ${nn(T)} target first + ${nn(I)} invalidated first + ${nn(O)} open + ${nn(Z)} without usable levels${Q ? ` + ${nn(Q)} that cannot be scored` : ''} = ${nn(T + I + O + Z + Q)}. ${T + I ? `Resolved: ${nn(T + I)}; target first in ${pct(T / (T + I), 1)} of the resolved, with ${pct((O) / Math.max(1, T + I + O), 0)} of the signals that have levels still open.` : ''} <b>How they entered the log:</b> ${nn(fresh)} new signals + ${nn(st0)} start cohort + ${nn(rc)} re-counts = ${nn(fresh + st0 + rc)}. <b>In this view:</b> ${nn(all.length)} signals on ${nn(new Set(all.map((r) => r.s)).size)} different stocks, logged on ${nn(new Set(all.map((r) => r.d)).size)} different dates.${perf.origin || perf.side || perf.noFlag || perf.checked ? ` <b>Left out by the scope controls:</b> ${nn(L.sig.length - all.length)} of ${nn(L.sig.length)} records (${[perf.origin ? 'origin is not ' + (ORG.find(([v]) => v === perf.origin) || [])[1].toLowerCase() : '', perf.side ? 'direction is not ' + (perf.side === 'bull' ? 'bullish' : 'bearish') : '', perf.checked ? 'input quality' : perf.noFlag ? 'flagged data' : ''].filter(Boolean).join('; ')}).` : ''} ${okk ? '<span class="pos">The parts add up.</span>' : '<b class="neg">The parts do not add up: report this.</b>'}
          <span class="dim">The oldest signal is ${sess} trading session${sess === 1 ? '' : 's'} old, so this is a short forward log, not evidence that the method works. Fixed-horizon returns, the target-first count and what a trader could really have executed are three different things; only the first two are measured here.</span>`;
      }
      $('#pf-sum').innerHTML = Object.entries(PK).map(([k, [name, tone]]) => {
        const rows = all.filter((r) => r.k === k), t = rows.filter((r) => oOf(r) === 'T').length, iv = rows.filter((r) => oOf(r) === 'I').length;
        return `<div class="card pfcard v-${tone}">
          <div class="pf-h">${toneBadge(name, tone)}<span class="muted">${rows.length.toLocaleString('en-IN')} signals logged</span></div>
          <div class="pf-g">${HZ.map(([key, lab]) => `<div><em>After ${lab}</em>${cell(stat(rows, key), rows.length)}</div>`).join('')}</div>
          ${(() => { const open = rows.filter((r) => oOf(r) === 'P').length, nol = rows.filter((r) => ['Z', 'U'].includes(oOf(r))).length, lev = t + iv + open;
            return `<div class="pf-o small muted">Outcome of the ${lev.toLocaleString('en-IN')} signals that have levels: target 1 first <b class="pos">${t.toLocaleString('en-IN')}</b> · invalidation first <b class="neg">${iv.toLocaleString('en-IN')}</b> · still open <b>${open.toLocaleString('en-IN')}</b>${lev ? ` (${pct(open / lev, 0)} of them)` : ''}${nol ? ` · ${nol.toLocaleString('en-IN')} more have no usable levels or cannot be scored` : ''}.${t + iv ? ` Among the <b>${(t + iv).toLocaleString('en-IN')} resolved</b>, target came first in <b>${pct(t / (t + iv), 1)}</b> (${t.toLocaleString('en-IN')} of ${(t + iv).toLocaleString('en-IN')}). This is not a profit figure: it ignores how far price moved, entry and exit prices, costs, and every signal that is still open.` : ''}</div>`; })()}
        </div>`;
      }).join('');
      const rows = CF.core.apply(all, F, perf.cf);
      cfg.sort = perf.csort;
      if (cfg.sort && F[cfg.sort.key]) { const g = F[cfg.sort.key].get, dir = cfg.sort.asc ? 1 : -1; rows.sort((a, b) => { const va = g(a), vb = g(b), na = va == null || va === '', nb = vb == null || vb === ''; if (na && nb) return 0; if (na) return 1; if (nb) return -1; return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir || a.s.localeCompare(b.s); }); }
      else rows.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.s.localeCompare(b.s)));
      const pages = Math.max(1, Math.ceil(rows.length / perf.per)); perf.page = Math.min(perf.page, pages - 1);
      const vis = COLS.filter(([k]) => perf.cols.includes(k)), from = perf.page * perf.per, shown = rows.slice(from, from + perf.per);
      $('#pf-head').innerHTML = vis.map(([k, t, n], i) => CF.th(cfg, k, t, { num: n, fx: i === 0 })).join('');
      const active = Object.keys(perf.cf), hid = active.filter((k) => !perf.cols.includes(k));
      $('#pf-rows').innerHTML = shown.map((r) => `<tr data-s="${esc(r.s)}" tabindex="0">${vis.map(([k, t, n], i) => `<td class="${n ? 'n' : ''} ${i === 0 ? 'fx' : ''}">${CELL[k](r)}</td>`).join('')}</tr>`).join('')
        || `<tr><td colspan="${vis.length}" class="muted" style="padding:22px">No signals match ${active.length ? 'these filters together. Remove one of them in the row above, or use “Clear filters”.' : 'yet.'}</td></tr>`;
      $$('#pf-rows tr[data-s]').forEach((tr) => { tr.addEventListener('click', () => go(tr.dataset.s)); tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(tr.dataset.s); }); });
      $('#pf-chips').innerHTML = CF.chips(cfg) + (hid.length ? `<span class="dim small">${hid.length} filter${hid.length > 1 ? 's are' : ' is'} on a hidden column: ${hid.map((k) => esc(F[k].label)).join(', ')}</span>` : '');
      $('#pf-fbtn').innerHTML = `${CF.ICON.funnel} Filters (${active.length})`;
      const sel = active.some((k) => ['out', 'r1', 'r5', 'r21', 'rl', 'raw', 'ret'].includes(k));
      { let n = $('#pf-lq'); if (!n) { n = document.createElement('div'); n.id = 'pf-lq'; n.className = 'note'; $('#pf-sum').after(n); } const b = L.levelFix || { n: 0 }; n.hidden = !b.n;
        n.innerHTML = `<b>Correction, 23 Dec 2026.</b> ${b.n.toLocaleString('en-IN')} logged signals carried a first target that is not a possible price (zero or negative). Their records are kept as published, but they are now counted with the signals that have no levels: before the correction ${b.I} of them were counted as invalidation first, ${b.T} as target first and ${b.open} as still open. Returns after 1 day, 1 week and 1 month are unaffected.`; }
      $('#pf-count').innerHTML = `<b>${rows.length.toLocaleString('en-IN')}</b> matching signals on <b>${new Set(rows.map((r) => r.s)).size.toLocaleString('en-IN')}</b> stocks${Object.keys(perf.cf).length ? `, ${rows.filter((r) => r.mq).length.toLocaleString('en-IN')} of them flagged, ${(all.length - rows.length).toLocaleString('en-IN')} left out by the filters` : ''}${rows.length ? `, showing ${(from + 1).toLocaleString('en-IN')} to ${(from + shown.length).toLocaleString('en-IN')}` : ''} · ${all.length.toLocaleString('en-IN')} in the log${perf.origin || perf.side ? ' in this view' : ''}${perf.checked ? ' (quality-checked)' : perf.noFlag ? ' (flagged signals left out)' : ''}`; { const x = $('#pf-nf'); if (x) x.textContent = L.sig.filter((r) => inScope(r) && r.mq).length.toLocaleString('en-IN'); if (AS) $$('#pf-origin option').forEach((op) => { const n = L.sig.filter((r) => (!op.value || originOf(r) === op.value) && (!perf.side || (perf.side === 'bull') === (r.sd === 1)) && (perf.checked ? aOf(r).include : !perf.noFlag || !r.mq)).length; op.textContent = `${ORG.find(([v]) => v === op.value)[1]} (${n.toLocaleString('en-IN')})`; }); }
      { const RET = ['r1', 'r5', 'r21', 'rl', 'raw', 'ret'].filter((k) => perf.cf[k]), parts = RET.map((k) => { const rest = Object.assign({}, perf.cf); delete rest[k]; const pool = CF.core.apply(all, F, rest), pend = pool.filter((r) => F[k].get(r) == null).length, hit = CF.core.apply(pool, { [k]: F[k] }, { [k]: perf.cf[k] }).length; return `${esc(F[k].label)}: <b>${hit.toLocaleString('en-IN')} measured</b> match${hit === 1 ? 'es' : ''}, ${(pool.length - pend - hit).toLocaleString('en-IN')} measured do not, <b>${pend.toLocaleString('en-IN')} pending</b> (too young to have this figure; never counted as zero)`; });
        const el = $('#pf-pend'); if (el) { el.hidden = !parts.length; el.innerHTML = parts.length ? 'Of the signals matching your other filters — ' + parts.join(' · ') + '.' : ''; } }
      $('#pf-bias').hidden = !sel;
      $('#pf-pg').textContent = `Page ${perf.page + 1} of ${pages}`; $('#pf-prev').disabled = perf.page === 0; $('#pf-next').disabled = perf.page >= pages - 1;
      perf._rows = rows;
    };
    app.innerHTML = `
      <div class="hbar"><h1>Signal performance record</h1>
        <button class="hbtn" id="pf-jump" type="button">Jump to signal log ↓</button>
        <label class="hsort show" title="How the record entered the log. The three origins never overlap.">Origin <select id="pf-origin">${ORG.map(([v, t]) => `<option value="${v}" ${v === perf.origin ? 'selected' : ''}>${t} (${L.sig.filter((r) => !v || originOf(r) === v).length.toLocaleString('en-IN')})</option>`).join('')}</select></label>
        <label class="hsort show">Direction <select id="pf-side">${SIDE.map(([v, t]) => `<option value="${v}" ${v === perf.side ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <button class="hbtn" id="pf-all" type="button" title="Every logged record as published, with no origin, direction or quality filter">All records</button>
        ${nFlag ? `<label class="hsort chk show" title="Signals logged before the 22 Dec 2026 fix for stocks whose monthly chart was really weekly candles"><input type="checkbox" id="pf-noflag" ${perf.noFlag ? 'checked' : ''}> Leave out <span id="pf-nf">${L.sig.filter((r) => inScope(r) && r.mq).length.toLocaleString('en-IN')}</span> flagged signals</label>` : ''}
        <span class="sp"></span></div>
      <p class="muted small" style="margin:0 0 12px">Tracking began <b>${esc(L.started)}</b>. Prices up to the close of <b>${esc(L.asOf || '—')}</b>. A signal is logged on the day a stock’s research status first becomes one of the three below, at that day’s closing price. Returns are signed by direction: a bearish signal counts as a gain when the price falls. The percentage shown is the share of signals with a gain at that point, always with its sample size. ${nInit ? `${nInit.toLocaleString('en-IN')} stocks were already in a setup on the first day (marked “start cohort”); their setups began earlier, so judge the method mainly on new signals.` : ''} When price breaks a signal’s invalidation level, the waves are re-counted: the stock’s status changes, or if it stays the same it is logged again with the new levels (marked “re-count”).</p>
      ${L.sig.filter((r) => ok(r.r21)).length < MINN ? '<div class="note warn"><b>Insufficient sample size — performance is not statistically meaningful.</b> Fewer than ' + MINN + ' signals have a full month of history. Read the numbers below as a log, not as proof that the method works.</div>' : ''}
      <div class="tbar" style="margin:0 0 6px"><div class="seg" id="pf-view" role="group" aria-label="Performance view">${PFV.map(([v, t]) => `<button type="button" data-pfv="${v}" aria-pressed="${perf.view === v}" class="${perf.view === v ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <p class="muted small" id="pf-view-d" style="margin:0 0 12px"></p>
      <div data-pv="rank"><div id="pf-fwd"></div><div id="pf-rank"></div></div>
      <div data-pv="sig"><div class="note" id="pf-recon" style="margin-bottom:12px"></div>
      <h2 class="cohh">Summary <small class="muted" style="font-weight:400">follows the Origin and Direction controls above; not changed by the column filters in the signal log below</small></h2>
      <div class="note" id="pf-acct" style="margin-bottom:12px"></div>
      <div class="pfsum" id="pf-sum"></div>
      <div id="pf-exit"></div>
      <div id="pf-books"></div>
      <div id="pf-coh"></div>
      <div id="pf-rev"></div></div>
      <div data-pv="log">
      ${(() => { const lg = (L.log || []).slice(-12).reverse(), WHY = { 'opened-and-closed-same-date': 'opened and closed on the same data date', 'rejoined-to-earlier-signal': 'joined back to the earlier signal of the same setup', 'exact-duplicate': 'exact duplicate', 'replaced-by-same-date-record': 'replaced by another record of the same data date' };
        return `<details class="note" style="margin-bottom:12px" id="pf-chg"><summary><b>Ledger change log</b> <span class="dim small">what each refresh added, removed or restated</span></summary>
        ${lg.length ? `<div class="tablewrap flat" style="margin-top:8px"><table class="scr coh"><thead><tr><th>Refresh (IST)</th><th>Closes to</th><th class="n">Total</th><th class="n">Added</th><th class="n">Removed</th><th class="n">Setups ended</th><th class="n">Re-counts</th><th class="n">Flagged</th><th class="n">Rebased (split or bonus)</th><th>Removed because</th></tr></thead><tbody>${lg.map((e) => { const w = {}; (e.removedIds || []).forEach((x) => { w[x.why] = (w[x.why] || 0) + 1; });
          return `<tr><td class="muted">${esc(dt(e.at, true))}${e.reruns ? ` <span class="dim small">+${e.reruns} re-run${e.reruns > 1 ? 's' : ''}, no change</span>` : ''}</td><td class="muted">${esc(e.asOf || '—')}</td><td class="n">${(e.total || 0).toLocaleString('en-IN')}</td><td class="n">${e.added}</td><td class="n">${e.removed}</td><td class="n">${e.closed}</td><td class="n">${e.recount}</td><td class="n">${e.flagged}</td><td class="n">${e.rebased}</td><td class="small">${Object.entries(w).map(([k, v]) => `${v} ${esc(WHY[k] || k)}`).join('; ') || '—'}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="small" style="margin:8px 0 0">The change log starts with the next full refresh. Until then, the only recorded restatement is the clean-up noted under “Engine changes” below.</p>'}
        <p class="small muted" style="margin:8px 0 0">A signal is identified by stock, data date and verdict. A refresh never edits the date, verdict or first levels of an existing signal. It can add signals, end a setup, re-count after an invalidation, and remove a record only for one of the reasons listed, each of which is written here with the signal’s identity. After a split or bonus the entry price and levels are rebased by the same factor and the price first logged is kept. Running the same refresh twice on the same data adds nothing.</p></details>`; })()}
      </div>
      <details class="note" style="margin-bottom:12px"><summary><b>Method and known biases</b> (read before trusting any number here)</summary>
        <ul class="ul" style="margin:8px 0 0">
        <li><b>Entry rule:</b> the closing price on the day a stock’s research status first becomes one of the three tracked states. The status is calculated after the close, so in practice you could only act at the next day’s open. Entry at the signal-day close is therefore slightly optimistic.</li>
        <li><b>Exit, stop and target rules:</b> none are simulated. Returns are measured at fixed points (1, 5 and 21 trading days). “Outcome” only records which was touched first, target 1 or invalidation.</li>
        <li><b>Costs, slippage, position sizing, drawdown:</b> not included and not calculated. Expectancy and profit factor are before all costs.</li>
        <li><b>Wrong monthly data before 22 Dec 2026:</b> for stocks listed after about 2017 the price feed sent weekly candles labelled as monthly, so the monthly reading repeated the weekly one. This was fixed on 22 Dec 2026. Signals logged before the fix for those stocks are kept and marked with ⚑ after the next full refresh (${nFlag.toLocaleString('en-IN')} marked so far); ${perf.checked === undefined ? 'you can leave them out with the tick box at the top' : 'the quality-checked view leaves them out and the original log keeps them'}.</li>
        <li><b>Look-ahead:</b> signals are logged forward, on the day they appear, and are never back-filled.</li>
        <li><b>Repainting:</b> wave counts are recalculated every day and swing points can move, so today’s chart may not match the count that produced an old signal. The log keeps the original date, price and levels.</li>
        <li><b>Engine changes:</b> the wave engine was rewritten several times between 14 and 18 Dec 2026. Signals from different engine versions are mixed. ${L.cleaned ? L.cleaned.removed.toLocaleString('en-IN') + ' duplicate or same-day records created by those rebuilds were removed on ' + esc(L.cleaned.on) + '.' : ''} New records carry the engine version.</li>
        <li><b>Survivorship:</b> the universe is today’s NSE list; a stock that is delisted or suspended drops out of future updates.</li>
        <li><b>Selection:</b> ${nInit.toLocaleString('en-IN')} “start cohort” records were already in a setup when tracking began, so their real start is unknown. Tick “New signals only” to leave them out.</li>
        <li><b>Sample:</b> tracking began ${esc(L.started)}. Any percentage with fewer than ${MINN} observations is hidden as an insufficient sample.</li>
        <li><b>Measured elsewhere on this page:</b> portfolio falls valued every day, limits on cash, sector and liquidity, and results by confidence, sector, size, liquidity and market regime are under “Signal analysis”. Sector and regime are stored only with signals logged from 29 Dec 2026, so older ones read “Not recorded”.</li></ul></details>
      <div data-pv="log"><h2 class="cohh" id="pf-log">Signal log</h2>
      <p class="muted small" style="margin:0 0 8px">“Score and confidence at signal” is the 0 to 100 setup score and the wave-count confidence as they stood on the day the signal was logged. They are stored once and never recalculated. Recording began with the 22 Dec 2026 refresh, so earlier signals show “Not recorded”; they are not back-filled, because today’s count may differ from the one that produced the signal. The score parts are explained on the <a href="#/top">Top setups</a> page.</p>
      <div class="tbar cf-bar" id="pf-tbar"><button class="btn sm" id="pf-fbtn" type="button" data-drawer aria-haspopup="dialog"></button>
        <details class="cf-cols" id="pf-colbox"><summary class="btn sm">Columns</summary><div class="cf-colp">${COLS.map(([k, t]) => `<label><input type="checkbox" value="${k}" ${perf.cols.includes(k) ? 'checked' : ''} ${k === 's' ? 'disabled' : ''}> ${esc(F[k].label)}</label>`).join('')}<button class="btn sm" type="button" id="pf-coldef">Restore default columns</button></div></details>
        <button class="btn sm" id="pf-csv" type="button" title="Download every matching signal as CSV, with the filters used">Download CSV</button>
        <span class="sp"></span><span id="pf-count" class="muted small"></span><button class="btn sm" id="pf-prev" aria-label="Previous page">‹ Prev</button><span id="pf-pg" class="muted small"></span><button class="btn sm" id="pf-next" aria-label="Next page">Next ›</button></div>
      <div id="pf-chips" class="cf-chiprow"></div>
      <div class="note" id="pf-pend" hidden></div>
      <div class="note warn" id="pf-bias" hidden><b>Retrospective view: matching signals only.</b> You are filtering by result, which was not knowable on the signal day, so this list is a selected group and cannot be used as a strategy or a win rate. It is not the method’s overall target-first share; that is in the Summary above, which always covers every logged signal.</div>
      <div class="tablewrap" id="pf-wrap" data-keep="1"><table class="scr cf-t"><thead><tr id="pf-head"></tr></thead><tbody id="pf-rows"></tbody></table></div>
      <div class="note">This is a record of what happened after each signal, not a forecast and not investment advice. 1 week means 5 trading days and 1 month means 21 trading days after the signal date, using daily closing prices. Costs, slippage and position sizing are not included. Outcome compares the first touch of target 1 or the invalidation level using daily highs and lows; if both are touched on the same day it is counted as invalidated. A signal stops updating about three months after it was logged.</div></div>`;
    const setView = (v, keep) => { perf.view = PFV.some(([k]) => k === v) ? v : 'sig'; if (!keep) store.set('pfView', perf.view);
      $$('#pf-view [data-pfv]').forEach((b) => { const on = b.dataset.pfv === perf.view; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
      $$('[data-pv]').forEach((d) => { d.hidden = perf.view !== 'all' && d.dataset.pv !== perf.view; });
      $('#pf-view-d').textContent = (PFV.find(([k]) => k === perf.view) || [])[2] || ''; try { fitTables(); } catch { /* layout helper */ } };
    $('#pf-view').addEventListener('click', (e) => { const b = e.target.closest('[data-pfv]'); if (b) setView(b.dataset.pfv); });
    if (!P3) setView(perf.view, true);
    { // one bridge from every record in the log down to the headline group, so two panels can never look like they disagree
      const nn = (v) => v.toLocaleString('en-IN'), A = L.sig, by = (f) => A.filter(f).length, lev = (r) => r.t1 != null && r.inv != null;
      const nw = by((r) => originOf(r) === 'new'), st0 = by((r) => originOf(r) === 'start'), rc = by((r) => originOf(r) === 'recount'), nb = A.filter((r) => originOf(r) === 'new' && r.sd === 1), nbl = nb.filter(lev), T = nb.filter((r) => r.o === 'T').length, I = nb.filter((r) => r.o === 'I').length;
      $('#pf-recon').innerHTML = `<b>Which signals each panel counts</b> (prices to the close of ${esc(L.asOf || '—')}).
        <div class="tablewrap flat" style="margin-top:8px"><table class="scr coh" id="pf-recon-t"><thead><tr><th>Population</th><th class="n">Records</th><th>Used by</th></tr></thead><tbody>
        <tr><td>Every record in the log</td><td class="n">${nn(A.length)}</td><td class="muted">“All records” button, original log; ${nn(nw)} new + ${nn(st0)} start cohort + ${nn(rc)} re-counts</td></tr>
        <tr><td>Every record that has levels (all origins, bullish and bearish)</td><td class="n">${nn(by(lev))}</td><td class="muted">“Reliability by cohort” tables below, which do not follow the Origin and Direction controls</td></tr>
        <tr><td>New bullish signals</td><td class="n">${nn(nb.length)}</td><td class="muted">${AS ? 'Original log view; the exit and recovery research' : 'Default Summary and default Signal log; the exit and recovery research'}</td></tr>
        <tr><td>New bullish signals that have levels</td><td class="n">${nn(nbl.length)}</td><td class="muted">${nn(nb.length - nbl.length)} have no usable levels and cannot be resolved</td></tr>
        ${AS ? (() => { const q = nb.map((r) => aOf(r)).filter((a) => a.include), t = q.filter((a) => a.o === 'T').length, d = t + q.filter((a) => a.o === 'I').length; return `<tr><td>New bullish, quality-checked</td><td class="n">${nn(q.length)}</td><td class="muted">Default Accuracy and Signal history. ${nn(nb.length - q.length)} left out for input quality; ${nn(t)} target first of ${nn(d)} resolved${d ? `, ${pct(t / d, 1)}` : ''}. The rows around this one count the original log</td></tr>`; })() : ''}
        <tr><td>New bullish, resolved</td><td class="n">${nn(T + I)}</td><td class="muted">${nn(T)} target first + ${nn(I)} invalidated first${T + I ? `; target first among resolved ${pct(T / (T + I), 1)}` : ''}</td></tr></tbody></table></div>
        <span class="dim small">The ranked Top 10, 25 and 50 lists are a different thing again: they are in the “Ranked portfolios” view and are never mixed into these counts.</span>`; }
    if (!P3) { perfCohorts(L); perfForward(); perfExit(); perfReview(); perfBooks(L); }
    else v3 = P3.mount({ app, L, E: emaSig.sig || [], perf, uniMap, universe, store, CF, EM, PK, esc, fmt, tag: toneBadge, getJson, fit: () => { try { fitTables(); } catch { /* layout helper */ } }, hash: () => hashParts().q, isCurrent: () => mine === pageNo, redraw: () => draw(), sessions: (a, b) => (window.WFCal && a && b ? window.WFCal.between(a, b).length : null), vcp: vcpM, vcpOn: vcpOn(), emaOk: !emaSig.lost, facts, assess: AS, lazy: { paper: () => perfForward(), coh: () => perfCohorts(L), exit: () => perfExit(), books: () => perfBooks(L), rev: () => perfReview() } });
    if (PCT) PCT[0].frame(app, hashParts().q, { store, asOf: L.asOf, sim: async (box) => { box.innerHTML = '<div class="loading">Loading…</div>'; const [C, X] = await Promise.all([pctParts(PCT, L.sig, emaSig.sig || []), getJson('data/exit-books.json')]); if (box.isConnected) await PCT[0].simBox(box, { ...C, bench: X && X.benchmark && X.benchmark.price }); } });
    CF.bind($('#pf-tbar'), cfg); CF.bind($('#pf-chips'), cfg); CF.bind($('#pf-wrap'), cfg);
    $('#pf-jump').addEventListener('click', () => { if (v3) return v3.toLog(); if (perf.view !== 'all' && perf.view !== 'log') setView('log'); const hop = () => { const el = $('#pf-log'); if (el) el.scrollIntoView({ block: 'start', behavior: 'instant' }); }; hop(); setTimeout(hop, 300); const fb = $('#pf-fbtn'); if (fb) fb.focus({ preventScroll: true }); }); // instant: on a phone the log is many screens down and a smooth scroll stopped short of it
    $('#pf-origin').addEventListener('change', (e) => { perf.origin = e.target.value; perf.page = 0; draw(); });
    $('#pf-side').addEventListener('change', (e) => { perf.side = e.target.value; perf.page = 0; draw(); });
    $('#pf-all').addEventListener('click', () => { perf.origin = ''; perf.side = ''; perf.noFlag = false; if (perf.checked) perf.checked = false; $('#pf-origin').value = ''; $('#pf-side').value = ''; if ($('#pf-noflag')) $('#pf-noflag').checked = false; perf.page = 0; draw(); });
    if ($('#pf-noflag')) $('#pf-noflag').addEventListener('change', (e) => { perf.noFlag = e.target.checked; perf.page = 0; draw(); });
    $('#pf-prev').addEventListener('click', () => { if (perf.page > 0) { perf.page--; draw(); } });
    $('#pf-next').addEventListener('click', () => { perf.page++; draw(); });
    const setCols = (c) => { perf.cols = COLS.map(([k]) => k).filter((k) => c.includes(k) || k === 's'); store.set('pfCols', perf.cols); $$('#pf-colbox input').forEach((i) => { i.checked = perf.cols.includes(i.value); }); draw(); };
    $('#pf-colbox').addEventListener('change', () => setCols($$('#pf-colbox input:checked').map((i) => i.value)));
    $('#pf-coldef').addEventListener('click', () => setCols(DEF_COLS));
    $('#pf-csv').addEventListener('click', () => {
      const qv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, num = (v) => (v == null ? '' : v);
      const active = Object.keys(perf.cf).map((k) => CF.core.describe(F[k], perf.cf[k]));
      const meta = [['WaveFolio signal log'], ['Strategy', 'NeoWave signals'], ['Prices to the close of', L.asOf || ''], ['Scope', ((ORG.find(([v]) => v === perf.origin) || [0, 'All origins'])[1] + ', ' + (SIDE.find(([v]) => v === perf.side) || [0, 'Both directions'])[1]) + (perf.noFlag && !perf.checked ? ', flagged signals left out' : '')], ...(AS ? [['Basis', perf.checked ? 'Quality-checked records. The original log is one click away on the page' : 'Original log, as published']] : []), ['Filters (all must hold)', active.length ? active.join(' AND ') : 'None'], ['Rows', (perf._rows || []).length],
        ['Units', 'Returns in percent, signed by signal direction (a fall after a bearish signal is positive). Raw change is the plain price change. Market cap in INR crore. Blank = pending, not recorded or unavailable; never zero.'], []];
      const head = ['Symbol', 'Direction', 'Setup', 'Signal date', 'Driving chart', 'MCap at signal (INR Cr)', 'Current MCap (INR Cr)', P3 ? 'Reference price (close on the signal day, not a trade)' : 'Entry price', 'Latest price', 'Return 1 day % (1 session)', 'Return 1 week % (5 sessions)', 'Return 1 month % (21 sessions)', 'Since signal %', 'Raw price change %', 'Sessions elapsed', 'Invalidation', 'Target 1', 'Outcome', 'Outcome date', 'Setup ended', 'Start cohort', 'Score at signal', 'Confidence at signal', 'Data flag', 'Company earnings at signal', ...(AS ? AS.CSVH : [])];
      const lines = (perf._rows || []).map((r) => [r.s, r.sd === 1 ? 'Bullish' : 'Bearish', PK[r.k][0], r.d, { D: 'Daily', W: 'Weekly', M: 'Monthly' }[r.tf] || '', num(F.mcs.get(r)), num(F.mcn.get(r)), r.p, num(F.pn.get(r)), num(F.r1.get(r)), num(F.r5.get(r)), num(F.r21.get(r)), num(F.rl.get(r)), num(F.raw.get(r)), r.n ?? 0, lvOf(r, 'inv'), lvOf(r, 't1'), { T: 'Target 1 hit', I: 'Invalidated', Z: 'No levels', P: 'Open', U: 'Cannot be scored' }[oOf(r)] || '', ['T', 'I'].includes(oOf(r)) ? r.od : '', r.x, r.i ? 'yes' : '', r.sc, CFN[r.cf] || '', r.mq ? 'Monthly input was weekly candles' : '', r.pf ? WFProfit.label(r.pf) : 'Not recorded', ...(AS ? AS.csvOf(aOf(r), perf.checked) : [])].map(qv).join(','));
      const csv = meta.map((m) => m.map(qv).join(',')).join('\n') + '\n' + head.map(qv).join(',') + '\n' + lines.join('\n');
      perf._csv = csv;
      const blob = new Blob(['\ufeff' + csv], { type: 'text/csv' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `wavefolio-neowave-signals-${L.asOf || new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    draw();
  }

  function aboutPage() {
    if (valOn()) valLoad().then((M) => { const z = $('#ab-value'); if (z) { z.innerHTML = M ? M.about : '<p>Could not be loaded just now.</p>'; if (hashParts().q.get('at') === 'value') atGo(); } });
    const atGo = () => { const k = hashParts().q.get('at'), e = k && document.getElementById('at-' + k); if (e) e.scrollIntoView({ block: 'start' }); }; setTimeout(atGo, 60);
    app.innerHTML = `<div class="about">
      <h1>Methodology</h1>
      <p class="muted">WaveFolio runs an automated NEoWave analysis in your browser on daily, weekly and monthly candles, using Glenn Neely’s rules plus the course method (faster-retracement start, two-stage confirmation, Ichimoku). It is a research aid, not investment advice, and it does not promise results.</p>
      <div class="tablewrap" id="ab-idx"><table class="src"><thead><tr><th>Question</th><th>Method and input</th><th>When something counts</th><th>Evidence so far</th></tr></thead><tbody>
      <tr><td><b><a href="#/about?at=engine" data-at="engine">Where is price in its wave pattern?</a></b><br><a href="#/top">Top setups</a></td><td>NEoWave rules, with classic Elliott as the fallback. Daily, weekly, monthly closes and swings</td><td>A setup counts when a rule-valid count points up or down. The target or the invalidation counts when price touches it, both ends included</td><td>Forward record since 15 Dec 2026, too short to judge. Not reviewed by an analyst</td></tr>
      <tr><td><b><a href="#/about?at=vcp" data-at="vcp">Is a base tightening, and has it broken out?</a></b><br><a href="#/vcp">VCP</a></td><td>Eight trend checks and shrinking pullbacks. Daily candles, 222 or more</td><td>Near: a close from 5% below the pivot up to the pivot. Breakout: a close above it, not on it. Volume confirms from 1.4 times the 50-session average, 1.4 included</td><td>${vcpOn() ? 'Forward record, see <a href="#/performance?tab=accuracy&s=vcp">VCP results</a> for its start and size' : 'Not tested here'}</td></tr>
      <tr><td><b><a href="#/about?at=ema" data-at="ema">Is price near its average?</a></b><br><a href="#/ema">EMA Radar</a></td><td>21, 50, 100 and 200-candle EMAs on three charts</td><td>Within the percentage or the ATR distance you set, either one, limit included</td><td>Forward record since 21 Dec 2026, too short to judge</td></tr>
      <tr><td><b><a href="#/about?at=patterns" data-at="patterns">Which shapes are on the chart?</a></b><br><a href="#/patterns">Pattern Radar</a></td><td>Lines, channels, wedges, curves and bands on completed candles</td><td>Only a close beyond the line plus its buffer is a break. A close exactly on the trigger sum is not</td><td>Experimental. The same rules draw shapes on random prices too</td></tr>
      ${pctOn() ? '<tr><td><b><a href="#/about?at=pct" data-at="pct">Did the price move as predicted?</a></b><br><a href="#/performance">Performance</a></td><td>Settled daily candles after each signal, from the signal day’s close</td><td>Your target touched before your stop, inside the days you allow. Limits included</td><td>Forward record since December 2026, too short to judge</td></tr>' : ''}${valOn() ? '<tr><td><b><a href="#/about?at=value" data-at="value">Is it cheaper than usual?</a></b><br><a href="#/value">Value Radar</a></td><td>Settled close and trailing earnings, against the company’s own past and its industry peers</td><td>Below: the current P/E is under the median it is compared with. A loss gives no P/E</td><td>Describes today. Not tested as a forecast</td></tr>' : ''}
      <tr><td><b><a href="#/about?at=fund" data-at="fund">How good are the reported figures?</a></b><br><a href="#/fundamentals">Fundamentals</a></td><td>Annual accounts and trailing earnings from the provider</td><td>PE of 3 or more, positive net worth, enough ratios</td><td>Describes the past. Not tested as a forecast here</td></tr></tbody></table></div>
      <h2>What is fact and what is inference</h2>
      <ul><li><span class="tag tag-fact">Observed</span> prices, swing highs and lows, reported financials.</li><li><span class="tag tag-calc">Calculated</span> ratios, moving averages, Ichimoku, retracement percentages, risk/reward.</li>
      <li><span class="tag tag-inf">Model inference</span> wave labels, pattern names, targets, confidence, research verdict.</li><li><span class="tag tag-user">Your assumption</span> your notes and alerts.</li></ul>
      <h2 id="at-engine">Wave engine</h2>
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
      <h2 id="at-vcp">VCP: trend, base, breakout and results</h2>
      <ul><li><b>Trend (Stage 2).</b> All eight checks on the <a href="#/vcp">VCP page</a> must pass. At least 222 daily candles are needed.</li><li><b>Base.</b> Two to six shrinking pullbacks with higher lows, or one tight range of 10% or less. The pivot is the high of the last pullback, the last low is its low.</li><li><b>Fresh breakout</b> on the scanner is a display filter: closed above the pivot within the last 10 sessions and still within 5% of it. A stock leaves that list when it moves on.</li>
      ${vcpOn() ? `<li><b>Results.</b> A daily job writes each new setup down once, with the pivot and last low of the evening before. The change after 1, 5, 10, 20 and 60 sessions is close against close, before costs. A stock leaving the scanner stays in the record. Setups that were already above their pivot when tracking began are kept apart. Nothing is filled in from before the start. <a href="#/performance?tab=accuracy&s=vcp">VCP results</a> · <a href="#/sources?at=vcp-job">Did the job run?</a></li><li><b>When the daily job adds a record.</b> After the 3:45 PM IST refresh, from settled closes. A day it missed is worked out later and marked “Added later”. A breakout that closes more than 5% above its pivot is recorded too, although the scanner’s Fresh list leaves it out.</li>` : '<li>There is no performance record of this method on the site yet.</li>'}
      <li>The VCP record feeds no wave count, score, ranking or paper portfolio.</li></ul>${valOn() ? '<h2 id="at-value">Value Radar: P/E against its past and its peers</h2><div id="ab-value"></div>' : ''}
      ${pctOn() ? `<h2 id="at-pct">Performance: your target, your stop, your days</h2>
      <p><b>Example, a ₹100 share, 5% target, 3% stop.</b> Bullish: the price must reach ₹105 before ₹97. Bearish: it must reach ₹95 before ₹103. If neither happens in the days you allow, the result is “Neither”.</p>
      <ul><li><b>Start.</b> The settled close of the signal day. That day itself does not count. Day 1 is the next trading day. No costs are taken off.</li>
      <li><b>First touch.</b> The opening price is looked at first, then the day’s high and low. A level that is touched exactly counts. If both lie inside one day, the order is unclear and the signal is in no rate.</li>
      <li><b>The rate.</b> Target first ÷ (target first + stop first + neither). Only signals whose full number of days has passed are in it, also when an early touch is already known. Otherwise quick touches would be counted before slow misses.</li>
      <li><b>Left outside.</b> Still waiting, order unclear, a missing day before the first touch, and a signal price that does not match the price history. Each has its own count and list. Signals whose monthly input was weekly candles are left out until you include them.</li>
      <li><b>Few signals.</b> Below 20 finished signals the counts are shown without a percentage.</li>
      <li><b>Returns over time</b> looks at the whole period and ignores the stop, so a signal can hit the stop first and still show a large move later.</li>
      <li><b>Simulated trades</b> are a separate measure: bought at the next open, target and stop counted from that price, worse prices after a gap, costs, whole shares. A bearish signal is never traded there.</li>
      <li><b>Not used:</b> wave targets, wave invalidations, EMA levels and VCP pivots. Those are counted in the <a href="#/performance?tab=accuracy">original studies</a>.</li></ul>
      <p>Daily candles come from Yahoo Finance and are kept from the day they are first read. Later corrections by the source are noted beside them. <a href="#/performance">Open Performance</a></p>` : ''}
      <h2 id="at-ema">EMA setups</h2><p>A setup is recorded when a stock bounces from, reclaims or breaks an average. Its target is twice its risk distance, and its invalidation is one ATR beyond the average, both fixed on the day. It has its own record and is never counted with wave signals.</p>
      <h2 id="at-patterns">Chart patterns</h2><p>Each shape has a line, a buffer and a trigger: line plus buffer upwards, line minus buffer downwards, moved to the next price step the exchange allows. A touch during the candle is an attempt, not a break. Volume there is compared with the median of 20 candles; VCP uses the average of 50 sessions, so the two figures differ.</p>
      <h2 id="at-fund">Fundamentals ranking</h2>
      <p>The <a href="#/fundamentals">Fundamentals</a> tab ranks companies with a trailing PE of 3 or more against each other on profitability, growth, financial strength, cash generation and valuation, and offers lenses based on published research (quality investing, the Piotroski strength test, Greenblatt's return-and-yield ranking, and studies of past multibaggers). The method, its sources and its limits are set out on that page.</p>
      <h2>Fundamental scorecard</h2>
      <p class="muted">Five dimensions (growth, profitability, balance sheet, cash flow, valuation). Each is the share of simple, visible checks that pass; the total is their plain average. Banks and lenders skip balance-sheet and cash-flow checks. Governance, earnings momentum and sector-relative strength are not scored because no verified source is connected.</p>
    </div>`;
  }

  // ---------- index ticker (top of every page) ----------
  // Follows the quote feed while the market is open. Charts and wave counts are separate and stay on settled closes.
  const tk = { q: [], at: null, session: false, timer: null, built: '' };
  // ---------- latest quotes: shown BESIDE the settled close, never instead of it ----------
  // One batched request for the symbols on screen, every 25 seconds while a session is scheduled. A quote fills its own
  // small element next to the close. It never changes a close, a filter, the order of a list, a count or an export, so a
  // row cannot move in or out of a list between two refreshes. Quotes are held only for rows on screen: there is no
  // universe-wide intraday ranking.
  const LIVE = new Map(), live = { timer: null, at: 0, n: 0, busy: false, via: '' };
  let pxMode = store.get('pxMode', 'both') === 'close' ? 'close' : 'both';
  const closeDay = () => universe.cutoff || universe._cut || (universe._cut = (universe.stocks || []).reduce((m, x) => (x.d && x.d > m ? x.d : m), '')) || '';
  const dShort = (iso) => (iso ? new Date(String(iso).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
  const istClock = (t) => WQ.clock(t);
  const lqTitle = (q, m) => `${m.label}. Last trade ${ok(q.t) ? WQ.clock(q.t, true) + ' IST on ' + dShort(WQ.istDay(q.t)) : 'time not given'} (the provider's time). Read by this page at ${WQ.clock(q.rx, true)} IST.${ok(q.pc) ? ' Change is against the previous close ' + px(q.pc) + '.' : ''} Source: Yahoo Finance quote feed, which can lag the exchange. Not used for filters, order, wave counts or the signal log.`;
  // text of one quote element. kind: 'row' (compact, lists) or 'big' (stock page header)
  function lqInner(s, kind) {
    if (pxMode === 'close') return '';
    const q = LIVE.get(s); if (!q) return '';
    const now = Date.now(), m = WQ.mode(q, now), u = uniMap.get(s);
    if (m.k === 'closed' && u && u.d && ok(q.t) && WQ.istDay(q.t) <= u.d && kind !== 'big') return ''; // market closed and the close already shows this session
    const word = m.k === 'recent' ? 'latest quote' : m.k === 'delayed' ? 'delayed quote' : m.k === 'stale' ? 'old quote' : m.k === 'closed' ? 'last trade' : 'quote';
    const chg = ok(q.chg) ? ` <i class="${q.chg > 0 ? 'pos' : q.chg < 0 ? 'neg' : ''}">${spct(q.chg, 2)}</i>` : '';
    if (kind === 'big') return `<span class="lq-k lq-${m.k}">${esc(m.label)}</span> <b>${px(q.p)}</b>${chg}<span class="lq-w"> · last trade ${ok(q.t) ? WQ.clock(q.t) + ' IST' + (WQ.istDay(q.t) !== WQ.istDay(now) ? ', ' + dShort(WQ.istDay(q.t)) : '') : 'time not given'}${ok(q.h) && ok(q.l) ? ` · day range ${px(q.l)} to ${px(q.h)}` : ''} · read ${WQ.clock(q.rx, true)}</span>`;
    return `<span class="lq-k lq-${m.k}">${word}</span> <b>${px(q.p)}</b>${chg}${` <span class="lq-w">${ok(q.t) ? WQ.clock(q.t) + (WQ.istDay(q.t) !== WQ.istDay(now) ? ', ' + dShort(WQ.istDay(q.t)) : '') : 'no time given'}</span>`}`;
  }
  function LQ(s, kind) { return s == null || s === '' ? '' : `<span class="lq${kind ? ' lq-' + kind : ''}" data-lq="${esc(s)}"${kind ? ` data-lqk="${kind}"` : ''}>${lqInner(s, kind)}</span>`; }
  // distance from the latest quote to a FROZEN level. form 'pl' = price against level (EMA distance); 'lp' = level against price (trigger, invalidation, target)
  function ldInner(s, level, form) {
    if (pxMode === 'close' || !ok(level)) return '';
    const q = LIVE.get(s), u = uniMap.get(s); if (!q) return '';
    const m = WQ.mode(q, Date.now()); if (!['recent', 'delayed', 'stale'].includes(m.k) || WQ.istDay(q.t) !== WQ.istDay(Date.now())) return '';
    if (u && ok(u.p) && !WQ.comparable(q, u.p)) return '';
    const v = form === 'lp' ? WQ.dist(level, q.p) : WQ.dist(q.p, level);
    return `<span class="lq-k lq-${m.k}">${m.k === 'recent' ? 'recent' : m.short}</span> ${spct(v)}`;
  }
  function LD(s, level, form) { return !ok(level) || s == null ? '' : `<span class="ld" data-ld="${esc(s)}" data-lv="${level}" data-lf="${form || 'pl'}" title="Distance from the latest quote to the same level. The level itself is frozen at the last settled close.">${ldInner(s, level, form || 'pl')}</span>`; }
  function liveApply() {
    const set = (el, html) => { if (el.innerHTML !== html) el.innerHTML = html; };
    $$('[data-lq]').forEach((el) => { const q = LIVE.get(el.dataset.lq); set(el, lqInner(el.dataset.lq, el.dataset.lqk)); if (q) el.title = lqTitle(q, WQ.mode(q, Date.now())); });
    $$('[data-ld]').forEach((el) => set(el, ldInner(el.dataset.ld, +el.dataset.lv, el.dataset.lf)));
    $$('[data-ltouch]').forEach((el) => {
      const q = LIVE.get(el.dataset.ltouch), lv = +el.dataset.lv, side = el.dataset.side, today = q && ok(q.t) && WQ.istDay(q.t) === WQ.istDay(Date.now());
      const hit = pxMode !== 'close' && today && WQ.touched(q, lv, side) === true; el.hidden = !hit;
      if (hit) set(el, `<b>Provisional, not final:</b> today's range (${ok(q.l) ? px(q.l) : px(q.p)} to ${ok(q.h) ? px(q.h) : px(q.p)}, read ${WQ.clock(q.rx)} IST) has touched ${esc(el.dataset.name || 'this level')} at ${px(lv)}. The research verdict, the wave count and the signal log do not change during the day; they are re-read on the settled close.`);
    });
    const st = $('#lvst');
    if (st) {
      const held = [...LIVE.values()], ss = WQ.session([...held, ...tk.q], Date.now());
      const mk = $('#mkt-t'); if (mk) { mk.textContent = ss.text; const dot = $('#mkt .dotc'); if (dot) dot.classList.toggle('on', ss.k === 'open'); }
      st.innerHTML = pxMode === 'close' ? ' · latest quotes are switched off: closes only' : !held.length || !live.n ? '' : ` · <span title="${live.n} row${live.n === 1 ? '' : 's'} on screen. The provider can be late; quotes never change a rank, a signal or a record.">Quotes:</span> newest trade ${ss.newest ? WQ.clock(ss.newest) + ' IST' + (WQ.istDay(ss.newest) !== WQ.istDay(Date.now()) ? ' on ' + dShort(WQ.istDay(ss.newest)) : '') : 'unknown'}, read ${WQ.clock(live.at, true)}${ss.k === 'open' ? ', asked again every 25 seconds' : ''}`;
    }
  }
  async function livePoll() {
    if (live.busy || pxMode === 'close') return; live.busy = true;
    try {
      const seen = new Set(); $$('[data-lq],[data-ld],[data-ltouch]').forEach((el) => { if (seen.size < 240) seen.add(el.dataset.lq || el.dataset.ld || el.dataset.ltouch); });
      const syms = [...seen].filter(Boolean).sort(); live.n = syms.length;
      const got = {}; let rx = 0;
      for (let i = 0; i < syms.length; i += 60) {
        const r = await fetch(API + '/live?s=' + encodeURIComponent(syms.slice(i, i + 60).join(',')), { cache: 'no-store' }); if (!r.ok) continue;
        const j = await r.json(); if (!j || !j.q) continue;
        Object.assign(got, j.q); rx = Math.max(rx, j.fetchedAt || Date.now()); live.via = j.via || '';
      }
      // one atomic update: every answer of this round is merged first, then the page is touched once
      if (rx) { WQ.merge(LIVE, got, rx); live.at = Math.max(live.at, rx); }
      liveApply();
    } catch { /* keep the last values */ } finally { live.busy = false; }
  }
  function liveLoop() {
    clearTimeout(live.timer); if (document.hidden) return;
    const now = new Date(Date.now() + 19800e3), m = now.getUTCHours() * 60 + now.getUTCMinutes(), wd = WQ.isSessionDay(WQ.istDay(Date.now()));
    const active = wd && m >= 555 && m <= 935; // 9:15 AM to 3:35 PM IST
    livePoll(); live.timer = setTimeout(liveLoop, active ? 25000 : 600000);
  }
  function setPxMode(v) { pxMode = v === 'close' ? 'close' : 'both'; store.set('pxMode', pxMode); document.documentElement.dataset.px = pxMode; headerStatus(); liveApply(); if (pxMode === 'both') livePoll(); }
  document.documentElement.dataset.px = pxMode;
  let lvT = 0, lvKeys = '';
  // a page was drawn or re-drawn: quotes already held are part of the drawn HTML; fetch only if new symbols appeared
  new MutationObserver(() => { clearTimeout(lvT); lvT = setTimeout(() => { const k = [...new Set($$('[data-lq],[data-ld]').slice(0, 480).map((el) => el.dataset.lq || el.dataset.ld))].filter((s) => s && !LIVE.has(s)).join(','); if (k && k !== lvKeys) { lvKeys = k; livePoll(); } }, 250); }).observe(app, { childList: true, subtree: true });
  document.addEventListener('visibilitychange', liveLoop);
  uniReady.then(() => setTimeout(liveLoop, 800));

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
    const tkAge = newest ? Date.now() - newest : Infinity, fresh = tkAge <= WQ.RECENT;
    const hhmm = newest ? new Date(newest).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
    st.className = 'tk-tag ' + (open && fresh ? 'live' : '');
    st.innerHTML = open && fresh ? `<i></i>RECENT<small>${hhmm}</small>` : open && tkAge <= WQ.DELAYED ? `<i></i>DELAYED<small>${hhmm}</small>` : open ? `<i></i>STALE<small>${hhmm || 'no quote'}</small>` : `<i></i>CLOSED<small>last close</small>`;
    st.title = open ? 'Index values follow the Yahoo quote feed. This site asks every 20 seconds; the provider may update less often. The time shown is the provider\'s own quote time and can lag the exchange. Charts, wave counts, filters and signals use settled closes only.' : 'Market closed: showing the last closing values.';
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
    const now = new Date(Date.now() + 19800e3), m = now.getUTCHours() * 60 + now.getUTCMinutes(), wd = WQ.isSessionDay(WQ.istDay(Date.now()));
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
  const fnd = keepSt('fund', { lens: 'all', fin: true, txt: '', page: 0, per: 50, rated: null, kx: ['fin', 'page', 'cols'] });
  const fndMode = () => fnd.mode || (window.innerWidth > 1280 ? 'table' : 'cards'); // until the reader chooses, the layout each screen size already had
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
    const FDK = ['grp', 'coh', 'liq', 'ver', 'pl'];
    const p8f = (v) => (ok(v) ? +(v * 100).toFixed(8) : null);
    const FDF = { s: { label: 'Company', type: 'text', group: 'Company', get: (r) => r.x.s, alt: (r) => r.x.n, eg: 'TCS' },
      score: numF('Score', 'Score', (r) => (ok(r.score) ? +r.score.toFixed(4) : null), { eg: '70', defOp: 'ge', help: 'Overall score, 0 to 100. Shown rounded; the filter uses the unrounded figure.' }),
      ret: numF('ROCE (ROE for lenders)', 'Figures', (r) => p8f(r.x.fin ? r.x.roe : r.x.roce), { unit: '%', eg: '15', defOp: 'ge' }), g5: numF('Sales growth', 'Figures', (r) => p8f(g5(r.x)), { unit: '%', eg: '10', defOp: 'ge' }), p5: numF('Profit growth', 'Figures', (r) => p8f(p5(r.x)), { unit: '%', eg: '10', defOp: 'ge' }),
      de: numF('Debt/equity', 'Figures', (r) => (r.x.fin || !ok(r.x.de) ? null : r.x.de), { eg: '0.5', defOp: 'le', missing: 'Not applicable (lender) or unknown' }), fy: numF('FCF yield', 'Figures', (r) => (r.x.fin ? null : p8f(r.x.fy)), { unit: '%', eg: '3', defOp: 'ge', missing: 'Not applicable (lender) or unknown' }),
      pe: numF('PE', 'Figures', (r) => (ok(r.x.pe) ? r.x.pe : null), { eg: '25', defOp: 'le' }), fs: numF('Strength tests passed', 'Figures', (r) => (r.x.fsn ? r.x.fs : null), { eg: '6', defOp: 'ge', missing: 'Not checked' }), tc: numF('Traits met', 'Figures', (r) => (r.tr ? r.tc : null), { eg: '5', defOp: 'ge', missing: 'Not checked' }),
      mc: numF('Market cap', 'Company', (r) => (ok(r.x.mc) && r.x.mc > 0 ? r.x.mc : null), { unit: '₹ Cr', eg: '5,000', defOp: 'ge' }),
      rank: numF('Overall rank', 'Score', (r) => r.rank, { eg: '100', defOp: 'le', help: 'Place by overall score among every rated company. It does not change with filters or lenses.' }),
      ...Object.fromEntries(PILLARS.map((P) => ['p_' + P.k, numF(P.t + ' score', 'Score', (r) => (r.pil[P.k] == null ? null : +r.pil[P.k].toFixed(4)), { eg: '70', defOp: 'ge', missing: 'Not rated', help: P.d })])),
      sec: { label: 'Sector', type: 'text', group: 'Company', get: (r) => r.x.sec || '', eg: 'Industrials', help: 'Provider classification, collected from 29 Dec 2026. Empty = not recorded yet.' },
      pf: { label: 'Company earnings', type: 'cat', group: 'Company', options: PFO(), get: (r) => r.x.pfc || 'NA', help: 'Classified from provider statements, not from exchange filings.' },
      pqi: numF('Better quarters', 'Company', (r) => (r.x.pqi ? +String(r.x.pqi).split('/')[0] : null), { eg: '3', defOp: 'ge', missing: 'Not measured', help: 'Quarters with a higher profit than the same quarter a year before.' }),
      adv: numF('Traded value a day', 'Company', (r) => (ok(r.x.adv) ? r.x.adv : null), { unit: '₹ Cr', eg: '5', defOp: 'ge', missing: 'Unknown' }),
      kind: { label: 'Lender or other company', type: 'cat', group: 'Company', options: [['l', 'Bank or lender'], ['o', 'Other company']], get: (r) => (r.x.fin ? 'l' : 'o') },
      age: numF('Statement age', 'Figures', (r) => ageM(r.x.pas), { unit: 'months', eg: '6', defOp: 'le', missing: 'Unknown', help: 'Months since the end of the latest period in the provider\'s statements. The filing date itself is not in the feed.' }) };
    const NO = '<span class="dim">—</span>', LN = '<span class="dim" title="Not applicable to a lender">N/A</span>', ret0 = (x) => (x.fin ? x.roe : x.roce), ptxt = (v) => (ok(v) ? (v * 100).toFixed(2) : '');
    // key, heading, number?, shown by default?, cell, CSV heading, CSV value
    const FDALL = [['s', 'Company', 0, 1, (r) => `<span class="sym">${esc(r.x.s)}</span><span class="nm" title="${esc(r.x.n || '')}">${esc(r.x.n || '')}</span>${r.x.fin ? ' <span class="tag tag-fact">Lender</span>' : ''}`, 'Symbol', (r) => r.x.s],
      ['score', 'Score', 1, 1, (r) => `<span class="qs q${sq(r.score)}">${Math.round(r.score)}</span>`, 'Overall score', (r) => r.score.toFixed(4)], ['pil', 'P G S C V', 0, 1, pbars],
      ...PILLARS.map((P) => ['p_' + P.k, P.c, 1, 0, (r) => (r.pil[P.k] == null ? (r.x.fin && !P.fin.length ? LN : NO) : Math.round(r.pil[P.k])), P.t + ' score', (r) => (r.pil[P.k] == null ? '' : r.pil[P.k].toFixed(4))]),
      ['pf', 'Earnings', 0, 1, (r) => (r.x.pfc ? esc(WFProfit.label(r.x.pfc)) : '<span class="dim">Not classified</span>'), 'Earnings category (from provider statements)', (r) => (r.x.pfc ? WFProfit.label(r.x.pfc) : 'Not classified')], ['pqi', 'Better quarters', 1, 0, (r) => (r.x.pqi ? esc(r.x.pqi.replace('/', ' of ')) : NO), 'Better quarters', (r) => r.x.pqi || ''],
      ['ret', 'ROCE', 1, 1, (r) => pct(ret0(r.x)) + (r.x.fin ? ' <span class="dim small">ROE</span>' : ''), 'ROCE % (ROE for lenders)', (r) => ptxt(ret0(r.x))], ['g5', 'Sales growth', 1, 1, (r) => pct(g5(r.x)), 'Sales growth % a year', (r) => ptxt(g5(r.x))], ['p5', 'Profit growth', 1, 1, (r) => pct(p5(r.x)), 'Profit growth % a year', (r) => ptxt(p5(r.x))],
      ['de', 'Debt/equity', 1, 1, (r) => (r.x.fin ? LN : num(r.x.de, 2)), 'Debt/equity', (r) => (r.x.fin ? 'N/A' : r.x.de ?? '')], ['fy', 'FCF yield', 1, 1, (r) => (r.x.fin ? LN : pct(r.x.fy)), 'FCF yield %', (r) => (r.x.fin ? 'N/A' : ptxt(r.x.fy))], ['pe', 'PE', 1, 1, (r) => num(r.x.pe), 'PE (trailing)', (r) => r.x.pe ?? ''],
      ['fs', 'Strength', 1, 1, (r) => (r.x.fsn ? `${r.x.fs}/${r.x.fsn}` : r.x.fin ? LN : NO), 'Strength tests passed', (r) => (r.x.fsn ? `${r.x.fs} of ${r.x.fsn}` : r.x.fin ? 'N/A' : '')], ['tc', 'Traits', 1, 1, (r) => (r.tr ? `<span class="trc" title="${TRAITS.map(([t], i) => (r.tr[i] === true ? '✓ ' : r.tr[i] === false ? '✗ ' : '? ') + t).join('\n')}">${r.tc}/8</span>` : LN), 'Traits met of 8', (r) => (r.tr ? r.tc : 'N/A')],
      ['mc', 'MCap', 1, 1, (r) => num(r.x.mc, 0), 'Market cap (Rs Cr)', (r) => r.x.mc ?? ''], ['adv', 'Traded value', 1, 0, (r) => (ok(r.x.adv) ? num(r.x.adv, r.x.adv < 10 ? 2 : 0) : NO), 'Traded value (Rs Cr a day)', (r) => r.x.adv ?? ''], ['sec', 'Sector', 0, 0, (r) => wcells.vsec(r.x), 'Sector (provider)', (r) => r.x.sec || ''],
      ['kind', 'Type', 0, 0, (r) => (r.x.fin ? 'Lender' : 'Other'), 'Type', (r) => (r.x.fin ? 'Lender' : 'Other')], ['rank', 'Overall rank', 1, 0, (r) => r.rank, 'Overall rank', (r) => r.rank], ['age', 'Statement age', 1, 0, (r) => ageM(r.x.pas) ?? NO, 'Latest period end', (r) => r.x.pas || '']];
    const fdCols = () => { const c = Array.isArray(fnd.cols) ? fnd.cols : FDALL.filter((k) => k[3]).map((k) => k[0]); return FDALL.filter((k) => k[0] === 's' || c.includes(k[0])); };
    let fdFb = null;
    const fdKit = colKit(fnd, FDF, 'companies', () => { fnd.page = 0; if (fdFb) fdFb.paint(); draw(); }, () => rowsNow(true));
    const rowsNow = (noCol) => {
      const L = LENSES.find((l) => l.id === fnd.lens), t = fnd.txt.trim().toUpperCase();
      let a = RA.list.filter((r) => L.fn(r) && (fnd.fin || !r.x.fin) && (!t || r.x.s.includes(t) || (r.x.n || '').toUpperCase().includes(t)));
      a = a.filter((r) => fpass(fnd, FDK, r.x));
      if (L.sort) a = a.slice().sort(L.sort);
      if (noCol) return a;
      a = fdKit.sorted(fdKit.filter(a), (x, y) => x.x.s.localeCompare(y.x.s));
      return a;
    };
    const draw = () => {
      const L = LENSES.find((l) => l.id === fnd.lens), all = rowsNow(), pages = Math.max(1, Math.ceil(all.length / fnd.per));
      fnd.page = Math.min(fnd.page, pages - 1);
      const rows = all.slice(fnd.page * fnd.per, (fnd.page + 1) * fnd.per);
      $('#fd-lens-d').textContent = L.d;
      const vis = fdCols(), md = fndMode(); $('#fd-head').innerHTML = '<th scope="col" class="n">#</th>' + fdKit.head(vis); fnd._all = all; saveSt(fnd);
      app.classList.toggle('fd-m-table', md === 'table'); app.classList.toggle('fd-m-cards', md === 'cards'); $$('[data-fm]').forEach((b) => { const on = b.dataset.fm === md; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); $('#fd-colbox').hidden = md !== 'table';
      $('#fd-count').textContent = `${all.length.toLocaleString('en-IN')} companies`;
      { const hid = Object.keys(fnd.cf || {}).filter((k) => FDF[k] && !vis.some((c) => c[0] === k)), h = $('#fd-hid'); h.hidden = md !== 'table' || !hid.length; h.textContent = hid.length ? `Filtered by ${hid.map((k) => FDF[k].label.toLowerCase()).join(', ')}, which ${hid.length > 1 ? 'are' : 'is'} not a column shown.` : ''; }
      const ret = (x) => (x.fin ? x.roe : x.roce);
      const fsc = (x) => (x.fsn ? `${x.fs}/${x.fsn}` : '—');
      $('#fd-rows').innerHTML = rows.map((r, i) => { const x = r.x; return `<tr data-s="${esc(x.s)}" tabindex="0"><td class="n dim">${L.sort || fnd.csort ? fnd.page * fnd.per + i + 1 : r.rank}</td>${vis.map((c) => `<td class="${c[2] ? 'n' : ''} ${c[0] === 's' ? 'fx' : ''}">${c[4](r)}</td>`).join('')}</tr>`; }).join('') || `<tr><td colspan="${vis.length + 1}" class="muted" style="text-align:center;padding:30px">No company matches. Loosen the filters.</td></tr>`;
      const mm = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
      $('#fd-cards').innerHTML = rows.map((r, i) => { const x = r.x; return `<div class="fcard" data-s="${esc(x.s)}" tabindex="0" role="link" aria-label="Open ${esc(x.s)}">
        <div class="fc-top"><span class="fc-rk">${L.sort ? fnd.page * fnd.per + i + 1 : r.rank}</span><div class="sc-id"><span class="sym">${esc(x.s)}</span><span class="sc-nm">${esc(x.n || '')}${x.fin ? ' · lender' : ''}</span></div><span class="fc-sc qs q${sq(r.score)}">${Math.round(r.score)}</span></div>
        <div class="fc-pil">${PILLARS.map((P) => `<div title="${P.t}"><span>${P.c}</span><div class="hb"><i class="q${sq(r.pil[P.k])}" style="width:${r.pil[P.k] == null ? 0 : Math.round(r.pil[P.k])}%"></i></div><b>${r.pil[P.k] == null ? '—' : Math.round(r.pil[P.k])}</b></div>`).join('')}</div>
        <div class="fc-m">${mm(x.fin ? 'ROE' : 'ROCE', pct(ret(x))) + mm('Sales growth', pct(g5(x))) + mm('Profit growth', pct(p5(x))) + mm('Debt/equity', x.fin ? '—' : num(x.de, 2)) + mm('FCF yield', x.fin ? '—' : pct(x.fy)) + mm('PE', num(x.pe)) + mm('Strength', fsc(x)) + mm('Traits', r.tr ? r.tc + '/8' : '—') + mm('MCap', ok(x.mc) ? '₹' + num(x.mc, 0) + ' Cr' : '—')}</div>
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
        <label class="hsort show chk"><input type="checkbox" id="fd-fin" ${fnd.fin ? 'checked' : ''}> Banks and lenders</label>
        <div class="seg" role="group" aria-label="Layout"><button type="button" data-fm="cards">Cards</button><button type="button" data-fm="table">Table</button></div>
        <details class="cf-cols" id="fd-colbox"><summary class="btn sm">Columns</summary><div class="cf-colp">${FDALL.map((c) => `<label><input type="checkbox" value="${c[0]}" ${c[0] === 's' ? 'checked disabled' : fdCols().includes(c) ? 'checked' : ''}> ${esc(c[0] === 'pil' ? 'Component scores as bars' : (FDF[c[0]] || {}).label || c[1])}</label>`).join('')}<button class="btn sm" type="button" id="fd-coldef">Default columns</button></div></details>
        <span class="sp"></span><span class="muted small" id="fd-count"></span><button class="hbtn" id="fd-csv" type="button" title="Every matching company, all columns, with the filters used">Download CSV</button></div>
      ${PG.head('fund', { n: RA.list.length.toLocaleString('en-IN'), all: (universe.stocks || []).length.toLocaleString('en-IN') })}
      <p class="dim small" id="fd-hid" hidden></p>
      <div class="lens" role="group" aria-label="Ranking lens">${LENSES.map((l) => `<button class="chip" data-lens="${l.id}">${l.t}</button>`).join('')}</div>
      <p class="muted small" id="fd-lens-d" style="margin:0 0 10px"></p>
      <div class="tablewrap fd-table" id="fd-wrap" data-keep="1" role="region" aria-label="Fundamentals ranking table" tabindex="0"><table class="scr"><thead><tr id="fd-head"></tr></thead><tbody id="fd-rows"></tbody></table></div>
      <div class="fd-cards" id="fd-cards"></div>
      <div class="tbar foot2"><button class="btn sm" id="fd-prev">Previous</button><span id="fd-pg"></span><button class="btn sm" id="fd-next">Next</button><span class="sp"></span><span class="dim small">${RA.list.length.toLocaleString('en-IN')} of ${RA.pool.toLocaleString('en-IN')} companies rated (price, market cap, PE of 3 or more and positive net worth; <a href="#/sources">why page totals differ</a>)${RA.deep < RA.list.length ? ` · cash-flow and strength figures loaded for ${RA.deep.toLocaleString('en-IN')} so far, the rest fill in at the next 3:45 PM refresh` : ''}</span></div>
      <div class="card fd-how">
        <h3>How the score is built</h3>
        <p style="margin-top:0">Each company is compared with the other rated NSE companies (trailing PE of 3 or more) on five pillars. A pillar score of 80 means the company beats 80% of the others on that pillar. The overall score is the weighted average. Banks and lenders are compared only with each other, on three pillars. Left out of the ranking: loss-making companies, companies with negative net worth, and companies with a PE under 3, where a one-off gain usually inflates the profit.</p>
        <div class="dims">${PILLARS.map((P) => `<div class="dim-card"><div class="dhead"><b>${P.t}</b><span class="qs q0">${P.w}%</span></div><div class="muted small">${P.d}</div></div>`).join('')}</div>
        <h3 style="margin-top:18px">The eight multibagger traits</h3>
        <ol class="ulist">${TRAITS.map(([t]) => `<li>${t}</li>`).join('')}</ol>
        <h3 style="margin-top:18px">What the research says</h3>
        <div class="srcs">${SRC.map(([t, u, d]) => `<div><a target="_blank" rel="noopener" href="${u}">${t}</a><p class="muted small">${d}</p></div>`).join('')}</div>
        <div class="note warn" style="margin-top:12px"><b>Read this before using the list.</b> A high score describes the last few years of reported numbers. It does not forecast the share price, and it is not a recommendation. The multibagger studies looked back at winners, mostly in the US, and most companies with the same traits did not become multibaggers. Only four to five years of accounts are available from the data feed, so "consistent" here means consistent over that period. Management quality, promoter holding and pledges, and sector outlook are not in the data and are not rated. Figures come from Yahoo Finance and can contain errors: check the annual report before acting.</div>
      </div>`;
    $$('[data-lens]').forEach((b) => b.addEventListener('click', () => { fnd.lens = b.dataset.lens; fnd.page = 0; draw(); }));
    $$('[data-fm]').forEach((b) => b.addEventListener('click', () => { fnd.mode = b.dataset.fm; draw(); }));
    const setC = (c) => { fnd.cols = c; $$('#fd-colbox input').forEach((i) => { i.checked = i.value === 's' || fdCols().some((k) => k[0] === i.value); }); draw(); };
    $('#fd-colbox').addEventListener('change', () => setC($$('#fd-colbox input:checked').map((i) => i.value))); $('#fd-coldef').addEventListener('click', () => { delete fnd.cols; setC(undefined); });
    $('#fd-csv').addEventListener('click', () => { const a = fnd._all || [], q1 = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, C = FDALL.filter((c) => c[5]), L = LENSES.find((l) => l.id === fnd.lens), cond = Object.keys(fnd.cf || {}).filter((k) => FDF[k]).map((k) => CF.core.describe(FDF[k], fnd.cf[k])).concat(FDK.filter((k) => fvals(fnd.f && fnd.f[k]).length).map((k) => `${UF[k][0]}: ${fvals(fnd.f[k]).join(' or ')}`)).concat(fnd.txt ? ['Name contains ' + fnd.txt] : [], fnd.fin ? [] : ['Lenders left out']);
      const meta = [['WaveFolio fundamentals ranking'], ['Close date', closeDay() || ''], ['List built (IST)', universe.built ? dt(universe.built, true) : ''], ['Ranking lens', L.t], ['Filters (all must hold)', cond.join(' AND ') || 'None'], ['Rows', a.length], ['Source', 'Provider statements (Yahoo Finance), not exchange filings; ' + WFProfit.VERSION], ['Growth', 'Five years a year where on record, else three'], ['Blank', 'Unavailable, never zero. N/A = not applicable to a lender'], ['Use', 'Research tool only. Not investment advice.']];
      const out = meta.map((m) => m.map(q1).join(',')).concat([['Position', 'Company name'].concat(C.map((c) => c[5])).map(q1).join(',')], a.map((r, i) => [i + 1, r.x.n].concat(C.map((c) => c[6](r))).map(q1).join(','))), el = document.createElement('a');
      el.href = URL.createObjectURL(new Blob(['\ufeff' + out.join('\n')], { type: 'text/csv' })); el.download = `wavefolio-fundamentals-${closeDay() || 'list'}.csv`; el.click(); setTimeout(() => URL.revokeObjectURL(el.href), 2000); });
    $('#fd-txt').addEventListener('input', (e) => { fnd.txt = e.target.value; fnd.page = 0; draw(); });
    $('#fd-fin').addEventListener('change', (e) => { fnd.fin = e.target.checked; fnd.page = 0; draw(); });
    $('#fd-prev').addEventListener('click', () => { if (fnd.page > 0) { fnd.page--; draw(); app.scrollIntoView(); } });
    $('#fd-next').addEventListener('click', () => { fnd.page++; draw(); app.scrollIntoView(); });
    fdFb = fbar(fnd, FDK, () => { fnd.page = 0; draw(); }, {}, null, FDF, 'c:');
    fdKit.bind($('#fd-wrap'));
    draw();
  }

  setTimeout(() => { const st = $('#tk-state'); if (st && !tk.q.length) st.textContent = 'Index values unavailable'; }, 20000); // the bar keeps its place from the first paint, so the page below it does not jump when values arrive
  setInterval(headerStatus, 60000); headerStatus(); badge();
  route();
})();
