/* WaveFolio paper basket: one capital balance for several research setups.
   A local, opt-in simulation. It places no orders, recommends nothing and stores its data in this browser only.
   All arithmetic is done at full precision and rounded once, on the totals. */
(function (root) {
  'use strict';
  const VERSION = 'paper-basket v1 (23 Dec 2026)';
  const ok = (v) => typeof v === 'number' && isFinite(v);
  const DEF = { capital: 10000000, reserved: 0, perName: 1000000, sectorPct: 30, lossPct: 5, partPct: 5, slip: 0, cost: 0, stress: 0.95, order: 'listed' };
  // items: [{ s, tf, dir, ref, inv, t1, sector, adv (Rs crore a day, rolling), lot }]   holdings: [{ s, value, sector }]   pending: [{ s, value }]
  function allocate(cfg, items, holdings = [], pending = []) {
    const c = Object.assign({}, DEF, cfg), out = { version: VERSION, cfg: c, lines: [], warnings: [], complete: true };
    const held = holdings.reduce((m, h) => m + (ok(h.value) ? h.value : 0), 0), pend = pending.reduce((m, h) => m + (ok(h.value) ? h.value : 0), 0);
    let cash = c.capital - held - pend - c.reserved; out.cashStart = cash;
    if (!ok(c.capital) || c.capital <= 0) { out.complete = false; out.warnings.push('Capital is not set, so nothing can be sized.'); cash = 0; }
    if (cash < 0) { out.warnings.push('Holdings, pending orders and the cash reserve already exceed the capital. No new position fits.'); cash = 0; }
    let lossLeft = ok(c.lossPct) ? c.capital * c.lossPct / 100 : null; if (lossLeft == null) { out.complete = false; out.warnings.push('No loss budget is set: the assessment is incomplete.'); }
    const sectorUsed = {}; for (const h of holdings) if (ok(h.value)) sectorUsed[h.sector || 'Unknown'] = (sectorUsed[h.sector || 'Unknown'] || 0) + h.value;
    const seen = new Map(holdings.map((h) => [h.s, 'already held']));
    const order = items.map((it, i) => ({ it, i }));
    if (c.order === 'risk') order.sort((a, b) => Math.abs(a.it.ref - a.it.inv) / a.it.ref - Math.abs(b.it.ref - b.it.inv) / b.it.ref || a.i - b.i); // smallest distance to invalidation first; ties keep the listed order
    for (const { it } of order) {
      const L = { s: it.s, tf: it.tf || '', dir: it.dir || 1, ref: it.ref, inv: it.inv, qty: 0, value: 0, cost: 0, binding: [], notes: [], status: 'rejected' };
      out.lines.push(L);
      if (seen.has(it.s)) { L.binding.push(seen.get(it.s) === 'already held' ? 'already held: a second position in the same stock is not added' : `duplicate: ${it.s} is already in the basket on another timeframe, and one stock is one exposure`); continue; }
      if (L.dir !== 1) { L.binding.push('bearish view: a cash-equity short cannot be carried overnight, so it is not allocated'); continue; }
      if (![it.ref, it.inv].every((v) => ok(v) && v > 0) || !(it.inv < it.ref)) { L.binding.push('levels missing or not valid: no size without a valid invalidation below the reference price'); out.complete = false; continue; }
      const lot = ok(it.lot) && it.lot > 1 ? Math.floor(it.lot) : 1, f = (c.slip * 2 + c.cost) / 100, entryCost = it.ref * (c.slip + c.cost / 2) / 100; // entry share of slippage and charges
      const unit = it.ref + entryCost, lossShare = (it.ref - it.inv) + it.ref * f;
      const caps = [['per-name limit', c.perName / unit], ['cash available', cash / unit]];
      if (lossLeft != null) caps.push(['remaining loss budget', lossShare > 0 ? lossLeft / lossShare : Infinity]);
      const sec = it.sector || 'Unknown';
      if (ok(c.sectorPct)) { if (sec === 'Unknown') L.notes.push('sector unknown: the sector limit cannot be checked for this stock'); else caps.push([`sector limit (${sec})`, (c.capital * c.sectorPct / 100 - (sectorUsed[sec] || 0)) / unit]); }
      if (ok(it.adv) && it.adv > 0) { if (ok(c.partPct)) caps.push(['participation cap', it.adv * 1e7 * c.partPct / 100 / it.ref]); } else { L.notes.push('traded value unknown: liquidity cannot be assessed'); out.complete = false; }
      const want = Math.floor(c.perName / unit / lot) * lot;
      let qty = Infinity, bind = ''; for (const [n, q] of caps) { const k = Math.max(0, Math.floor(q / lot) * lot); if (k < qty) { qty = k; bind = n; } }
      L.wanted = want; L.qty = qty; L.value = qty * it.ref; L.cost = qty * entryCost;
      if (qty < want) L.binding.push(qty === 0 ? `rejected by the ${bind}` : `reduced from ${want} to ${qty} shares by the ${bind}`);
      if (qty === 0) continue;
      L.status = qty < want ? 'reduced' : 'full'; seen.set(it.s, 'in basket');
      L.lossAtInv = qty * lossShare; L.lossBeyond = qty * ((it.ref - c.stress * it.inv) + it.ref * f); L.lossNoFill = L.value + L.cost;
      L.riskPct = (it.ref - it.inv) / it.ref;
      if (ok(it.adv) && it.adv > 0) { L.advShare = L.value / (it.adv * 1e7); L.exitDays = ok(c.partPct) && c.partPct > 0 ? L.value / (it.adv * 1e7 * c.partPct / 100) : null; }
      cash -= L.value + L.cost; if (lossLeft != null) lossLeft -= L.lossAtInv; sectorUsed[sec] = (sectorUsed[sec] || 0) + L.value;
    }
    const live = out.lines.filter((l) => l.qty > 0), sum = (k) => live.reduce((m, l) => m + (l[k] || 0), 0);
    out.deployed = Math.round(sum('value')); out.entryCosts = Math.round(sum('cost')); out.cashLeft = Math.round(cash);
    out.lossAtInv = Math.round(sum('lossAtInv')); out.lossBeyond = Math.round(sum('lossBeyond')); out.lossNoFill = Math.round(sum('lossNoFill'));
    out.wantedValue = Math.round(out.lines.reduce((m, l) => m + (l.wanted || 0) * (l.ref || 0), 0));
    out.overAllocated = out.wantedValue > out.cashStart + 0.5;
    if (out.overAllocated) out.warnings.push('The positions asked for add up to more than the cash available, so later lines are reduced or rejected in the order shown. Sizes worked out one stock at a time do not clear a portfolio.');
    out.exposurePct = c.capital > 0 ? (held + pend + out.deployed) / c.capital : null;
    out.sectors = sectorUsed; out.unknownSector = live.some((l, i) => !(items.find((x) => x.s === l.s) || {}).sector);
    out.diversified = out.unknownSector ? null : Object.keys(sectorUsed).length;
    if (out.unknownSector) out.warnings.push('Sector is unknown for at least one position, so nothing can be said about diversification.');
    return out;
  }
  const api = { VERSION, DEF, allocate };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.WFBasket = api;
})(typeof window !== 'undefined' ? window : globalThis);
