# WaveFolio audit: short waves and data integrity

Durable progress file. Last updated 22 Dec 2026 (IST). Production (`main`, commit db6a830) is unchanged.

- Report: https://claude.ai/artifact/6aVJfSGws3km7kn7EbRUUj
- Branch: `audit/short-legs-data-integrity` · Draft PR #1 · Preview: https://deploy-preview-1--wavefolio-nse.netlify.app
- Rollback: close the PR. Nothing on the live site, its data files or its signal ledgers has been written.
- Run tests: `node --test tests/*.test.mjs` (13 tests). Local build: `node scripts/build-universe.mjs` (needs network to the price feed).
- Research flag: `NeoWave.setConfig({ duration })`, default `baseline`. Other values change nothing unless chosen in the wave inspector on a stock page; the choice is not saved and is never used by the build.

## Status words

verified = checked against real data or an automated test · implemented, unverified = code written, only checked on test data · blocked = needs access or a decision · deferred = not started.

## Completed, with evidence

| # | Item | Status | Evidence |
|---|---|---|---|
| 1 | Monthly charts were weekly bars for recently listed stocks | verified (defect), verified (fix on preview) | Live `/api/chart?i=1mo`: HDFCAMC 438 bars, first 2018-08-06, median gap 7 days, 101 distinct months; ICICIGI 483 bars, 112 months; WAAREEENER 113. On the preview: 101, 112, 27 bars, basis "rebuilt from daily bars"; 60, 60 and 26 overlapping months compared with months rebuilt from daily bars, 0 mismatches. In a sample of 37 monthly charts, 9 came back coarser than a month from the provider. |
| 2 | False timeframe agreement | verified (cause) | HDFCAMC weekly and monthly EMA rows in `ema.json` are identical (2572.18, 2558.25, 2454.05, 2174.86), and both wave readings gave invalidation 2216, targets 2698 and 2838. Not yet re-verified after a full refresh, because production data has not been rebuilt. |
| 3 | Short legs promoted to full waves | verified (cause) | HDFCAMC daily flat: pivots 16 Nov 2624.6, 17 Nov 2758.7, 2 Dec 2575.8, 15 Dec 2785.4; legs of 1, 10 and 9 intervals. ICICIGI daily: legs 3, 3, 1; 11 Dec (Fri) to 14 Dec (Mon) is 1 interval and 3 calendar days. Cause: time similarity (neighbour at least one third) was a guideline only, and the minimum leg was 1 bar. |
| 4 | Short-leg guard | verified by test and on preview | A leg of 1 to 4 intervals is flagged; if it is also under one third of a neighbour's time the count is capped at Low confidence, so it cannot give a "Confirmed" verdict. ICICIGI weekly zigzag 1/1/10: was Medium and confirmed, now Low. |
| 5 | Trigger expiry and window date | verified by test | The window end was clamped to the last candle, so a future date showed as 22 Dec. Now shown as "N more trading sessions". An expired trigger is no longer carried forward. Targets are listed in the order price would reach them. |
| 6 | Wave inspector | implemented, unverified on live data | Per leg: dates, prices, intervals, candles, calendar days, ATR multiple, time ratio to neighbours, short flag. Clicking a row moves the chart. Layout audit 0 issues on test data. |
| 7 | EMA "confluence" wording | implemented | HDFCAMC showed "Full timeframe confluence" while touches held were 4 of 15 (daily 21), 0 of 6 (weekly 21) and 0 of 4 (the false monthly). Labels now say "Near an EMA on N timeframes". Proximity is not support. |
| 8 | Coverage and data health table | implemented, unverified on live data | On the Sources page. Live counts read on 22 Dec: 2,657 listed; 2,240 with PE above 0; 417 without; 2,247 checked on VCP; 288 pass all Stage 2 checks; 2,657 on EMA Radar; 11 with an older closing date. |
| 9 | VCP risk percentage | implemented | Risk was (pivot − low) ÷ low. Now ÷ pivot (entry). MBAPL: 2.49% becomes 2.43%. Its other figures reproduce: pullbacks 10.6, 6.6, 2.4%; rank 96; pivot 197; last low 192.21; final-range volume 75%. |
| 10 | Duration policy comparison | verified (57 stocks, structure only) | See below. No policy adopted. |

## Duration policy comparison (57 stocks spread across market caps, preview build, 22 Dec; planned 120, read at 57)

Number of primary counts, daily / weekly / monthly charts (57 / 51 / 37 charts).

| Policy | NEoWave count found | Has a 1-interval leg | Has a leg of 4 or fewer | Same primary as today |
|---|---|---|---|---|
| Today's rules (baseline) | 35 / 28 / 17 | 27 / 30 / 28 | 49 / 45 / 34 | all |
| Time similarity as a hard rule | 21 / 14 / 10 | 11 / 21 / 14 | 29 / 34 / 28 | 22 / 16 / 12 |
| Minimum 2 intervals | 20 / 10 / 7 | 0 | 36 / 37 / 27 | 30 / 21 / 9 |
| Minimum 3 | 11 / 7 / 4 | 0 | 21 / 25 / 16 | 15 / 12 / 5 |
| Minimum 5 ("Balanced" preview) | 2 / 4 / 2 | 0 | 0 | 8 / 6 / 3 |
| Minimum 8 | 2 / 0 / 0 | 0 | 0 | 6 / 1 / 1 |
| Minimum 10 | 1 / 0 / 0 | 0 | 0 | 4 / 1 / 0 |
| Minimum 15 | 0 / 0 / 0 | 0 | 0 | 1 / 1 / 0 |

Reading: short legs are the norm today, not the exception (about four in five primary counts have a leg of four intervals or fewer). Fixed minimums remove them but also remove almost every NEoWave count, which then falls back to classic Elliott. This table measures structure only. It says nothing about which policy gives better outcomes; that needs the walk-forward validation in phase 05. Baseline plus the guard is retained.

## Not reproduced exactly

- Fundamentals count 2,164: the published pool rule gives 2,185 on today's data. The page may drop stocks with too few pillars. Open.
- NATCOPHARM score 90: the stored fundamentals score is 93; 90 is probably the setup score. Not traced.
- Performance log denominators (finding G): not reconciled.

## Remaining work

1. Approve and merge, then run one full refresh so stored weekly/monthly stages and EMA rows are rebuilt. Until then production still holds the wrong monthly readings for affected stocks. Old signals built from them should be flagged, not deleted (flag not built yet).
2. Phase 03: exchange holiday calendar, canonical instrument registry (ISIN, listing date, corporate actions). Blocked on a licensed or official source for holidays and corporate actions.
3. Phase 04: written rule register mapping every engine rule to its source (Neely, classic Elliott, course filter, house rule); stability test that appends bars one at a time and measures relabelling.
4. Phase 05: validation lab (walk-forward, costs, cohort tables). Deferred.
5. Phase 06 and 07: navigation redesign and the four themes. Deferred; not started so that the data and engine work could be verified first.
6. Phase 08: cross-browser QA, accessibility, performance budgets. Only Chromium layout checks were run.
7. Phase 09: commercial readiness. Blocked on the owner's decisions about the data licence and research-analyst regulation. No paywall, payments, alerts or orders were added.

## Next executable step

After approval: merge PR #1, set `FULL_REFRESH=1` for one build, then re-read HDFCAMC and ICICIGI on the live site and compare weekly and monthly EMA rows (they must differ) and bar counts (101 and 112 months).
