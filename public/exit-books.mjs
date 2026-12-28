// Daily portfolio accounts for the exit research, a capital book with real limits, and the completed-close exit experiment.
// Everything here is ADDED BESIDE the published exit research (exit-sim.mjs v1), which is read and never changed. Same entries, same
// targets, same costs, same candles. Pure functions: no network, no clock. Runs at the build and in the browser.
import { EXIT_RULES, PORTFOLIO_RULES, allPolicies, policyId, simulate, stopOf, rrOf, entryFill, portfolioRun } from './exit-sim.mjs';

const ok = (v) => typeof v === 'number' && isFinite(v), pos = (v) => ok(v) && v > 0;
const R4 = (v) => (ok(v) ? Math.round(v * 1e4) / 1e4 : null), R6 = (v) => (ok(v) ? Math.round(v * 1e6) / 1e6 : null);
const barOk = (b) => b && pos(b.o) && pos(b.h) && pos(b.l) && pos(b.c) && b.h >= b.l;

export const NAV_RULES = {
  version: 'daily-nav v1 (28 Dec 2026)',
  nav: 'NAV at each session close = cash + open positions at that day\'s close - charges accrued but not yet paid. Cash changes only when a simulated fill happens. Realised profit is inside cash and is never added a second time.',
  costs: 'Entry slippage is in the buying price and half the round-trip charges are accrued on the entry day. Exit slippage and the other half are taken once, on the day of the sale. The daily curve does not assume the open positions are sold, so it is above the older "net liquidation" figure by the estimated cost of selling what is still open; that amount is shown.',
  drawdown: 'NAV divided by the highest NAV so far, minus 1. The starting capital is the first peak.',
  marks: 'A position whose stock has no candle on a session keeps its last market close, the session is marked stale and the curve is called incomplete. Entry cost is never used as a price.',
  flows: 'No money is added or withdrawn after the start.',
  dividends: 'Dividends are not credited: no verified feed of ex-dates and amounts is connected. Prices are the provider\'s split-adjusted closes.',
};
export const CLOSE_RULES = {
  version: 'completed-close exit v1 (28 Dec 2026)', policy: { type: 'wave', trigger: 'close' }, id: 'wave-close',
  trigger: 'A completed daily close AT OR BELOW the frozen original invalidation (equality counts). A low below the level with a close above it does not trigger this exit.',
  fill: 'Sold at the open of the next session in which the stock can be sold, whatever that open is. Never filled at the triggering close. A session with no candle (halt) or locked at one falling price all day (lower band) gives no fill; the order waits and the delay is counted.',
  order: '1. A pending sale is filled first, at the open. 2. The target is a resting order: if a session trades at or above target 1 before its close, the target is filled, even if the same session then closes below the level. 3. On the 63rd session held, the time exit at the close comes before a new trigger on that close. 4. A sale already pending is filled even if the holding limit has passed.',
  record: 'The original count still fails at the first touch of its invalidation. This simulated trade never restores it.',
  status: 'Experiment added after the first results were seen. It is not one of the exits registered on 24 Dec 2026 and is judged only on later data.',
};
export const LIMITS = {
  version: 'constrained-book v1 (28 Dec 2026)', capital: 1e7, reserved: 5e5, maxPositions: 10, perName: 1e6, riskPerTrade: 1e5, maxPositionForRisk: 2e6, sectorPct: 30, lossPct: 5, partPct: 5, stress: 0.95, stressedVolume: 0.5,
  window: 'Average traded value of the 20 sessions up to the signal day (close x volume), as stored with the signal.',
  strict: 'A candidate whose sector or traded value was not recorded on its signal day is rejected with that reason.',
  partial: 'The same limits, but a candidate with no recorded sector is let through and marked. This book is NOT cleared for sector concentration.',
  costSteps: [{ slip: 0.2, charges: 0.25, label: 'As assumed' }, { slip: 0.5, charges: 0.25, label: 'Slippage 0.5% each side' }, { slip: 1, charges: 0.5, label: 'Slippage 1% each side, charges 0.5%' }],
};

