# Interface for a later sector-rotation page
- `pointInTime(store, indexId, day)` in `scripts/members.mjs` returns `{index, day, effective, known, members: [ISIN], complete, why}`. `members` is null when no list covers the day: never read that as an empty index, and never use a later list instead. `known` is the day the list was published or first imported.
- `INDICES`, `byId`, `hasBasket` in `public/value/catalogue.mjs`: stable IDs, families, provider, kind.
- `build(universe, history)` in `public/value/engine.mjs`: one valuation for each security; `coverage(rows)` in `model.mjs`: how many are usable.
- `record(...)` in `scripts/value-evidence.mjs`: a dated, final copy of valuations with method, settings and screen definitions, observation day and publication time. Off (`valueEvidence: false`, and storing is not permitted). It records facts, not trades or signals.
- Old lists were not collected before this release. A study over past years with today's members would leave out the companies that dropped out, so it must not be shown as a result.
