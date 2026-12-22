// Builds docs/RULE-REGISTER.md from the rule checks that are actually in public/neowave.js, joined with the
// hand-kept basis notes in docs/rule-sources.json. A rule in the engine without a basis note is an error,
// so a new rule cannot ship unexplained. Run: node scripts/rule-register.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PATTERN = { correction: 'Zigzag and flat (A-B-C)', impulseDone: 'Completed impulse (1-5)', waveThree: 'Wave 3 under way', impulseLive: 'Impulse in progress (waves 3, 4, 5)', waveTwo: 'Wave 2 pullback', triangle: 'Triangle', diametric: 'Diametric' };

export function extract(src) {
  const out = new Map(); let fn = '?';
  src.split('\n').forEach((line, i) => {
    const f = /^ {2}(?:function|const)\s+(\w+)\s*(?:=\s*\(|\()/.exec(line); if (f) fn = f[1];
    const re = /\b(NR|R)\('((?:\\'|[^'])*)'/g; let m;
    while ((m = re.exec(line))) {
      const name = m[2].replace(/\\'/g, "'"), tail = line.slice(m.index, m.index + 600), k = /'(guideline|info)'\)/.exec(tail.split(/\b(?:NR|R)\('/)[1] || '');
      const strength = k ? (k[1] === 'info' ? 'Shown for information' : 'Guideline') : m[1] === 'NR' ? 'Hard rule under NEoWave; guideline under the Elliott fallback' : 'Hard rule';
      const e = out.get(name) || { name, where: new Set(), strength: new Set(), lines: [] };
      e.where.add(PATTERN[fn] || fn); e.strength.add(strength); e.lines.push(i + 1); out.set(name, e);
    }
  });
  return [...out.values()];
}

export function build() {
  const rules = extract(readFileSync(join(root, 'public/neowave.js'), 'utf8'));
  const src = JSON.parse(readFileSync(join(root, 'docs/rule-sources.json'), 'utf8'));
  const missing = rules.filter((r) => !src.rules[r.name]).map((r) => r.name), unused = Object.keys(src.rules).filter((k) => !rules.some((r) => r.name === k));
  const cell = (s) => String(s).replace(/\|/g, '/');
  const md = ['# Rule register', '', src.intro, '', `Rules found in the engine: ${rules.length}. Generated from public/neowave.js; do not edit by hand.`, '',
    '| Rule checked by the engine | Used in | Strength | Basis | Note |', '|---|---|---|---|---|',
    ...rules.map((r) => { const s = src.rules[r.name] || { basis: 'NOT DOCUMENTED', note: '' }; return `| ${cell(r.name)} | ${cell([...r.where].join('; '))} | ${cell([...r.strength].join(' / '))} | ${cell(s.basis)} | ${cell(s.note || '')} |`; }),
    '', '## Settings that are not wave rules', '', '| Setting | Value | Basis |', '|---|---|---|', ...src.settings.map((s) => `| ${cell(s[0])} | ${cell(s[1])} | ${cell(s[2])} |`), ''].join('\n');
  return { rules, missing, unused, md };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const r = build();
  if (r.missing.length || r.unused.length) { console.error('Rules without a basis note:', r.missing, '\nNotes without a rule:', r.unused); process.exit(1); }
  writeFileSync(join(root, 'docs/RULE-REGISTER.md'), r.md); console.log('Wrote docs/RULE-REGISTER.md with', r.rules.length, 'rules');
}
