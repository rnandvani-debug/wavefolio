# Data rights register

Read on 31 Dec 2026. This is a reading of published terms by software, not legal advice. **No signed data agreement was found in the repository or in the site's settings documentation**, so every right below rests on public terms only. "Blocked" means: do not offer this dataset to the public until the right is in writing.

Terms read:
- Yahoo: [Exchanges and data providers (SLN2310)](https://sg.help.yahoo.com/kb/SLN2310.html). It says users must not redistribute information shown on or provided by Yahoo Finance; NSE prices come through ICE Data Services, international history through Morningstar. The address in the brief (help.yahoo.com) could not be opened from the test machine; its regional copy was read instead.
- Yahoo: [Terms of Service](https://legal.yahoo.com/xw/en/yahoo/terms/otos/index.html), sections 2(d), 2(e), 2(h): no commercial reuse, no automated collection without prior permission, no copying, distribution or derived works without written permission. The last part of that page was not read.
- NSE: [Data Usage and Sharing Policy](https://nsearchives.nseindia.com/web/sites/default/files/inline-files/NSE_DataUsageandSharingPolicy.pdf). Market data includes delayed, end-of-day and historical data (14(e)). Subscribers sign an agreement (6.1). Making an index or financial instrument needs its own licence (8.1). Redistribution only as agreed (8.3). No supply for gaming or virtual trading (8.4). Not stated there: website display, delay and retention periods.
- NSE: [Terms of use of the website](https://www.nseindia.in/static/nse-terms-of-use), clauses 8 and 9: no storing, display or distribution without prior written permission; no automated collection; no simulation or virtual trading.
- NSE: [End-of-day data tariff](https://nsearchives.nseindia.com//web/mediaattachment/2026-04/Download_End_of_the_Day_Data_Tariff_20260424120810.pdf): a display fee per medium, website and mobile app apart; capital market INR 1,00,000, futures and options INR 1,00,000. Passing data on to clients needs written consent. Whether the fee is yearly is not stated there.
- Google: [Google News terms](https://www.google.com/intl/en_us/terms_google_news.html): personal, non-commercial display only. The page is dated 2006 and may have been replaced.

| Dataset | Where it comes from | Shown to visitors | Downloads | Kept | Derived data | Simulation | Public release |
|---|---|---|---|---|---|---|---|
| NSE daily, weekly, monthly candles and closes | Yahoo chart feed (exchange data through ICE; history through Morningstar) | No written right | No right: "must not redistribute" | No right found for a stored price log | Not allowed without written permission (Yahoo 2(h)) | NSE excludes virtual trading | **Blocked** |
| Latest quotes, index ticker | Yahoo quote feed | No written right | Not offered | Not stored | as above | as above | **Blocked** |
| Company accounts, ratios, sector, industry, profile | Yahoo fundamentals and profile | No written right | Ratios are in the screener file: no right | Kept between refreshes: no right found | as above | n/a | **Blocked** |
| List of NSE stocks, F&O lot sizes | NSE archive files | Needs NSE's written permission | as display | as display | Unclear | n/a | **Blocked** |
| Index levels, ETFs, commodity futures | Yahoo | No written right | as candles | as candles | as candles | as candles | **Blocked** |
| Headlines | Google News feed, Yahoo Finance | Personal use only | Not offered | About 30 minutes | n/a | n/a | **Blocked** |
| Wave counts, EMA and VCP setups, chart shapes, scores | Made by this site from the candles | Own method, but made from data without a cleared right | Files also hold prices | Signal logs hold prices | Rests on the source's permission | n/a | **Blocked until the candles are cleared** |
| Paper books, paper basket, exit simulations, replay | Made by this site from the candles | as above | as above | as above | as above | **Specifically excluded** by NSE policy 8.4 unless agreed otherwise | **Blocked** |
| NSE holiday dates, split and bonus dates | Exchange circulars, press reports | Facts with a source named | in the code | in the code | n/a | n/a | Low concern; no licence found or needed for single facts, not confirmed |
| Course material (Minervini, NEoWave lessons) | Bought by the owner | Never on the site | Never | Private | Rules in own words | n/a | Must stay private |

## What this means today
The live site is open to anybody who has the address. Search engines are asked not to list it, but that is not access control. Its own page "Data sources" already says that Yahoo Finance data is for personal use. A disclaimer does not give a right to display.

## Least disruptive ways to be allowed
1. **Private setting (free, minutes).** The site already has a password gate: set `SITE_PASSWORD` in Netlify and the pages, data files and price service all ask for it. Until now that would have stopped every daily refresh, because the build could not read its own log and ends rather than lose it. This branch repairs that (`netlify/shared/site-login.mjs`), with tests. So: release this branch first, then set the password, then watch one refresh. A private setting lowers the exposure; it does not by itself give permission for automated collection from Yahoo or NSE.
2. **Licensed source (needed for a public or commercial site).** All prices enter through one file, `netlify/shared/yahoo.mjs`. A licensed vendor with the same output replaces it without touching the pages. Ask in writing for: display on a website, delayed or end-of-day; downloads; storage of a signal log; derived data; paper portfolios and simulations; number of users.
3. Until 2 is signed: no public launch, no downloads for others, no shared paper portfolios.

Nothing was bought, nobody was contacted, and no live setting was changed.
