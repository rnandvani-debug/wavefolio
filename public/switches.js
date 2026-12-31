/* Independent on/off switches for the calculations added in the 28 Dec 2026 release. Turning one off hides that calculation and leaves
   everything that existed before it untouched: none of them feeds a rank, a score, a wave count or an archived record. */
(function (root) {
  root.WFSwitch = { dailyNav: true, constrainedBook: true, closeExit: true, benchmark: true, exitChoices: true, confidenceStudy: true,
    // Chart structure and Pattern Radar: switched on for everybody by the owner on 28 Dec 2026 as an experiment; its evidence gates are not met.
    // It feeds no rank, score, wave count or signal. Set it to false to remove it: nothing of it is then fetched, calculated, scanned or drawn.
    structure: true,
    // Second presentation of the stock chart, Pattern Radar and Performance (public/v3/). It changes what is shown, not what is calculated or stored.
    // Set it to false to bring back the previous pages exactly as they were; saved settings of both are kept apart and survive the change.
    clarity: true,
    // VCP results (29 Dec 2026). Two separate switches, both turned on when the owner released it on 29 Dec 2026.
    // vcpRecord: the daily job writes down what the VCP scanner showed and what the price did next (scripts/vcp-worker.mjs). It changes no other file.
    // 'hold' instead of true: nothing new is added and the published record is carried forward unchanged. false: the job does nothing, so the record would be missing from the next version of the site.
    // vcpResults: the pages show that record. Off: nothing of it is loaded, and the VCP scanner stays as it is.
    vcpRecord: true, vcpResults: true,
    // signalFacts: company size and traded value of new wave and EMA signals are also kept in a file of their own, with source and date. signalFactsRecover: also fills older
    // gaps in traded value from dated candles, marked as reconstructed. The signal logs themselves are never changed.
    signalFacts: true, signalFactsRecover: false,
    // Second reading of the signal logs (public/assess.mjs): Performance opens on the quality-checked records and keeps the original log one click away.
    // false: Performance shows the original log only, as before. The logs are the same in both cases.
    assess: true,
    // Percentage-based Performance (public/pct/, 31 Dec 2026). pctPerf: the new five-part Performance page. false: the pages before it come back exactly as they were, and nothing of it is loaded.
    // pctPaths: each full refresh adds the day's settled candle of every stock to data/paths/, which those results are counted from. It changes no other file.
    // 'hold' instead of true: the published record is carried forward and nothing is added. false: the record would be missing from the next version of the site.
    pctPerf: true, pctPaths: true,
    // Value Radar and the stocks of every index (public/value/, 31 Dec 2026). false: no page, link, tab or panel of it is loaded and every page is as before. It changes no score, rank, signal or record.
    // valueEvidence: also saves a dated copy of the valuations each day. It stays off until storing is allowed in config/data-rights.json.
    valueRadar: true, valueEvidence: false };
  // For review only, on a local copy or a deploy preview: ?vcp=1 shows the VCP results in that tab, ?vcp=0 hides them. The public site ignores it.
  root.WFVcpOn = function () {
    var on = root.WFSwitch.vcpResults === true, l = root.location; if (!l || !/^(localhost|127\.0\.0\.1|deploy-preview-\d+--[a-z0-9-]+\.netlify\.app)$/.test(l.hostname)) return on;
    try { var q = /[?&]vcp=([01])/.exec(l.search); if (q) root.sessionStorage.setItem('wf.vcp.review', q[1]); var v = root.sessionStorage.getItem('wf.vcp.review'); return v === null ? on : v === '1'; } catch (e) { return on; }
  };
  // For review only, on a local copy or a deploy preview: ?clarity=0 shows the previous pages in that tab, ?clarity=1 the new ones. The public site ignores it.
  root.WFClearOn = function () {
    var on = root.WFSwitch.clarity === true, l = root.location; if (!l || !/^(localhost|127\.0\.0\.1|deploy-preview-\d+--[a-z0-9-]+\.netlify\.app)$/.test(l.hostname)) return on;
    try { var q = /[?&]clarity=([01])/.exec(l.search); if (q) root.sessionStorage.setItem('wf.clarity.review', q[1]); var v = root.sessionStorage.getItem('wf.clarity.review'); return v === null ? on : v === '1'; } catch (e) { return on; }
  };
  // For review only: on a deploy preview or a local copy, ?structure=1 in the address turns it on for that browser tab. The public site ignores this. It only matters while the switch above is off.
  root.WFStructureOn = function () {
    if (root.WFSwitch.structure === true) return true; var l = root.location; if (!l || !/^(localhost|127\.0\.0\.1|deploy-preview-\d+--[a-z0-9-]+\.netlify\.app)$/.test(l.hostname)) return false;
    try { var q = /[?&]structure=([01])/.exec(l.search); if (q) root.sessionStorage.setItem('wf.structure.review', q[1]); return root.sessionStorage.getItem('wf.structure.review') === '1'; } catch (e) { return false; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
