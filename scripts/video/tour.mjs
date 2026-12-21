// Records a guided walkthrough of the live WaveFolio site (run by the "Record site tour" GitHub workflow).
import { chromium } from 'playwright';
const BASE = process.env.SITE || 'https://wavefolio-nse.netlify.app';
const MODE = process.argv[2] || 'desktop';
const size = MODE === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: MODE === 'phone' ? 2 : 1, isMobile: MODE === 'phone', hasTouch: MODE === 'phone',
  recordVideo: { dir: `out/${MODE}`, size }, colorScheme: 'dark' });
const page = await ctx.newPage();
const wait = (ms) => page.waitForTimeout(ms);
// caption banner shown on top of the page
async function cap(text) {
  await page.evaluate((t) => {
    let el = document.getElementById('__cap');
    if (!el) { el = document.createElement('div'); el.id = '__cap'; Object.assign(el.style, { position: 'fixed', left: '50%', bottom: '28px', transform: 'translateX(-50%)', zIndex: 99999, background: 'rgba(8,12,20,.92)', color: '#fff', border: '1px solid #22d3ee', borderRadius: '12px', padding: '12px 20px', font: '600 18px system-ui,sans-serif', maxWidth: '86vw', textAlign: 'center', boxShadow: '0 8px 30px rgba(0,0,0,.5)', pointerEvents: 'none', transition: 'opacity .3s' }); document.body.appendChild(el); }
    el.textContent = t; el.style.opacity = t ? '1' : '0';
  }, text);
}
async function go(hash, text, ms = 3500) { await page.goto(BASE + '/' + hash, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {}); await wait(1500); await cap(text); await wait(ms); }
// scroll the window (not the mouse wheel, which would zoom the chart under the pointer)
async function scroll(px, steps = 6, ms = 500) { for (let i = 0; i < steps; i++) { await page.evaluate((d) => window.scrollBy({ top: d, behavior: 'smooth' }), px / steps); await wait(ms); } }
async function toEl(sel, ms = 1200) { await page.evaluate((q) => { const e = document.querySelector(q); if (e) window.scrollTo({ top: e.getBoundingClientRect().top + scrollY - 80, behavior: 'smooth' }); }, sel); await wait(ms); }
async function click(sel, ms = 1800) { try { await page.locator(sel).first().click({ timeout: 5000 }); await wait(ms); } catch { /* skip if missing */ } }

await go('#/', 'WaveFolio: NEoWave wave counts + fundamentals for every NSE stock', 4000);
await cap('Live index ticker on top, one toolbar with scans, filters, views and CSV export');
await wait(3000);
await scroll(MODE === 'phone' ? 1600 : 900, 8, 450);
await cap('Each card: research verdict, wave stage, quality score, PE and market cap');
await wait(3000);
await scroll(-3000, 2, 200);
await click('button:has-text("Weekly")'); await cap('Switch the wave view between daily, weekly and monthly'); await wait(2500);

await go('#/s/TCS', 'Stock page: verdict, timeframe alignment and the wave chart (TCS)', 4500);
await scroll(MODE === 'phone' ? 700 : 450, 4, 500);
await page.evaluate(() => { const c = document.getElementById('chartcard'); if (c) window.scrollTo({ top: c.getBoundingClientRect().top + scrollY - 70, behavior: 'smooth' }); });
await page.waitForFunction(() => document.querySelectorAll('#chart canvas').length > 0, null, { timeout: 15000 }).catch(() => {});
await wait(1500); await page.screenshot({ path: `out/${MODE}-chart.png` });
await cap('NEoWave count with straight wave lines, EMAs, Fibonacci levels, targets and invalidation'); await wait(4000);
if (MODE !== 'phone') { await page.mouse.move(size.width * 0.35, 520); await wait(1500); await page.mouse.move(size.width * 0.9, 120); }
await click('#tabs button:nth-child(2)', 2500); await cap('Weekly count'); await wait(2500);
await click('#tabs button:nth-child(3)', 2500); await cap('Monthly count'); await wait(2500);
await click('#scen button:nth-child(2)', 2500); await cap('Alternate counts, including the classic 1-5 impulse'); await wait(3000);
await toEl('#levels'); await cap('Levels and Fibonacci retracement tables for the last wave and the whole pattern'); await wait(3500);
await toEl('#fund, .fund, [id^=fund]'); await cap('Fundamentals: valuation, returns, debt, growth, annual history and a quality scorecard'); await wait(4000);
await toEl('#about, #news, [id*=news]'); await cap('About the company and the latest news (last 30 days)'); await wait(4000);

await go('#/fundamentals', 'Fundamentals tab: stocks ranked on 5 pillars, with lenses like compounders and multibagger traits', 4500);
await scroll(MODE === 'phone' ? 1500 : 800, 6, 500); await wait(2000);

await go('#/indices', 'Indices: every NSE index with its wave count, for ETF and index-fund investors', 4000);
await scroll(MODE === 'phone' ? 1200 : 700, 6, 500); await wait(1500);
await go('#/commodities', 'Commodities: gold, silver, copper, crude and their ETFs', 4000);

await go('#/performance', 'Performance: every signal is logged and tracked at 1, 5 and 21 days', 4000);
await scroll(MODE === 'phone' ? 1500 : 800, 6, 500); await wait(2000);

await go('#/learn', 'Learn: 14 NEoWave lessons with animated diagrams, narration and quizzes', 4000);
await click('a[href^="#/learn/"]', 2500);
await click('button:has-text("Play")', 6000);
await cap('Research tool, not investment advice. wavefolio-nse.netlify.app'); await wait(3500);

const v = page.video(); await ctx.close(); await browser.close();
console.log('video', await v.path());
