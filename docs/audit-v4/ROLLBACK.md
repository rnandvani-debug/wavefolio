# Going back from V4

Rehearsed on a throwaway copy by `tools/audit/v4-rollback.sh`. Never run on the live site.

1. **Pages only:** set `vcpResults` to `false` in `public/switches.js` and publish. The VCP choice, the results row and every read of the record disappear. The record keeps growing.
2. **Daily job too:** set `vcpRecord` and `signalFacts` to `'hold'`. Nothing new is recorded and the published files are carried forward unchanged. Do not use `false` once a record is published: the job then does nothing at all, and the next version of the site would come without the record.
3. **All of V4:** `git revert` the merge. The tree then equals the release before it (0fd6ea9). Page wording and corrections go back too. The older release does not carry the VCP record forward, so download `data/vcp/` and `data/signal-facts/` first.
4. **Forward again:** put the merge back. Put the kept files back in `public/data/` for that publish. The job goes on from them and adds the missed sessions as "added late", never as new.

Older logs (`signals.json`, `ema-signals.json`, `exit-books.json`, `top-history.json`, `top-forward.json`) are never written by V4.
