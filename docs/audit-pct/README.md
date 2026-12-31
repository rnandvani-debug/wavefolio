# Performance by your own percentages (31 Dec 2026)
**Question.** After a signal, did the price move t% the predicted way before s% the other way, within H trading days, from the signal day's close?

**Files.** `public/pct/engine.mjs` (rules, one calculation), `store.mjs` (price record), `model.mjs` (who is in, address, groups), `sim.mjs` (simulated trades), `page.mjs`, `figure.mjs`, `pct.css` (page). `scripts/price-paths.mjs` writes `data/paths/` at each full refresh. `public/app.js` only opens it.

**Not used by the rules:** wave targets, wave invalidations, scores, ranks, EMA levels, pivots.

**Check it.** `OLD_SITE=<public folder of 7aeaa95> npm run audit:pct -- FROZEN_DIR OUT_DIR`, about 2 minutes. FROZEN_DIR is a private copy of the published files with `data/paths/`. Writes `results.md`; exit code 1 when anything failed. `npm run verify` runs the whole site's checks.

**Release.** Nothing to migrate. The first full refresh writes the price record; until then the page says that it starts at the next refresh. Signal logs are only read.

**Go back.** In `public/switches.js` set `pctPerf: false`: the pages before it return exactly, saved settings stay. To stop recording prices set `pctPaths: 'hold'` (keeps what is published). `false` would drop the record.

**Known limits.** A daily candle cannot order two touches of one day. Prices before the first refresh are read back from the source on that day. Company size and traded value are missing for older signals. Market prices come from Yahoo Finance, see ../audit-preipo/DATA-RIGHTS.md.
