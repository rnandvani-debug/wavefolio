/* One selection for the Performance page. The address, the Change control, headings, lists, links and downloads are all derived from it.
   Four choices, never mixed: nw = NeoWave signals, ema = EMA setups, live = VCP breakouts, near = VCP near the pivot. Pure: no page, no storage. */
export const KINDS = ['nw', 'ema', 'live', 'near'], VCP = (id) => id === 'live' || id === 'near';
export const NAMES = { nw: 'NeoWave signals', ema: 'EMA setups', live: 'VCP breakouts', near: 'VCP near the pivot' };
export const TABNAME = { acc: 'accuracy', paper: 'portfolios', log: 'history', adv: 'advanced', all: 'all' };
const ORIGIN = { new: 'new', start: 'start', recount: 'recount', all: '' }, SIDE = { bull: 'bull', bear: 'bear', both: '' }, HZ = [1, 5, 10, 20, 60], inv = (o, v) => Object.keys(o).find((k) => o[k] === v);
export const DEFAULTS = { id: 'nw', origin: 'new', side: 'bull', noFlag: false, h: 20, checked: true };
/* An address that names a signal type wins over what was chosen earlier. Parts it does not name go back to their defaults, so a link means the same thing for everybody.
   An address that names none (the menu link) keeps the earlier choice. note = something in the address that could not be used, in words. */
export function parse(q, prior) {
  const v = q.get('v'), s = q.get('s') ?? (v === 'live' || v === 'near' ? 'vcp' : null), out = { ...DEFAULTS, ...(prior || {}) }, note = []; if (s == null) return { ...out, explicit: false, note: '' };
  Object.assign(out, DEFAULTS);
  if (s === 'vcp') { out.id = v === 'near' ? 'near' : 'live'; if (v && v !== 'near' && v !== 'live') note.push('This link names a VCP group that does not exist, so VCP breakouts are shown.'); const h = q.get('h'); if (h != null) { if (HZ.includes(+h)) out.h = +h; else note.push('This link names a number of sessions that is not measured, so 20 is used.'); } }
  else if (s === 'nw' || s === 'ema') out.id = s; else { out.id = 'nw'; note.push('This link names a signal type that does not exist, so NeoWave signals are shown.'); }
  if (!VCP(out.id)) { const o = q.get('o'), d = q.get('d'); if (d != null) { if (d in SIDE) out.side = SIDE[d]; else note.push('The direction in this link could not be read, so bullish is used.'); } if (out.id === 'nw') { if (o != null) { if (o in ORIGIN) out.origin = ORIGIN[o]; else note.push('The origin in this link could not be read, so new signals are used.'); } out.noFlag = q.get('f') === '1'; } const b = q.get('b'); if (b === 'original' || out.noFlag) out.checked = false; else if (b != null && b !== 'checked') note.push('The record basis in this link could not be read, so the quality-checked records are shown.'); }
  return { ...out, explicit: true, note: note.join(' ') }; }
/* the address of a selection: only what applies to it, and only what differs from the default */
export function address(tab, x) { const p = ['tab=' + TABNAME[tab], 's=' + (VCP(x.id) ? 'vcp' : x.id)]; if (VCP(x.id)) { p.push('v=' + x.id); if (x.id === 'live' && x.h !== 20) p.push('h=' + x.h); } else { if (x.id === 'nw' && x.origin !== 'new') p.push('o=' + inv(ORIGIN, x.origin)); if (x.side !== 'bull') p.push('d=' + inv(SIDE, x.side)); if (x.checked === false) p.push('b=original'); if (x.id === 'nw' && x.noFlag && x.checked !== true) p.push('f=1'); } return '#/performance?' + p.join('&'); }
/* what is being counted, in words. The same line stands in the control, above a list and in the file. */
export const words = (x) => (x.id === 'live' ? 'VCP breakouts, new, Stage 2 stocks' : x.id === 'near' ? 'VCP setups near the pivot, new, Stage 2 stocks' : [NAMES[x.id], x.id === 'nw' ? { new: 'new', start: 'start cohort', recount: 're-counts', '': 'all origins' }[x.origin] : '', { bull: 'bullish', bear: 'bearish', '': 'both directions' }[x.side], x.checked === true ? 'quality-checked' : x.checked === false ? 'original log' : '', x.id === 'nw' && x.noFlag && x.checked !== true ? 'flagged left out' : ''].filter(Boolean).join(', '));
