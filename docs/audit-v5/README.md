# V5 audit

One command, run from the project folder:

```
OLD_SITE=<public folder of a checkout of 13b277b> DEMO_DIR=<folder made by tools/audit/vcp-demo.mjs> EXPECTED=<output of tools/audit/oracle_v4.py> \
BARS=<daily candles, private> VERIFY=<report of npm run verify> V3=<matrix.json of audit:v3> V4=<matrix.json of audit:v4> PICTURES=<folder with before/ and after/> \
npm run audit:v5 -- <frozen files> <output folder>
```

`PASS=1,3` runs only those passes; the other rows are then NOT RUN. Any failure ends with exit code 1. Rows: `tools/audit/v5-matrix.txt`. Faults: `tools/audit/v5-defects.txt`.

| Pass | What it does |
|---|---|
| 1 | Runs the new checks on the old release, where they must fail, and looks at the change itself |
| 2 | VCP rules with hand-worked answers, the real daily job against an isolated store, and 14 rules broken on purpose |
| 3 | Every ordered pair of signal types, links, saved choices, slow answers and downloaded files, compared by record id |
| 4 | 16 pages at seven sizes, eight stock tabs on ten stocks, five theme settings, before and after pictures |
| 5 | Exports old against new, speed in three runs, rollback on a throwaway copy, and the V3 and V4 audits again |

**Limits.** Chromium only, sizes and touch emulated, no real phone, no outside reviewer, no running market session. The made-up record is test data and is never published.

## The three questions, page by page

A self-review of the pages at 390 x 844, not a test with other people.

| Page | What it measures | Date and group | How to see why | Observation or improvement |
|---|---|---|---|---|
| Screener | Where price is in its wave pattern | Last close; companies with a positive PE | “How to read a card”, short key above the list | Each card now says the three charts in words |
| Top setups | Which wave setups score highest today | Last close; bullish or bearish | “Why these stocks, and why another one is missing” | The first line says how many are left out and why |
| EMA Radar | Which stocks are close to an average | Last close; the chosen average | “How to read this page” | Weekly and monthly rows say whether the candle is still forming |
| VCP | Which bases are tight near a pivot | Last close; stocks with 222 candles or more | “Show the checks”, “How to read this” | First result is about 70 px higher on a phone |
| Pattern Radar | Which chart shapes exist and how far the trigger is | Last completed candle of each chart | “Why some are not measured” | Every unmeasured setup has one reason |
| F&O | What one contract covers | Price date and lot-file date | “What this is not, and where it comes from” | 30 contracts a page instead of 224 |
| Indices | Wave counts of indices | Close date on each card | “Index, fund and dates” | Each card says points, not rupees |
| Commodities | Futures and ETFs, kept apart | Date on each card | “Units, venues and why prices differ” | Each card says what one unit of the price is |
| Fundamentals | How the reported accounts compare | Rated companies out of all | “What the scores mean” | No change needed |
| Performance | What happened after past signals | Named group and date at the top | Counts open their own signals | One selection drives heading, list and file |
| Watchlist | Stocks starred in this browser | This browser only | “Where it is kept” | No change needed |
| Alerts | Saved levels, checked at the close | While the site is open | “What these alerts can and cannot do” | No change needed |
| Paper basket | What fits a what-if amount | Your own entries | “How this differs from the ranked paper portfolios” | No change needed |
| Learn | What the words mean | Not dated | Glossary and lessons | No change needed |
| Methodology | How each result is defined | Start date of each record | Links to each page | Links to the daily VCP job |
| Data sources | Where each number comes from | Date of each source | Table and “VCP record: the daily job” | First and last run, attempt and counts of the job |

Stock tabs: each of the eight starts with one sentence taken from the figures below it. “Mixed” is explained. A missing target reads “No active target”.

## Releasing it later

1. Merge the branch on the owner's word, after the Verify check has passed on the last commit. No data has to be converted. No new setting is needed.
2. Switches stay as they are in `public/switches.js`: `vcpRecord`, `vcpResults` and `signalFacts` on, `signalFactsRecover` off.
3. The first settled run is the first full refresh at 3:45 PM IST after release. If that day is missing at 4:30 or 5:15 PM, one more full refresh is asked for each time.
4. After 5:30 PM run `npm run vcp:check`. It only reads. Exit 2 after the first session, 0 after the second, 1 if something is wrong.
5. Do the same after the next session. New breakouts must have that session's date; first-day carry-overs stay apart.

## Going back

- **Pause recording:** set `vcpRecord` to `'hold'`. The published record is carried forward unchanged. Never use `false` for a pause, because the next version would then come without the record.
- **Hide the pages:** set `vcpResults` to `false`. The older pages return; nothing is deleted.
- **Take the release back:** revert the merge commit. The record, its journal and the older logs stay as they are. Rehearsed with `tools/audit/v4-rollback.sh` and `BASE_COMMIT=13b277b`.
- **A late or failed day:** the last good copy stays online with its date. The next run records the missed sessions as “added late”.
