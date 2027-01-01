# Method (wf-value-1.1.0)
| Figure | Rule |
|---|---|
| Current P/E | settled close ÷ trailing 12-month earnings per share, only when positive. Zero or negative: "not meaningful". Absent: "unavailable". Out of date (close over 10 days behind, or accounts over 15 months old): kept visible, left out of every comparison |
| Usual P/E | median of month-end P/E over 3, 5 or 10 years, each month with the newest result **published by that day**, in its revision of that day. At least 80% of the months need a positive P/E (48 of 60) and the company must have been listed throughout |
| Splits, bonuses | earnings published before the ex-date are restated for it. A merger starts a new history |
| Split newer than the share count | when the source records a split or bonus after the date of the share count behind the earnings, P/E, market cap and P/B are withheld and the row leaves every comparison until a newer count arrives. The source's ratio is not used: for one company it gave 5 for 1 where the true change was 20 for 1. `public/actions.mjs` covers rows written before the refresh stored this date |
| Unusual profit | P/E below 3, or (not for lenders) a yearly profit larger than sales: the P/E stays, with the caution “Profit looks unusually large” |
| Below usual / below peers | 100 × (1 − current ÷ median). Minus means above |
| Peer median | other NSE companies with the same industry name and a usable P/E, at least five, the company itself and repeated ISINs left out. Our own count, not an official index P/E |
| Below 52-week high | 100 × (1 − close ÷ highest intraday price of 365 days, split-adjusted). Rise needed = 100 × (high ÷ close − 1) |
| Quality at a discount | not a bank or lender; positive earnings; at least 20% below the five-year median; below peers; positive operating cash flow last year; earnings not lower than a year earlier. Exploratory; every condition is a chip |

Comparisons use unrounded figures (binary noise removed at nine decimals), so "more than 20" leaves out 20 and 19.999.

**Limits of the present source (Yahoo Finance).** Earnings per share is net profit ÷ latest share count: basic, not diluted. Consolidated or standalone is not stated. Industry names are Yahoo's. It gives no publication dates, so no past P/E is calculated from it. Governance, pledged shares and bad loans are not in the data; the page says so instead of showing a clean result.

Settings are in `POLICY` in `public/value/engine.mjs`.
