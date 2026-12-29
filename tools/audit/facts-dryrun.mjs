/* Dry run of the traded-value recovery: says what it would fill and how well the method repeats values that were recorded on the day. Writes nothing.
   node tools/audit/facts-dryrun.mjs CANDLES SIGNALS.json EMA-SIGNALS.json */
import fs from 'node:fs'; import path from 'node:path'; import { recover, blankFacts } from '../../scripts/signal-facts.mjs';
const [, , dir, a, b] = process.argv, stocks = new Map(fs.readdirSync(dir).filter((f) => !f.startsWith('IDX_')).map((f) => [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))['1d']])), S = (f) => { const L = JSON.parse(fs.readFileSync(f, 'utf8')); return { sig: L.sig.filter((r) => stocks.has(r.s)) }; };
for (const [k, s] of [['wave', { nw: S(a) }], ['ema', { ema: S(b) }]]) { const r = recover(blankFacts(), { signals: s, stocks, at: new Date().toISOString(), dry: true }); console.log(k, JSON.stringify({ stocks: stocks.size, wouldTry: r.tried, wouldFill: r.filled, why: r.why, check: r.check })); }
