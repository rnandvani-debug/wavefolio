# Value Radar audit

11 PASS, 0 FAIL, 2 BLOCKED, 1 NOT RUN

| Check | Result | Detail |
|---|---|---|
| Index register is the one generated from its source list | PASS | catalogue is up to date |
| Made-up lists go through the real importers | PASS | {"t":{"import":62,"publish":19,"history":922},"tot":{"indices":186,"verified":146,"stale":1,"incomplete":1,"unavailable":0,"none":38,"memberships":12237,"distinct":1101},"hi":{"ok":true,"n":1100,"five |
| Separate Python calculation | PASS | 1100 securities 12237 memberships 1101 distinct {'all': 1100, 'usual': 534, 'peers': 262, 'over20': 388, 'quality': 111, 'risks': 775} |
| Members, figures and views of every index against it | PASS | 12501 checks 0 differences {"snapshotMs":12.2,"buildMs":9.9,"allIndicesAllViewsMs":108.4} |
| Deliberate faults in the history are caught | PASS | caught published date ignored |
| Deliberate faults in the calculation are caught | PASS | 17 faults, 0 missed |
| Unit tests | PASS | 32 passed, 0 failed |
| Pages, filters, exports, faults, phones, themes, keyboard, speed | PASS | checks 487 failed 0 (43 s) |
| Walk through every registered index | PASS | checks 1779 failed 0 (182 s) |
| Switched off, the site is the earlier one; switched on, nothing is removed | PASS | 20 pages, 0 differ. First run: 1 page differed by a blank line in the markup (Methodology); corrected and run again |
| Coverage report, one row an index | PASS | 186 rows / unavailable 148, no direct stock basket 38 / browser PASS 186 / members PASS 148, N/A 38 / real memberships 0 distinct 0 |
| Official lists shown on the site | BLOCKED | no written permission from NSE Indices or BSE Index Services (config/data-rights.json) |
| Own 3, 5 and 10-year medians on real data | BLOCKED | no licensed source of earnings with publication dates |
| Read back on the live site | NOT RUN | not deployed |
