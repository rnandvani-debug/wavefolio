/* WaveFolio quote layer: how a latest quote is labelled, merged and compared with frozen research levels.
   Pure functions, shared by the site and the tests. A quote NEVER changes a wave count, a verdict, a filter, a sort
   order or the signal log: those stay on settled closes. */
(function (root) {
  'use strict';
  const IST = 19800e3;
  const ok = (v) => v != null && isFinite(v);
  const istDay = (t) => new Date(t + IST).toISOString().slice(0, 10);
  const istMin = (t) => { const d = new Date(t + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const clock = (t, sec) => new Date(t + IST).toISOString().slice(11, sec ? 19 : 16);
  // Price text with enough decimals for a threshold to be meaningful: 2,671.70 is not shown as 2,672.
  function px(v) {
    if (!ok(v)) return '—';
    return (+v).toLocaleString('en-IN', Math.abs(v) >= 100000 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  // Scheduled NSE cash session: 9:15 AM to 3:30 PM IST on a session day of the exchange calendar (calendar.js). For a year whose
  // holiday circular is not loaded the calendar falls back to Monday to Friday. Whether a session is really running is still judged
  // from the quotes themselves (see session()).
  const CAL = () => root.WFCal || null;
  const isSessionDay = (iso) => { const C = CAL(); if (C) return C.isSession(iso); const d = new Date(iso + 'T00:00:00Z').getUTCDay(); return d >= 1 && d <= 5; };
  const clockOpen = (now) => { const m = istMin(now); return m >= 555 && m < 930 && isSessionDay(istDay(now)); };
  const dm = (t) => { const d = istDay(t); return +d.slice(8) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+d.slice(5, 7) - 1]; };
  const RECENT = 3 * 60e3, DELAYED = 20 * 60e3;
  // Feed mode of one quote, from ITS OWN last-trade time (the provider's time, not the time we asked).
  // "Real-time" is never claimed: the site has no entitlement that would allow it.
  function mode(q, now) {
    if (!q || !ok(q.p)) return { k: 'none', label: 'Quote unavailable', short: 'no quote' };
    if (!ok(q.t)) return { k: 'untimed', label: 'Quote without a trade time', short: 'untimed' };
    const age = now - q.t;
    if (clockOpen(now) && istDay(q.t) === istDay(now)) {
      if (age <= RECENT) return { k: 'recent', label: 'Recent quote', short: 'recent', age };
      if (age <= DELAYED) return { k: 'delayed', label: 'Delayed quote', short: 'delayed', age };
      return { k: 'stale', label: 'Stale quote (last trade over 20 minutes ago)', short: 'stale', age };
    }
    if (clockOpen(now)) return { k: 'stale', label: 'No trade today yet (last trade ' + dm(q.t) + ')', short: 'no trade today', age };
    return { k: 'closed', label: 'Last trade of ' + dm(q.t) + ' (market closed)', short: 'closed', age };
  }
  // Is a session really running? The clock says when one is scheduled; trades dated today are the evidence.
  function session(quotes, now) {
    let newest = null, today = 0, n = 0;
    for (const q of quotes) { if (!q || !ok(q.t)) continue; n++; if (newest == null || q.t > newest) newest = q.t; if (istDay(q.t) === istDay(now)) today++; }
    const sched = clockOpen(now);
    const k = !sched ? 'closed' : !n ? 'unknown' : today ? 'open' : (istMin(now) >= 575 ? 'no-trades' : 'unknown');
    return { k, scheduled: sched, newest, today, n,
      text: k === 'open' ? 'NSE session running' : k === 'no-trades' ? 'No trades seen today (unscheduled closure or feed outage)' : k === 'unknown' ? 'NSE session scheduled' : 'NSE closed' + (() => { const C = CAL(), h = C && C.holiday(istDay(now)); return h ? ' (holiday: ' + h + ')' : ''; })() };
  }
  // Merge a batch of quotes into the held map. A quote is accepted only if its own trade time is not older than the one
  // already held, so a slow, out-of-order answer can never put an older price back on screen. Returns what changed.
  function merge(map, incoming, rx) {
    let accepted = 0, rejected = 0;
    for (const s of Object.keys(incoming || {})) {
      const q = incoming[s], old = map.get(s);
      if (!q || !ok(q.p)) continue;
      if (old && ok(old.t) && ok(q.t) && q.t < old.t) { rejected++; continue; }
      if (old && old.rx > rx && !(ok(q.t) && ok(old.t) && q.t > old.t)) { rejected++; continue; }
      map.set(s, { p: q.p, pc: ok(q.pc) ? q.pc : null, chg: ok(q.chg) ? q.chg : (ok(q.pc) && q.pc > 0 ? q.p / q.pc - 1 : null), t: ok(q.t) ? q.t : null, h: ok(q.h) ? q.h : null, l: ok(q.l) ? q.l : null, rx });
      accepted++;
    }
    return { accepted, rejected };
  }
  // Distance from a quote (or a close) to a frozen level, as a fraction of the level: +0.02 = price is 2% above it.
  const dist = (price, level) => (ok(price) && ok(level) && level !== 0 ? price / level - 1 : null);
  // Has today's range touched a level? side 'below': at or under the level; 'above': at or over it.
  // This is a PROVISIONAL intraday observation. It is never a confirmed break: rules that need a close wait for the close.
  function touched(q, level, side) {
    if (!q || !ok(level)) return null;
    const lo = ok(q.l) ? Math.min(q.l, q.p) : q.p, hi = ok(q.h) ? Math.max(q.h, q.p) : q.p;
    if (!ok(lo) || !ok(hi)) return null;
    return side === 'below' ? lo <= level : hi >= level;
  }
  // The latest quote can only be compared with a level of the SAME price series. After a split or bonus the provider's
  // quote and the published close differ by a large factor: in that case nothing is compared.
  const comparable = (q, close) => ok(close) && q && ok(q.p) && close > 0 && Math.abs(q.p / close - 1) < 0.35;
  // State of the DAILY research (lists, counts, ranks), as opposed to the changing quote. Pure: cutoff = close date the list uses,
  // built = when the build actually ran. The refresh is attempted at 3:45 PM IST on weekdays; a refresh is not a session, so lag is
  // counted in exchange sessions (calendar.js). In a year without a loaded holiday circular a one-day lag may still be a holiday.
  function research(cutoff, built, now) {
    if (!cutoff) return { k: 'unknown', label: 'Research date unavailable', cls: 'neutral' };
    const D = 864e5, iso = (n) => new Date(n * D).toISOString().slice(0, 10), C = CAL();
    const prevS = (d) => { let n = Math.floor(Date.parse(d + 'T00:00:00Z') / D); do n--; while (!isSessionDay(iso(n))); return iso(n); };
    const today = istDay(now), mins = istMin(now), isS = isSessionDay(today);
    const due = isS && mins >= 15 * 60 + 45 ? today : prevS(today); // the session whose close the list should carry by now
    let lag = 0; for (let d = due; d > cutoff && lag < 400; d = prevS(d)) lag++;
    const known = !!C && C.known(today) && C.known(cutoff);
    if (cutoff >= due) return { k: 'settled', label: 'Research settled on the ' + cutoff + ' close', cls: 'neutral', lag: 0, due };
    if (isS && cutoff === prevS(today) && mins >= 15 * 60 + 45 && mins < 16 * 60 + 45) return { k: 'refreshing', label: 'Today\'s refresh is due; research still on the ' + cutoff + ' close', cls: 'warn', lag, due };
    if (lag === 1) return { k: 'behind', label: 'Research is one session behind (' + cutoff + ')' + (known ? ': the ' + due + ' close is missing' : ': a holiday or a missed refresh'), cls: 'warn', lag, due };
    return { k: 'stale', label: 'Research is stale: ' + lag + ' sessions behind (' + cutoff + ')', cls: 'bear', lag, due };
  }
  root.WFQuote = { px, mode, session, merge, dist, touched, comparable, clockOpen, isSessionDay, istDay, istMin, clock, research, RECENT, DELAYED };
})(typeof window !== 'undefined' ? window : globalThis);
