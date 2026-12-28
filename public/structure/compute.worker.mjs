import '../calendar.js';
import { compute } from './compute.mjs';
self.onmessage = (e) => { const { n, job } = e.data; const t = performance.now(); try { self.postMessage({ n, out: compute({ ...job, Cal: self.WFCal || globalThis.WFCal }), ms: performance.now() - t }); } catch (x) { self.postMessage({ n, err: String(x && x.message || x) }); } };
