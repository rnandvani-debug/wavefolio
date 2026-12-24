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

## Forward record of the ranked lists (rules fixed 24 Dec 2026, before the first archived day)

The paper books that follow the daily Top 10, Top 25 and Top 50 use the rules in `FWD_RULES` (scripts/top-forward.mjs, version "top-forward v1 (24 Dec 2026)"). They are written down here so they cannot be tuned after results exist.

- Entry: open of the first trading session after the list date. No fill if the stock does not trade, or opens at or through its invalidation, or at or beyond target 1.
- Slots: one equal slot per list place; a stock is taken only if a slot is free and it is not already held, otherwise it is recorded as skipped.
- Exit: invalidation, target 1, or the close of the 63rd session held. If one candle touches both levels, invalidation is assumed first.
- Costs: 0.2% slippage each side and 0.25% round-trip charges. These are assumptions, not broker quotes.
- Liquidity: a position is flagged when one slot of a Rs 1 crore book exceeds 5% of average daily traded value. Flagged positions are kept and counted separately.
- Corporate actions: detected by rule (adjusted series more than 2% from the archived close; overnight move above 25% while held). Such positions are closed as "possible corporate action" and listed, never silently dropped. No verified corporate-action feed is connected.
- Benchmark: Nifty 500 Total Return Index is intended. No source is connected, so price indices (Nifty 500, Nifty 100, Midcap 150, Smallcap 250) are shown and labelled as price indices.
- Maturity: fewer than 60 recorded days or 100 closed positions reads "Insufficient evidence".
- Closed positions and archived lists are never rewritten; the publication gate fails the build if they change.
- Any change to these rules starts a new version and a new record; the old record stays published.
