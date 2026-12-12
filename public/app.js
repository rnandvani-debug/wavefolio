/* WaveFolio front end: screener + stock page (NEoWave daily/weekly/monthly + fundamentals). */
(function () {
  'use strict';
  const API = '/api';
  const NW = window.NeoWave, LW = window.LightweightCharts;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = NW.fmt;
  const pct = (v, d = 1) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d) + '%');
  const num = (v, d = 1) => (v == null || !isFinite(v) ? '—' : (+v).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: 0 }));
  const cr = (v) => (v == null || !isFinite(v) ? '—' : Math.round(v / 1e7).toLocaleString('en-IN'));
  const TFS = ['1d', '1wk', '1mo'];
  const app = $('#app');

  // ---------- data ----------
  let universe = { stocks: [] }, uniMap = new Map();
  const uniReady = fetch('data/universe.json').then((r) => r.json()).then((u) => {
    universe = u; uniMap = new Map(u.stocks.map((x) => [x.s, x]));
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

  // watchlist
  const WL_KEY = 'wavefolio.watch';
  const watch = new Set(JSON.parse(localStorage.getItem(WL_KEY) || '[]'));
  const saveWatch = () => localStorage.setItem(WL_KEY, JSON.stringify([...watch]));

  // ---------- search ----------
  const q = $('#q'), sugg = $('#sugg');
  let sel = -1, items = [];
  function search(text) {
    const t = text.trim().toUpperCase();
    if (!t) return [];
    const out = [];
    for (const x of universe.stocks) {
      const s = x.s, n = (x.n || '').toUpperCase();
      const score = s === t ? 0 : s.startsWith(t) ? 1 : n.startsWith(t) ? 2 : n.includes(t) ? 3 : s.includes(t) ? 4 : 9;
      if (score < 9) out.push([score, (x.mc ? -x.mc : 0), x]);
    }
    out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return out.slice(0, 12).map((x) => x[2]);
  }
  function showSugg() {
    items = search(q.value); sel = items.length ? 0 : -1;
    const raw = q.value.trim().toUpperCase().replace(/\s+/g, '');
    if (raw && !items.some((x) => x.s === raw) && /^[A-Z0-9&\-^.]{1,20}$/.test(raw)) items.push({ s: raw, n: 'Open symbol as typed' });
    if (!items.length) { sugg.hidden = true; return; }
    sugg.innerHTML = items.map((x, k) => `<li role="option" data-k="${k}" class="${k === sel ? 'on' : ''}"><b>${esc(x.s)}</b><span>${esc(x.n || '')}</span></li>`).join('');
    sugg.hidden = false;
  }
  function go(sym) { sugg.hidden = true; q.value = ''; q.blur(); location.hash = '#/s/' + encodeURIComponent(sym); }
  q.addEventListener('input', showSugg);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (!items.length) return;
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      [...sugg.children].forEach((li, k) => li.classList.toggle('on', k === sel));
    } else if (e.key === 'Enter') {
      const t = items[sel] || (q.value.trim() && { s: q.value.trim().toUpperCase().replace(/\s+/g, '') });
      if (t) go(t.s);
    } else if (e.key === 'Escape') { sugg.hidden = true; }
  });
  sugg.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); go(items[+li.dataset.k].s); } });
  q.addEventListener('blur', () => setTimeout(() => (sugg.hidden = true), 120));
  document.addEventListener('keydown', (e) => { if (e.key === '/' && document.activeElement !== q) { e.preventDefault(); q.focus(); } });

  // ---------- router ----------
  let activeChart = null;
  function route() {
    if (activeChart) { activeChart.remove(); activeChart = null; }
    const h = location.hash.replace(/^#\/?/, '');
    window.scrollTo(0, 0);
    if (h.startsWith('s/')) return stockPage(decodeURIComponent(h.slice(2)).toUpperCase());
    if (h === 'about') return aboutPage();
    return screenerPage();
  }
  window.addEventListener('hashchange', route);

  // ---------- screener ----------
  const COLS = [
    { k: 's', t: 'Stock' }, { k: 'p', t: 'Price', n: 1 }, { k: 'mc', t: 'MCap (₹ Cr)', n: 1 }, { k: 'pe', t: 'PE', n: 1 },
    { k: 'pb', t: 'PB', n: 1 }, { k: 'roe', t: 'ROE', n: 1, p: 1 }, { k: 'roce', t: 'ROCE', n: 1, p: 1 }, { k: 'de', t: 'D/E', n: 1 },
    { k: 'sg', t: 'Sales 3y', n: 1, p: 1 }, { k: 'pg', t: 'Profit 3y', n: 1, p: 1 }, { k: 'pos', t: '52w pos', n: 1 }, { k: 'wd', t: 'Daily wave' }, { k: 'ww', t: 'Weekly wave' }, { k: 'wave', t: 'Overall' },
  ];
  const scr = { sort: 'mc', asc: false, shown: 100, f: { pe0: true, roe: '', roce: '', pe: '', de: '', mc: '', txt: '', wl: false, stage: '', stf: 'any' } };
  const scanned = new Map();
  async function screenerPage() {
    app.innerHTML = '<div class="loading">Loading stock list…</div>';
    await uniReady;
    const st = universe.stocks, hasF = st.some((x) => x.pe != null);
    const built = universe.built ? new Date(universe.built).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null;
    app.innerHTML = `
      <div class="hero">
        <div><h1>NSE screener</h1><p>Fundamentals + NEoWave on daily, weekly and monthly charts. Click any stock for the full picture.</p></div>
        <div class="stats">
          <div class="stat"><b>${st.length.toLocaleString('en-IN')}</b><span>stocks in list</span></div>
          <div class="stat"><b>${hasF ? st.filter((x) => x.pe > 0).length.toLocaleString('en-IN') : '—'}</b><span>with PE &gt; 0</span></div>
          <div class="stat"><b style="font-size:13px">${built || 'starter list'}</b><span>last data refresh</span></div>
        </div>
      </div>
      <div class="filters">
        <label>Name / symbol<input id="f-txt" type="text" placeholder="filter…" value="${esc(scr.f.txt)}"></label>
        <label>Min ROE %<input id="f-roe" type="number" value="${scr.f.roe}"></label>
        <label>Min ROCE %<input id="f-roce" type="number" value="${scr.f.roce}"></label>
        <label>Max PE<input id="f-pe" type="number" value="${scr.f.pe}"></label>
        <label>Max D/E<input id="f-de" type="number" step="0.1" value="${scr.f.de}"></label>
        <label>Min MCap ₹ Cr<input id="f-mc" type="number" value="${scr.f.mc}"></label>
        <label>Wave stage<select id="f-stage" style="width:230px">
          <option value="">Any</option>
          <option value="BUY">Buy setup (backtested)</option>
          <option value="W2R">Wave 2 ending, wave 3 may start (up)</option>
          <option value="W2">Wave 2 pullback, early (up)</option>
          <option value="W3">Wave 3 under way (up)</option>
          <option value="W4">Wave 4 dip, wave 5 to come (up)</option>
          <option value="W5">Wave 5, late uptrend</option>
          <option value="CORR">Correction done, waiting for trigger</option>
          <option value="IMP">5 waves down complete, bounce due</option>
          <option value="BEAR">Bearish counts</option>
        </select></label>
        <label>On chart<select id="f-stf"><option value="any">Daily or weekly</option><option value="wd">Daily</option><option value="ww">Weekly</option><option value="both">Both</option></select></label>
        <label class="chk"><input id="f-pe0" type="checkbox" ${scr.f.pe0 ? 'checked' : ''} ${hasF ? '' : 'disabled'}> PE &gt; 0 only</label>
        <label class="chk"><input id="f-wl" type="checkbox" ${scr.f.wl ? 'checked' : ''}> Watchlist</label>
        <button class="btn" id="scan" title="Runs the NEoWave analyzer on the first 40 rows">Scan waves (top 40)</button>
      </div>
      <div class="tablewrap"><table><thead><tr>${COLS.map((c) => `<th data-k="${c.k}" class="${c.n ? 'n' : ''}">${c.t}</th>`).join('')}</tr></thead><tbody id="rows"></tbody></table></div>
      <div class="more" id="more"></div>
      ${universe.starter ? '<div class="note">Showing the Nifty 50 starter list. The first Netlify build loads every NSE stock with PE, ROE, ROCE and more. Stock pages already work for any NSE symbol: just type it in the search box.</div>' : ''}
      ${st.some((x) => x.wd) ? '' : '<div class="note">Wave stages for the whole list are calculated during each site build. They will appear after the next build finishes.</div>'}
      <div class="note">“Overall” fills in when you open a stock or press <b>Scan waves</b>. <b>BUY</b> appears only for the setup that beat random entries in the 10-year Nifty 50 backtest (completed zigzag/flat, 0-B line broken, price not yet past target 1).</div>`;
    const bind = (id, key, fn = (e) => e.target.value) => $(id).addEventListener('input', (e) => { scr.f[key] = fn(e); scr.shown = 100; drawRows(); });
    bind('#f-txt', 'txt'); bind('#f-roe', 'roe'); bind('#f-roce', 'roce'); bind('#f-pe', 'pe'); bind('#f-de', 'de'); bind('#f-mc', 'mc');
    $('#f-stage').value = scr.f.stage; $('#f-stf').value = scr.f.stf;
    bind('#f-stage', 'stage'); bind('#f-stf', 'stf');
    bind('#f-pe0', 'pe0', (e) => e.target.checked); bind('#f-wl', 'wl', (e) => e.target.checked);
    app.querySelectorAll('th').forEach((th) => th.addEventListener('click', () => {
      const k = th.dataset.k; if (scr.sort === k) scr.asc = !scr.asc; else { scr.sort = k; scr.asc = k === 's' || k === 'pe' || k === 'de' || k === 'pb'; }
      drawRows();
    }));
    $('#scan').addEventListener('click', scanTop);
    drawRows();
  }
  function filtered() {
    const f = scr.f, hasF = universe.stocks.some((x) => x.pe != null), t = f.txt.trim().toUpperCase();
    const n = (v) => (v === '' || v == null ? null : +v);
    const roe = n(f.roe), roce = n(f.roce), pe = n(f.pe), de = n(f.de), mc = n(f.mc);
    let rows = universe.stocks.filter((x) => {
      if (f.pe0 && hasF && !(x.pe > 0)) return false;
      if (t && !x.s.includes(t) && !(x.n || '').toUpperCase().includes(t)) return false;
      if (roe != null && !(x.roe * 100 >= roe)) return false;
      if (roce != null && !(x.roce * 100 >= roce)) return false;
      if (pe != null && !(x.pe <= pe)) return false;
      if (de != null && !(x.de <= de)) return false;
      if (mc != null && !(x.mc >= mc)) return false;
      if (f.stage) {
        const hit = (w) => !!w && (f.stage === 'BEAR' ? w.t === 'bear' : f.stage === 'CORR' ? (w.c === 'CORR' && w.d === 1 && w.t === 'watch') : f.stage === 'BUY' ? w.c === 'BUY' : (w.c === f.stage && w.d === 1));
        const d = hit(x.wd), w = hit(x.ww);
        if (!(f.stf === 'wd' ? d : f.stf === 'ww' ? w : f.stf === 'both' ? d && w : d || w)) return false;
      }
      if (f.wl && !watch.has(x.s)) return false;
      return true;
    });
    const key = scr.sort, dir = scr.asc ? 1 : -1;
    const val = (x) => key === 'pos' ? pos52(x) : key === 'wd' || key === 'ww' ? (x[key] ? SRANK[x[key].c] ?? 0 : null) : key === 'wave' ? (scanned.get(x.s)?.rank ?? null) : x[key];
    rows = rows.slice().sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1;
      return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * dir;
    });
    return rows;
  }
  const pos52 = (x) => (x.p != null && x.h52 > x.l52 ? (x.p - x.l52) / (x.h52 - x.l52) : null);
  const SRANK = { BUY: 9, W2R: 8, W3: 7, W4: 6, CORR: 5, W2: 4, W5: 3, IMP: 3, TRI: 2, DIA: 1, DONE: 1, NONE: 0 };
  const stageBadge = (w) => (w ? `<span class="badge t-${w.t} bg-${w.t}" style="font-weight:600">${esc(w.l)}</span>` : '<span class="dim">·</span>');
  const RANK = { BUY: 5, HOLD: 4, WATCH: 3, NEUTRAL: 2, 'AVOID / SELL': 1 };
  function drawRows() {
    const rows = filtered(), body = $('#rows'); if (!body) return;
    app.querySelectorAll('th').forEach((th) => { th.classList.toggle('sorted', th.dataset.k === scr.sort); th.classList.toggle('asc', th.dataset.k === scr.sort && scr.asc); });
    body.innerHTML = rows.slice(0, scr.shown).map((x) => {
      const w = scanned.get(x.s), p52 = pos52(x);
      return `<tr data-s="${esc(x.s)}">
        <td><span class="sym">${esc(x.s)}</span><span class="nm">${esc((x.n || '').slice(0, 34))}</span></td>
        <td class="n">${fmt(x.p)}</td><td class="n">${num(x.mc, 0)}</td><td class="n">${num(x.pe)}</td><td class="n">${num(x.pb)}</td>
        <td class="n">${pct(x.roe)}</td><td class="n">${x.fin ? '<span class="dim">bank</span>' : pct(x.roce)}</td><td class="n">${x.fin ? '—' : num(x.de, 2)}</td>
        <td class="n ${x.sg > 0 ? 'pos' : x.sg < 0 ? 'neg' : ''}">${pct(x.sg)}</td><td class="n ${x.pg > 0 ? 'pos' : x.pg < 0 ? 'neg' : ''}">${pct(x.pg)}</td>
        <td class="n">${p52 == null ? '—' : Math.round(p52 * 100) + '%'}</td>
        <td>${stageBadge(x.wd)}</td><td>${stageBadge(x.ww)}</td>
        <td>${w ? (w.err ? '<span class="dim">n/a</span>' : `<span class="badge t-${w.tone} bg-${w.tone}">${esc(w.label)}</span>`) : '<span class="dim">·</span>'}</td></tr>`;
    }).join('') || `<tr><td colspan="${COLS.length}" class="muted">No stocks match these filters.</td></tr>`;
    body.querySelectorAll('tr[data-s]').forEach((tr) => tr.addEventListener('click', () => go(tr.dataset.s)));
    $('#more').innerHTML = rows.length > scr.shown ? `<button class="btn" id="morebtn">Show more (${(rows.length - scr.shown).toLocaleString('en-IN')} left)</button>` : `<span class="dim">${rows.length.toLocaleString('en-IN')} stocks</span>`;
    const mb = $('#morebtn'); if (mb) mb.addEventListener('click', () => { scr.shown += 200; drawRows(); });
  }
  async function scanTop() {
    const btn = $('#scan'); const list = filtered().slice(0, 40).map((x) => x.s).filter((s) => !scanned.has(s));
    let done = 0; btn.disabled = true;
    const work = [...list];
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (work.length) {
        const s = work.shift();
        try { const a = await analyzeAll(s); scanned.set(s, { ...a.overall, rank: RANK[a.overall.label] ?? 0 }); }
        catch { scanned.set(s, { err: 1, rank: null }); }
        done++; if (btn.isConnected) btn.textContent = `Scanning… ${done}/${list.length}`;
        if ($('#rows')) drawRows();
      }
    }));
    if (btn.isConnected) { btn.textContent = 'Scan waves (top 40)'; btn.disabled = false; }
  }

  // ---------- stock page ----------
  const view = { tf: '1d', scen: 0, cloud: true, swings: true, log: null };
  async function stockPage(sym) {
    await uniReady;
    const u = uniMap.get(sym) || { s: sym };
    document.title = `${sym} — WaveFolio`;
    app.innerHTML = `<div class="loading">Analysing ${esc(sym)} on daily, weekly and monthly charts…</div>`;
    let A;
    try { A = await analyzeAll(sym); } catch (e) { app.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    if (location.hash.replace(/^#\/?s\//, '').toUpperCase() !== encodeURIComponent(sym).toUpperCase()) return; // navigated away
    const daily = A.charts.find((c) => !c.error);
    if (!daily) { app.innerHTML = `<div class="err">Could not load ${esc(sym)}: ${esc(A.charts[0].error)}. Check the NSE symbol (e.g. <b>M&amp;M</b>, <b>BAJAJ-AUTO</b>).</div>`; return; }
    if (!A.res[view.tf] || A.res[view.tf].error) view.tf = TFS.find((t) => !A.res[t].error);
    view.scen = 0;
    const prev = daily.prevClose, chg = prev ? (daily.price - prev) / prev : null;
    const name = daily.name || u.n || sym;
    const lo = daily.low52, hi = daily.high52, p52 = hi > lo ? Math.min(1, Math.max(0, (daily.price - lo) / (hi - lo))) : null;
    app.innerHTML = `
      <div class="shead">
        <div>
          <h1>${esc(name)} <button class="btn" id="star" title="Watchlist" style="font-size:14px;padding:2px 8px;vertical-align:middle">${watch.has(sym) ? '★' : '☆'}</button></h1>
          <div class="sub">NSE: <b class="mono">${esc(sym)}</b>${daily.exchange ? ' · ' + esc(daily.exchange) : ''}</div>
          <div class="price">₹${fmt(daily.price)}${chg != null ? `<small class="${chg >= 0 ? 'pos' : 'neg'}">${chg >= 0 ? '+' : ''}${(chg * 100).toFixed(2)}%</small>` : ''}</div>
          ${p52 != null ? `<div class="range52"><div class="bar"><div class="dot" style="left:calc(${(p52 * 100).toFixed(1)}% - 2px)"></div></div><div class="lbl"><span>52w low ${fmt(lo)}</span><span>52w high ${fmt(hi)}</span></div></div>` : ''}
        </div>
        <div class="card verdict" id="verdict"><div class="muted">Loading fundamentals…</div></div>
      </div>
      <div class="tfsum" id="tfsum"></div>
      <div class="main2">
        <div class="card">
          <div class="charthead">
            <div class="tabs" id="tabs">${TFS.map((t) => `<button data-t="${t}" ${A.res[t].error ? 'disabled' : ''}>${NW.TF[t].name}</button>`).join('')}</div>
            <div class="scen" id="scen"></div>
            <div class="toggles"><label><input type="checkbox" id="tg-cloud" ${view.cloud ? 'checked' : ''}> Cloud</label><label><input type="checkbox" id="tg-sw" ${view.swings ? 'checked' : ''}> Swings</label><label><input type="checkbox" id="tg-log"> Log</label></div>
          </div>
          <div id="chart"></div>
          <div class="legend">
            <span><i style="background:#22d3ee"></i>Wave count</span><span><i style="background:#64748b"></i>Swings</span>
            <span><i style="background:#fbbf24"></i>Confirmation line</span><span><i style="background:#f87171"></i>Invalidation</span>
            <span><i style="background:#4ade80"></i>Targets</span><span><i style="background:rgba(74,222,128,.5)"></i><i style="background:rgba(248,113,113,.5);margin-left:-3px"></i>Ichimoku spans</span>
          </div>
        </div>
        <div class="grid" style="align-content:start">
          <div class="card" id="scenario"></div>
          <div class="card" id="levels"></div>
        </div>
      </div>
      <div class="card" id="rules" style="margin-top:16px"></div>
      <div class="row3">
        <div class="card" id="fund"><h3>Fundamentals</h3><div class="muted">Loading…</div></div>
        <div class="grid" style="align-content:start">
          <div class="card" id="quality"><h3>Quality checklist</h3><div class="muted">Loading…</div></div>
          <div class="card"><h3>Filings, concalls &amp; order book</h3>
            <div class="links">
              <a target="_blank" rel="noopener" href="https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(sym)}">NSE quote &amp; filings</a>
              <a target="_blank" rel="noopener" href="https://www.bseindia.com/corporates/ann.html">BSE announcements</a>
              <a target="_blank" rel="noopener" href="https://www.screener.in/company/${encodeURIComponent(sym)}/consolidated/">Screener (concall docs)</a>
              <a target="_blank" rel="noopener" href="https://www.tradingview.com/chart/?symbol=NSE%3A${encodeURIComponent(sym)}">TradingView</a>
            </div>
            <p class="muted" style="font-size:13px;margin:10px 0 0">Coming next: AI summaries of the latest concall transcript and investor presentation (guidance, order book, margins), read from NSE/BSE filings.</p>
          </div>
        </div>
      </div>`;
    $('#star').addEventListener('click', (e) => { watch.has(sym) ? watch.delete(sym) : watch.add(sym); saveWatch(); e.target.textContent = watch.has(sym) ? '★' : '☆'; });
    $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { view.tf = b.dataset.t; view.scen = 0; renderTF(A); } });
    $('#scen').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { view.scen = +b.dataset.k; renderTF(A); } });
    $('#tg-cloud').addEventListener('change', (e) => { view.cloud = e.target.checked; renderTF(A); });
    $('#tg-sw').addEventListener('change', (e) => { view.swings = e.target.checked; renderTF(A); });
    $('#tg-log').addEventListener('change', (e) => { view.log = e.target.checked; renderTF(A, true); });
    renderTFSummary(A);
    renderTF(A);
    renderVerdict(A, null);
    try {
      const f = await fund(sym, daily.price);
      renderFund(f); renderVerdict(A, f);
    } catch (e) {
      $('#fund').innerHTML = `<h3>Fundamentals</h3><div class="muted">Not available for this symbol (${esc(e.message)}).</div>`;
      $('#quality').innerHTML = '<h3>Quality checklist</h3><div class="muted">—</div>';
      renderVerdict(A, { error: true });
    }
  }

  function renderTFSummary(A) {
    $('#tfsum').innerHTML = TFS.map((t) => {
      const r = A.res[t];
      if (r.error) return `<div class="card tfcard"><div class="tfn">${NW.TF[t].name}</div><div class="muted">${esc(r.error)}</div></div>`;
      const p = r.primary, b = r.bias, lv = p?.levels || {};
      return `<div class="card tfcard ${t === view.tf ? 'on' : ''}" data-t="${t}">
        <div class="vrow" style="justify-content:space-between"><span class="tfn">${r.name}</span><span class="badge t-${b.tone} bg-${b.tone}">${esc(b.label)}${b.tested ? ' ✓' : ''}</span></div>
        <div class="pat">${p ? esc(p.name) : 'No clear pattern'}</div>
        ${p && p.now ? `<div class="nowline">Now in: ${esc(p.now)}</div>` : ''}
        <div class="lv">${p ? [lv.invalidation != null ? `Invalidation ${fmt(lv.invalidation)}` : '', lv.t1 != null ? `T1 ${fmt(lv.t1)}` : '', lv.t2 != null ? `T2 ${fmt(lv.t2)}` : '', lv.rangeLow != null ? `Range ${fmt(lv.rangeLow)}–${fmt(lv.rangeHigh)}` : ''].filter(Boolean).join(' · ') : esc(r.cloud.text)}</div>
      </div>`;
    }).join('');
    $('#tfsum').querySelectorAll('.tfcard[data-t]').forEach((c) => c.addEventListener('click', () => { view.tf = c.dataset.t; view.scen = 0; renderTF(A); }));
  }

  function renderVerdict(A, f) {
    const o = A.overall, q = f && !f.error ? f.quality : null;
    let label = o.label, tone = o.tone, line = o.text;
    if (q) {
      const good = q.grade === 'Strong' || q.grade === 'Good';
      if (o.label === 'BUY') { label = good ? 'BUY — strong candidate' : 'BUY — trade only'; tone = good ? 'buy' : 'watch'; line = good ? 'Tested wave setup on a fundamentally sound business.' : 'Tested wave setup, but fundamentals are weak — treat as a short-term trade with a strict stop.'; }
      else if (o.label === 'HOLD') { label = good ? 'HOLD — quality uptrend' : 'HOLD'; line = good ? 'Uptrend on a quality business. Add on the next tested setup, not on strength.' : o.text; }
      else if (o.label === 'AVOID / SELL') { line = good ? 'Good business, but the waves point down. Wait for the correction to complete.' : 'Weak waves and weak fundamentals.'; }
      else if (o.label === 'WATCH' || o.label === 'NEUTRAL') { label = good ? 'WATCHLIST — quality, no setup' : o.label; line = good ? 'Quality business without an active wave setup. ' + o.text : o.text; }
    }
    $('#verdict').innerHTML = `
      <div class="vrow" style="justify-content:space-between"><span class="muted" style="font-size:12px;letter-spacing:.08em;text-transform:uppercase">Combined view</span>
      ${q ? `<span class="badge t-${q.grade === 'Strong' ? 'buy' : q.grade === 'Good' ? 'bull' : q.grade === 'Average' ? 'watch' : 'bear'}">Fundamentals: ${q.grade} (${q.score}/${q.out})</span>` : ''}</div>
      <div style="margin-top:8px"><span class="big t-${tone} bg-${tone}">${esc(label)}</span></div>
      <p>${esc(line)}</p>
      ${A.overall.label === 'BUY' ? '<p class="dim" style="font-size:12px">This setup won about 85% of the time to target 1 in the backtest, with small wins and 1R losses. Always use the invalidation level as the stop.</p>' : ''}`;
  }

  function scenarios(r) { return [r.primary, ...(r.alternates || [])].filter(Boolean); }

  function renderTF(A, keepRange) {
    const r = A.res[view.tf], bars = A.charts[TFS.indexOf(view.tf)].bars;
    $('#tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === view.tf));
    $('#tfsum').querySelectorAll('.tfcard').forEach((c) => c.classList.toggle('on', c.dataset.t === view.tf));
    const sc = scenarios(r), p = sc[view.scen] || null;
    $('#scen').innerHTML = sc.map((s, k) => `<button data-k="${k}" class="${k === view.scen ? 'on' : ''}">${k ? 'Alternate ' + k : 'Primary'}</button>`).join('');
    const logDefault = view.tf !== '1d';
    const useLog = view.log ?? logDefault; $('#tg-log').checked = useLog;
    drawChart(bars, r, p, useLog, keepRange);
    // scenario card
    const b = view.scen ? null : r.bias;
    $('#scenario').innerHTML = `<h3>${r.name} scenario${view.scen ? ' — alternate ' + view.scen : ''}</h3>
      ${b ? `<div style="margin-bottom:8px"><span class="badge t-${b.tone} bg-${b.tone}">${esc(b.label)}${b.tested ? ' · backtested' : ''}</span></div>` : ''}
      <p class="scenario-text"><b>${p ? esc(p.name) : 'No rule-valid pattern'}</b></p>
      ${p && p.now ? `<p class="nowbox"><span>Now in</span>${esc(p.now)}</p>` : ''}
      <p class="scenario-text">${p ? esc(p.text) : 'No pattern that passes the hard rules ends near the current price. The market is most likely inside a larger complex correction.'}</p>
      ${b ? `<p class="scenario-text muted">${esc(b.why)}</p>` : ''}
      <p class="dim" style="font-size:12px;margin:0">Ichimoku: price ${esc(r.cloud.text)}. Swing size ${r.threshold.toFixed(1)}% (×1.8 for the larger degree).</p>`;
    // levels
    const lv = p?.levels || {}, close = r.close;
    const L = [
      ['Invalidation (stop)', lv.invalidation, 'bad'], [p?.type === 'CORR' && p.dir === 1 ? 'Buy trigger (0-B line now)' : 'Confirmation line now', lv.trigger, 'pend'],
      ['Wave 2 end', lv.wave2, ''], ['Target 1', lv.t1, 'ok'], ['Target 2', lv.t2, 'ok'], ['Range high', lv.rangeHigh, ''], ['Range low', lv.rangeLow, ''],
    ].filter((x) => x[1] != null && isFinite(x[1]));
    $('#levels').innerHTML = `<h3>Levels</h3>${L.length ? `<table class="levels">${L.map(([n, v, c]) => `<tr><td>${n}</td><td class="${c}">${fmt(v)} <span class="dim" style="font-weight:400">(${((v / close - 1) * 100).toFixed(1)}%)</span></td></tr>`).join('')}</table>` : '<div class="muted">No levels — no active pattern.</div>'}
      <p class="dim" style="font-size:12px;margin:8px 0 0">Last close ${fmt(close)} · ${new Date(bars[bars.length - 1].t).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</p>`;
    // rules
    $('#rules').innerHTML = `<h3>Rule check — ${p ? esc(p.name) : 'none'} (${r.name})</h3>${p ? `<table class="rules"><tbody>${p.rules.map((x) => `<tr><td class="st ${x.ok === true ? 'ok' : x.ok === false ? 'bad' : 'pend'}">${x.ok === true ? 'PASS' : x.ok === false ? 'FAIL' : 'PENDING'}</td><td>${esc(x.name)}<div class="kind">${esc(x.kind)}</div></td><td class="muted">${esc(x.detail || '')}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">Nothing to check.</div>'}`;
  }

  // future bar times for the forward-shifted Ichimoku spans
  function nextTime(t, tf) {
    const d = new Date(t * 1000);
    if (tf === '1mo') { d.setUTCMonth(d.getUTCMonth() + 1); return d.getTime() / 1000; }
    if (tf === '1wk') return t + 7 * 86400;
    do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
    return d.getTime() / 1000;
  }
  function drawChart(bars, r, p, useLog, keepRange) {
    const el = $('#chart');
    let range = null;
    if (activeChart) { if (keepRange) range = activeChart.timeScale().getVisibleLogicalRange(); activeChart.remove(); }
    const ch = LW.createChart(el, {
      autoSize: true, layout: { background: { color: 'transparent' }, textColor: '#8b9ab8', fontSize: 11 },
      grid: { vertLines: { color: 'rgba(36,49,77,.5)' }, horzLines: { color: 'rgba(36,49,77,.5)' } },
      rightPriceScale: { borderColor: '#24314d', mode: useLog ? 1 : 0 }, timeScale: { borderColor: '#24314d', rightOffset: 8 },
      crosshair: { mode: 0 }, localization: { priceFormatter: (v) => fmt(v) },
    });
    activeChart = ch;
    const T = bars.map((b) => Math.floor(b.t / 1000));
    const cs = ch.addCandlestickSeries({ upColor: '#22c55e', downColor: '#ef4444', borderVisible: false, wickUpColor: '#22c55e', wickDownColor: '#ef4444' });
    cs.setData(bars.map((b, i) => ({ time: T[i], open: b.o, high: b.h, low: b.l, close: b.c })));
    if (view.cloud) {
      const ft = T.slice(); while (ft.length < r.ich.sa.length) ft.push(nextTime(ft[ft.length - 1], view.tf));
      const mk = (arr, color) => { const s = ch.addLineSeries({ color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }); s.setData(arr.map((v, i) => (v == null ? { time: ft[i] } : { time: ft[i], value: v }))); };
      mk(r.ich.sa, 'rgba(74,222,128,.55)'); mk(r.ich.sb, 'rgba(248,113,113,.55)');
    }
    if (view.swings && r.pivots?.length) {
      const pts = [...r.pivots, r.live].filter(Boolean).map((q) => ({ time: T[q.i], value: q.p }));
      const sw = ch.addLineSeries({ color: 'rgba(100,116,139,.8)', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      sw.setData(dedupe(pts));
    }
    const markers = [];
    if (p) {
      const wl = ch.addLineSeries({ color: '#22d3ee', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      wl.setData(dedupe(p.P.map((q) => ({ time: T[q.i], value: q.p }))));
      if (p.livePt && p.livePt.i > p.P[p.P.length - 1].i) {
        const e = p.P[p.P.length - 1], lv2 = ch.addLineSeries({ color: '#22d3ee', lineWidth: 2, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
        lv2.setData([{ time: T[e.i], value: e.p }, { time: T[p.livePt.i], value: p.livePt.p }]);
        const hi = p.livePt.p > e.p;
        markers.push({ time: T[p.livePt.i], position: hi ? 'aboveBar' : 'belowBar', color: '#fbbf24', shape: hi ? 'arrowDown' : 'arrowUp', text: p.liveLabel + ' (now)' });
      }
      p.P.forEach((q, k) => {
        const nb = p.P[k + 1] || p.P[k - 1], high = nb ? q.p > nb.p : true;
        markers.push({ time: T[q.i], position: high ? 'aboveBar' : 'belowBar', color: '#22d3ee', shape: high ? 'arrowDown' : 'arrowUp', text: p.labels[k] });
      });
      if (p.line) {
        const [a, b] = p.line, last = bars.length - 1, at = (j) => a.p + (b.p - a.p) / Math.max(1, b.i - a.i) * (j - a.i);
        const ln = ch.addLineSeries({ color: '#fbbf24', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
        const end = Math.min(last, Math.max(b.i, p.end) + Math.max(10, Math.round((p.end - a.i) * 0.8)));
        const v = at(end); if (v > 0) ln.setData([{ time: T[a.i], value: a.p }, { time: T[end], value: v }]);
      }
      const lv = p.levels || {};
      const pl = (price, color, title, style = 2) => { if (price != null && isFinite(price) && price > 0) cs.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }); };
      pl(lv.invalidation, '#f87171', 'Invalidation'); pl(lv.t1, '#4ade80', 'T1'); pl(lv.t2, '#4ade80', 'T2');
      pl(lv.trigger, '#fbbf24', 'Trigger', 3); pl(lv.rangeHigh, '#94a3b8', 'Range high'); pl(lv.rangeLow, '#94a3b8', 'Range low');
    }
    markers.sort((a, b) => a.time - b.time); cs.setMarkers(markers);
    if (range) ch.timeScale().setVisibleLogicalRange(range);
    else {
      const minBars = view.tf === '1d' ? 260 : view.tf === '1wk' ? 200 : 160;
      const from = p ? Math.min(p.P[0].i - 15, bars.length - minBars) : bars.length - minBars;
      ch.timeScale().setVisibleLogicalRange({ from: Math.max(0, from), to: bars.length + 6 });
    }
  }
  function dedupe(pts) { const out = []; for (const x of pts) { if (out.length && out[out.length - 1].time >= x.time) continue; out.push(x); } return out; }

  function renderFund(f) {
    const q = f.quality;
    const K = [
      ['Market cap', f.marketCap ? '₹' + cr(f.marketCap) + ' Cr' : '—'], ['PE (TTM)', num(f.pe)], ['Price / book', num(f.pb)], ['EPS (TTM)', fmt(f.eps)],
      ['ROE', pct(f.roe)], ['ROCE', f.isFinancial ? 'n/a (bank)' : pct(f.roce)], ['Debt / equity', f.isFinancial ? 'n/a' : num(f.debtToEquity, 2)], ['Net margin', pct(f.netMargin)],
      ['Sales CAGR 3y', pct(f.salesCagr3)], ['Profit CAGR 3y', pct(f.profitCagr3)], ['Book value', fmt(f.bookValue)], ['CFO / profit', f.cfoToProfit == null ? '—' : num(f.cfoToProfit, 2) + '×'],
    ];
    const H = (f.history || []).slice().reverse();
    $('#fund').innerHTML = `<h3>Fundamentals${f.lastFY ? ` · FY to ${esc(f.lastFY.slice(0, 7))}` : ''}</h3>
      <div class="kv">${K.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      ${H.length ? `<div class="tablewrap" style="margin-top:14px"><table class="hist"><thead><tr><th>Year</th><th class="n">Revenue ₹Cr</th><th class="n">Net profit ₹Cr</th><th class="n">ROE</th><th class="n">ROCE</th><th class="n">Cash from ops ₹Cr</th></tr></thead><tbody>
        ${H.map((h) => `<tr><td>${esc(h.year)}</td><td class="n">${cr(h.revenue)}</td><td class="n">${cr(h.netIncome)}</td><td class="n">${pct(h.roe)}</td><td class="n">${f.isFinancial ? '—' : pct(h.roce)}</td><td class="n">${cr(h.cfo)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      <p class="dim" style="font-size:12px;margin:10px 0 0">Annual consolidated figures from Yahoo Finance${f.reportCurrency && f.reportCurrency !== 'INR' ? ` (reported in ${esc(f.reportCurrency)}, converted at ₹${num(f.fx, 2)})` : ''}. ROE uses average equity; ROCE = EBIT ÷ (total assets − current liabilities). Check the annual report before acting, especially for banks and companies after mergers.</p>`;
    $('#quality').innerHTML = `<h3>Quality checklist · ${q.grade} (${q.score}/${q.out})</h3><ul class="checks">${q.points.map((x) => `<li><span>${esc(x.name)}</span><span class="${x.ok === true ? 'ok' : x.ok === false ? 'bad' : 'dim'}">${x.ok === true ? '✓' : x.ok === false ? '✗' : 'no data'} <span class="dim">${x.val == null ? '' : /PE/.test(x.name) || /Debt/.test(x.name) ? num(x.val, 2) : /Cash/.test(x.name) ? num(x.val, 2) + '×' : pct(x.val)}</span></span></li>`).join('')}</ul>`;
  }

  // ---------- method page ----------
  function aboutPage() {
    app.innerHTML = `<div class="about">
      <h1>How the calls are made</h1>
      <p class="muted">Every stock page runs an automated NEoWave analysis in your browser on daily, weekly and monthly candles, using Glenn Neely's rules plus the course method (faster-retracement start, two-stage confirmation, Ichimoku).</p>
      <h2>Wave engine</h2>
      <ul>
        <li>Swings are found with a volatility-scaled zigzag (2.5× ATR% daily, 1.6× weekly, 1.2× monthly) at two degrees, then compacted into larger structures.</li>
        <li>Each candidate is checked against hard rules: zigzag (B ≤ 61.8%, B time ≥ A, C beyond A), flat (B ≥ 61.8%), impulse (wave 2 ≤ 61.8%, wave 3 not shortest, no 2-4 overlap, one extension), triangle (B shorter in time than A, 3 of 4 legs retrace ≥ 50%, clean B-D line), diametric (similar leg times).</li>
        <li>Patterns that broke a rule, or already hit both targets, are dropped. The rest are ranked, and the top three are shown as primary and alternates with their full rule tables.</li>
      </ul>
      <h2>Signal policy (from the 10-year Nifty 50 backtest)</h2>
      <ul>
        <li><b>BUY</b> only for a completed zigzag or flat with the 0-B line broken (stage 1), not yet past target 1. It beat random entries at every swing size (about +0.12–0.17R per trade vs +0.03–0.07R) and was positive in every year 2017–2026.</li>
        <li>Short setups, triangle thrusts and wave-3 entries were no better than random, so they are shown as context only (Bearish, Thrust expected, Bullish wave 3), never as a trade signal.</li>
        <li>Stop = invalidation level. Target 1 = end of wave B; target 2 = start of the correction.</li>
      </ul>
      <h2>Fundamentals</h2>
      <ul>
        <li>From annual statements: PE = price ÷ trailing EPS; ROE = net profit ÷ average equity; ROCE = EBIT ÷ (total assets − current liabilities).</li>
        <li>The quality checklist awards one point each for ROE ≥ 15%, ROCE ≥ 15%, D/E ≤ 1, 3-year sales and profit growth ≥ 10%, PE 0–40 and cash from operations ≥ 80% of profit (banks skip ROCE, D/E and cash flow).</li>
      </ul>
      <h2>Limits</h2>
      <ul><li>Automated counts are a starting point. NEoWave counts are probabilities; always check the alternate and respect invalidation.</li><li>Data is delayed and for personal use. This is not investment advice.</li></ul>
    </div>`;
  }

  route();
})();
