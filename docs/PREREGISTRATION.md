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

## Exit research and recovery after invalidation (rules fixed 24 Dec 2026, "exit-research v1")

Written before the first full-refresh run of the study. The rules live in `public/exit-sim.mjs` (`EXIT_RULES`) and are printed on the Performance page.

- Scope: new bullish signals (confirmed and developing). The start cohort, re-counts and bearish research are outside.
- Twelve exits on the same signals, the same next-session entry, the same frozen target 1 and the same costs: the original wave invalidation (touch rule, unchanged), fixed stops of 3, 5, 7.5, 10, 12.5, 15 and 20% from the entry fill, Wilder ATR(14) × 1.5, 2 and 3 frozen at entry, and target-or-time with no price stop.
- A percentage or ATR stop never changes whether the wave failed. A trade that outlives the failed count is labelled "Original count invalidated · simulated trade still open".
- Same candle touching stop and target: stop assumed first, trade marked ambiguous, the other assumption reported. Gaps exit at the open.
- Recovery windows: 5, 10, 20, 40 and 60 sessions after the first breach, starting the session after the breach. A window that has not fully traded is pending, never a failure.
- Reporting gate: no exit is called better than another until every compared policy has at least 100 closed trades that have had the full 63-session holding period available, on at least 20 distinct entry dates. Before that the page says so in words.
- What will count as a difference: the paired difference in net return per signal between two policies, with an interval from resampling whole entry dates (not single trades, which overlap). Eleven comparisons against the original exit are planned, so a difference is noted only at the 99.5% level (0.05 ÷ 11, rounded down), and is still only a candidate until it repeats on signals logged after the comparison was first read.
- Not allowed: picking the stop that did best on these signals and publishing it as the rule.

## Company-earnings selection policy ("profitability v1" and the ranked list "profitable-core v1", fixed 24 Dec 2026)

- Categories, order of precedence, 5% tolerance for "stable", 18-month staleness limit and the strict improving-losses screen are in `public/profit.js` and are frozen as version "profitability v1 (24 Dec 2026)". A change makes a new version; old records keep the version they were written with.
- The original ranked lists ("top-rules" version in `scripts/top-history.mjs`) stay the control and are never rewritten. "profitable-core v1" is the same ranking with one extra rule (earnings category profitable or recent turnaround; unclassified rows are not admitted) and is archived under its own name from its first day, with its own forward book under `challengers` in `data/top-forward.json`.
- Comparison planned: control against challenger, same dates, same book sizes, same entry, exit and costs. Same reporting gate as the forward record (60 sessions and 100 closed positions per book). The earnings data is the data provider's statements, not exchange filings with publication times, so a stock can be classified on figures a few days before or after they were really public: this weakness is stated wherever the comparison is shown.
- Four groups to compare independently once enough signals exist: legacy positive PE, verified profitable, recent turnaround, losses reducing. Matched by signal date, market-cap band and liquidity band. Sector matching is not possible: no sector classification is connected.

## Four one-at-a-time tests (registered 24 Dec 2026, none run yet)

Each is compared with the unchanged baseline on the same horizon. Primary measure for all four: mean net return per signal after 0.2% slippage each side and 0.25% charges, entry at the next session's open, at 20 sessions for daily-chart signals, 40 for weekly and 126 for monthly, reported separately by chart. Secondary: fill rate, share of signals lost, target-first share among resolved, worst dip. Minimum sample before any reading: 100 matured signals in the smaller arm on at least 20 distinct signal dates. Four tests, so 98.75% intervals (0.05 ÷ 4), resampled by signal date. A result has to repeat on later signals before any default changes.

- **A. Confirmed only against developing.** Arms: signals logged as "Confirmed bullish structure" against "Bullish setup developing", new signals only, same eligible universe and dates.
- **B. Daily positional filter.** Arms: daily-chart signals where every completed leg of the selected count has at least 3 elapsed sessions (4 candles counting both ends), against all daily-chart signals. The count is not replaced by a longer one to pass. Also reported: how many signals the filter removes, and the delay it adds. Weekly and monthly are not filtered. The time-only confidence cap is WaveFolio's own rule, not a published NEoWave rule. Needs the leg lengths stored on the signal day, which the ledger does not hold yet, so this test starts from the first refresh that stores them.
- **C. Liquidity restriction.** Arms: signals with 20-session average traded value of ₹5 Cr a day or more at the signal, against all core-investable signals (₹1 Cr or more). The ₹5 Cr line is the existing "medium liquidity" boundary, chosen before looking at results.
- **D. Wave alone against wave plus one confirmation.** Arms: bullish wave signals where, on the signal day, the stock also passed the Stage 2 trend template (8 of 8), against all bullish wave signals. One confirmation only; EMA state is not added on top, to avoid counting related evidence twice. The Stage 2 result is stored on the signal (`s2`) from the first refresh after 24 Dec 2026; earlier signals are not in this test.

