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
