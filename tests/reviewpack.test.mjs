// Blind review pack: deterministic, blind, and honest about its size. Synthetic ledger only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReviewPack, packFrozen, REVIEW_RULES } from '../scripts/review-pack.mjs';
const mk = (n, tf, k, extra = {}) => Array.from({ length: n }, (_, i) => ({ s: `${tf}${k}${i}`, d: '2026-12-24', tf, k, inv: 90, t1: 120, m: 'N', w: 'CORR', ...extra }));
const SIG = [...mk(300, 'D', 'DEV'), ...mk(60, 'D', 'CONF'), ...mk(30, 'W', 'DEV'), ...mk(6, 'M', 'BEAR'), ...mk(3, 'M', 'CONF')];
const STOCKS = Array.from({ length: 80 }, (_, i) => ({ s: 'CTRL' + i, d: '2026-12-24', v: { c: 'NONE' } })).concat([{ s: 'TRK', d: '2026-12-24', v: { c: 'CONF' } }, { s: 'NIFTY', d: '2026-12-24', idx: 1, v: { c: 'NONE' } }]);

test('200 windows: 160 from the ledger and 40 controls, every group represented', () => {
  const p = buildReviewPack(SIG, STOCKS, 'now');
  assert.equal(p.sheet.length, 200); assert.equal(p.counts.signal, 160); assert.equal(p.counts.control, 40); assert.equal(p.counts.short, 0);
  // the two small groups are taken whole or to the floor of five: 3 monthly confirmed (all it has), 5 of the 6 monthly bearish at least
  assert.equal(p.counts.byGroup['M|CONF'], 3); assert.ok(p.counts.byGroup['M|BEAR'] >= 5); assert.ok(p.counts.byGroup['W|DEV'] >= 5);
  assert.equal(Object.values(p.counts.byGroup).reduce((a, b) => a + b, 0), 160);
  assert.equal(new Set(p.sheet.map((x) => x.code)).size, 200); assert.equal(p.sheet[0].code, 'W001'); assert.equal(p.sheet[199].code, 'W200');
});

test('the reviewer sheet is blind: only stock, chart and dates; the engine reading is only in the key', () => {
  const p = buildReviewPack(SIG, STOCKS, 'now');
  for (const row of p.sheet) assert.deepEqual(Object.keys(row).sort(), ['code', 'from', 's', 'tf', 'to']);
  const k = p.key.find((x) => x.kind === 'signal'); assert.ok('inv' in k && 't1' in k && 'status' in k && 'outcome' in k);
  // windows: 365 days for a daily chart, 3 years weekly, 10 years monthly, ending on the signal date
  const d = p.sheet.find((x) => x.tf === 'D'), w = p.sheet.find((x) => x.tf === 'W'), m = p.sheet.find((x) => x.tf === 'M');
  assert.equal(d.to, '2026-12-24'); assert.equal(d.from, '2025-12-24'); assert.equal(w.from, '2023-12-24'); assert.equal(m.from, '2016-12-24');
});

test('the same ledger always gives the same pack, whatever order the records arrive in', () => {
  const a = buildReviewPack(SIG, STOCKS, 'now'), b = buildReviewPack(SIG.slice().reverse(), STOCKS.slice().reverse(), 'now');
  assert.deepEqual(a.sheet, b.sheet);
});

test('controls are stocks with no tracked setup; indices and tracked stocks are never controls', () => {
  const p = buildReviewPack(SIG, STOCKS, 'now'), ctrl = p.key.filter((x) => x.kind === 'control').map((x) => p.sheet.find((s) => s.code === x.code).s);
  assert.equal(ctrl.length, 40); assert.ok(ctrl.every((s) => /^CTRL/.test(s)));
});

test('flagged records are left out, one window per stock and chart, and a short pack says how short it is', () => {
  const sig = [{ s: 'A', d: '2026-12-01', tf: 'D', k: 'DEV' }, { s: 'A', d: '2026-12-20', tf: 'D', k: 'CONF' }, { s: 'B', d: '2026-12-01', tf: 'D', k: 'DEV', lq: 'x' }, { s: 'C', d: '2026-12-01', tf: 'M', k: 'DEV', mq: 1 }, { s: 'D', d: '2026-12-01', k: 'DEV' }];
  const p = buildReviewPack(sig, [], 'now');
  assert.equal(p.sheet.length, 1); assert.equal(p.sheet[0].s, 'A'); assert.equal(p.counts.short, 199); assert.equal(p.status.labelled, 0); assert.match(p.status.note, /not reviewed/);
  assert.equal(REVIEW_RULES.size, 200);
});

test('a complete pack is frozen: a longer ledger would hand window codes to other stocks', () => {
  const p = buildReviewPack(SIG, STOCKS, 'day 1'), later = buildReviewPack([...SIG, ...mk(120, 'D', 'BEAR'), ...mk(40, 'W', 'CONF')], STOCKS, 'day 2');
  assert.ok(p.sheet.some((w, i) => w.s !== later.sheet[i].s), 'rebuilding does change what the codes mean, which is why it is frozen');
  assert.equal(packFrozen(p), true);
  assert.equal(packFrozen(JSON.parse(JSON.stringify(p))), true, 'still frozen after being published and read back');
  assert.equal(packFrozen(null), false); assert.equal(packFrozen({ pending: true }), false);
  assert.equal(packFrozen(buildReviewPack(SIG.slice(0, 50), STOCKS, 'x')), false, 'a short pack may still be completed');
  assert.equal(packFrozen({ ...p, rules: { ...p.rules, version: 'review-pack v2' } }), false, 'new rules need a new pack');
  assert.equal(packFrozen({ ...p, key: p.key.slice().reverse() }), false, 'sheet and key must agree');
});
