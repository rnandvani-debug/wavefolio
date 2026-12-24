/* WaveFolio: course-informed checks, shown inside Technicals > Wave inspector with a short line on Overview.
   A diagnostic layer for the count that is selected on the chart. It reads the settled candles already on the page.
   It never changes the count, a verdict, a rank, a saved view or the signal log, and it is not a scanner. */
(function (root) {
  'use strict';
  const S = { min: 0, custom: 6, wk: false, alts: null, key: '' }; // session state only; nothing is saved
  const H = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const UNIT = { '1d': ['session', 'sessions'], '1wk': ['week', 'weeks'], '1mo': ['month', 'months'] };
  const TFN = { '1d': 'Daily', '1wk': 'Weekly', '1mo': 'Monthly' };
  const tag = (t, cls) => `<span class="tag ${cls || ''}">${H(t)}</span>`;
  const ST = { Met: 'tag-ok', Pending: 'tag-inf', Expired: 'tag-warn', Unknown: '', Faster: 'tag-ok', 'Equal time': 'tag-inf', Slower: 'tag-warn' };
  const yn = (v, y = 'Yes', n = 'No') => (v == null ? tag('Unknown') : v ? tag(y, 'tag-ok') : tag(n, 'tag-warn'));
  const rs = (x, n = 2) => (x == null ? '—' : Number(x).toLocaleString('en-IN', { maximumFractionDigits: n, minimumFractionDigits: n }));
  const ratio = (s) => (s ? `${rs(s.ratio, 2)}` : 'Unknown');

  function render(ctx) {
    const { el, ov, sym, p, bars, tf, NW, quality, higher, scenarios, frame } = ctx, C = root.WFCourse, u = UNIT[tf] || UNIT['1d'], un = (n) => (n === 1 ? u[0] : u[1]);
    if (!el) return;
    const key = sym + '|' + tf + '|' + (p ? p.P.map((x) => x.i).join(',') : ''); if (key !== S.key) { S.key = key; S.alts = null; }
    if (!C || !root.WaveAudit || !p || !p.P) { el.innerHTML = ''; if (ov) ov.innerHTML = `<h3>Wave checks</h3><div class="na">Unavailable: no count is selected on the ${H(TFN[tf] || tf)} chart.</div>`; return; }
    const auto = tf === '1d' || S.wk, min = auto ? S.min : 0;
    const d = C.build({ bars, pattern: p, pivots: C.swings(NW, bars, tf, p.sw), tf, minimum: min, quality });
    const dt = (i) => (i == null ? '—' : bars[i] ? d.dateOf(i) : `${i - d.pin.asOfBar} ${un(i - d.pin.asOfBar)} after the last candle`);
    const pin = d.pin, below = d.legs.filter((l) => l.below);

    // ---- 1. the pinned count
    const pinHtml = `<h4>The count being checked <span class="dim small">(pinned: nothing below moves these pivots)</span></h4>
      <div class="wc-facts"><div><em>Instrument</em><b>${H(sym)}</b></div><div><em>Source</em><b>Settled ${H((TFN[tf] || tf).toLowerCase())} candles from the site's price feed, as adjusted by the provider</b></div>
      <div><em>Method · pattern</em><b>${H(pin.method)} · ${H(pin.pattern)}</b></div><div><em>Degree · swing size</em><b>${H(pin.degree || 'Not stated')} · ${H(String(pin.swing))}× base</b></div>
      <div><em>As-of candle</em><b>${H(pin.asOfDate)} · bar ${pin.asOfBar}</b></div><div><em>Rebuilt or missing sessions</em><b>${pin.rebuilt.length} rebuilt · ${pin.missing.length} missing</b></div></div>
      <div class="tablewrap flat"><table class="scr coh wi"><thead><tr><th>Pivot</th><th>Bar</th><th>Date</th><th class="n">Price</th></tr></thead><tbody>${pin.pivots.map((x) => `<tr><td><b>${H(x.label)}</b></td><td>${x.bar}</td><td>${H(x.date)}</td><td class="n">${rs(x.price)}</td></tr>`).join('')}</tbody></table></div>
      ${d.notes.map((n) => `<div class="note warn">${H(n)}</div>`).join('')}`;

    // ---- 2. filter this count
    const opts = [[0, 'Off (shipped baseline: no minimum)'], [2, '2'], [3, 'Positional filter: 3 intervals (4 candles)'], [4, '4'], [5, '5'], [8, '8'], [-1, 'Custom']];
    const isCustom = S.min > 0 && ![2, 3, 4, 5, 8].includes(S.min);
    const filt = `<h4>Filter this count <span class="dim small">(same pivots, measured against a minimum you choose)</span></h4>
      <p class="small muted">Preview only. It marks the legs of <b>this</b> count that are shorter than the minimum and never swaps in a longer pattern. The connector wave X, an unfinished swing and smaller sub-waves are not measured against it.</p>
      <label class="small">Minimum elapsed ${H(u[1])} per leg <select id="wc-min">${opts.map(([v, t]) => `<option value="${v}" ${(v === -1 ? isCustom : v === S.min && !isCustom) ? 'selected' : ''}>${H(t)}</option>`).join('')}</select></label>
      ${isCustom || S.min === -1 ? ` <label class="small">Custom <input id="wc-cus" type="number" min="1" max="250" step="1" value="${S.custom}" style="width:5em"></label>` : ''}
      ${tf !== '1d' ? ` <label class="small"><input type="checkbox" id="wc-wk" ${S.wk ? 'checked' : ''}> Apply on this ${H((TFN[tf] || '').toLowerCase())} chart too <span class="dim">(off by default: the preview is meant for daily charts)</span></label>` : ''}
      <div class="note ${min > 0 && below.length ? 'warn' : ''}" id="wc-fres">${min <= 0 ? 'No minimum applied. Every leg is shown as measured.' : below.length ? `<b>${min === 3 ? 'Does not pass positional filter' : 'Does not pass the ' + min + '-' + H(un(1)) + ' preview filter'}.</b> ${below.length} of ${d.legs.length} completed legs last under ${min} ${H(un(min))}: ${below.map((l) => `${H(l.name)} (${l.duration})`).join(', ')}. The count itself is unchanged; a fast move can still be a real wave, so these legs are kept and marked.` : `<b>${min === 3 ? 'Passes positional filter' : 'Passes the ' + min + '-' + H(un(1)) + ' preview filter'}.</b> Every measured leg lasts at least ${min} ${H(un(min))}. This is a duration check only, not a quality score and not a probability.`}</div>
      <div class="tablewrap flat"><table class="scr coh wi"><thead><tr><th>Leg</th><th class="n">Elapsed ${H(u[1])}</th><th class="n">Candles incl. both ends</th><th class="n">End-to-end move</th><th class="n">High-low coverage</th><th>Marks</th></tr></thead><tbody>
      ${d.legs.map((l) => `<tr class="wc-r" data-a="${l.i0}" data-z="${l.i1}" tabindex="0"><td><b>${H(l.name)}</b></td><td class="n">${l.duration}</td><td class="n">${l.inclusive}</td><td class="n">${rs(Math.abs(l.move) / 100)}</td><td class="n">${l.coverage == null ? 'Unknown' : rs(l.coverage / 100)}</td><td>${[l.below ? tag('under the preview minimum', 'tag-warn') : '', l.connector ? tag('connector: not filtered') : '', l.sparse ? tag('few candles: check a lower timeframe', 'tag-inf') : '', l.sameBar ? tag('same candle: order unknown', 'tag-warn') : ''].join(' ') || '<span class="dim">none</span>'}</td></tr>`).join('')}
      </tbody></table></div>`;

    // ---- 3. find alternatives
    const altRows = S.alts ? S.alts.map((a) => `<tr><td>${a.pinned ? '<b>Selected count</b>' : H(a.from)}</td><td>${H(a.name)} <span class="dim small">${H(a.method)}</span></td><td>${H(a.d0)} to ${H(a.d1)}</td><td class="n">${a.span}</td><td>${H(a.legs)}</td><td>${H(a.stage)}</td><td>${H(a.engine)}</td><td>${H(a.why)}</td></tr>`).join('') : '';
    const alts = `<h4>Find alternatives <span class="dim small">(a separate search; the selected count stays selected)</span></h4>
      <p class="small muted">Runs the count search again on the same candles under other duration settings and lists what it finds beside the selected count. A different date range is a different pattern at a different horizon, not a better version of this one.</p>
      <button class="btn" id="wc-find" type="button">${S.alts ? 'Search again' : 'Find alternatives'}</button>
      ${S.alts ? `<div class="tablewrap flat"><table class="scr coh wi" id="wc-alts"><thead><tr><th>From</th><th>Pattern</th><th>Date range</th><th class="n">Span, ${H(u[1])}</th><th>Leg durations</th><th>Stage</th><th>Engine setting</th><th>Why it differs</th></tr></thead><tbody>${altRows}</tbody></table></div>` : ''}`;

    // ---- 4. point zero
    const z = d.pointZero, seg = (s) => (s ? `move ${H(dt(s.from.i))} to ${H(dt(s.to.i))} formed in ${s.formed} ${H(un(s.formed))}; ${s.returned != null ? `fully retraced on ${H(dt(s.returnBar))}, ${s.returned} ${H(un(s.returned))} later (known from that candle, ${d.pin.asOfBar - s.returnBar} ${H(un(d.pin.asOfBar - s.returnBar))} ago)` : s.state === 'Pending' ? `not yet retraced, ${s.formed - s.elapsed} ${H(un(s.formed - s.elapsed))} left before the comparison closes` : `not fully retraced within its own ${s.formed} ${H(un(s.formed))}`}` : '');
    const pz = `<h4>Starting point (point zero) <span class="dim small">candidate for review, never accepted automatically</span></h4>
      <table class="levels"><tr><td>Move that ended at this count's start</td><td>${z.own ? `${tag(z.own.state, ST[z.own.state] || '')} ${seg(z.own)}` : `${tag('Unknown')} ${H(z.why)}`}</td></tr>
      <tr><td>Latest swing retraced strictly faster than it formed</td><td>${z.strict ? `${H(dt(z.strict.to.i))} at ${rs(z.strict.to.p)}: ${seg(z.strict)}${z.strictIsCount ? ' ' + tag('same as this count\'s start', 'tag-ok') : ''}` : 'None on this swing list.'}</td></tr>
      <tr><td>If equal time also qualifies</td><td>${z.incl ? (z.sameOrigin ? 'Same candidate: allowing equal time changes nothing here.' : `Candidate moves to ${H(dt(z.incl.to.i))} at ${rs(z.incl.to.p)}: ${seg(z.incl)}`) : 'None on this swing list.'}</td></tr></table>
      <p class="dim small">Measured on the swing list this count was found on, using only candles up to ${H(pin.asOfDate)}. Equal time is treated as a boundary case and is reported separately from strictly faster. A swing whose comparison is still open is Pending; nothing is reset backwards.</p>`;

    // ---- 5. adjacent comparisons
    const pairs = `<h4>Neighbouring legs: time and price</h4>
      <div class="tablewrap flat"><table class="scr coh wi"><thead><tr><th>Pair</th><th class="n">Time, shorter ÷ longer</th><th class="n">Coverage, smaller ÷ larger</th><th>Same-degree candidate <span class="dim">(time or price at one third)</span></th><th>Strict diagnostic <span class="dim">(time and price)</span></th></tr></thead><tbody>
      ${d.pairs.map((x) => `<tr><td>${H(x.pair)}</td><td class="n">${ratio(x.time)}</td><td class="n">${ratio(x.price)}</td><td>${yn(x.either)}</td><td>${yn(x.both)}</td></tr>`).join('') || '<tr><td colspan="5" class="dim">Fewer than two completed legs.</td></tr>'}
      </tbody></table></div>
      <p class="dim small">Coverage is the highest high minus the lowest low across each leg's own candles, in paise, not the end-to-end move. Complexity is not compared: this count carries no internal sub-wave counts, so that input is Unknown. These two columns are shown side by side and neither feeds the confidence rating, which already accounts for short legs once.</p>`;

    // ---- 6. pattern checks
    const tests = d.audit ? d.audit.tests : [];
    const fam = `<h4>Pattern timing checks <span class="dim small">${d.kind ? H(d.kind === 'ABC' ? 'A-B-C' : d.kind) : 'not run'}</span></h4>
      ${d.elliott ? '<div class="note">This count is labelled Elliott Wave. The NEoWave and course checks below are shown for comparison only and are not applied to it as rules.</div>' : ''}
      ${tests.length ? `<table class="levels">${tests.map((t) => `<tr><td>${H(t.label)}${/^Course/.test(t.label) || /timing/i.test(t.label) ? ' <span class="dim small">course filter</span>' : ''}</td><td>${yn(t.pass, 'Met', 'Not met')} <span class="muted">${H(t.evidence)}</span></td></tr>`).join('')}
        ${d.bOverA ? `<tr><td>B against A</td><td>B is ${rs(d.bOverA.ratio * 100, 1)}% of A in price and took ${d.bOverA.bTime} against ${d.bOverA.aTime} ${H(u[1])}: ${H(d.bOverA.read)}.${d.bOverA.bTime < d.bOverA.aTime ? ' B is shorter in time than A: review whether B is unfinished or another family fits. No other shape is forced here.' : d.bOverA.bTime === d.bOverA.aTime ? ' B and A took equal time. The course asks for B to take more time than A, so equal time is a boundary case here and is left for review.' : ''}</td></tr>` : ''}</table>` : `<div class="na">${H(d.reason || 'Not available for this count.')}</div>`}
      <p class="dim small">Triangles, terminals, diametrics and symmetricals have no dedicated checks in this layer and are reported as not covered, not as passed. Connector waves are compared with both neighbours in the table above.</p>`;

    // ---- 7. channel
    const ch = d.channel, chan = `<h4>Channel and line</h4>${ch ? `<table class="levels"><tr><td>${H(ch.name)}</td><td>slope ${rs(ch.slope)} per ${H(u[0])} (${rs(ch.slopePct * 100, 3)}% of the starting price)${ch.width != null ? `, channel width ${rs(ch.width)}` : ''}</td></tr>
      ${ch.n ? `<tr><td>Touches within ${rs(ch.tol * 100, 2)}% of either line</td><td>${ch.wick} of ${ch.n} candles by high or low · ${ch.body} by candle body</td></tr><tr><td>Closes outside the channel</td><td>${ch.out} of ${ch.n}</td></tr>` : ''}</table>` : '<div class="na">Not measured for this count.</div>'}`;

    // ---- 8. two-stage evidence
    const cf = d.confirm, cell = (x, k) => (!x ? '—' : x.unknown ? `${tag('Unknown')} <span class="muted small">${H(x.unknown)}</span>` : (() => { const s = k ? x[k] : x; return `${tag(s.state, ST[s.state] || '')}${s.at != null ? ' on ' + H(dt(s.at)) : ''}`; })());
    const dl = cf && !cf.close.unknown ? `Window: ${cf.window} completed ${H(un(cf.window))} after the pattern ended, through ${H(dt(cf.close.deadline))} (that candle included). ${cf.close.remaining} still to come.` : '';
    const conf = `<h4>After the pattern: two separate pieces of evidence</h4>${cf ? (cf.kind === 'ABC' ? `<div class="tablewrap flat"><table class="scr coh wi" id="wc-conf"><thead><tr><th>Evidence</th><th>By closing price <span class="dim">(the rule the site ships)</span></th><th>By high or low <span class="dim">(wick reading)</span></th></tr></thead><tbody>
      <tr><td>0–B line crossed</td><td>${cell(cf.close, 'line')}</td><td>${cell(cf.extreme, 'line')}</td></tr>
      <tr><td>All of wave C retraced <span class="dim small">(always by high or low)</span></td><td>${cell(cf.close, 'full')}</td><td>${cell(cf.extreme, 'full')}</td></tr></tbody></table></div>`
      : `<div class="tablewrap flat"><table class="scr coh wi" id="wc-conf"><thead><tr><th>Evidence</th><th>By closing price</th><th>By high or low</th></tr></thead><tbody><tr><td>2–4 line crossed within wave 5's own time</td><td>${cell(cf.close)}</td><td>${cell(cf.extreme)}</td></tr></tbody></table></div><p class="dim small">This is the impulse rule, measured on its own; the A-B-C window is not reused. Terminal patterns have a different window and are not covered.</p>`)
      + `<p class="dim small">${dl} The two columns can disagree: a wick through the line is not a close through it, and both readings are shown. Each row is judged on its own. Two met rows do not make a confirmed pattern without the structure and invalidation checks above, and the site's verdict is unchanged by this table.</p>` : `<div class="na">${H(d.unfinished ? 'The pattern is not finished, so there is nothing to confirm yet.' : d.reason || 'Not available for this count.')}</div>`}`;

    // ---- 9. ichimoku
    const ic = d.ichimoku, ichi = `<details class="note"><summary><b>Ichimoku context</b> <span class="dim small">optional · 9/26/52, cloud shown 26 ${H(u[1])} forward</span></summary>
      <p class="small" style="margin:8px 0">${ic.state === 'Unknown' ? `Unknown. ${H(ic.why)}` : `At ${H(pin.asOfDate)} the close is <b>${H(ic.state)}</b> the cloud visible on that candle (${rs(ic.bot)} to ${rs(ic.top)}), ${H(ic.move)} over the last 5 ${H(u[1])}.`} Context only: it never labels a wave and never confirms one. The cloud used is the one already drawn on the as-of candle, built from data 26 ${H(u[1])} earlier; no later value is read. Intraday charts are not part of this site's research data and none are shown.</p></details>`;

    // ---- 10. workflow
    const step = (n, t, v) => `<li><b>${H(n)}.</b> ${H(t)}: ${v}</li>`;
    const flow = `<h4>Review order</h4><ol class="wc-flow">
      ${step('Higher timeframe', 'context', higher && higher.length ? higher.map((h) => `${H(h.tf)} ${H(h.text)}`).join(' · ') : 'no higher timeframe count available')}
      ${step('Channel', 'touches', ch && ch.n ? `${ch.wick} wick, ${ch.body} body of ${ch.n} candles` : ch ? 'line measured' : 'not measured')}
      ${step('Family', 'pattern', `${H(pin.pattern)}${d.unsupported ? ' (not covered by this layer)' : ''}`)}
      ${step('Timing', 'checks', tests.length ? `${tests.filter((t) => t.pass === true).length} met, ${tests.filter((t) => t.pass === false).length} not met, ${tests.filter((t) => t.pass == null).length} informational` : 'not run')}
      ${step('Starting point', 'candidate', z.own ? H(z.own.state) : 'Unknown')}
      ${step('Neighbours', 'pairs', d.pairs.length ? `${d.pairs.filter((x) => x.either).length} of ${d.pairs.length} pass on time or price, ${d.pairs.filter((x) => x.both).length} on both` : 'none')}
      ${step('Ichimoku', 'context only', ic.state === 'Unknown' ? 'Unknown' : `close ${H(ic.state)} the cloud`)}
      ${step('Confirmation', 'evidence', cf && cf.kind === 'ABC' && !cf.close.unknown ? `line ${H(cf.close.line.state)}, full retrace ${H(cf.close.full.state)} (by close)` : cf && !cf.close.unknown ? `line ${H(cf.close.state)} (by close)` : 'not available')}
      ${step('Alternates', 'on this chart', `${Math.max(0, (scenarios || []).length - 1)} listed above the chart`)}</ol>`;

    el.innerHTML = `<section id="wcourse" class="wc"><h3>Course-informed checks ${tag('separate layer', 'tag-inf')}</h3>
      <p class="small muted">A second opinion on the count selected above, measured from the same settled candles. It does not change the count, the verdict, any ranking or the signal log. Leg duration is a description of the pattern, not a probability of profit. Rules here are paraphrased; no course material is reproduced.</p>
      ${pinHtml}${filt}${alts}${pz}${pairs}${fam}${chan}${conf}${ichi}${flow}
      <p class="dim small">Basis: the course filters were checked against automated transcripts of the lessons, which are unclear in places, so ambiguous points are shown as boundary cases instead of rules. The passages checked state no minimum number of candles, and none is treated as a rule. Not every lesson was reviewed. Research tool only. Not investment advice. No return or profit is guaranteed. Always verify data and use your own judgment.</p></section>`;

    // ---- overview line
    if (ov) { const bits = [];
      bits.push(`${H(TFN[tf] || tf)} · ${H(pin.pattern)} · ${d.legs.length} completed legs of ${d.legs.map((l) => l.duration).join(' / ')} ${H(u[1])}`);
      bits.push(`Starting point: ${z.own ? H(z.own.state.toLowerCase()) : 'unknown'}`);
      if (d.pairs.length) bits.push(`Neighbouring legs alike on time or price: ${d.pairs.filter((x) => x.either).length} of ${d.pairs.length}`);
      if (cf && !cf.close.unknown) bits.push(cf.kind === 'ABC' ? `After the pattern (by close): line ${H(cf.close.line.state.toLowerCase())}, full retrace ${H(cf.close.full.state.toLowerCase())}` : `2–4 line (by close): ${H(cf.close.state.toLowerCase())}`);
      if (min > 0) bits.push(min === 3 ? (below.length ? 'Does not pass positional filter (' + below.length + ' leg' + (below.length > 1 ? 's' : '') + ' under 3 intervals)' : 'Passes positional filter') : `Preview minimum ${min}: ${below.length ? below.length + ' leg' + (below.length > 1 ? 's' : '') + ' under it' : 'all legs meet it'}`);
      ov.innerHTML = `<h3>Wave checks <span class="dim small">course-informed, separate from the verdict</span></h3><ul class="vc-n">${bits.map((b) => `<li>${b}</li>`).join('')}</ul><p class="small"><a href="#" id="wc-go">Open the full checks in Technicals</a> <span class="dim">· descriptive only, not a probability</span></p>`;
      const go = ov.querySelector('#wc-go'); if (go) go.addEventListener('click', (e) => { e.preventDefault(); if (ctx.openTech) ctx.openTech(); }); }

    // ---- events
    let queued = false; const again = () => { if (queued) return; queued = true; setTimeout(() => render(ctx), 0); }, q = (s) => el.querySelector(s);
    const m = q('#wc-min'); if (m) m.addEventListener('change', () => { const v = +m.value; S.min = v === -1 ? S.custom : v; again(); });
    const cu = q('#wc-cus'); if (cu) cu.addEventListener('change', () => { const v = Math.round(+cu.value); if (v >= 1 && v <= 250) { S.custom = v; S.min = v; } again(); });
    const wk = q('#wc-wk'); if (wk) wk.addEventListener('change', () => { S.wk = wk.checked; again(); });
    const fb = q('#wc-find'); if (fb) fb.addEventListener('click', () => { S.alts = findAlternatives(ctx, d); again(); });
    el.querySelectorAll('tr.wc-r').forEach((row) => { const f = () => frame && frame(+row.dataset.a, +row.dataset.z); row.addEventListener('click', f); row.addEventListener('keydown', (e) => { if (e.key === 'Enter') f(); }); });    if (ctx.done) ctx.done();
  }

  // A separate search. The engine setting is switched only for these runs and is put back before returning.
  function findAlternatives(ctx, d) {
    const { NW, bars, tf, p, scenarios } = ctx, was = NW.config().duration, dOf = d.dateOf, out = [], seen = new Set();
    const row = (c, from, engine, pinned) => { const k = c.P.map((x) => x.i).join(','); if (seen.has(k + c.name)) return; seen.add(k + c.name);
      const a = c.P[0].i, z = c.P[c.P.length - 1].i, same = k === p.P.map((x) => x.i).join(',');
      out.push({ pinned, from, name: c.name, method: c.method === 'EW' ? 'Elliott Wave' : 'NEoWave', d0: dOf(a), d1: dOf(z), span: z - a, legs: c.P.slice(1).map((x, i) => x.i - c.P[i].i).join(' / '), stage: c.structure || c.waveLabel || '', engine,
        why: pinned ? 'The count on the chart' : same ? 'Same pivots, read as a different pattern' : a === p.P[0].i ? 'Same start, different later pivots' : `Different pivots: starts ${dOf(a)}, a ${z - a > p.P[p.P.length - 1].i - p.P[0].i ? 'longer' : 'shorter'} horizon` }); };
    row(p, 'Selected', `${NW.VERSION} · ${was}`, true);
    (scenarios || []).forEach((c) => { if (c !== p) row(c, 'Already on this chart', `${NW.VERSION} · ${was}`, false); });
    try { for (const mode of ['similar', 'min3', 'min5', 'min8']) { if (mode === was) continue; NW.setConfig({ duration: mode }); const r = NW.analyze(bars, tf); if (r && !r.error) [r.primary, ...(r.alternates || [])].filter(Boolean).forEach((c) => row(c, 'New search', `${NW.VERSION} · ${mode}`, false)); } }
    finally { NW.setConfig({ duration: was }); }
    return out;
  }
  root.WFCourseUI = { render, findAlternatives, state: S };
})(typeof window !== 'undefined' ? window : globalThis);
