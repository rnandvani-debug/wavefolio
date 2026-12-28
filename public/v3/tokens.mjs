/* One place that answers "which colour is this". The values live in styles.css (--sx-*), one set for each theme, so the canvas, the legend,
   the list and an exported picture can never disagree. Read again at every paint, so a theme change needs no reload. */
export const TOKENS = { sel: '--sx-sel', support: '--sx-sup', resistance: '--sx-res', off: '--sx-off', plate: '--sx-plate', ink: '--text', wave: '--sx-wave' };
export function resolve(el = document.documentElement) { const s = getComputedStyle(el), o = {}; for (const [k, v] of Object.entries(TOKENS)) o[k] = s.getPropertyValue(v).trim(); return o; }
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
export const rgb = (h) => { const m = /^#([0-9a-f]{6})$/i.exec(h || ''); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null; };
export const contrast = (a, b) => { const l = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]), x = l(a), y = l(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
