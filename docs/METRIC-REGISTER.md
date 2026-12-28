# Metric register

Release cycle of 23 Dec 2026. One row per published figure. "Independent reference" means the expected answer was worked out
without calling the production function (by hand, in a spreadsheet-style calculation, or in a separate Python script), and a test
compares the two. Where that has not been done the row says **Not independently referenced** and the figure must not be described as verified.

Prices are rupees from settled end-of-day candles (Yahoo Finance, NSE symbols) unless stated. Missing inputs give "Unavailable" or
an excluded row; nothing missing is treated as zero or as a pass.

## Referenced in this cycle

| Metric | Formula | Inputs and units | Rounding | Missing or invalid input | Version | Worked example | Independent reference and test |
|---|---|---|---|---|---|---|---|
| Level validity (long) | 0 < invalidation < reference < target 1, each distinct after rounding to the tick | reference = settled close; levels from the engine | to the price tick (table below) | setup withdrawn with a reason; no reward to risk, rank, size or alert | engine v3.5 | VAIBHAVGBL weekly, close 147.45, invalidation 171.97, projected target -20.3: target withdrawn | Hand arithmetic on archived candles: 171.97 - (542.40 - 350.15) = -20.28. `tests/levels.test.mjs` |
| Level validity (bearish) | 0 < target 1 < reference < invalidation | same | same | same | engine v3.5 | as above | `tests/levels.test.mjs`; whole-list scan on every build (`level-scan.json`) |
| Gross reward to risk | abs(target 1 - reference) / abs(reference - invalidation) | rupees | full precision in ranking; 2 decimals on screen | not shown when levels are invalid | score v1.0 | ONGC 23 Dec: (217.89 - 209.63) / (218.65 - 217.89) = 10.87 | Hand arithmetic on the published row. Rounded prices (218.7, 209.6) give 10.23, which is why prices are now shown to 2 decimals. `tests/netrr.test.mjs` |
| Net reward to risk | friction = reference x (2 x slippage% + charges%) / 100; net = (reward - friction) / (loss + friction) | slippage each side and round-trip charges are the reader's assumptions (default 0.2% and 0.25%) | 2 decimals on screen | unknown costs give no net figure, which never passes a net filter | score v1.0 | EVEREADY 23 Dec: reward 7.40, loss 5.50, friction 306.60 x 0.65% = 1.993; net = 5.407 / 7.493 = 0.72 | Hand arithmetic; matches the real preview card (1.35 gross, 0.72 net). `tests/netrr.test.mjs` |
| Top list eligibility | tracked status, valid levels, core investable, net reward to risk of 1 or more under the fixed archive cost model | as above | order uses full precision | excluded and counted by reason | top-archive v1 | close 100, invalidation 95, target 106: gross 1.20, net 0.947, excluded | Hand arithmetic in `tests/tophistory.test.mjs` |
| Basket: shares per line | floor(min(per-stock cap, cash left, sector room, loss-budget room, participation cap) / reference), whole shares | rupees, shares | whole shares, rounded down | missing limit, sector or traded value makes the assessment "incomplete", never a clearance | basket v1 | ten-row fixture at Rs 10 lakh per stock | Separate Python calculation: deployed Rs 99,90,260; loss at invalidations Rs 6,62,505; at 0.95 x invalidation Rs 11,28,892. `tests/basket.test.mjs` |
| Basket: share of a day's traded value | position value / 20-session average of close x volume | rupees | 1 decimal % | Unknown | basket v1 | EVEREADY: Rs 10 lakh / Rs 2.86 crore = 3.5% | Hand arithmetic; `tests/basket.test.mjs` |
| Performance origin counts | each record is exactly one of start cohort, re-count, new signal | ledger records | integers | none | ledger v1 | 3,563 = 2,090 + 1,435 + 38 on 23 Dec | Counted in the browser straight from the published ledger file, without the page's code; matches the page. `tools/e2e/pfo.cjs` on synthetic rows |
| Performance outcomes | target first, invalidation first, open, no levels, by status | ledger records | integers; hit rate = target first / (target first + invalidation first) | records with impossible levels are counted as "no levels" under a dated correction; the published record is kept | correction 23 Dec 2026 | 342 / (342 + 479) = 41.7% before the correction | Counted independently from the ledger file: confirmed 56/102/378/16, developing 124/332/1184/251, bearish 162/45/686/227 |
| Leg duration (course check) | end bar number - start bar number, in traded sessions | candles | integers | same-candle pivots give Unknown | wave-course v1 | IEX 8, 10, 16, 17 Dec 2026: 2, 4, 1 | Counted from the archived candle rows; coverage ratio 330 / 555 = 0.59; time ratio 1 / 4 = 0.25. `tests/wavecourse.test.mjs` |
| Research freshness state | close date of the list against the last weekday session due by 3:45 PM IST | dates | none | no date gives "unavailable" | quote v2 | list of 22 Dec read at 8 PM on 23 Dec: one session behind | Dates worked by hand in `tests/research.test.mjs`. Exchange holidays are not known to the site |

