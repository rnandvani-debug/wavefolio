// Publication gate. Runs at the end of every build (daily refresh and every code update) on exactly what is about to be published.
// Any failure stops the build, so the previous deploy stays live. Pure: takes the objects, returns the list of failures.
const ok = (v) => typeof v === 'number' && isFinite(v);
export function publishGate({ universe, audit, ledger, prevLedger, top, prevTop, fwd, prevFwd }) {
  const fail = [], add = (k, m) => { if (fail.length < 60) fail.push(k + ': ' + m); };
  // 1. list rows: a published price is positive; any reward to risk rests on levels that pass the shared validator
  for (const x of (universe && universe.stocks) || []) {
    if (x.p != null && !(ok(x.p) && x.p > 0)) add('price', `${x.s} has a price of ${x.p}`);
    for (const k of ['wd', 'ww', 'wm']) { const w = x[k]; if (!w) continue;
      for (const f of ['inv', 't1', 'tr']) if (w[f] != null && !(ok(w[f]) && w[f] > 0)) add('level', `${x.s} ${k} ${f} = ${w[f]}`);
      // the one shared row audit decides (its reference is the trigger when the setup has one, else the close); it runs on a copy
      if (w.rr != null) { if (!(ok(w.rr) && w.rr >= 0)) add('rr', `${x.s} ${k} reward to risk ${w.rr}`); else if (audit) { const r = audit({ ...w }, x.p); if (r) add('rr', `${x.s} ${k} carries a reward to risk on levels that fail validation (${r.reason})`); } } } }
  // 2. signal ledger: nothing is lost wholesale, and no unflagged record carries an impossible level
  if (ledger && Array.isArray(ledger.sig)) { const n = ledger.sig.length, was = prevLedger && Array.isArray(prevLedger.sig) ? prevLedger.sig.length : null;
    if (was != null && n < was * 0.98) add('ledger', `signal log shrank from ${was} to ${n}`);
    for (const r of ledger.sig) if (!r.lq && ((r.t1 != null && !(r.t1 > 0)) || (r.inv != null && !(r.inv > 0)))) add('ledger', `${r.s} ${r.d} has an impossible level and no correction flag`); }
  // 3. Top archive: earlier days are byte-identical, the newest list is well formed
  if (top && Array.isArray(top.days)) { const was = (prevTop && prevTop.days) || [];
    if (top.days.length < was.length) add('archive', `archive lost days: ${was.length} before, ${top.days.length} now`);
    was.forEach((d, i) => { if (JSON.stringify(top.days[i]) !== JSON.stringify(d)) add('archive', `archived list of ${d.d} was changed`); });
    for (let i = 1; i < top.days.length; i++) if (!(top.days[i].d > top.days[i - 1].d)) add('archive', `archive dates out of order at ${top.days[i].d}`);
    const last = top.days[top.days.length - 1];
    if (last) (last.bull.list || []).forEach((r, i) => { if (r.rank !== i + 1) add('archive', `${last.d} rank sequence broken at ${r.s}`); if (!(r.inv > 0 && r.inv < r.close && r.close < r.t1)) add('archive', `${last.d} ${r.s} levels are not ordered for a long setup`); if (!(r.nrr >= 1)) add('archive', `${last.d} ${r.s} is ranked with a net reward to risk of ${r.nrr}`); }); }
  // 4. forward record: closed positions never change, entries come after their list, results are finite and plausible
  if (fwd && fwd.books) for (const [n, B] of Object.entries(fwd.books)) { const old = (prevFwd && prevFwd.books && prevFwd.books[n] && prevFwd.books[n].pos) || [], key = (p) => p.ld + '|' + p.s;
    const now = new Map(B.pos.map((p) => [key(p) + '|' + p.st, p])), any = new Map(B.pos.map((p) => [key(p), p]));
    for (const p of old) { if (!any.has(key(p))) add('forward', `Top ${n}: position ${p.s} of ${p.ld} disappeared`); else if (['T', 'I', 'X', 'NF', 'CA', 'SK'].includes(p.st) && JSON.stringify(now.get(key(p) + '|' + p.st)) !== JSON.stringify(p)) add('forward', `Top ${n}: closed position ${p.s} of ${p.ld} was changed`); }
    for (const p of B.pos) { if (p.ed && !(p.ed > p.ld)) add('forward', `Top ${n}: ${p.s} entered on or before its list date`); if (p.net != null && !(ok(p.net) && p.net > -1 && p.net < 5)) add('forward', `Top ${n}: ${p.s} has an implausible result ${p.net}`); if (p.ep != null && !(p.ep > 0)) add('forward', `Top ${n}: ${p.s} entry price ${p.ep}`); } }
  return fail;
}
