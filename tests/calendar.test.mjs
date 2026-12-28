// Exchange calendar: the 24 to 28 Dec 2026 sequence with the Christmas closure, and the rule that a refresh is not a session.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/calendar.js'); await import('../public/quote.js');
const C = globalThis.WFCal, R = globalThis.WFQuote.research, at = (x) => Date.parse(x + '+05:30');
test('24 to 28 Dec 2026: Thursday is a session, Christmas and the weekend are not, Monday is', () => {
  assert.deepEqual(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'].map(C.isSession), [true, false, false, false, true]);
  assert.equal(C.next('2026-12-24'), '2026-12-28'); assert.equal(C.prev('2026-12-28'), '2026-12-24'); assert.deepEqual(C.between('2026-12-24', '2026-12-28'), ['2026-12-28']); });
test('the 24 Dec close stays current through Christmas and the weekend: no false missed-session warning', () => {
  for (const t of ['2026-12-24T18:00:00', '2026-12-25T11:00:00', '2026-12-25T16:00:00', '2026-12-25T23:00:00', '2026-12-26T12:00:00', '2026-12-27T20:00:00', '2026-12-28T09:20:00', '2026-12-28T15:40:00']) assert.equal(R('2026-12-24', null, at(t)).k, 'settled', t);
  assert.equal(R('2026-12-24', null, at('2026-12-28T16:00:00')).k, 'refreshing');
  const late = R('2026-12-24', null, at('2026-12-28T19:00:00')); assert.equal(late.k, 'behind'); assert.equal(late.lag, 1); assert.match(late.label, /2026-12-28 close is missing/);
  assert.equal(R('2026-12-28', null, at('2026-12-28T19:00:00')).k, 'settled'); });
test('a refresh that ran on the holiday changes nothing: lag is counted in sessions, not in refreshes', () => { const built = at('2026-12-25T15:47:00'); assert.equal(R('2026-12-24', built, at('2026-12-25T18:00:00')).k, 'settled'); });
test('special sessions: the Budget Sunday counts, Muhurat trading does not count as a full session', () => { assert.equal(C.isSession('2026-02-01'), true); assert.equal(C.isSession('2026-11-08'), false); assert.equal(C.isSession('2027-10-29'), false); });
test('a year without its circular says so and falls back to weekdays', () => { assert.equal(C.known('2026-12-28'), true); assert.equal(C.known('2028-01-03'), false); assert.equal(C.isSession('2028-01-03'), true); assert.match(R('2028-01-03', null, at('2028-01-04T20:00:00')).label, /holiday or a missed refresh/); });
test('every listed holiday is a weekday and carries a source year', () => { for (const d of Object.keys(C.HOLIDAYS)) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); assert.ok(w >= 1 && w <= 5, d); assert.ok(C.known(d), d); } });