// one falling price all session = locked at the lower band: a seller cannot assume a fill
export const lockedDown = (b, prevClose) => barOk(b) && b.h === b.l && pos(prevClose) && b.c / prevClose - 1 <= -0.018;

// Completed-close exit on one filled long. bars[0] is the entry session. sessions (optional) = exchange session dates, to count waiting days.
export function simulateClose(bars, { inv, t1 }, rules = EXIT_RULES, sessions = null) {
  const slip = rules.costs.slippagePctEachSide / 100, chg = rules.costs.roundTripChargesPct / 100, fill = entryFill(bars && bars[0], { inv, t1 });
  const rec = { policy: CLOSE_RULES.id, state: 'no-fill', why: null, entry: null, entryDate: null, stop: null, rr: null, exit: null, exitDate: null, reason: null, held: 0, gross: null, net: null, r: null, mae: null, mfe: null, maeBound: null, mfeBound: null, ambiguous: false,
    waveFailedWhileOpen: false, trigger: null, pending: false, waited: 0, below: null, label: null, missing: 0 };
  if (!fill.filled) { rec.why = fill.why; return rec; }
  const entry = fill.price; rec.entry = R6(entry); rec.entryDate = bars[0].d;
  const st = stopOf({ type: 'wave' }, { entry, inv }); if (st.stop == null) { rec.state = 'not-run'; rec.why = st.why; return rec; }
  const stop = st.stop, hasT = pos(t1) && t1 > entry, net = (px) => R6((px * (1 - slip)) / (entry * (1 + slip)) - 1 - chg); rec.stop = R6(stop); rec.rr = R6(rrOf(entry, stop, t1));
  let lo = entry, hi = entry, trig = null, failed = false, prevC = null;
  const done = (state, i, px, reason, bl, bh) => { rec.state = state; rec.exit = R6(px); rec.exitDate = bars[i].d; rec.reason = reason; rec.held = i + 1; rec.gross = R6(px / entry - 1); rec.net = net(px); rec.r = R6(rec.net / ((entry - stop) / entry));
    const a = Math.min(lo, px), z = Math.max(hi, px); rec.mae = R6(Math.min(0, a / entry - 1)); rec.mfe = R6(Math.max(0, z / entry - 1)); rec.maeBound = R6(Math.min(0, Math.min(a, bl) / entry - 1)); rec.mfeBound = R6(Math.max(0, Math.max(z, bh) / entry - 1));
    if (trig && state === 'stopped') { rec.below = R6(px / stop - 1); rec.waited = sessions ? Math.max(0, sessions.filter((d) => d > trig.d && d <= bars[i].d).length - 1) : i - trig.i - 1; } return rec; };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]; if (!barOk(b)) { rec.missing++; continue; }
    if (b.l <= inv) failed = true;
    if (trig) { if (lockedDown(b, prevC)) { lo = Math.min(lo, b.l); prevC = b.c; continue; } return done('stopped', i, b.o, 'closed at or below the invalidation on ' + trig.d + '; sold at the next attainable open', b.o, b.o); }
    if (hasT && i > 0 && b.o >= t1) return done('target', i, t1, 'opened at or above target 1', b.o, b.o);
    if (hasT && b.h >= t1) { rec.ambiguous = b.l <= inv; return done('target', i, t1, 'target 1 touched before the close', b.l, b.h); }
    lo = Math.min(lo, b.l); hi = Math.max(hi, b.h);
    if (i + 1 >= rules.maxHold) return done('time', i, b.c, 'held ' + rules.maxHold + ' sessions', b.l, b.h);
    if (b.c <= stop) { trig = { i, d: b.d, c: b.c }; rec.trigger = { d: b.d, c: R6(b.c) }; }
    prevC = b.c;
  }
  const last = [...bars].reverse().find(barOk); rec.state = 'open'; rec.held = bars.length; rec.gross = R6(last.c / entry - 1); rec.net = net(last.c);
  rec.mae = rec.maeBound = R6(Math.min(0, lo / entry - 1)); rec.mfe = rec.mfeBound = R6(Math.max(0, hi / entry - 1)); rec.waveFailedWhileOpen = failed; if (failed) rec.label = 'Original count invalidated · simulated trade still open';
  if (trig) { rec.pending = true; rec.reason = 'closed at or below the invalidation on ' + trig.d + '; waiting for the next attainable open'; }
  return rec;
}

