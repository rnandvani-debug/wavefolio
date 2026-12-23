# Pre-registered tests (written 23 Dec 2026, before any of the data below exists)

Nothing here has been run. Status of every item: **PENDING**. Rules may only be changed before the first archived day is evaluated, and any change is dated in this file.

## 1. Does the ranked Top list beat its unranked peers?

- Sample: the daily archive `data/top-history.json`, which starts at the first full refresh after this release. No day is back-filled.
- Portfolio: equal weight in the Top 10 bullish list (also reported for Top 25 and Top 50), formed from the list published after the close of day D.
- Fill: the open of the next trading session after D. If the stock does not trade or opens beyond its invalidation, that is recorded as no fill, not skipped silently.
- Exit: first of target 1, invalidation (filled at the next session's open if it gaps through), or 63 sessions.
- Costs: 0.2% slippage each side and 0.25% round-trip charges. Impact cost by position size is not modelled; results are stated as before impact.
- Benchmark: Nifty 500 Total Return Index over the same dates. The site does not have this series yet; until a source is added the comparison is BLOCKED and the Nifty 500 price index must not be substituted without saying so.
- Comparison group: all eligible bullish setups of the same day that were not in the Top 10.
- Minimum before any statement: 60 archived trading days and 100 closed positions. Before that the page says "pending", with the count so far.
- Holdout: the most recent third of archived days is not looked at until the rules above are frozen and the first two thirds are reported.
- No external verification is claimed. A separate reviewer has not been appointed.

## 2. Minimum leg length (floors 2, 3, 4, 5 and 8 intervals)

- Question: do counts whose legs all meet a floor reach target 1 before invalidation more often than counts that do not?
- Development sample: ledger signals dated up to 23 Dec 2026. Holdout: signals logged from 24 Dec 2026, untouched until the development result is written down.
- Measure: target first / (target first + invalidation first), with the number of resolved signals, per floor, per timeframe.
- A floor is adopted only if it helps on the development sample and the holdout agrees. Until then the shipped rule stays "no minimum" and the positional filter stays a preview.
