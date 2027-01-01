# Index stock lists and Value Radar (31 Dec 2026)
**Question.** Which stocks in this index are cheaper than usual, and what could explain it?

**Pages.** `#/value` (all tracked NSE stocks, or several indices with `?ix=a,b` and `&m=every`), `#/ix` (every index, by family and provider), `#/ix/<id>` (Stocks tab), a panel on each stock page. An index still opens its chart; "View stocks" is beside it.

**Files.** `public/value/`: `catalogue.mjs` (generated register), `engine.mjs` (every figure), `history.mjs` (own past P/E), `screens.mjs` (the five views), `model.mjs` (one shared snapshot, filters), `page.mjs`, `value.css`. `scripts/`: `members.mjs`, `value-history.mjs`, `value-evidence.mjs`, `value-fields.mjs`. `config/data-rights.json` says what may be shown. Only `public/app.js`, `scripts/build-universe.mjs`, `public/switches.js`, `scripts/verify.mjs`, `package.json` and `.gitignore` of the earlier site were changed.

**What works now.** Current P/E, industry peers, distance from the 52-week high, cautions, filters, links, the register of 186 entries. **What waits for a permission or a source.** All 148 stock lists; each company's own 3, 5 and 10-year median; downloads. Those places say so and name what is missing. See [IMPORT.md](IMPORT.md).

**Check it.** `OLD_SITE=<public folder of 5fb28a9> npm run audit:value -- FROZEN_DIR OUT_DIR` (about 6 minutes; needs Playwright and Python 3). It builds made-up companies and lists in OUT_DIR, never in `public/`. `npm run verify` runs the whole site's checks, with this feature's pages among them.

**Release.** Nothing to migrate. The first full refresh adds the exact 52-week high and its date to each stock; until then the page uses the high stated by the source and says so.

**Splits.** The refresh also stores the date of the share count and a later split or bonus, if the source records one (`shd`, `spl`). Such a stock has no P/E, market cap or P/B here until a newer share count arrives. The site's older pages are unchanged and still show the source's figure.

**Go back.** `valueRadar: false` in `public/switches.js`: the earlier pages return exactly (checked on 20 pages). No record of waves, EMA, VCP or Performance is read or written.

Method: [METHOD.md](METHOD.md). For the later sector-rotation page: [INTERFACE.md](INTERFACE.md). Last results: [results.md](results.md), [coverage.csv](coverage.csv).
