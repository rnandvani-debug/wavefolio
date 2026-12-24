// Publication gate: financially impossible or rewritten output must stop a build. All rows are SYNTHETIC.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/neowave.js');
import { publishGate } from '../scripts/publish-check.mjs';
const audit = globalThis.NeoWave.auditStage;
const good = () => ({ universe: { stocks: [{ s: 'AAA', p: 100, wd: { d: 1, inv: 95, t1: 110, rr: 2 }, ww: { d: 1, tr: 104, inv: 95, t1: 104.3, rr: 0 }, wm: { d: -1, inv: 120, t1: null, rr: null } }] }, audit, // ww: reward measured from its trigger, rounding to 0.00, is small but possible
  ledger: { sig: [{ s: 'AAA', d: '2026-12-23', inv: 95, t1: 110 }, { s: 'OLD', d: '2026-12-15', inv: 50, t1: -3, lq: 'target1_non_positive' }] }, prevLedger: { sig: [{}, {}] },
  top: { days: [{ d: '2026-12-23', bull: { list: [{ s: 'AAA', rank: 1, close: 100, inv: 95, t1: 110, nrr: 1.66 }] } }] }, prevTop: { days: [{ d: '2026-12-23', bull: { list: [{ s: 'AAA', rank: 1, close: 100, inv: 95, t1: 110, nrr: 1.66 }] } }] },
  fwd: { books: { 10: { pos: [{ ld: '2026-12-23', s: 'AAA', st: 'T', ed: '2026-12-24', ep: 101, net: 0.07, dr: [] }] } } }, prevFwd: { books: { 10: { pos: [{ ld: '2026-12-23', s: 'AAA', st: 'T', ed: '2026-12-24', ep: 101, net: 0.07, dr: [] }] } } } });
test('clean output passes', () => { assert.deepEqual(publishGate(good()), []); });
test('a negative target with a reward to risk, a negative price, and an unflagged bad ledger record each stop publication', () => {
  let g = good(); g.universe.stocks[0].wd = { d: -1, inv: 120, t1: -20.28, rr: 6.8 }; assert.ok(publishGate(g).some((f) => /^level: AAA wd t1 = -20.28/.test(f)));
  g = good(); g.universe.stocks[0].wd = { d: 1, inv: 105, t1: 110, rr: 2 }; assert.ok(publishGate(g).some((f) => /fail validation/.test(f)));
  g = good(); g.universe.stocks[0].p = -5; assert.ok(publishGate(g).some((f) => /^price/.test(f)));
  g = good(); delete g.ledger.sig[1].lq; assert.ok(publishGate(g).some((f) => /no correction flag/.test(f)));
  g = good(); g.prevLedger = { sig: new Array(500).fill({}) }; assert.ok(publishGate(g).some((f) => /signal log shrank/.test(f)));
});
test('an archived list or a closed forward position can never be rewritten', () => {
  let g = good(); g.top.days[0].bull.list[0].t1 = 130; assert.ok(publishGate(g).some((f) => /archived list of 2026-12-23 was changed/.test(f)));
  g = good(); g.top.days = []; assert.ok(publishGate(g).some((f) => /archive lost days/.test(f)));
  g = good(); g.fwd.books[10].pos[0].net = 0.2; assert.ok(publishGate(g).some((f) => /closed position AAA of 2026-12-23 was changed/.test(f)));
  g = good(); g.fwd.books[10].pos = []; assert.ok(publishGate(g).some((f) => /disappeared/.test(f)));
});
test('a ranked row below net 1, an entry on the list date, and an implausible result are refused', () => {
  let g = good(); g.prevTop = { days: [] }; g.top.days[0].bull.list[0].nrr = 0.72; assert.ok(publishGate(g).some((f) => /net reward to risk of 0.72/.test(f)));
  g = good(); g.prevFwd = null; g.fwd.books[10].pos[0].ed = '2026-12-23'; assert.ok(publishGate(g).some((f) => /entered on or before its list date/.test(f)));
  g = good(); g.prevFwd = null; g.fwd.books[10].pos[0].net = NaN; assert.ok(publishGate(g).some((f) => /implausible result/.test(f)));
});
