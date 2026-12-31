# Percentage study: audit

Build 3d3a481, data to 2026-12-28, method wf-pct-1.0.0, node v22.23.5. 41 PASS, 0 FAIL, 2 BLOCKED, 2 NOT RUN, 1 N/A. 2,32,970 single results compared by the second calculation.

| Test | Requirement | Expected | Result | Evidence |
|---|---|---|---|---|
| A1 | Five sections, My results first, original studies one link away, old addresses open their own study | same study, five links, one title | PASS | pc.json links: 22 checks |
| A2 | Question, 42%, counts, 57 of 100, Back; each number opens its records | text and lists as built by hand | PASS | pc.json numbers: 34 checks |
| A3 | Bullish, bearish, both with a split | 42 of 100, 5 of 25, 47 of 125 | PASS | pc.json direction: 7 checks |
| A4 | Phone 390x844: question, choices, answer and counts on the first screen; no sideways scroll, nothing cut, 44 px | true at 320, 360, 390, 768, landscape, zoomed width | PASS | pc.json small: 65 checks |
| A5 | Contrast in three themes, keyboard, focus, names | 4.5 to 1 or better | PASS | pc.json access: 12 checks |
| B1 | Defaults, remembered choice, links win, broken links say so | as written | PASS | pc.json links: 22 checks; unit.log address: 1 checks |
| B2 | Own percentages and days, impossible ones refused | reason in words | PASS | pc.json custom: 11 checks; unit.log settings that make no sense: 1 checks |
| B3 | Every change among NeoWave, EMA, VCP breakout and near pivot, with Back and files | one strategy at a time | PASS | pc.json strategies: 46 checks |
| B4 | Empty VCP shows nothing of NeoWave | zero rows | PASS | pc.json vcp: 4 checks |
| B5 | Result filters never change the headline | 42% (42 of 100) stays | PASS | pc.json history: 15 checks |
| C1 | F1 GESHIP | 1,471.296 / 1,562.304 stop first; 1.40, 3.51, +0.41 | PASS | unit.log F1: 1 checks; live-31dec.json, recorded on 31 Dec, not repeated by this command |
| C2 | F2 IGIL | 431.359 / 458.041 stop first; 1.19, 3.28, -2.96 | PASS | unit.log F2: 1 checks; live-31dec.json, recorded on 31 Dec, not repeated by this command |
| C3 | F3 old snapshot 19 of 25 = 76%, 38 open, 7 without levels, 70 | reproduced, and measured again by percentages | PASS | live-31dec.json, recorded on 31 Dec, not repeated by this command |
| C4 | F4 100 rupee path and its mirror | stop first; +7%, -4%, +6% | PASS | unit.log F4: 1 checks |
| C5 | F5 order, gaps, equality, day 0, locked, zero, missing, split, thresholds | as in the brief | PASS | unit.log F5: 4 checks |
| C6 | F6 117 = 100 + 12 + 2 + 3; 42%, 60%, 57%; 0, 1, 19, 20 | as in the brief | PASS | unit.log F6: 2 checks; pc.json numbers: 34 checks |
| C7 | F7 later days change nothing earlier | equal | PASS | unit.log F7: 1 checks |
| C8 | Movement, thresholds, ranges, holding periods | 59 of 102; ranges add to 102 | PASS | pc.json returns: 5 checks; unit.log buckets: 1 checks |
| C9 | Every record, level, date, move, count, headline and table cell again by separate code on frozen market data | no difference | PASS | oracle.json: 36 checks |
| C10 | The same on all live signals of 31 Dec | 256,525 results, 0 differences | PASS | live-31dec.json, recorded on 31 Dec, not repeated by this command |
| D1 | Taking away or changing wave levels changes no figure | identical text | PASS | pc.json levels: 3 checks; unit.log the calculation never sees: 1 checks |
| D2 | Simulated trades: 106 entry gives 111.30 and 102.82, gaps, time, no fill, costs once, cash, places | as in the brief | PASS | unit.log trade: 1 checks; unit.log account: 1 checks |
| D3 | One signal explained with levels, candles, chart; follows new percentages | stop first, 5.50% later | PASS | pc.json history: 15 checks |
| D4 | Files: all rows, settings, blank is not zero | 117 rows | PASS | pc.json history: 15 checks; oracle.json: 36 checks |
| E1 | Price record only grows; corrections, late candles and splits beside it; unreadable copy stops the build | first values stay | PASS | unit.log price record: 2 checks |
| E2 | Quick changes, leaving the page, load error, before the first refresh | last choice wins; never "no results" for an error | PASS | pc.json race: 5 checks |
| E3 | Switched off: every page, address and saved setting is the one before | identical text on 16 destinations and 8 stock tabs | PASS | pages.json: 128 checks |
| E4 | Switched on: pages outside Performance, Learn and Methodology unchanged | identical text | PASS | pages.json: 128 checks |
| E5 | Wrong rules put in on purpose are noticed | every one fails a test | PASS | faults.json: 17 checks |
| E6 | Load, change, requests, daily job, three runs | not slower than before by half; change under a second | PASS | speed.json {"before":{"ms":513,"requests":42,"megabytes":6.73},"now":{"ms":516,"requests":43,"megabytes":6.2},"change":{"target":18,"strategy":12},"fullTable":611,"dailyJob":{"ms":1061,"sessions":250,"stocks":26 |
| V01 | G2 V01 no record before the first run, carry-overs | as in the brief | PASS | unit.log V01: 1 checks |
| V02 | G2 V02 near, touch, equality, first close above, no doubles | one event for each base | PASS | unit.log V02: 3 checks |
| V03 | G2 V03 edges, 221 and 222 candles, 7 and 8 checks, corrections | membership never depends on later facts | PASS | unit.log V03: 3 checks |
| V04 | G2 V04 volume 139, 140, 141, 1.3999, missing | below, on, above | PASS | unit.log V04: 1 checks |
| V05 | G2 V05 returns, failure kept beside a gain | +2.94, -2.94, +7.84 | PASS | unit.log V05: 1 checks |
| V06 | G2 V06 60.0% of 20, day 19 still waiting | as in the brief | PASS | unit.log V06: 2 checks |
| V07 | G2 V07 40% | as in the brief | PASS | unit.log V07: 2 checks |
| V08 | G2 V08 splits, stopped job, two writers, retry | first values stay | PASS | unit.log V08: 1 checks; unit.log two runs at once: 1 checks; unit.log a run that is killed: 1 checks |
| V09 | G2 V09 day by day equals one go | unchanged | PASS | unit.log V09: 1 checks |
| V10 | G2 V10 scanner to stock to record to chart and Back, on the original VCP pages | context holds, phone and desktop | PASS | tools/e2e/v4-vcp.cjs part V10 run on this build with the replay record of the V4 audit: 28 checks, 0 failed (docs/audit-pct/vcp-journey.md). Not repeated by this command, it needs that private replay |
| G31 | G3 appendix rows, one by one | cause and treatment for every row | PASS | docs/audit-preipo/exceptions-31dec.csv, written for the change this one builds on |
| G32 | G3.5 right to show the source's prices in public | written permission | BLOCKED | No agreement was found. docs/audit-preipo/DATA-RIGHTS.md. The new page also keeps daily candles in public files |
| H1 | First run of the price record on the real server | data/paths written, results appear | NOT RUN | Needs a release and one 3:45 PM refresh |
| H2 | A finished 20-day result on real signals | first on 13 Jan 2027 | BLOCKED | Time has not passed |
| H3 | Walkthrough by new users | outside people | NOT RUN | Only my own walkthrough was done |
| H4 | Type check and lint | clean | N/A | The project has neither; every script is parsed by npm run verify |
