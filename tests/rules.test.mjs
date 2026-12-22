// Every rule the engine checks must have a written basis, and no basis note may point at a rule that no longer exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../scripts/rule-register.mjs';

test('rule register covers the engine exactly', () => {
  const r = build();
  assert.deepEqual(r.missing, [], 'rules in public/neowave.js without a basis note in docs/rule-sources.json');
  assert.deepEqual(r.unused, [], 'basis notes for rules that are no longer in the engine');
  assert.ok(r.rules.length >= 30);
});
test('the committed register matches the engine', () => {
  assert.equal(readFileSync(new URL('../docs/RULE-REGISTER.md', import.meta.url), 'utf8'), build().md, 'run: node scripts/rule-register.mjs');
});
