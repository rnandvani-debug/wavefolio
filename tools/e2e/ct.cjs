// Text contrast in every theme: each visible text on the pages below needs 4.5:1 against its composited background (WCAG AA for small text).
const { chromium } = require('playwright'); let pass = 0, bad = 0; const ok = (c, m, x) => { if (c) { pass++; console.log('PASS', m); } else { bad++; console.log('FAIL', m, x == null ? '' : ':: ' + x); } };
const scan = () => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), memo = {}, P = (s) => memo[s] || (cv.clearRect(0, 0, 1, 1), cv.fillStyle = s, cv.fillRect(0, 0, 1, 1), memo[s] = (([r, g, b, a]) => [r, g, b, a / 255])(cv.getImageData(0, 0, 1, 1).data));
  const L = (c) => { const a = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }, out = {};
  for (const e of document.querySelectorAll('#app *, .statusbar *')) {
    if (!e.offsetWidth || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || e.closest('[disabled],svg,.sr-only')) continue;
    const cs = getComputedStyle(e), st = []; let q = e, skip = +cs.opacity < 1; while (q && !skip) { const g = getComputedStyle(q); if (g.backgroundImage !== 'none') { skip = true; break; } const c = P(g.backgroundColor); if (c[3] > 0) st.push(c); if (c[3] >= 1) break; q = q.parentElement; }
    if (skip || !st.length || st[st.length - 1][3] < 1) continue;
    let bg = st.pop().slice(0, 3); while (st.length) { const c = st.pop(); bg = bg.map((v, i) => v * (1 - c[3]) + c[i] * c[3]); }
    const a = L(P(cs.color)), b = L(bg), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (k < 4.45) { const n = String(e.className || e.tagName); out[n] = k.toFixed(2); } }
  return out; };
(async () => { const b = await chromium.launch(); await Promise.all(['midnight', 'daylight', 'paper'].map(async (th) => { const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); await p.addInitScript((t) => localStorage.setItem('wf-theme', t), th);
  for (const r of ['', 'top', 'ema', 'vcp', 'fundamentals', 'performance', 'basket', 'sources', 's/TCS']) { await p.goto('http://localhost:8766/#/' + r); await p.waitForTimeout(1000); const o = await p.evaluate(scan); ok(!Object.keys(o).length, `${th} #/${r}: text contrast 4.5 to 1`, JSON.stringify(o)); } }));
  await b.close(); console.log(pass + ' passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0); })();
