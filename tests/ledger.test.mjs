// Run: node --test tests/
// Signal ledger: a refresh can be repeated without changing anything, nothing leaves the ledger without a reason code,
// a split does not turn into a false invalidation, and the parts of the accounting add up. Synthetic fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openLedger, updateStock, closeLedger, sigId } from '../scripts/signals.mjs';
import { diffLedgers } from '../scripts/ledger-diff.mjs';

const IST = 19800e3, day = (iso) => Date.parse(iso + 'T03:45:00Z');
const bars = (list) => list.map(([d, c, h, l]) => ({ t: day(d), o: c, h: h ?? c * 1.01, l: l ?? c * 0.99, c, v: 1000 }));
const row = (d, code, p, w) => ({ s: 'AAA', d, p, mc: 6000, adv: 12, v: { c: code }, wd: w || { d: code === 'BEAR' ? -1 : 1, c: 'CORR', inv: code === 'BEAR' ? p * 1.1 : p * 0.9, t1: code === 'BEAR' ? p * 0.8 : p * 1.2 } });
const run = (raw, steps, asOf) => { const ctx = openLedger(raw ? JSON.parse(JSON.stringify(raw)) : null); ctx.engine = '3.4'; for (const [s, r, b] of steps) updateStock(ctx, s, r, b); return closeLedger(ctx, asOf); };
const B1 = bars([['2026-12-18', 100], ['2026-12-21', 101], ['2026-12-22', 102]]);

