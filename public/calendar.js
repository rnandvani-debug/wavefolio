/* NSE cash-market calendar: which dates are exchange sessions. Dates come from the exchange's own yearly circulars, never from a guess.
   A year whose circular is not listed here falls back to "Monday to Friday" and says so (known(year) = false).
   A scheduled data refresh is not a session: whether research is behind is judged by counting real sessions only. */
(function (root) {
  'use strict';
  const VERSION = 'nse-calendar v1 (28 Dec 2026)';
  const SOURCE = {
    2026: 'NSE circular NSE/FAOP/71777 of 12 Dec 2025 (trading holidays for 2026)',
    2027: 'NSE circular NSE/CMTR/78111 of 22 Dec 2026 (trading holidays for 2027)',
  };
  const HOLIDAYS = {
    '2026-01-26': 'Republic Day', '2026-03-03': 'Holi', '2026-03-26': 'Shri Ram Navami', '2026-03-31': 'Shri Mahavir Jayanti', '2026-04-03': 'Good Friday', '2026-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
    '2026-05-01': 'Maharashtra Day', '2026-05-28': 'Bakri Id', '2026-06-26': 'Muharram', '2026-09-14': 'Ganesh Chaturthi', '2026-10-02': 'Mahatma Gandhi Jayanti', '2026-10-20': 'Dussehra',
    '2026-11-10': 'Diwali Balipratipada', '2026-11-24': 'Guru Nanak Jayanti', '2026-12-25': 'Christmas',
    '2027-01-26': 'Republic Day', '2027-03-10': 'Id-Ul-Fitr', '2027-03-22': 'Holi', '2027-03-26': 'Good Friday', '2027-04-14': 'Dr. Baba Saheb Ambedkar Jayanti', '2027-04-15': 'Shri Ram Navami', '2027-04-19': 'Shri Mahavir Jayanti',
    '2027-05-17': 'Bakri Id', '2027-06-16': 'Muharram', '2027-10-29': 'Diwali Laxmi Pujan',
  };
  // Special sessions held on a day that is otherwise closed. normal: a full-length day (the regular clock applies); otherwise the hours are announced separately.
  const SPECIAL = { '2026-02-01': { name: 'Union Budget session', normal: true }, '2026-11-08': { name: 'Muhurat trading', normal: false }, '2027-10-29': { name: 'Muhurat trading', normal: false } };
  const DAY = 864e5, num = (iso) => Math.floor(Date.parse(iso + 'T00:00:00Z') / DAY), iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  const wd = (d) => (((num(d) + 4) % 7) + 7) % 7; // 0 = Sunday
  const known = (d) => !!SOURCE[String(d).slice(0, 4)];
  const holiday = (d) => HOLIDAYS[d] || null;
  // a regular session: a weekday that is not a listed holiday, or a full-length special session
  const isSession = (d) => { const s = SPECIAL[d]; if (s && s.normal) return true; const w = wd(d); return w >= 1 && w <= 5 && !HOLIDAYS[d]; };
  const prev = (d) => { let n = num(d); do n--; while (!isSession(iso(n))); return iso(n); };
  const next = (d) => { let n = num(d); do n++; while (!isSession(iso(n))); return iso(n); };
  // regular sessions after a, up to and including b
  const between = (a, b) => { const out = []; for (let n = num(a) + 1, e = num(b); n <= e && out.length < 2000; n++) if (isSession(iso(n))) out.push(iso(n)); return out; };
  const why = (d) => (SPECIAL[d] ? SPECIAL[d].name : HOLIDAYS[d] ? 'NSE holiday: ' + HOLIDAYS[d] : wd(d) === 0 || wd(d) === 6 ? 'weekend' : null);
  root.WFCal = { VERSION, SOURCE, HOLIDAYS, SPECIAL, known, holiday, isSession, prev, next, between, why };
})(typeof window !== 'undefined' ? window : globalThis);
