/* Independent on/off switches for the calculations added in the 28 Dec 2026 release. Turning one off hides that calculation and leaves
   everything that existed before it untouched: none of them feeds a rank, a score, a wave count or an archived record. */
(function (root) {
  root.WFSwitch = { dailyNav: true, constrainedBook: true, closeExit: true, benchmark: true, exitChoices: true, confidenceStudy: true,
    // Chart structure and Pattern Radar: switched on for everybody by the owner on 28 Dec 2026 as an experiment; its evidence gates are not met.
    // It feeds no rank, score, wave count or signal. Set it to false to remove it: nothing of it is then fetched, calculated, scanned or drawn.
    structure: true };
  // For review only: on a deploy preview or a local copy, ?structure=1 in the address turns it on for that browser tab. The public site ignores this. It only matters while the switch above is off.
  root.WFStructureOn = function () {
    if (root.WFSwitch.structure === true) return true; var l = root.location; if (!l || !/^(localhost|127\.0\.0\.1|deploy-preview-\d+--[a-z0-9-]+\.netlify\.app)$/.test(l.hostname)) return false;
    try { var q = /[?&]structure=([01])/.exec(l.search); if (q) root.sessionStorage.setItem('wf.structure.review', q[1]); return root.sessionStorage.getItem('wf.structure.review') === '1'; } catch (e) { return false; }
  };
})(typeof window !== 'undefined' ? window : globalThis);