## Price tick table used by the level validator

Below Rs 250: 0.01. Rs 250 to 1,000: 0.05. Above 1,000 to 5,000: 0.10. Above 5,000 to 10,000: 0.50. Above 10,000 to 20,000: 1. Above 20,000: 5.
Source: broker bulletin describing NSE's revision effective 15 April 2025 (zerodha.com/marketintel/bulletin/408151). The exchange circular itself was not read,
and the exchange assigns the band from a reference close that is reviewed periodically, so a stock near a band edge can be one band off here. The table is used only
to decide whether two levels are distinct; it never moves a level.

## Published but not independently referenced in this cycle

These figures are computed by the site and have unit tests of behaviour, but no expected value worked out by separate means. They are **not** claimed as verified.

EMA values and distance to EMA; ATR and volatility; VCP detection, pullback depths and pivot; relative strength rank; trend-template checks; fundamentals score and its
pillars; P/E, ROE, ROCE and other ratios as received from the provider; setup score total (its parts are shown, and it is a ranking aid, not a probability);
1 day, 1 week and 1 month signal returns; cohort tables; F&O notional; wave targets (the projection method is unchanged, only validated for possibility).

## Paper basket (public/basket.js, "paper-basket v2 (24 Dec 2026)")

| Figure | How it is worked out | Unknown when |
|---|---|---|
| Holding value | quantity x current price, or the typed value | neither is given |
| Existing loss at invalidation | sum of quantity x (price - invalidation) | any holding lacks quantity, price or an invalidation below price |
| Existing loss beyond invalidation | the same with the exit a set percentage further | as above |
| Existing loss under own stress | value x the holder's own stress fall | any holding has no stress figure |
| Loss if no exit is possible | full value of the positions | never (always known) |
| Whole-portfolio loss | existing + proposed | either part is unknown; then shown as "Unknown", with "at least" the known part |
| Days to exit | value / (participation % x average daily traded value), two decimals, "under 0.01" for a positive holding | no traded-value figure |
| Diversification | a statement is made only when every position has a sector | any sector is missing |

## Forward record of ranked lists (scripts/top-forward.mjs)

Net return per position = exit / entry after slippage on both sides and round-trip charges. Book return compounds the equal-slot daily returns, idle slots at zero. Maximum drawdown is on that daily book curve. Expectancy = mean net return of closed positions. Exposure = filled slot-days / all slot-days. Turnover = new entries per day as a share of book size. Excess = book return minus the price index return over the same days.

## Company earnings category (public/profit.js, "profitability v1 (24 Dec 2026)")

Source: the data provider's annual and quarterly statements (net income, revenue, EBIT, equity, debt, operating cash flow, share count). Not exchange filings. Unknown for every company: filing time, audit status, restatements, whether figures are consolidated or standalone, exceptional items. Units: rupees. Missing is unknown, never a loss.

