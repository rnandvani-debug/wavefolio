// Daily archive of the ranked Top setups lists, written once per full refresh from that day's settled data.
// Purpose: a time-stamped record of what was actually ranked, so the ranked strategy can later be tested against
// its unranked peers without hindsight. Rules are fixed here and versioned. Nothing is ever back-filled: a day that
// was not archived on the day stays missing, and a day already archived is never rewritten.
export const TOP_RULES = {
  version: 'top-archive v1 (23 Dec 2026)',
  universe: 'Core investable: market cap at least Rs 1,000 Cr and average traded value at least Rs 1 Cr a day',
  eligibility: 'Tracked research status, levels that pass the shared validator, and NET reward to risk of 1 or more measured from the settled close under the cost model below',
  order: ['setup score, high to low', 'gross reward to risk, high to low', 'fundamentals score, high to low', 'market cap, high to low', 'symbol, A to Z'],
  sizes: [10, 25, 50],
  costModel: { slippagePctEachSide: 0.2, roundTripChargesPct: 0.25, note: 'An assumption fixed for the archive, not a broker quote. It removes setups whose reward does not cover the assumed costs; it does not change the order.' },
  fill: 'A list published after the close of day D can first be acted on at the next trading session. The close of day D is a reference, not an executable price.',
};
// A second, separately versioned selection policy, archived beside the original from 24 Dec 2026. The original lists above are the
// unchanged control and are never rewritten. The challenger adds one rule and changes nothing else.
export const CHALLENGERS = {
  'profitable-core v1': { since: '2026-12-24', rule: 'Everything in the original policy, plus: the company\'s earnings category must be verified profitable or a recent turnaround (public/profit.js). Loss-making, break-even and unknown earnings are excluded and counted.' },
};
const r2 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);

// Pure: rank one direction from list rows. S = WFScore, EM = EMAR.
export function rankTop(stocks, side, S, EM, earnings = null) {
  const out = { ranked: [], excluded: { notTracked: 0, otherDirection: 0, notCore: 0, noValidLevels: 0, rewardToRiskUnder1: 0 } };
  if (earnings) out.excluded.earningsNotEligible = 0;
  const rows = [];
  for (const u of stocks) {
    const x = S.setup(u); if (!x) { out.excluded.notTracked++; continue; }
    if (x.side !== side) { out.excluded.otherDirection++; continue; }
    if (!EM.group(u.mc, u.adv).core) { out.excluded.notCore++; continue; }
    if (earnings && !earnings(u)) { out.excluded.earningsNotEligible++; continue; }
    if (!x.lv) { out.excluded.noValidLevels++; continue; }
    const nt = S.net(u.p, x.inv, x.t1, TOP_RULES.costModel.slippagePctEachSide, TOP_RULES.costModel.roundTripChargesPct);
    if (!nt || !(nt.net >= 1)) { out.excluded.rewardToRiskUnder1++; continue; }
    rows.push({ u, x, nt });
  }
  rows.sort((a, b) => b.x.t - a.x.t || (b.x.rr || 0) - (a.x.rr || 0) || (b.u.q || 0) - (a.u.q || 0) || (b.u.mc || 0) - (a.u.mc || 0) || a.u.s.localeCompare(b.u.s));
  out.eligible = rows.length;
  out.ranked = rows.slice(0, 50).map(({ u, x, nt }, i) => ({ rank: i + 1, s: u.s, tf: x.tf, m: x.w.m || null, pn: x.w.pn || null, cf: x.cf, status: u.v.c, score: x.t, parts: x.c, rr: r2(x.rr), nrr: r2(nt.net), close: u.p, d: u.d, inv: r2(x.inv), t1: r2(x.t1), q: u.q ?? null, ...(u.sec ? { sec: u.sec } : {}), ...(u.pfc ? { pf: u.pfc } : {}), mc: u.mc ?? null, adv: u.adv ?? null,
    tiedWithPrev: i > 0 && rows[i - 1].x.t === x.t })); // a tie on score was broken by the later keys in TOP_RULES.order
  return out;
}

// Append today's lists to the archive. `archive` is the live copy read back at build time (or null on the very first run).
export function appendTop(archive, { date, built, engine, scoreVersion, stocks, S, EM }) {
  const A = archive && Array.isArray(archive.days) ? archive : { started: date, rules: TOP_RULES, days: [] };
  if (!date) return { archive: A, added: false, why: 'no settled date' };
  if (A.days.some((x) => x.d === date)) return { archive: A, added: false, why: 'already archived for this date; never rewritten' };
  const last = A.days[A.days.length - 1]; if (last && last.d > date) return { archive: A, added: false, why: 'archive already holds a later date; no back-filling' };
  const bull = rankTop(stocks, 1, S, EM), bear = rankTop(stocks, -1, S, EM);
  A.days.push({ d: date, built, engine, score: scoreVersion, rules: TOP_RULES.version, universe: stocks.length, bull: { eligible: bull.eligible, excluded: bull.excluded, list: bull.ranked }, bear: { eligible: bear.eligible, excluded: bear.excluded, list: bear.ranked, note: 'Bearish lists are directional research. An overnight short in cash equities is not generally available in India.' } });
  // challenger lists for the same day, under their own name; a row the build could not classify is not admitted
  const P = globalThis.WFProfit;
  if (P) { const elig = (u) => !!u.pfc && P.coreEligible(u)[0], cb = rankTop(stocks, 1, S, EM, elig), day = A.days[A.days.length - 1];
    day.policies = { 'profitable-core v1': { earnings: P.VERSION, bull: { eligible: cb.eligible, excluded: cb.excluded, list: cb.ranked } } }; A.challengers = CHALLENGERS; }
  A.rules = TOP_RULES; A.updated = built;
  return { archive: A, added: true };
}
