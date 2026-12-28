# Chart structure overlay and Pattern Radar

Rules version `wf-structure-1.0.0`, ported from the owner's `wavefolio-chart-analyst` skill (`wf-chart-0.1.0`). **Production switch: on since 28 Dec 2026 as an experiment, by the owner's decision, before its evidence gates were met.**
It describes completed candles. It does not change a wave count, score, rank, target, exit, alert, order or archived record. A failed shape, a wave invalidation and a personal stop are three different things and are never turned into one another.

## Turn on, turn off, roll back
| What | How |
|---|---|
| Review while the switch is off | add `?structure=1` before the `#` on a preview or a local copy (that tab only). The public address ignores it |
| Turn on for everybody | `structure: true` in `public/switches.js`. That one switch also starts the daily scan: `netlify/functions/structure-rebuild.mjs` looks at 4:30, 5:15, 6:30 and 7:15 PM IST and starts a build only while the latest session is missing. It uses the existing `BUILD_HOOK_URL` |
| Turn off | set the switch back to `false`. Nothing is then fetched, calculated, scanned or drawn |
| Remove completely | revert the commits of this branch. No existing file format, address or saved setting was changed. The layer keeps its own `wf.structure`, `wf.view.patterns` and `wf.views.patterns` in the browser and its own `data/structure/` folder |

## Files
| File in `public/structure/` | Job |
|---|---|
| `core.mjs` | configuration (every threshold is a versioned hypothesis), hashes, average range, pivots, zones, geometry |
| `detect.mjs` | all shape detectors; `detect(ctx, n)` can only read bars 0 to n−1 |
| `episodes.mjs` | freezes a shape and follows it candle by candle; append-only events |
| `bars.mjs` | sessions, week and month finality, adaptation of the site's candles, data checks |
| `context.mjs` | market structure, gaps, supply and demand, stage, momentum, divergences, relative strength, retracements, approximate volume by price |
| `compute.mjs`, `compute.worker.mjs` | one stock on three intervals, in a background worker |
| `view.mjs`, `plugin.mjs`, `ui.mjs` | what to show, drawing inside the existing chart, the control and the evidence panel |
| `rows.mjs`, `radar.mjs` | the Pattern Radar list |

Also: `scripts/structure-worker.mjs` (daily batch), `scripts/structure-walkforward.mjs` (usefulness study), `scripts/structure-review.mjs` (blind review), `netlify/functions/structure-rebuild.mjs` (daily schedule). Edited: `public/app.js`, `public/styles.css`, `public/switches.js`, `netlify.toml`, `scripts/build-universe.mjs` (one line: a build hook with "structure" in its title is a quick build), `scripts/verify.mjs`, `tools/e2e/srv.mjs`.

## How a shape is kept honest in time
1. Candle t is judged against shapes built from candles up to t−1. The candle that breaks a line can never help to draw it.
2. Each shape stores its anchor dates, the date each anchor became knowable, and the date the shape became visible.
3. Lines, tolerance and buffer are then frozen. A log line is kept in log form and judged at the price it projects to.
4. A break needs a close beyond line plus buffer after a close that was not beyond. Exactly on the trigger is not a break. A wick is an attempt.
5. For ten bars after a break: testing, held retest, failed break (within three bars: spring or upthrust), or window complete.
6. A week or month is used only when the NSE calendar has no session left in it. The running period is left out and the page says so.
7. If the provider revises earlier candles the stock is recalculated and the reason is stored. Ledger lines already published stay.

## Rule matrix
R = in the reference scripts, P = extra production rule. Tests: F = `structure-families`, T = `structure-time`, W = `structure-worker`, X = `structure-tools`, B = browser suite `st`. "Built" means the rule runs and its fixtures pass. It does not mean an expert has confirmed its shapes; no family has been.