Evaluation windows shown as experiments beside the unchanged 63-session books: daily 5, 10 and 20 sessions; weekly 20, 40 and 60; monthly 63, 126 and 252. Every label carries its session count. No exchange holiday calendar is connected, so sessions are counted from the candles that exist.

## Portfolio test of the exits (registered 25 Dec 2026, before any result was read)

Rules `portfolio-test v1 (25 Dec 2026)`, in `public/exit-sim.mjs` (`PORTFOLIO_RULES`, `portfolioRun`).

- One paper book per exit policy: ₹1 crore, at most 10 positions, one position per stock at a time.
- Same-session candidates are taken in this order: higher setup score stored with the signal, then confirmed before developing, then symbol A to Z. A candidate with no free slot or not enough cash is skipped and counted. Nothing is queued.
- Equal capital: ₹10 lakh a position in whole shares at the fill including assumed slippage.
- Equal planned risk: shares = ₹1 lakh ÷ (fill − that exit's own stop), whole shares, capped at ₹20 lakh and at free cash. The exit with no price stop is left out.
- Cash from an exit is usable from the next session.
- Open positions are carried at cost in the dated curve and marked to the latest close, net of assumed exit costs, only in the final figure. The drawdown figure covers closed trades only and says so.
- Not applied, and stated on the page: sector limits (no verified sector source), liquidity limits, taxes, margin.
- Primary measure, read only when every book has 100 closed trades and 60 sessions: final value net of costs. Secondary: largest fall, longest run of losses, turnover, trades skipped.
- No comparison with the market is made until a total-return index source is connected.

### Custom stop sizes

The page lets a reader try any fixed stop percentage on the same candles. This is exploration after the fact. A custom stop is not one of the registered exits, its result is labelled as such, and it must never be used to name a best stop.

## Blind review pack (registered 25 Dec 2026)

Rules `review-pack v1 (25 Dec 2026)`, in `scripts/review-pack.mjs`.

- 200 windows: 160 from the signal ledger (one per stock and chart; flagged records left out) and 40 control windows where the engine tracked no setup.
- Groups are chart × research status. Each group gives at least five windows when it has five; the rest are shared so that every group gives about the same share of itself. Order inside a group is a fixed hash of the record id. No randomness, no hand selection.
- The pack is frozen once 200 windows exist (from 28 Dec 2026). It was rebuilt on 27 and 28 Dec before this rule; a sheet downloaded on those days pairs only with the answer key of the same date.
- The reviewer sheet holds only stock, chart and window dates. The engine's reading is in a separate answer key.
- Scoring fixed in advance: agreement on direction, agreement on pattern family, invalidation within 2% of the engine's, and for controls whether the reviewer also sees no setup.
- Nothing is called validation until a named human reviewer has labelled all 200. Labels from an AI model are never presented as expert validation.

## Completed-close exit (added 28 Dec 2026, after the first results had been seen)

Rules `completed-close exit v1`, in `public/exit-books.mjs` (`CLOSE_RULES`). This is an experiment, not one of the exits registered on 24 Dec 2026. A completed daily close at or below the frozen original invalidation sends a sale to the next open that can be traded, whatever the price. Target 1 is a resting order and goes first within a session. The original wave count still fails at the first touch. It is judged only on signals dated 29 Dec 2026 or later, against the original exit on the same fills, at 100 closed pairs and 60 sessions. Until then the page shows the difference with "too early to judge".

## Constrained account (fixed 28 Dec 2026)

`constrained-book v1`: the limits are listed in `LIMITS` and on the page. Candidates are taken in the order registered on 25 Dec. "Strict" rejects a candidate with no recorded sector; "sector unknown allowed" lets it through and is not a clearance for sector concentration. The older account without these limits stays as it was, under its own name.

## Confidence cap (challenger, declared 28 Dec 2026)

`confidence-cap v1`: a setup whose driving chart is graded Low has its score capped at 54. Not used in any list. Compared only on signals dated 29 Dec 2026 or later, after 60 signal dates and 100 resolved signals, then repeated on the next 60 dates. If it does not do better on both, it is dropped and that is reported.
