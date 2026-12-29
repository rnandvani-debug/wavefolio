# V3 audit

Command: `OLD_SITE=<public folder of 9d6f4ba> npm run audit:v3 -- <frozen data folder> <output folder>` (about five minutes)

- `matrix.md` is written by that command: one status for each question in `tools/audit/matrix.txt`, with what was expected, what was seen, and the first failure of every fault in `tools/audit/defects.txt`.
- `node tools/audit/baseline.cjs <address of the old copy>` shows the original faults on the release before V3.
- `node tools/audit/families.mjs <folder of daily candles>` compares each kind of shape with the same candles in random order. `CANDLES=<folder>` adds it to the audit as row N-01.
- Expected values come from `tools/audit/oracle.py`. It is Python, reads the raw files and shares no code with the site.
- The frozen data (published files and candles of 28 Dec 2026) is private and is not in this repository. Without it the command says BLOCKED.
- Set `VERIFY=verification-report.json` after `npm run verify` to fill row R-01, and `PICTURES=<folder with before and after>` for V-01.
- Limits: one browser engine (Chromium), emulated phones, no screen reader, no independent reviewer or shape labels, no live provider.
