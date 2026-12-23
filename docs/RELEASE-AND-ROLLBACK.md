# Release, daily checks and rollback

## Before a release
1. `npm run verify` on the branch. Any FAIL stops the release. BLOCKED items are listed in the release report with their reason.
2. Open the Netlify deploy preview and repeat the real-data checks in the release report. A preview build republishes the live list; it does not recompute it.
3. Merging to `main` deploys to production. It is done only on the owner's explicit instruction.

## Checks that run on every build (the build stops, and the previous deploy stays live, if one fails)
- Level scan of every stock on daily, weekly and monthly charts: zero rows with an impossible level may keep a reward to risk.
- The signal ledger, EMA ledger and Top archive must be readable from the live site before anything is appended.

## Checks to read after the 3:45 PM IST refresh
- `data/level-scan.json`: `invalidEligible` is 0; counts by reason.
- `data/exceptions.json` and the run log in `universe.json`: stocks whose last candle is older than the list cutoff.
- `data/top-history.json`: exactly one new day, dated with the settled session.
- Header chip: no "behind" or "stale" state.

## Rollback
- Code: in Netlify, Deploys, pick the last good production deploy and "Publish deploy". This is instant and does not touch GitHub. Then revert the merge commit on `main` so the next build does not re-apply it.
- Data: the ledgers and the Top archive are append-only files read back from the live site at each build. A rollback of code keeps them. The correction of 23 Dec 2026 does not rewrite any record: it adds a flag (`lq`) and the page recounts; removing the code restores the old counts.
- Browser data (watchlist, alerts, paper basket, saved filters) lives in the reader's browser and is not affected by a rollback.
