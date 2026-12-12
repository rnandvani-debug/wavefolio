# WaveFolio: NEoWave + fundamentals for NSE stocks

A personal screener-style website. Type any NSE stock and you get:

- An automated **NEoWave count on daily, weekly and monthly candles**, drawn on the chart (wave labels, swings, Ichimoku spans, 0-B / 2-4 / B-D confirmation line, invalidation and targets), with the primary scenario, two alternates and a full rule table (PASS / FAIL / PENDING).
- A **call per timeframe** and an **overall call**. BUY appears only for the setup that beat random entries in the 10-year Nifty 50 backtest: a completed zigzag or flat, 0-B line broken, price not yet past target 1.
- **Fundamentals**: market cap, PE, PB, EPS, ROE, ROCE, D/E, net margin, 3-year sales and profit growth, cash-flow quality, 5-year history, and a 7-point quality checklist.
- A **combined view** that joins the wave call with the fundamental grade.
- A **screener home page**: every NSE stock with PE > 0, sortable and filterable by ROE, ROCE, PE, D/E and market cap, a watchlist, and a "Scan waves" button that runs the wave engine on the top 40 rows.

## Deploy on Netlify (about 5 minutes)

1. Put this folder in a GitHub repo (or drag-and-drop it in Netlify, but Git is better because the daily refresh needs builds).
2. Netlify → **Add new site → Import from Git** and pick the repo. The settings come from `netlify.toml`, so leave the build fields alone.
3. **Password (recommended, the data is for personal use):** Site configuration → Environment variables → add `SITE_PASSWORD` (and optionally `SITE_USER`, default `me`). Redeploy. The browser will ask for that user and password.
4. **Daily data refresh (optional):** Site configuration → Build & deploy → Build hooks → create one, then add its URL as env var `BUILD_HOOK_URL`. The scheduled function rebuilds the stock list every weekday at 7 PM IST.

The first build fetches the NSE equity list and fundamentals for every stock (about 10 minutes, time-boxed by `UNIVERSE_BUDGET_MIN`). If a build runs out of time, the next one continues with the stocks that are most out of date. Until then the site ships with a Nifty 50 starter list, and stock pages work for any NSE symbol.

## How it works

| Part | File |
|---|---|
| Front end (search, screener, stock page, charts) | `public/index.html`, `public/app.js`, `public/styles.css` |
| NEoWave engine (runs in the browser) | `public/neowave.js` |
| Charts | TradingView Lightweight Charts 4.2.3 (`public/vendor/`, Apache-2.0) |
| Data API: `/api/chart?s=TCS&i=1d|1wk|1mo`, `/api/fund?s=TCS` | `netlify/functions/api.mjs` |
| Data source layer (Yahoo Finance) | `netlify/shared/yahoo.mjs` |
| Stock list builder (NSE list + fundamentals → `public/data/universe.json`) | `scripts/build-universe.mjs` |
| Password gate | `netlify/edge-functions/auth.js` |
| Daily rebuild | `netlify/functions/nightly-rebuild.mjs` |

API responses are cached on Netlify's CDN (daily charts 10 minutes, weekly and monthly 1 hour, fundamentals 6 hours).

## Data caveats

- Prices and financials come from Yahoo Finance's public endpoints, which are delayed and meant for personal use. Keep the site password-protected. If you ever open it to the public, swap `netlify/shared/yahoo.mjs` for a licensed data vendor; nothing else needs to change.
- Screener.in's terms forbid copying its data, and Groww's API has no fundamentals, so neither is used as a source. The stock page links out to NSE, BSE, Screener and TradingView.
- Companies that report to Yahoo in USD (for example Infosys) are converted to INR at today's rate.
- Bank and insurer figures (and companies after big mergers, such as HDFC Bank) can differ from the annual report. Check before acting.
- Wave counts are automated and probability-based. Always read the alternate and respect the invalidation level. This is not investment advice.

## Next phase

Concall and order-book analysis: fetch the latest concall transcript and investor presentation from NSE/BSE filings and summarise guidance, order book, margins and management tone with the Claude API (needs an `ANTHROPIC_API_KEY` env var).

## Local run

`npm i -g netlify-cli && netlify dev`, then open http://localhost:8888.
