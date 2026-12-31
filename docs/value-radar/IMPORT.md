# Adding official lists and dated earnings
**First the permission.** In `config/data-rights.json` an entry counts only when its flag is `true` **and** `reference` names the written permission. `display` shows, `store` keeps dated copies, `csv` allows downloads. Terms read on 31 Dec 2026: NSE Indices and BSE Index Services both need written permission to show or store constituents; Yahoo Finance does not allow redistribution.

**Index lists.** Put the provider's own CSV files and a `manifest.json` in a folder outside the repo, then `node scripts/members.mjs import FOLDER`.
- CSV columns: Company Name, Symbol, ISIN Code; optional Industry, Series, Weightage.
- Manifest, one entry a file: `index` (ID from the register), `file`, `effective`, `published`, `retrieved`, `source`, `expected` (the count the provider states; leave out if it states none).
- A file with a bad ISIN, a cut line, an unknown index or two symbols for one ISIN is refused with the line number; the last good list stays and is marked old. A list read more than 45 days ago is marked old. A count that differs from `expected` is marked incomplete, never filled up.
- Each effective date is a separate version. A later one waits for its day; no list is used for days before its own.

**Dated earnings.** Folder `licensed/earnings`: `manifest.json` {source, retrieved}, `closes.csv` (isin, date, close as traded), `earnings.csv` (isin, period_end, published_at, eps_ttm_diluted, basis, source), `actions.csv` (isin, ex_date, type split/bonus/merger, factor). A row without `published_at` is refused.

**Where the files live.** `licensed/` is ignored by git. The Netlify build does not have it, so a licensed release also needs a private place the build can read, agreed with the provider. That is not set up.

**Fields still missing today.** For all 148 indices: the permitted constituent file with ISIN, effective date and stated count. For own medians: trailing diluted earnings with publication date, restatements, basis, and corporate actions for at least five years.