// ---------- daily NAV ----------
// positions: [{ s, id, shares, ed, entry, xd, exit, bars: Map(date -> { c }) }]. sessions: ascending exchange dates from the start of the book.
export function dailyNav(positions, sessions, { capital, slip, charges, startLabel = 'start' }) {
  const half = charges / 2, P = positions.map((p) => ({ ...p, cost: p.shares * p.entry * (1 + slip), mark: null, md: null, st: 0 })), rows = [], stale = [];
  let cash = capital, due = 0, realised = 0, bought = 0, minCash = capital;
  for (const d of sessions) {
    let traded = 0;
    for (const p of P) if (p.ed === d) { cash -= p.cost; due += p.cost * half; bought += p.cost; traded += p.cost; p.st = 1; }
    for (const p of P) if (p.st === 1 && p.xd === d) { const got = p.shares * p.exit * (1 - slip); cash += got - p.cost * charges; due -= p.cost * half; realised += got - p.cost * (1 + charges); traded += got; p.st = 2; }
    minCash = Math.min(minCash, cash);
    let held = 0, cost = 0, open = 0, st = 0;
    for (const p of P) if (p.st === 1) { const b = p.bars.get(d); if (b && pos(b.c)) { p.mark = b.c; p.md = d; } else { st++; stale.push({ d, s: p.s, last: p.md }); }
      if (p.mark == null) { st = NaN; continue; } held += p.shares * p.mark; cost += p.cost; open++; }
    rows.push({ d, nav: Number.isNaN(st) ? null : cash + held - due, cash, held, due, realised, unrealised: held - cost - due, open, stale: Number.isNaN(st) ? open : st, traded });
  }
  const live = P.filter((p) => p.st === 1 && p.mark != null), sellCost = live.reduce((m, p) => m + p.shares * p.mark * slip + p.cost * half, 0), last = rows[rows.length - 1];
  return { rows, stale, sellCost, netLiquidation: last && last.nav != null ? last.nav - sellCost : null, bought, minCash, stats: drawdown(rows.map((r) => [r.d, r.nav]), capital, startLabel), exposureAvg: rows.length ? rows.reduce((m, r) => m + (r.nav ? r.held / r.nav : 0), 0) / rows.length : null };
}
// Worst fall of a dated curve from its running peak. The starting value is the first peak. A null value makes the result incomplete, never zero.
export function drawdown(curve, start, startLabel = 'start') {
  let peak = start, peakD = startLabel, worst = 0, w = null, missing = 0, under = 0, longest = 0;
  curve.forEach(([d, v], i) => { if (!ok(v)) { missing++; return; } if (v >= peak) { peak = v; peakD = d; under = 0; } else { under++; longest = Math.max(longest, under); } const dd = v / peak - 1; if (dd < worst) { worst = dd; w = { peak, peakD, trough: v, troughD: d, i }; } });
  const vals = curve.filter(([, v]) => ok(v)), end = vals.length ? vals[vals.length - 1][1] : null;
  let rec = null; if (w) for (let i = w.i + 1; i < curve.length; i++) if (ok(curve[i][1]) && curve[i][1] >= w.peak) { rec = curve[i][0]; break; }
  let from = -1; if (w && w.peakD !== startLabel) from = curve.findIndex(([d]) => d === w.peakD);
  const recI = rec ? curve.findIndex(([d]) => d === rec) : curve.length - 1;
  return { maxDrawdown: vals.length ? R6(worst) : null, peakDate: w ? w.peakD : null, peak: w ? Math.round(w.peak) : null, troughDate: w ? w.troughD : null, trough: w ? Math.round(w.trough) : null, recoveredOn: rec, underwater: !!w && !rec, sessions: w ? recI - from : 0, longestUnder: longest, currentDrawdown: end != null ? R6(end / peak - 1) : null, returnPct: end != null ? R6(end / start - 1) : null, missing, complete: missing === 0 };
}
export const navCsv = (rows, meta = []) => [...meta.map((m) => m.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')), 'Date,NAV (INR),Cash (INR),Open positions at close (INR),Charges accrued (INR),Realised (INR),Unrealised (INR),Open positions,Stale marks,Drawdown %', ...(() => { let pk = meta.start || 0; return rows.map((r) => { if (r.nav != null) pk = Math.max(pk, r.nav); return [r.d, r.nav == null ? '' : r.nav.toFixed(2), r.cash.toFixed(2), r.held.toFixed(2), r.due.toFixed(2), r.realised.toFixed(2), r.unrealised.toFixed(2), r.open, r.stale, r.nav == null ? '' : ((r.nav / pk - 1) * 100).toFixed(4)].join(','); }); })()].join('\n');

// ---------- the same candidates through a book with real limits ----------
// allocate: WFBasket.allocate (the paper basket's own arithmetic). cands: [{ id, s, k, score, ed, entry, stop, xd, exit, sector, adv, bars: Map }].
// Every input is what was known on the signal day or at the entry open. The run knows nothing about the reader's own holdings: they are never passed in.
export function constrainedRun(cands, sessions, { allocate, mode = 'capital', strict = true, L = LIMITS, cost = L.costSteps[0], holdings0 = [] }) {
  const slip = cost.slip / 100, ch = cost.charges / 100, half = ch / 2, by = new Map(), log = [], open = [], taken = [], n = { noSlot: 0, held: 0, noSector: 0, noAdv: 0, noStop: 0, sector: 0, cash: 0, risk: 0, liquidity: 0, other: 0, reduced: 0 };
  for (const c of cands.filter((x) => x && x.ed && pos(x.entry)).slice().sort((a, b) => (a.ed < b.ed ? -1 : a.ed > b.ed ? 1 : 0) || (b.score ?? -1) - (a.score ?? -1) || (a.k === b.k ? 0 : a.k === 'CONF' ? -1 : 1) || String(a.s).localeCompare(String(b.s)))) { if (!by.has(c.ed)) by.set(c.ed, []); by.get(c.ed).push(c); }
  const val0 = holdings0.reduce((m, h) => m + (h.value || h.qty * h.price || 0), 0); let cash = L.capital - val0, due = 0; // holdings0 exists for tests of the limits; the public runs never receive any
  for (const d of sessions) {
    for (const c of by.get(d) || []) {
      const say = (k, why, x = {}) => { n[k]++; log.push({ id: c.id, s: c.s, ed: d, qty: 0, why, ...x }); };
      if (open.some((p) => p.s === c.s) || holdings0.some((h) => h.s === c.s)) { say('held', 'already held: one position per stock'); continue; }
      if (open.length >= L.maxPositions) { say('noSlot', `no free slot (${L.maxPositions} positions)`); continue; }
      if (!pos(c.stop) || !(c.stop < c.entry)) { say('noStop', 'no price stop, so no size can be worked out'); continue; }
      if (strict && !c.sector) { say('noSector', 'sector was not recorded on the signal day'); continue; }
      if (strict && !pos(c.adv)) { say('noAdv', 'traded value was not recorded on the signal day'); continue; }
      const held = open.map((p) => ({ s: p.s, qty: p.shares, price: p.mark ?? p.entry, inv: Math.min(p.stop, (p.mark ?? p.entry) * 0.9999), sector: p.sector || '', adv: p.adv ?? null }));
      const px = c.entry * (1 + slip), perName = mode === 'risk' ? Math.min(L.maxPositionForRisk, (L.riskPerTrade / (px - c.stop)) * px) : L.perName;
      const cap = cash - due + held.reduce((m, h) => m + h.qty * h.price, 0) + val0;
      const A = allocate({ capital: cap, reserved: L.reserved, perName, sectorPct: L.sectorPct, lossPct: L.lossPct, partPct: L.partPct, stress: L.stress, slip: cost.slip, cost: cost.charges, order: 'listed' }, [{ s: c.s, dir: 1, ref: c.entry, inv: c.stop, t1: null, sector: c.sector || '', adv: c.adv }], [...holdings0, ...held], []), l = A.lines[0];
      const bind = l.binding.join('; '), kind = /sector limit/.test(bind) ? 'sector' : /participation/.test(bind) ? 'liquidity' : /loss budget/.test(bind) ? 'risk' : /cash/.test(bind) ? 'cash' : /per-name/.test(bind) ? 'cash' : 'other';
      if (!l.qty) { say(kind, bind || 'rejected', { wanted: l.wanted }); continue; }
      const p = { ...c, shares: l.qty, mark: null, cost: l.qty * px }; cash -= p.cost; due += p.cost * half; open.push(p); taken.push(p); if (l.qty < l.wanted) n.reduced++;
      log.push({ id: c.id, s: c.s, ed: d, qty: l.qty, wanted: l.wanted, why: [bind, ...l.notes].filter(Boolean).join('; ') || null, advShare: R4(l.advShare), exitDays: ok(l.exitDays) ? R4(l.exitDays) : null, stressExitDays: ok(l.exitDays) ? R4(l.exitDays / L.stressedVolume) : null });
    }
    for (const p of open.slice()) { if (p.xd === d) { cash += p.shares * p.exit * (1 - slip) - p.cost * ch; due -= p.cost * half; open.splice(open.indexOf(p), 1); } else { const b = p.bars.get(d); if (b && pos(b.c)) p.mark = b.c; } } // sold today: money and slot are usable from the next session
  }
  const nav = dailyNav(taken, sessions, { capital: L.capital - val0, slip, charges: ch }), un = (f) => taken.filter(f).length, tot = cands.length;
  const cleared = taken.length > 0 && taken.every((p) => p.sector && pos(p.adv));
  return { version: L.version, mode, strict, cost, candidates: tot, taken: taken.length, reduced: n.reduced, rejected: n, log, nav, unknownSector: un((p) => !p.sector), unknownAdv: un((p) => !pos(p.adv)),
    status: !tot ? 'no candidates' : taken.length === 0 && (n.noSector || n.noAdv) ? 'pending' : cleared ? 'limits checked' : taken.length ? 'not cleared' : 'nothing taken' };
}

// ---------- benchmark-ready candidates from the published research ----------
export function pathMap(paths, id) { const p = paths && paths.rows && paths.rows[id]; if (!p) return null; const cal = paths.calendar; return p.map((b) => ({ d: cal[b[0]], o: b[1], h: b[2], l: b[3], c: b[4] })); }
// exit at a price nobody could have sold at: move it to the next session that is not locked at the lower band
function attainable(t, bars) { if (t.state !== 'stopped' && t.state !== 'time') return { xd: t.exitDate, exit: t.exit, blocked: 0 }; let i = bars.findIndex((b) => b.d === t.exitDate), k = 0; if (i < 1 || !lockedDown(bars[i], bars[i - 1].c)) return { xd: t.exitDate, exit: t.exit, blocked: 0 };
  for (i++, k++; i < bars.length; i++, k++) if (!lockedDown(bars[i], bars[i - 1].c)) return { xd: bars[i].d, exit: bars[i].o, blocked: k }; return { xd: null, exit: null, blocked: k }; }

const CODE = { 'no-fill': 'NF', 'not-run': 'NR', open: 'O', stopped: 'S', target: 'T', time: 'X' };
export const tuple = (t) => [CODE[t.state], R4(t.net), R4(t.mae), R4(t.mfe), t.held, R4(t.r), t.ambiguous ? 1 : 0, R4(t.maeBound), R4(t.mfeBound), t.waveFailedWhileOpen ? 1 : 0, t.exitDate || null, R4(t.stop), R4(t.rr)];
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null), med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Gap and close breach crossed, so the four cells add up to every invalidated signal exactly once.
export function breachCross(rows) {
  const inv = rows.filter((r) => r.st === 'I' && r.br), cell = (g, c) => { const a = inv.filter((r) => !!r.br.gap === g && !r.br.wick === c), f = a.filter((r) => r.en && r.en.px != null); return { gap: g, closedBelow: c, signals: a.length, filled: f.length, stocks: new Set(a.map((r) => r.s)).size }; };
  const nf = inv.filter((r) => !(r.en && r.en.px != null)), why = {}; for (const r of nf) { const k = (r.en && r.en.nf) || 'no fill recorded'; why[k] = (why[k] || 0) + 1; }
  return { total: inv.length, stocks: new Set(inv.map((r) => r.s)).size, cells: [cell(true, true), cell(true, false), cell(false, true), cell(false, false)], filled: inv.length - nf.length, notFilled: nf.length, notFilledWhy: why };
}

// Build everything from the two published files. allocate comes from the paper basket. bench is optional: { name: { date: close } }.
export function buildBooks(X, paths, { allocate, switches = {}, built = null, calendar = null } = {}) {
  const on = (k) => switches[k] !== false, R = X.rules || EXIT_RULES, out = { version: NAV_RULES.version, built, from: X.built, navRules: NAV_RULES, closeRules: CLOSE_RULES, limits: LIMITS };
  const sessions = (calendar && calendar.length ? calendar : (paths && paths.calendar) || []).slice(); if (!X.rows || !sessions.length) return { pending: true, note: 'Needs the published exit research and its candle paths.' };
  out.sessions = sessions; const usable = X.rows.filter((r) => r.tr && paths.rows[r.id]); out.missingPaths = X.rows.filter((r) => r.tr).length - usable.length;
  const B = new Map(usable.map((r) => [r.id, pathMap(paths, r.id)])), M = new Map([...B].map(([id, b]) => [id, new Map(b.filter(barOk).map((x) => [x.d, x]))]));
  const pol = allPolicies(R).map((p) => ({ p, id: policyId(p) })); if (on('closeExit')) pol.push({ p: CLOSE_RULES.policy, id: CLOSE_RULES.id, close: true });
  const T = new Map(); for (const { p, id, close } of pol) T.set(id, usable.map((r) => (close ? simulateClose(B.get(r.id), r, R, sessions) : simulate(B.get(r.id), { inv: r.inv, t1: r.t1, atr: r.atr }, p, R))));
  // the recomputed trades must be the published ones: any difference is reported, never hidden
  const idx = Object.fromEntries((X.policies || []).map((id, i) => [id, i])); let checked = 0, differ = 0; const ex = [];
  for (const { id } of pol) if (idx[id] != null) usable.forEach((r, i) => { const a = tuple(T.get(id)[i]), b = r.tr[idx[id]]; checked++; if (a[0] !== b[0] || a[10] !== b[10] || Math.abs((a[1] ?? 0) - (b[1] ?? 0)) > 2e-4) { differ++; if (ex.length < 10) ex.push(id + ' ' + r.id); } });
  out.recount = { checked, differ, examples: ex };
  if (on('closeExit')) out.closeTrades = Object.fromEntries(usable.map((r, i) => { const t = T.get(CLOSE_RULES.id)[i]; return [r.id, [...tuple(t), t.exit, t.trigger ? t.trigger.d : null, t.pending ? 1 : 0, t.waited, R4(t.below)]]; }));
  // paired: each exit against the original wave exit on exactly the same filled signals
  const W = T.get('wave'), filled = usable.map((_, i) => i).filter((i) => W[i].state !== 'no-fill' && W[i].state !== 'not-run');
  out.paired = pol.map(({ id }) => { const t = T.get(id), I = filled.filter((i) => t[i].state !== 'not-run'), df = I.map((i) => t[i].net - W[i].net), c = (s) => I.filter((i) => t[i].state === s).length, st = I.filter((i) => t[i].state === 'stopped'), hs = I.map((i) => t[i].held);
    const past = I.filter((i) => t[i].exit != null && t[i].stop != null && t[i].state === 'stopped' && t[i].exit < t[i].stop - 1e-9);
    return { policy: id, pairs: I.length, notRun: filled.length - I.length, open: c('open'), stopped: c('stopped'), target: c('target'), time: c('time'), pendingExit: I.filter((i) => t[i].pending).length, meanNet: R4(mean(I.map((i) => t[i].net))), medianNet: R4(med(I.map((i) => t[i].net))), meanDiff: R4(mean(df)), better: df.filter((v) => v > 1e-9).length, worse: df.filter((v) => v < -1e-9).length, same: df.filter((v) => Math.abs(v) <= 1e-9).length,
      meanMae: R4(mean(I.map((i) => t[i].mae))), meanMfe: R4(mean(I.map((i) => t[i].mfe))), meanHeld: R4(mean(hs)), stoppedPastLevel: past.length, meanPastLevel: R4(mean(past.map((i) => t[i].exit / t[i].stop - 1))), worstPastLevel: past.length ? R4(Math.min(...past.map((i) => t[i].exit / t[i].stop - 1))) : null, stops: st.length }; });
  out.breach = breachCross(X.rows);
  // books
  const first = usable.map((r) => (r.en && r.en.d) || null).filter(Boolean).sort()[0], ses = sessions.filter((d) => d >= first); out.start = { firstSession: first || null, capital: PORTFOLIO_RULES.capital, note: 'Every book starts with the same cash on the same session, including the days it is not invested.' };
  const slim = (n) => ({ stats: n.stats, exposureAvg: R4(n.exposureAvg), sellCost: Math.round(n.sellCost), netLiquidation: n.netLiquidation == null ? null : Math.round(n.netLiquidation), turnover: R4(n.bought / PORTFOLIO_RULES.capital), minCash: Math.round(n.minCash), staleMarks: n.stale.length, staleList: n.stale.slice(0, 40), rows: n.rows.map((r) => [r.nav == null ? null : Math.round(r.nav), Math.round(r.cash), Math.round(r.held), Math.round(r.due), Math.round(r.realised), r.open, r.stale]) });
  const slip = R.costs.slippagePctEachSide / 100, ch = R.costs.roundTripChargesPct / 100;
  out.books = pol.map(({ id }) => { const tr = T.get(id), e = { policy: id };
    const cand = usable.map((r, i) => ({ r, t: tr[i] })).filter(({ t }) => t.state !== 'no-fill' && t.state !== 'not-run').map(({ r, t }) => { const a = attainable(t, B.get(r.id)); return { id: r.id, s: r.s, k: r.k, score: r.sc, ed: t.entryDate, entry: t.entry, stop: t.stop, net: t.net, open: t.state === 'open', xd: t.exitDate, exit: t.exit, ax: a, sector: r.sec || null, adv: r.adv ?? null, bars: M.get(r.id) }; }), byId = new Map(cand.map((c) => [c.id, c]));
    for (const mode of ['capital', 'risk']) { if (mode === 'risk' && id === 'time') { e.risk = null; continue; }
      const v1 = portfolioRun(cand, mode, R), b = { v1: { taken: v1.taken, finalEquity: v1.finalEquity, returnPct: v1.returnPct, maxDrawdownClosed: v1.maxDrawdownClosed, closed: v1.closed, stillOpen: v1.stillOpen, skipped: v1.skipped } };
      if (on('dailyNav')) { const n = dailyNav(v1.takenIds.map((x) => ({ ...byId.get(x.id), shares: x.shares })), ses, { capital: PORTFOLIO_RULES.capital, slip, charges: ch }); b.nav = slim(n); b.nav.v1Gap = n.netLiquidation == null ? null : Math.round(n.netLiquidation - v1.finalEquity); }
      if (on('constrainedBook') && allocate && id !== 'time') { const C = cand.map((c) => ({ ...c, xd: c.ax.xd, exit: c.ax.exit })), one = (strict) => { const r = constrainedRun(C, ses, { allocate, mode, strict }), keep = r.log.filter((x) => x.qty || !/no free slot|already held/.test(x.why || '')); return { status: r.status, candidates: r.candidates, taken: r.taken, reduced: r.reduced, rejected: r.rejected, unknownSector: r.unknownSector, unknownAdv: r.unknownAdv, blockedExits: C.filter((c) => c.ax.blocked && r.log.some((l) => l.id === c.id && l.qty)).length, nav: r.taken ? slim(r.nav) : null, log: keep.filter((x) => x.qty).concat(keep.filter((x) => !x.qty).slice(0, 15)),
          costs: r.taken ? LIMITS.costSteps.map((cost) => { const z = cost === LIMITS.costSteps[0] ? r : constrainedRun(C, ses, { allocate, mode, strict, cost }); return { ...cost, returnPct: z.nav.stats.returnPct, maxDrawdown: z.nav.stats.maxDrawdown, taken: z.taken }; }) : null }; };
        b.strict = one(true); b.partial = one(false); }
      e[mode] = b; }
    return e; });
  out.sectorCoverage = { recorded: usable.filter((r) => r.sec).length, of: usable.length, adv: usable.filter((r) => pos(r.adv)).length };
  return out;
}

// ---------- ranked Top 10 / 25 / 50 books: same daily account, from the stored positions of the forward record ----------
// The stored record keeps each position's daily returns after costs. Each slot is 1/size of the starting capital, whole shares at the fill.
export function rankedNav(book, size, days, { capital = 1e7, slip = 0.002 } = {}) {
  const P = ((book && book.pos) || []).filter((p) => p.ed && pos(p.ep) && (p.dr || []).length).slice().sort((a, b) => (a.ed < b.ed ? -1 : a.ed > b.ed ? 1 : 0) || a.rk - b.rk), slot = capital / size, act = []; let cash = capital, realised = 0; const rows = [], skipped = []; let flagged = 0;
  for (const d of days) {
    for (const p of P) if (p.ed === d) { const px = p.ep * (1 + slip), sh = Math.floor(Math.min(slot, cash) / px); if (sh < 1) { skipped.push(p.s); continue; } const cost = sh * px; cash -= cost; act.push({ p, cost, v: cost, open: true, sh, seen: new Map(p.dr) }); }
    let held = 0, open = 0, stale = 0; for (const a of act) { if (!a.open) continue; if (a.seen.has(d)) a.v *= 1 + a.seen.get(d); else stale++; if (a.p.xd && a.p.xd <= d && a.p.st !== 'open') { cash += a.v; realised += a.v - a.cost; a.open = false; if (a.p.st === 'CA') flagged++; } else { held += a.v; open++; } }
    rows.push({ d, nav: cash + held, cash, held, due: 0, realised, unrealised: held - act.filter((a) => a.open).reduce((m, a) => m + a.cost, 0), open, stale });
  }
  return { rows, stats: drawdown(rows.map((r) => [r.d, r.nav]), capital), exposureAvg: rows.length ? mean(rows.map((r) => r.held / r.nav)) : null, positions: act.length, tooDear: skipped.length, possibleCorporateActions: flagged, staleMarks: rows.reduce((m, r) => m + r.stale, 0) };
}
