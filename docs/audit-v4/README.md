# V4 audit

One command, run from the project folder:

```
OLD_SITE=<public folder of a checkout of 0fd6ea9> CANDLES=<dated candles> BARS=<daily candles, one line for each stock> \
VERIFY=<report of npm run verify> V3=<matrix.json of npm run audit:v3> PICTURES=<folder with before/ and after/> \
npm run audit:v4 -- <frozen files> <output folder>
```

It takes four to five minutes, starts four local copies of the site, calls nothing outside and writes nothing into the repository. The result is `matrix.md` and `matrix.json` with a fingerprint of every project file.

- **Frozen files:** the files the live site published on 28 Dec 2026 and the candles of eleven stocks, read once from the live site. Private, not in the repository.
- **Made-up record:** `tools/audit/vcp-demo.mjs`, names TEST01 and on, known answers. Page checks only.
- **Replay record:** `tools/audit/vcp-replay.mjs` runs the daily job over each session of 2025 for 30 hand-picked stocks with real candles. It tests the bookkeeping. The stocks were picked today, so it says nothing about how good VCP is, and it is never published.
- **Expected values:** `tools/audit/oracle_v4.py` and `v4-real.py` read the raw files and share no code with the site.
- **Broken on purpose:** `tools/audit/v4-mutants.mjs` breaks 19 rules, one at a time, in a temporary copy. Each must make a test fail.
- **Limits:** Chromium only, sizes emulated, no real phone, no outside reviewer, no live daily run of the VCP record yet.

Rows: `tools/audit/v4-matrix.txt`. Faults: `tools/audit/v4-defects.txt`. Plain-language answers for each page: `PAGES.md`. Way back: `ROLLBACK.md`.

## How the VCP record works

`scripts/vcp-worker.mjs` runs after the normal 3:45 PM refresh, on the candles that refresh already read. It asks no provider for anything. It writes `data/vcp/record.json`, `journal.json`, `state.json` and `status.json`, all or none. A job that finds part of the old record missing stops, and the pages keep the last good copy.

- **Breakout:** the first close above a pivot that was already on record the evening before, with the close before it at or below the pivot. A close exactly at the pivot is not a breakout.
- **Near the pivot:** the first close from 5% below the pivot up to the pivot. It has 10 sessions to break out.
- **One base, one event.** The base is known by its stock, chart and starting high. A later base needs its own starting high after the earlier one ended.
- **Failure:** the first close below the last low of the breakout day. A dip during the day is noted apart.
- **Groups that never share a count:** new, already active at the start, added late, and not Stage 2.
- **Results:** close against the close of the breakout day after 1, 5, 10, 20 and 60 sessions, before costs. Fewer than 20 finished results are not quoted as a percentage.
