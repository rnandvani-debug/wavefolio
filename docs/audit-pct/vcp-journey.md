# VCP journeys on this build
Run on 31 Dec 2026 with the replay and made-up records of the V4 audit (`npm run audit:v4` writes them; the replay rests on private candles).
- `PART=V10 node tools/e2e/v4-vcp.cjs`: 28 checks, 0 failed. Scanner, fresh breakouts, company, its record, results, list, chart, Back; phone and desktop; a stock without records; a dead link.
- `PART=V06,V07,V08 node tools/e2e/v4-vcp.cjs`: 26 checks, 0 failed.
