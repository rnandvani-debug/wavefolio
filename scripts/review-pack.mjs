// Blind review pack: 200 chart windows for an independent wave analyst to label without seeing what the engine said.
// The pack is PREPARED here; it is not a review. Nothing in it is validation until a named human reviewer has labelled it, and labels
// produced by an AI model are never to be presented as expert validation. The selection is deterministic (a hash of the record id,
// no randomness and no hand-picking), so the same ledger always gives the same pack and nobody can choose flattering windows.
export const REVIEW_RULES = {
  version: 'review-pack v1 (25 Dec 2026)',
  size: 200, signalWindows: 160, controlWindows: 40,
  selection: 'Signal windows: one per stock and chart, taken from the signal ledger, records with impossible levels or the old monthly-data flag left out, spread across chart (daily, weekly, monthly) and research status in proportion to the ledger with at least five from every group that has five. Control windows: stocks the engine gave NO tracked setup on the latest day, so the reviewer cannot assume every window holds a setup. Within a group the order is a fixed hash of the record id.',
  window: { D: 'the year up to the window end', W: 'the 3 years up to the window end', M: 'the 10 years up to the window end' },
  blind: 'The reviewer sheet carries only the stock, the chart and the window dates. The engine\'s pattern, direction, levels, score and outcome are in a separate answer key that must not be opened before the labels are returned.',
  ask: ['Pattern (impulse, zigzag, flat, triangle, diametric, complex, none)', 'Current wave', 'Direction (bullish, bearish, sideways)', 'Invalidation price', 'First target price', 'Confidence (high, medium, low)', 'Is any leg too short or too long in time to belong with its neighbours? (yes, no)', 'Comments'],
  scoring: 'Fixed before any label exists: agreement on direction, agreement on pattern family, invalidation within 2% of the engine\'s, and for control windows whether the reviewer also sees no setup. Reported with counts and intervals; no pass mark is claimed before 200 windows are labelled by at least one named reviewer.',
};
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }; // FNV-1a
const back = (d, years) => { const t = new Date(d + 'T00:00:00Z'); if (isNaN(t)) return null; t.setUTCFullYear(t.getUTCFullYear() - years); return t.toISOString().slice(0, 10); }; // calendar years, so leap days cannot shift the start
const SPAN = { D: 1, W: 3, M: 10 };

// sig: ledger records. stocks: latest universe rows ({ s, d, v: { c } }). Returns { rules, built, counts, sheet, key }.
export function buildReviewPack(sig, stocks, built, rules = REVIEW_RULES) {
  const seen = new Set(), pool = [];
  for (const r of sig || []) { if (!r || !r.s || !r.d || !r.tf || !SPAN[r.tf] || r.lq || r.mq) continue; const k = r.s + '|' + r.tf; if (seen.has(k)) continue; seen.add(k); pool.push(r); }
  const groups = new Map(); for (const r of pool) { const g = r.tf + '|' + r.k; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  for (const a of groups.values()) a.sort((x, y) => hash(`${x.s}|${x.d}|${x.k}`) - hash(`${y.s}|${y.d}|${y.k}`) || String(x.s).localeCompare(String(y.s)));
  // allocation: proportional, at least five from each group that has five, never more than the group holds
  const want = Math.min(rules.signalWindows, pool.length), names = [...groups.keys()].sort(), take = new Map(names.map((g) => [g, Math.min(groups.get(g).length, 5)]));
  let left = want - [...take.values()].reduce((a, b) => a + b, 0);
  if (left < 0) { for (const g of names.slice().reverse()) { while (left < 0 && take.get(g) > 0) { take.set(g, take.get(g) - 1); left++; } } }
  while (left > 0) { // one window at a time to the group with the smallest share taken so far, so every group ends near the same share of itself
    const open = names.filter((g) => take.get(g) < groups.get(g).length); if (!open.length) break;
    open.sort((x, y) => (take.get(x) / groups.get(x).length) - (take.get(y) / groups.get(y).length) || x.localeCompare(y)); take.set(open[0], take.get(open[0]) + 1); left--; }
  const picked = names.flatMap((g) => groups.get(g).slice(0, take.get(g)).map((r) => ({ kind: 'signal', r })));
  const tracked = new Set(['CONF', 'DEV', 'BEAR']), ctrlPool = (stocks || []).filter((u) => u && u.s && u.d && !u.idx && !(u.v && tracked.has(u.v.c)) && !seen.has(u.s + '|D')).sort((a, b) => hash(a.s + '|control') - hash(b.s + '|control') || a.s.localeCompare(b.s));
  const controls = ctrlPool.slice(0, rules.controlWindows).map((u) => ({ kind: 'control', u }));
  // one fixed shuffle of the whole pack, so controls are not bunched at the end
  const all = picked.concat(controls).map((x) => ({ x, h: hash((x.r ? `${x.r.s}|${x.r.d}|${x.r.k}` : x.u.s + '|control') + '|order') })).sort((a, b) => a.h - b.h).map((o) => o.x);
  const sheet = [], key = [];
  all.forEach((x, i) => { const code = 'W' + String(i + 1).padStart(3, '0'), s = x.r ? x.r.s : x.u.s, tf = x.r ? x.r.tf : 'D', end = x.r ? x.r.d : x.u.d;
    sheet.push({ code, s, tf, from: back(end, SPAN[tf]), to: end });
    key.push(x.r ? { code, kind: 'signal', id: `${x.r.s}|${x.r.d}|${x.r.k}`, status: x.r.k, method: x.r.m || null, stage: x.r.w || null, side: x.r.sd ?? (x.r.k === 'BEAR' ? -1 : 1), inv: x.r.inv ?? null, t1: x.r.t1 ?? null, confidence: x.r.cf || null, degree: x.r.dg ?? null, pivots: x.r.pv || null, origin: x.r.i ? 'start' : x.r.rc ? 'recount' : 'new', outcome: x.r.o || null }
      : { code, kind: 'control', id: null, status: (x.u.v && x.u.v.c) || 'NONE', note: 'The engine tracked no setup for this stock on the window end date.' }); });
  return { rules, built, counts: { windows: sheet.length, target: rules.size, signal: picked.length, control: controls.length, short: Math.max(0, rules.size - sheet.length), byGroup: Object.fromEntries(names.map((g) => [g, take.get(g)])), ledgerWindowsAvailable: pool.length, controlsAvailable: ctrlPool.length },
    status: { labelled: 0, reviewers: [], note: 'Prepared, not reviewed. No independent reviewer has labelled this pack.' }, sheet, key };
}

// A pack is frozen once it is complete. The ledger grows every day, so rebuilding it would give the same window code to another stock and a
// reviewer's returned sheet would no longer match the answer key. The published pack is kept as it is; a new one needs a new rules version.
export const packFrozen = (p, rules = REVIEW_RULES) => !!(p && !p.pending && p.rules && p.rules.version === rules.version && Array.isArray(p.sheet) && Array.isArray(p.key) && p.sheet.length === rules.size && p.key.length === p.sheet.length && p.sheet.every((w, i) => w.code === p.key[i].code));