- **Trend basis.** Trailing four discrete quarters against the four before them when eight consecutive quarters exist; otherwise the latest financial year against the one before. The sign always comes from the trailing twelve months when available.
- **Order of the truth table.** Unknown sign → Insufficient data. Zero → Break-even. Positive: was negative a year earlier → Recent turnaround; else up more than 5% → Profitable and growing; down more than 5% → Profitable and declining; within 5% → Profitable, stable; no comparison → Profitable, trend unknown. Negative: was positive or zero → New loss; loss narrower → Losses reducing; wider → Losses increasing; within 5% or mixed → Persistent or mixed losses; no comparison → Loss-making, trend unknown.
- **Loss reduction %** = 100 × (|earlier loss| − |current loss|) ÷ |earlier loss|, only when both periods are losses. Worked: −100 to −70 gives +30%; −70 to −100 gives −42.86%. Never worked out across a change of sign or from zero.
- **Profit change %** only when both periods are profits.
- **Strict improving-losses screen** (opt-in): at least 20% narrower loss in each of the last two annual comparisons; trailing year still a loss and narrower; three of the latest four quarters better than a year earlier; revenue not falling; operating margin improving; operating cash flow positive or improving; debt stable or falling against revenue; positive net worth. A test that cannot be run is N/A and the screen is not passed. Worked: annual losses −500, −350, −200, −80, −10 pass the annual test (30%, 42.9%, 60%, 87.5%) and nothing else without quarters.
- **Core list eligibility**: categories Recent turnaround and the four Profitable ones. A row the build has not classified yet falls back to the legacy rule (trailing PE above 0) and says so.
- Independent references: tests/profit.test.mjs, figures worked by hand.

## Exit research (public/exit-sim.mjs, scripts/exit-research.mjs, "exit-research v1 (24 Dec 2026)")

- **Entry fill**: open of the first session after the signal date, plus 0.2% slippage. No fill if that open is at or below the invalidation or at or above target 1.
- **Fixed stop** = entry × (1 − p ÷ 100). **ATR stop** = entry − k × ATR(14, Wilder), ATR from the last completed candle before entry, frozen.
- **Net return** = exit × (1 − 0.2%) ÷ (entry × (1 + 0.2%)) − 1 − 0.25%. Worked: in at 100, out at 98: 98 × 0.998 ÷ (100 × 1.002) − 1 − 0.0025 = −2.64%.
- **Worst dip / best rise** (MAE, MFE): lowest low and highest high against the entry while the trade is open; on the exit candle the bound is the exit price, because daily data cannot show more.
- **R** = net return ÷ planned risk (entry to stop). Not defined for the time-only policy.
- **Gross reward to risk at entry** = (target − entry) ÷ (entry − stop). Worked: entry 100, target 120: 5% stop gives 4, 10% stop gives 2; break-even hit rates before costs 20% and 33.33%.
- **Equal planned risk**: exposure = planned loss ÷ stop distance. Worked: ₹50,000 at 5% = ₹10,00,000; at 10% = ₹5,00,000; at 15% = ₹3,33,333.
- **Selection versus entry**: selection = latest close ÷ signal close − 1; entry gap = fill ÷ signal close − 1; from fill = latest close ÷ fill − 1. Gross, no index comparison (none connected).
- **Recovery windows**: counted in sessions after the breach candle; a window is mature only when that many candles exist.
- Independent references: tests/exitsim.test.mjs and tests/exitresearch.test.mjs, figures worked by hand; browser fixture in tools/e2e/ex.cjs.

## Data dictionary: fields added 24 Dec 2026

| Field | Where | Meaning | Unit | Missing means |
|---|---|---|---|---|
| pfc | list row | Earnings category code (U, BE, TA, GR, DE, ST, PU, NL, LR, LI, LP, LU) | code | not classified yet |
| pfb | list row | Badges: consistent, early-recovery-watch, negative-net-worth, dilution-over-10pct, revenue-falling, strict-improving-losses | list | none apply or unknown |
| plr / pch | list row | Loss reduction % / profit change % | percent | not defined for this pair of periods |
| pqi | list row | Quarters better than a year earlier, as "n/m" | count | fewer than five quarters |
| pas / pbs | list row | Latest period end / basis (Q8 trailing quarters, FY annual) | date / code | unknown |
| pf | signal record | Earnings category on the day the signal was logged | code | logged before 24 Dec 2026: not recorded, never back-filled |
| policies | top-history day | Challenger lists by policy name | object | policy did not exist that day |
| challengers | top-forward | Forward books of challenger policies | object | not started |
| selection | exit-research | Selection versus entry figures | fractions | not worked out yet |

## Added 25 Dec 2026

