/* Hands the settled daily candles of a full refresh to the jobs that run after it, through one temporary file outside the published folder.
   Nothing is written unless one of those jobs is switched on. 620 sessions are enough for every VCP rule (65 weeks of base plus a 200-day average). */
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
export const KEEP = 620, barsFile = () => process.env.WF_BARS_FILE || path.join(os.tmpdir(), 'wavefolio-settled-candles.ndjson');
export function barsOut(on) { let fd = null; const line = (x) => { if (fd != null) try { fs.writeSync(fd, JSON.stringify(x) + '\n'); } catch (e) { console.warn('candles not handed over:', e.message); try { fs.closeSync(fd); fs.rmSync(barsFile(), { force: true }); } catch { /* nothing left to remove */ } fd = null; } };
  if (on) { try { fd = fs.openSync(barsFile(), 'w'); } catch (e) { console.warn('candles not handed over:', e.message); } } else { try { fs.rmSync(barsFile(), { force: true }); } catch { /* none */ } }
  return { add: (s, bars, isin) => { if (fd != null && bars && bars.length) line({ s, ...(isin ? { i: isin } : {}), b: bars.slice(-KEEP).map((x) => [x.t, x.o, x.h, x.l, x.c, x.v]) }); }, meta: (m) => line({ meta: m }), close: () => { if (fd != null) fs.closeSync(fd); fd = null; } }; }