| Rule | Where | Test | Status |
|---|---|---|---|
| R average range, tolerance, buffer, tick rounding | core | T (equal to reference) | Built. Tick size uses today's price bands, not the band in force on an old date |
| R pivots, knowable date, last-equal-wins, H/L labels, equal highs and lows | core | T (equal to reference), F | Built |
| P internal and external swings with 1 and 1.5 range filter | detect | F, T | Built |
| P protected swing, structure break, possible change, confirmed only by a later pair | context | F | Built |
| R zones, far-edge test | core, detect | T (equal to reference), F | Built |
| P zone identity, visits, penetrations, role flip only after a held test | episodes | T | Built |
| R trendline fit; P three independent touches, departure between touches, wick share | detect | F | Built |
| R parallel channel with midline; P rolling 20 and 55 bar channels | detect, view | F, B | Built |
| R regression guide | core, view | B | Built, off by default, labelled descriptive |
| P previous week, month and 52-week levels | context | B | Built, off by default. "All-time" is never claimed |
| P gaps: full, opening, partly and fully filled | context | F | Built |
| P supply and demand candidates | context | F | Built, off by default |
| R rectangle, ascending, descending, symmetrical triangle, wedges, megaphone, rising and falling channel; P broadening wedges, alternating contacts, five contacts, apex not passed | detect | F (positive, mirror, noisy, too few contacts, short history) | Built |
| R bull and bear flag and pennant; P half-pole limit | detect | F | Built |
| R diamond | detect | F | Built |
| R double and triple top and bottom, head and shoulders and inverse with neckline; P earlier move, side ratio | detect | F | Built |
| R rounded bottom and top, saucer; P against a V and a straight line | detect | F | Built |
| R flat base; P distinct pause | detect | F | Built |
| R cup, cup with handle; P advance before it, handle limits | detect | F | Built |
| P W base | detect | F | Built |
| R stacked ranges; P base on base | detect | F | Built |
| R high tight flag; P 3 to 5 week pause, no one-day jump | detect | F | Built |
| R contraction; P 2 to 6 pullbacks, tight end, dry volume | detect | F | Built. Separate from the VCP page and not counted as a second vote |
| P IPO base | detect | F | Built. Shown only by the batch job, which reads NSE listing dates; the stock page alone does not know the date |
| P stages | context | F | Built on weekly bars; says unclear when signs disagree |
| R relative volume | core | T | Built |
| P shortened weeks flagged in volume comparison, delivery volume | none | none | **Not built.** Delivery volume needs a feed |
| R EMA, RSI, MACD, momentum, squeeze; P squeeze release needs its own price break | context | B (display only) | Built, no separate numeric oracle test |
| R price and volume divergences; P material difference | context | B (display only) | Built, no separate numeric oracle test |
| R strength against the market | context | B (display only) | Built in the batch job against Nifty 50. On the stock page it says Unavailable |
| R strength against the sector | context | none | **Blocked**: no stored map from stock to sector index |
| R retracements, twelve-bin volume by price | context, view | B (display only) | Built, labelled approximate |
| R break, near, wick, retest, failure, window | episodes | T (same dates as the reference on every compared break) | Built |
| P spring, upthrust, wick rejection | episodes | F, T | Built |
| P month, week and day shown apart; aligned, mixed or unknown | ui | B | Built |
| Developing preview of the running week or month | none | none | **Not built on purpose.** Running periods are left out |
| Stable instrument identity, symbol changes, ticker reuse, delisted names | none | none | **Blocked**: needs a security master |
| Corporate-action factors, raw and adjusted history side by side | bars (split check only) | T | **Blocked**: needs a corporate-action feed. A jump that looks like an unadjusted split stops the scan |

## Commands
```
node --test tests/*.test.mjs
node tests/structure-ref/test.mjs                                   # the skill's own tests, unmodified
PORT=8766 node tools/e2e/srv.mjs  &  node tools/e2e/st.cjs           # browser checks of this layer
BASE=http://localhost:8777/ NEW=http://localhost:8766/ node tools/e2e/parity.cjs          # old against new, switch off
BASE=http://localhost:8777/ NEW=http://localhost:8766/ node tools/e2e/parity.cjs '?structure=1'
node scripts/structure-worker.mjs --scan --candles DIR --out DIR     # batch run on saved candles
node scripts/structure-walkforward.mjs --candles DIR --tf D          # usefulness study
node scripts/structure-review.mjs pack --candles DIR --out DIR       # blind review pack
node scripts/structure-review.mjs score --key key.json --a one.json --b two.json
```
`DIR` holds one JSON file per stock: `{"1d":[{t,o,h,l,c,v}],"1wk":[…],"1mo":[…]}`; the index is `IDX_NSEI.json`. Candles are not stored in the repository.

## What must be true before the Experimental mark is removed
The owner turned it on for everybody on 28 Dec 2026 with none of the first three met. The mark, the random-chart share and the disclaimer stay until they are.

1. Two named people finish the blind review of at least 200 windows. Today: none.
2. A study on at least 200 stocks as they stood at the time, including delisted ones. Today: 25 stocks chosen by hand from the current list.
3. Several daily runs on the full list with exact coverage.
4. The owner says so again.

## Known limits
- The rules find a shape on most charts, random ones included. The share on random prices is printed beside the results and rechecked by a test.
- Older weeks and months without daily candles use the calendar's last session of the period as their date.
- Special short sessions are treated as ordinary sessions when the calendar lists them.
- Firefox, Safari and real phones were not tested.