| Measure | Formula | Worked example | Missing input |
| --- | --- | --- | --- |
| Stop of an exit | Wave: the setup's invalidation. Fixed: fill × (1 − pct ÷ 100). ATR: fill − k × ATR(14) frozen before entry | Fill 100, 5% stop = 95 | No stop = the exit is not run |
| Reward to risk of an exit, gross | (target 1 − fill) ÷ (fill − that exit's stop) | Fill 50, stop 48, target 55: 5 ÷ 2 = 2.50 | Shown as a dash |
| Reward to risk of an exit, net | (target × (1 − s) − fill × (1 + s) − fill × c) ÷ (fill × (1 + s) − stop × (1 − s) + fill × c), s = slippage a side, c = charges | Fill 50, stop 48, target 55, s 0.2%, c 0.25%: 4.665 ÷ 2.321 = 2.01 | Shown as a dash |
| Worst dip on ₹10 lakh | floor(10,00,000 ÷ (fill × (1 + s))) shares × fill × worst dip % | Fill 100, dip −4%: 9,980 × 100 × −0.04 = −₹39,920 | Shown as a dash |
| Portfolio final value | Capital + realised profit and loss + open positions marked to the latest close net of exit costs | ₹1 crore, three positions of ₹9,99,996 at +9.31%, −2.64%, −2.64%: ₹1,00,40,300 | Trades without a fill are never taken |
| Largest fall, closed trades | Largest (peak − value) ÷ peak on the curve of capital plus realised result | Peak 30,00,000 then 29,60,000: 1.33% | 0 when nothing has closed |
| Turnover | Total bought ÷ capital | ₹29,99,988 bought on ₹1 crore = 0.30× | — |
| Cash burn | −(free cash flow) when negative; operating cash flow is used, and named, when free cash flow is missing | FCF −200: burn 200 | Unknown |
| Years of cash at this burn | Cash and equivalents ÷ burn | 150 ÷ 200 = 0.75 | Unknown when either input is missing |
| Lender screen | Loss narrowing 20% twice; quarters better year on year; income not falling; net worth positive and not shrinking; NPA, capital adequacy, provision cover, net interest margin | — | The last four need exchange filings and read N/A, so the screen cannot pass |
| Statement age | Whole months from the period end the earnings category is based on to today | Period ending Sep 2026, today Dec 2026: 3 | Not available |

## Added 28 Dec 2026 (final corrective release)

| Measure | Definition | Code | Independent reference |
|---|---|---|---|
| Daily account value (NAV) | Cash + open positions at that day's settled close − charges accrued but not paid. Slippage and charges once per side. A missing candle keeps the last market close, marks the session stale and calls the curve incomplete | `public/exit-books.mjs`, `daily-nav v1` | `tests/exitbooks.test.mjs`, figures worked by hand |
| Largest fall from a peak | Lowest value of NAV ÷ highest NAV so far − 1; the starting capital is the first peak | same | same |
| Closed-trade drawdown | The older figure from sold positions only. Kept, labelled secondary | `public/exit-sim.mjs` | unchanged |
| Constrained account | ₹1 crore, ₹5 lakh reserved, 10 positions, one per stock, ₹10 lakh a name, ₹1 lakh planned risk, sector 30%, total planned loss 5%, 5% of average traded value | `LIMITS` in `public/exit-books.mjs` | same test file |
| Total-return benchmark | Licensed end-of-day Nifty 500 Total Return Index in INR, matched on session dates. Pending without a licensed file; a price index is refused | `public/benchmark.mjs`, `scripts/tri.mjs` | `tests/benchmark.test.mjs` |
| Confidence study | Resolved signals by the grade stored at issue, with a 95% Wilson range. Not judged under 30 resolved signals or 20 signal dates | `public/confidence.mjs` | `tests/confidence.test.mjs` |
| Exchange sessions | NSE circulars for 2026 and 2027. A year without a published calendar falls back to weekdays and says so | `public/calendar.js` | `tests/calendar.test.mjs` |

Data dictionary: new signals only carry `sec` (provider sector on the signal day), `rg` (market regime), `sv` (score version) and `pv` (earnings rule version). Older signals are never filled in; they read "Not recorded". `data/exit-books.json` is recomputed from the saved exit research on every build and never feeds a rank, a score or a wave count.

Three terms that are not interchangeable: "Trailing PE above 0" (one provider ratio), "Provider-reported profitable" (earnings category from provider statements) and "Has a quality score" (enough provider figures, loss-makers included). The Data sources page counts each by company and offers the list.
