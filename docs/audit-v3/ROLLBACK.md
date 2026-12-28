# Switching V3 off

1. In `public/switches.js` set `clarity: false` and publish. The earlier chart, Pattern Radar and Performance pages come back. No data needs to be rebuilt.
2. To look first, without publishing: add `?clarity=0` to a local copy or a deploy preview, and `?clarity=1` to return. The public site ignores this.
3. Saved settings survive in both directions. V3 writes only `wf.pfTab`, `wf.pfCols`, `wf.overlays.structure`, `wf.overlays.combined` and three extra fields in the saved Radar view.
4. To remove the code as well, revert the merge commit. Baseline: `9d6f4ba`.

Checked by row R-06 of the audit (off, compared word for word with the unchanged copy, then on again) and by the `@v3-off` group of `npm run verify`.
