/* Independent on/off switches for the calculations added in the 28 Dec 2026 release. Turning one off hides that calculation and leaves
   everything that existed before it untouched: none of them feeds a rank, a score, a wave count or an archived record. */
(function (root) {
  root.WFSwitch = { dailyNav: true, constrainedBook: true, closeExit: true, benchmark: true, exitChoices: true, confidenceStudy: true };
})(typeof window !== 'undefined' ? window : globalThis);
