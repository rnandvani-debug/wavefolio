// Stability test: feed a chart to the engine one settled candle at a time and record how often the primary
// count is relabelled. A count that keeps changing as candles arrive was never a firm reading.
// Run: node scripts/stability.mjs            (archived fixture: 2 stocks, 90 daily candles each)
// The same function runs in the browser on any bars: stability(NeoWave, bars, '1d', 50).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function stability(NW, bars, tf, start) {
  const rows = []; let prev = null;
  for (let n = start; n <= bars.length; n++) {
    const r = NW.analyze(bars.slice(0, n), tf), p = r && r.primary;
    const cur = p ? { type: p.type, name: p.name, dir: p.dir, method: p.method || '', start: p.P[0].i, pivots: p.P.map((q) => q.i).join(','), conf: p.confidence || '' } : { type: 'NONE', name: 'No count', dir: 0, method: '', start: -1, pivots: '', conf: '' };
    // "same count" = same pattern family and direction, starting at the same candle. New pivots at the right edge are growth, not relabelling.
    // Kept: identical pivots. Progressed: every earlier pivot is still in place and the count has moved on (a new pivot, or wave 5 finishing),
    // which is the count playing out, not a change of mind. Anything else withdraws at least one earlier label: revised, or reversed when the
    // old and new readings also point in opposite directions.
    const kept = prev && prev.pivots === cur.pivots && prev.type === cur.type, prog = prev && !kept && prev.pivots && cur.pivots.startsWith(prev.pivots + ',');
    const flip = prev && prev.dir !== 0 && cur.dir !== 0 && prev.dir !== cur.dir;
    rows.push({ n, ...cur, change: !prev ? 'first' : kept ? 'unchanged' : prog ? 'extended' : prev.type === 'NONE' ? 'first count' : flip ? 'direction flipped' : 'relabelled' });
    prev = cur;
  }
  const f0 = rows.findIndex((x) => x.type !== 'NONE'), live = f0 < 0 ? [] : rows.slice(f0 + 1), steps = live.length, c = (k) => live.filter((x) => x.change === k).length; // only sessions after the first count appeared
  let run = 0, best = 0; for (const x of live) { run = x.change === 'unchanged' || x.change === 'extended' ? run + 1 : 0; best = Math.max(best, run); }
  return { steps, relabelled: c('relabelled'), flipped: c('direction flipped'), extended: c('extended'), unchanged: c('unchanged'), relabelRate: steps ? (c('relabelled') + c('direction flipped')) / steps : null, longestStable: best, rows };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await import('../public/neowave.js'); const NW = globalThis.NeoWave;
  const FX = JSON.parse(readFileSync(new URL('../tests/fixtures/dec2026-daily.json', import.meta.url)));
  const bars = (f) => f.d.split(';').map((r) => { const [d, o, h, l, c] = r.split(',').map(Number); return { t: (f.t0 + d) * 864e5 - 19800e3 + 15.5 * 3600e3, o: o / 10, h: h / 10, l: l / 10, c: c / 10, v: 1000 }; });
  for (const mode of ['baseline', 'similar', 'min5']) {
    NW.setConfig({ duration: mode });
    for (const s of ['HDFCAMC', 'ICICIGI']) {
      const r = stability(NW, bars(FX[s]), '1d', 50);
      console.log(`${mode}\t${s}\tsteps ${r.steps}\trelabelled ${r.relabelled}\tflipped ${r.flipped}\textended ${r.extended}\tunchanged ${r.unchanged}\trate ${(r.relabelRate * 100).toFixed(0)}%\tlongest stable run ${r.longestStable}`);
      if (process.argv.includes('--trace')) for (const x of r.rows) if (x.change !== 'unchanged') console.log(`   candle ${x.n}\t${x.change}\t${x.name}\t${x.dir === 1 ? 'up' : x.dir === -1 ? 'down' : ''}\t${x.pivots}\t${x.conf}`);
    }
  }
  NW.setConfig({ duration: 'baseline' });
}
