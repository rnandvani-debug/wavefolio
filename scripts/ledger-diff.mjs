// Versioned diff of two published signal ledgers (public/data/signals.json from two deploys).
// Usage: node scripts/ledger-diff.mjs old.json new.json [out.csv]
// Every signal is identified by stock | data date | verdict. The diff lists additions, removals and restated fields,
// each with a reason code. A removal that the newer ledger's change log does not explain is reported as UNEXPLAINED.
import fs from 'node:fs';
import { sigId } from './signals.mjs';

const FIELDS = ['p', 'inv', 't1', 'x', 'o', 'od', 'mq', 'tf', 'w', 'i', 'rc', 'sd', 'cf', 'sc'];
export function diffLedgers(A, B) {
  const a = new Map((A.sig || []).map((r) => [sigId(r), r])), b = new Map((B.sig || []).map((r) => [sigId(r), r]));
  const why = new Map(); for (const e of B.log || []) for (const x of e.removedIds || []) why.set(x.id, { why: x.why, by: x.by || '', at: e.at });
  const rows = [];
  // stocks whose EARLIER signal had its end date cleared in the newer ledger: a same-date record that vanished there was withdrawn, not lost
  const reopened = new Set(); for (const [id, r] of b) { const o = a.get(id); if (o && o.x != null && r.x == null) reopened.add(r.s); }
  for (const [id, r] of b) if (!a.has(id)) rows.push({ change: 'added', id, s: r.s, d: r.d, k: r.k, reason: r.rc ? 're-count-after-invalidation' : r.i ? 'start-cohort' : 'new-signal', detail: `entry ${r.p}` });
  for (const [id, r] of a) if (!b.has(id)) { const w = why.get(id); const same = [...b.values()].find((x) => x.s === r.s && x.d === r.d);
    rows.push({ change: 'removed', id, s: r.s, d: r.d, k: r.k, reason: w ? w.why : same ? 'replaced-by-same-date-record (inferred: the newer ledger has ' + sigId(same) + ')' : reopened.has(r.s) ? 'same-date-record-withdrawn-earlier-signal-reopened (inferred)' : r.x && r.x === r.d ? 'opened-and-closed-same-date (inferred)' : 'UNEXPLAINED', detail: w ? w.by : '' }); }
  for (const [id, r] of b) { const o = a.get(id); if (!o) continue;
    for (const f of FIELDS) { const u = o[f] ?? null, v = r[f] ?? null; if (u === v) continue;
      const k = f === 'p' && u && v ? v / u : null;
      const reason = f === 'x' ? (u == null ? 'setup-ended' : v == null ? 'rejoined-to-earlier-signal' : 'end-date-restated')
        : f === 'o' || f === 'od' ? (u == null ? 'outcome-recorded' : 'OUTCOME-RESTATED') : f === 'mq' ? 'flagged-monthly-input'
        : f === 'p' ? (Math.abs(k - 1) > 0.15 ? 'rebased-split-or-bonus' : 'entry-close-corrected-by-provider')
        : f === 'inv' || f === 't1' ? (r.adj ? 'rebased-split-or-bonus' : 'LEVEL-RESTATED') : ['cf', 'sc'].includes(f) && u == null ? 'score-filled-same-date' : 'FIELD-RESTATED';
      rows.push({ change: 'changed', id, s: r.s, d: r.d, k: r.k, reason, detail: `${f}: ${u} -> ${v}` }); } }
  const cnt = (L) => (L.sig || []).reduce((m, r) => { m[r.k] = (m[r.k] || 0) + 1; return m; }, {});
  const by = rows.reduce((m, r) => { const key = r.change + ':' + r.reason.replace(/ \(inferred.*$/, ' (inferred)'); m[key] = (m[key] || 0) + 1; return m; }, {});
  return { from: { asOf: A.asOf, updated: A.updated, total: (A.sig || []).length, byKind: cnt(A) }, to: { asOf: B.asOf, updated: B.updated, total: (B.sig || []).length, byKind: cnt(B) },
    added: rows.filter((r) => r.change === 'added').length, removed: rows.filter((r) => r.change === 'removed').length, changed: rows.filter((r) => r.change === 'changed').length, byReason: by, rows };
}
export const toCSV = (d) => ['change,signal_id,stock,data_date,verdict,reason,detail', ...d.rows.map((r) => [r.change, r.id, r.s, r.d, r.k, r.reason, r.detail].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');

if (process.argv[1] && process.argv[1].endsWith('ledger-diff.mjs') && process.argv.length >= 4) {
  const d = diffLedgers(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), JSON.parse(fs.readFileSync(process.argv[3], 'utf8')));
  console.log(JSON.stringify({ from: d.from, to: d.to, added: d.added, removed: d.removed, changed: d.changed, byReason: d.byReason }, null, 1));
  console.log(`Check: ${d.from.total} + ${d.added} added - ${d.removed} removed = ${d.from.total + d.added - d.removed} (newer ledger has ${d.to.total})`);
  if (process.argv[4]) { fs.writeFileSync(process.argv[4], toCSV(d)); console.log('Wrote', process.argv[4]); }
}
