// Gross and net reward to risk. Expected figures are worked by hand in the comments, not taken from the code under test.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/score.js');
const S = globalThis.WFScore, near = (a, b, tol = 0.0005) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('EVEREADY daily fixture (23 Dec 2026 observation): 1.34 gross becomes 0.72 net and fails a net filter of 1', () => {
  // reference 306.60, invalidation 301.10, target 313.97 (the target consistent with the displayed 1.3 gross and 0.72 net)
  // gross = (313.97 - 306.60) / (306.60 - 301.10) = 7.37 / 5.50 = 1.3400
  // friction = 306.60 x (0.2% + 0.2% + 0.25%) = 306.60 x 0.0065 = 1.9929
  // loss = 5.50 + 1.9929 = 7.4929 ; reward = 7.37 - 1.9929 = 5.3771 ; net = 5.3771 / 7.4929 = 0.7176
  const n = S.net(306.60, 301.10, 313.97, 0.2, 0.25);
  near(n.gross, 1.34); near(n.friction, 1.9929); near(n.loss, 7.4929); near(n.reward, 5.3771); near(n.net, 0.7176);
  assert.equal(n.gross >= 1, true); assert.equal(n.net >= 1, false);
});
test('ONGC fixture: display rounding, not a data mismatch, explains 10.9 against 10.23', () => {
  // bearish: reference 217.89, target 209.60. Shown invalidation 218.7 is 218.65 rounded to one decimal.
  // with 218.65: (217.89 - 209.60) / (218.65 - 217.89) = 8.29 / 0.76 = 10.908   -> published 10.9
  // with 218.70: 8.29 / 0.81 = 10.235                                           -> what the rounded display implies
  near(S.net(217.89, 218.65, 209.60, 0, 0).gross, 10.908, 0.001); near(S.net(217.89, 218.70, 209.60, 0, 0).gross, 10.235, 0.001);
});
test('non-positive net reward is reported, and unknown costs never pass a net filter', () => {
  const n = S.net(100, 99, 100.5, 0.2, 0.25); // friction 0.65 > reward 0.50
  assert.ok(n.reward < 0); assert.ok(n.net < 0);
  const u = S.net(100, 95, 110, null, 0.25); near(u.gross, 2); assert.equal(u.net, null);
  assert.equal(S.net(100, 95, -20, 0.2, 0.25), null); assert.equal(S.net(100, 100, 110, 0.2, 0.25), null); assert.equal(S.net(NaN, 95, 110, 0.2, 0.25), null);
});
test('bearish and bullish use the same arithmetic', () => {
  near(S.net(100, 105, 90, 0, 0).gross, 2); near(S.net(100, 95, 110, 0, 0).gross, 2);
  near(S.net(100, 105, 90, 0.2, 0.25).net, (10 - 0.65) / (5 + 0.65));
});