test('a refresh repeated on the same data adds nothing, removes nothing and is logged as a re-run', () => {
  const L1 = run(null, [['AAA', row('2026-12-22', 'CONF', 102), B1]], '2026-12-22');
  assert.equal(L1.sig.length, 1); assert.equal(L1.log.length, 1); assert.equal(L1.log[0].added, 1);
  const L2 = run(L1, [['AAA', row('2026-12-22', 'CONF', 102), B1]], '2026-12-22');
  const L3 = run(L2, [['AAA', row('2026-12-22', 'CONF', 102), B1]], '2026-12-22');
  assert.deepEqual(L3.sig.map(sigId), L1.sig.map(sigId)); assert.equal(L3.sig.length, 1);
  assert.equal(L3.log.length, 1); assert.equal(L3.log[0].reruns, 2);
  const strip = (L) => JSON.stringify(L.sig); assert.equal(strip(L3), strip(L1)); // records untouched by a re-run
});
test('a same-date rebuild with a different verdict replaces the record and writes the reason', () => {
  const L1 = run(null, [['AAA', row('2026-12-22', 'DEV', 102), B1]], '2026-12-22');
  const L2 = run(L1, [['AAA', row('2026-12-22', 'CONF', 102), B1]], '2026-12-22');
  assert.deepEqual(L2.sig.map(sigId), ['AAA|2026-12-22|CONF']);
  const e = L2.log.at(-1); assert.equal(e.removed, 1); assert.deepEqual(e.removedIds[0], { id: 'AAA|2026-12-22|DEV', why: 'replaced-by-same-date-record', by: 'AAA|2026-12-22|CONF' });
  const d = diffLedgers(L1, L2);
  assert.equal(d.removed, 1); assert.equal(d.added, 1); assert.equal(d.rows.find((r) => r.change === 'removed').reason, 'replaced-by-same-date-record');
  assert.ok(!d.rows.some((r) => /UNEXPLAINED|RESTATED/.test(r.reason)));
});
test('next session: the old signal keeps its date, price and levels; only outcome fields are added', () => {
  const L1 = run(null, [['AAA', row('2026-12-22', 'CONF', 102), B1]], '2026-12-22');
  const first = JSON.parse(JSON.stringify(L1.sig[0]));
  const B2 = [...B1, ...bars([['2026-12-23', 104]])];
  const L2 = run(L1, [['AAA', row('2026-12-23', 'CONF', 104), B2]], '2026-12-23');
  const r = L2.sig[0];
  for (const f of ['s', 'd', 'k', 'p', 'inv', 't1']) assert.equal(r[f], first[f], f);
  assert.equal(r.n, 1); assert.equal(r.r1, +(104 / 102 - 1).toFixed(4)); assert.equal(r.po, undefined);
  assert.equal(L2.log.length, 2); assert.equal(L2.log[1].added, 0); assert.equal(L2.log[1].removed, 0);
});
test('split or bonus: entry and levels are rebased together, the first price is kept, no false invalidation', () => {
  const big = bars([['2026-12-18', 54000], ['2026-12-21', 54500], ['2026-12-22', 54735]]);
  const L1 = run(null, [['AAA', row('2026-12-22', 'CONF', 54735), big]], '2026-12-22');
  assert.equal(L1.sig[0].inv, 49261.5);
  const after = bars([['2026-12-18', 2700], ['2026-12-21', 2725], ['2026-12-22', 2736.75], ['2026-12-23', 2750]]); // provider rebased the history 20:1
  const L2 = run(L1, [['AAA', row('2026-12-23', 'CONF', 2750), after]], '2026-12-23');
  const r = L2.sig[0];
  assert.equal(r.p, 2736.75); assert.equal(r.po, 54735); assert.equal(r.adj, 0.05);
  assert.equal(r.inv, +(49261.5 * 0.05).toFixed(2)); assert.equal(r.t1, +(65682 * 0.05).toFixed(2));
  assert.equal(r.o, undefined); // without rebasing, a low of about 2,722 would have "hit" an invalidation of 49,261
  assert.equal(r.r1, +(2750 / 2736.75 - 1).toFixed(4));
  assert.equal(L2.log.at(-1).rebased, 1);
  assert.equal(diffLedgers(L1, L2).rows.filter((x) => /rebased/.test(x.reason)).length, 3); // p, inv, t1
});
test('a small late correction of the entry close keeps the price first logged', () => {
  const L1 = run(null, [['AAA', row('2026-12-22', 'CONF', 102), B1]], '2026-12-22');
  const B2 = bars([['2026-12-18', 100], ['2026-12-21', 101], ['2026-12-22', 102.4], ['2026-12-23', 103]]);
  const L2 = run(L1, [['AAA', row('2026-12-23', 'CONF', 103), B2]], '2026-12-23');
  assert.equal(L2.sig[0].p, 102.4); assert.equal(L2.sig[0].po, 102); assert.equal(L2.sig[0].adj, undefined); assert.equal(L2.sig[0].inv, L1.sig[0].inv);
  assert.equal(L2.log.at(-1).corrected, 1);
});
test('accounting: verdict counts and outcome counts each add up to the total', () => {
  const steps = [];
  for (let i = 0; i < 30; i++) { const s = 'S' + i, code = ['CONF', 'DEV', 'BEAR'][i % 3], r = { ...row('2026-12-22', code, 100), s }; if (i % 5 === 0) r.wd = { d: r.wd.d, c: 'W3' }; steps.push([s, r, B1.map((b) => ({ ...b }))]); }
  const L = run(null, steps, '2026-12-22'), n = (f) => L.sig.filter(f).length;
  assert.equal(n((r) => r.k === 'CONF') + n((r) => r.k === 'DEV') + n((r) => r.k === 'BEAR'), L.sig.length);
  assert.equal(n((r) => r.o === 'T') + n((r) => r.o === 'I') + n((r) => !r.o && r.t1 != null) + n((r) => !r.o && r.t1 == null), L.sig.length);
  assert.equal(n((r) => !r.o && r.t1 == null), 6); // the six without levels are counted, not dropped
  assert.deepEqual(L.log[0].byKind, { CONF: 10, DEV: 10, BEAR: 10 });
});

// Seen in the real diff of the two 22 Dec 2026 ledgers: a new same-date record was withdrawn by a later run and the stock's
// earlier signal was reopened. Fictional stock and prices.
test('diff: a withdrawn same-date record is tied to the earlier signal that was reopened', async () => {
  const { diffLedgers } = await import('../scripts/ledger-diff.mjs');
  const A = { sig: [{ s: 'FICT', d: '2026-01-05', k: 'DEV', p: 10, x: '2026-01-09' }, { s: 'FICT', d: '2026-01-09', k: 'CONF', p: 11 }, { s: 'LOST', d: '2026-01-09', k: 'CONF', p: 5 }] };
  const B = { sig: [{ s: 'FICT', d: '2026-01-05', k: 'DEV', p: 10 }] };
  const d = diffLedgers(A, B), rem = d.rows.filter((r) => r.change === 'removed');
  assert.match(rem.find((r) => r.s === 'FICT').reason, /withdrawn-earlier-signal-reopened/);
  assert.equal(rem.find((r) => r.s === 'LOST').reason, 'UNEXPLAINED');
  assert.equal(d.rows.find((r) => r.change === 'changed' && r.s === 'FICT').reason, 'rejoined-to-earlier-signal');
});
