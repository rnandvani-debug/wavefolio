// Daily research versus changing prices: the state of the list is worked out from its close date and the clock only.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/calendar.js');
await import('../public/quote.js');
const R = globalThis.WFQuote.research;
const at = (isoIst) => Date.parse(isoIst + '+05:30');
test('settled: Wednesday evening after the refresh, list carries Wednesday', () => { assert.equal(R('2026-12-23', null, at('2026-12-23T18:00:00')).k, 'settled'); });
test('before 3:45 PM the list is expected to carry the previous weekday', () => { assert.equal(R('2026-12-22', null, at('2026-12-23T11:00:00')).k, 'settled'); });
test('3:45 PM to 4:45 PM with yesterday\'s close: refresh due, not stale', () => { assert.equal(R('2026-12-22', null, at('2026-12-23T16:00:00')).k, 'refreshing'); });
test('one session behind after the refresh hour: behind or holiday, never current', () => { const r = R('2026-12-22', null, at('2026-12-23T20:00:00')); assert.equal(r.k, 'behind'); assert.equal(r.lag, 1); });
test('weekend: Friday\'s close is current on Sunday; Thursday\'s close is behind', () => { assert.equal(R('2026-12-18', null, at('2026-12-20T12:00:00')).k, 'settled'); assert.equal(R('2026-12-17', null, at('2026-12-20T12:00:00')).k, 'behind'); });
test('several sessions behind is stale, with the count', () => { const r = R('2026-12-16', null, at('2026-12-23T20:00:00')); assert.equal(r.k, 'stale'); assert.equal(r.lag, 5); });
test('no date gives unknown, never a guess', () => { assert.equal(R('', null, Date.now()).k, 'unknown'); });
