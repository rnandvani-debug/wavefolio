# Pre-IPO correction audit

One command, no network, nothing written outside OUT:

    npm run audit:preipo -- FROZEN_DIR [OUT_DIR]

FROZEN_DIR holds `data/` and `api/` as downloaded from the site on one day (private, never committed). `OLD_SITE` = `public` folder of 563c7d4 adds the comparison with the earlier pages. `tools/audit/preipo.py` writes every rule again from its description and imports nothing from the site.

Files: `DATA-RIGHTS.md` (rights), `exceptions-31dec.csv` (the 45 rows of the brief, cause by cause), `RESULTS-31dec.md` (the published records of 31 Dec).

## Rules of the second reading (`public/assess.mjs`, wf-assess-1.0.0)
- The logs `signals.json` and `ema-signals.json` are read, never changed. Each record keeps its original outcome beside the checked one.
- Bullish: invalidation < reference < target. Bearish: the reverse. Equality is not in order. The reference is the first recorded close of the signal day.
- Records whose monthly input was weekly candles are left out of the checked view: waves by the flag stored with them; EMA setups only when they are monthly and dated up to 22 Dec 2026.
- A split or bonus is used only from a dated entry with a source in `public/actions.mjs`.
- A signal whose day is gone from the price history cannot be scored. The change between the two prices is shown and marked as such.

## Rollback
1. `public/switches.js`: `assess: false`. Pages return to the original log only; tested page by page against the earlier release.
2. Or revert the merge commit. The new ledger fields (`ld`, `lc`, `nx`, `tt`, `mq`) are additions that the earlier code ignores; no field was removed or renamed.
3. The daily VCP job, its schedule and its record are not part of this change.

## What stays different with the switch off
Four corrections do not depend on the switch, because they fix wrong or missing words and no count of the log: the "leave out flagged signals" control counts the chosen group and not the whole log; returns are told apart as "pending" and "not available"; controls that are only for NeoWave are hidden for EMA; the reference price is named as such in tables and files (`Entry price` in the old NeoWave file is now `Reference price (close on the signal day, not a trade)`), and the stock page's record table has its missing column title.

## Older suites
`v5-select.cjs` runs against both views (`CHECKED=1` for the quality-checked one). `v3-perf.cjs` reads the original log, so run it on a copy with the switch off.
