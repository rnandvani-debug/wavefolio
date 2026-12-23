// WaveFolio setup score: one transparent 0-100 number for a tracked research setup, built only from values already
// calculated for the stock. It is a ranking aid, not a probability and not a forecast. The same function runs at the
// daily build (so the score can be stored with a signal on the day it is logged) and in the browser.
(function (root) {
  const VERSION = 'WaveFolio setup score v1.0';
  const TRACK = { CONF: 1, DEV: 1, BEAR: -1 };
  const PARTS = [['st', 'Research status', 25], ['cf', 'Count confidence', 20], ['al', 'Timeframes agreeing', 15], ['rr', 'Reward to risk', 15], ['fu', 'Fundamentals', 15], ['lq', 'Liquidity', 10]];
  const TFN = { D: 'Daily', W: 'Weekly', M: 'Monthly' };
  const ok = (v) => v != null && isFinite(v);
  // The chart that drives the setup: the confirmed one, else the first chart pointing the same way that has usable levels.
  function driver(row, side) {
    const tfs = [['D', row.wd], ['W', row.ww], ['M', row.wm]].filter(([, w]) => w && w.d === side);
    const pick = tfs.find(([, w]) => w.c === 'BUY') || tfs.find(([, w]) => w.inv != null && w.t1 != null) || tfs[0];
    return pick ? { tf: pick[0], w: pick[1], n: tfs.length } : null;
  }
  function liqPts(adv) { return !ok(adv) ? 0 : adv >= 50 ? 10 : adv >= 5 ? 8 : adv >= 1 ? 3 : 0; }
  function setup(row) {
    if (!row || !row.v || !TRACK[row.v.c]) return null;
    const side = TRACK[row.v.c], dv = driver(row, side); if (!dv) return null;
    const w = dv.w, p = row.p;
    // levels count only when they pass the one shared validator (positive, finite, on the right sides of the close, distinct after tick rounding)
    const NWv = root.NeoWave && root.NeoWave.validateLevels;
    const lv = ok(w.inv) && ok(w.t1) && ok(p) && w.inv > 0 && w.t1 > 0 && (side === 1 ? (w.inv < p && w.t1 > p) : (w.inv > p && w.t1 < p)) && (!NWv || NWv({ dir: side, ref: p, inv: w.inv, t1: w.t1 }).ok);
    const risk = lv ? Math.abs(p - w.inv) / p : null, room = lv ? Math.abs(w.t1 - p) / p : null, rr = lv && risk > 0 ? room / risk : null;
    const c = {
      st: row.v.c === 'CONF' ? 25 : row.v.c === 'BEAR' ? 20 : 12,
      cf: w.cf === 'H' ? 20 : w.cf === 'M' ? 12 : w.cf === 'L' ? 4 : 0,
      al: dv.n >= 3 ? 15 : dv.n === 2 ? 9 : 4,
      rr: !ok(rr) ? 0 : rr >= 3 ? 15 : rr >= 2 ? 12 : rr >= 1 ? 7 : 3,
      fu: side === 1 ? (ok(row.q) ? Math.round(row.q * 0.15) : 0) : null, // fundamentals are not used for a bearish setup
      lq: liqPts(row.adv),
    };
    let t = c.st + c.cf + c.al + c.rr + (c.fu || 0) + c.lq;
    if (side === -1) t = Math.round(t / 85 * 100); // bearish: five parts, rescaled to 100
    return { t, c, side, tf: dv.tf, w, n: dv.n, cf: w.cf || null, lv, inv: lv ? w.inv : null, t1: lv ? w.t1 : null, risk, room, rr };
  }
  // Reward to risk before and after trading frictions, per share, at full precision. Same arithmetic as the position calculator:
  //   friction = reference x (slippage on entry + slippage on exit + round-trip charges)
  //   loss = |reference - invalidation| + friction      reward = |target 1 - reference| - friction      net = reward / loss
  // slipPct is one side, in percent; costPct is the round trip, in percent. Unknown costs give net = null, which never passes a net filter.
  function net(ref, inv, t1, slipPct, costPct) {
    if (![ref, inv, t1].every((v) => ok(v) && v > 0) || ref === inv) return null;
    const gross = Math.abs(t1 - ref) / Math.abs(ref - inv);
    if (!ok(slipPct) || !ok(costPct) || slipPct < 0 || costPct < 0) return { gross, net: null, friction: null, loss: null, reward: null };
    const friction = ref * (slipPct * 2 + costPct) / 100, loss = Math.abs(ref - inv) + friction, reward = Math.abs(t1 - ref) - friction;
    return { gross, net: reward / loss, friction, loss, reward };
  }
  const band = (t) => (!ok(t) ? null : t >= 75 ? 'High' : t >= 55 ? 'Medium' : 'Low');
  const api = { VERSION, TRACK, PARTS, TFN, driver, setup, band, net };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.WFScore = api;
})(typeof window !== 'undefined' ? window : globalThis);
