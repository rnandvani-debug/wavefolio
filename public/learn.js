/* WaveFolio Learn: plain-language NEoWave lessons with animated, step-by-step wave diagrams.
   Content follows Glenn Neely's NEoWave rules plus the course method used by the site's rule engine. */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- animated diagram ----------
  // pts: [x, y, label, sub?] with x 0-100 (time) and y 0-100 (price, up). sub = in-between points that show the inner waves.
  // steps: { seg: i } draws the move into point i; { show: 'id' } reveals an overlay; every step has a caption.
  const W = 640, H = 330, PAD = 34;
  const X = (x) => PAD + (x / 100) * (W - 2 * PAD);
  let YMAX = 100; const Y = (y) => H - PAD - (y / YMAX) * (H - 2 * PAD);
  function svgFor(d) {
    YMAX = d.ymax || 100;
    const segs = d.pts.slice(1).map((p, i) => {
      const a = d.pts[i], mids = p[3] || [];
      const path = [a, ...mids, p].map((q, k) => (k ? 'L' : 'M') + X(q[0]).toFixed(1) + ' ' + Y(q[1]).toFixed(1)).join(' ');
      const cls = p[4] || (d.post && i + 1 >= d.post ? 'post' : '');
      return `<path class="lw-seg ${cls}" data-i="${i + 1}" d="${path}" pathLength="1"/>`;
    }).join('');
    const labels = d.pts.map((p, i) => {
      if (!p[2]) return '';
      const prev = d.pts[i - 1], next = d.pts[i + 1];
      const top = prev ? p[1] >= prev[1] : next ? p[1] >= next[1] : true;
      return `<g class="lw-lab" data-i="${i}"><circle cx="${X(p[0])}" cy="${Y(p[1])}" r="4"/><text x="${X(p[0])}" y="${Y(p[1]) + (top ? -11 : 21)}">${p[2]}</text></g>`;
    }).join('');
    const ov = (d.over || []).map((o) => {
      if (o.t === 'line') { const [x1, y1, x2, y2] = o.c; return `<g class="lw-ov ${o.cls || ''}" data-ov="${o.id}"><line x1="${X(x1)}" y1="${Y(y1)}" x2="${X(x2)}" y2="${Y(y2)}"/></g>`; }
      if (o.t === 'zone') { const [x1, y1, x2, y2] = o.c; return `<g class="lw-ov ${o.cls || ''}" data-ov="${o.id}"><rect x="${X(x1)}" y="${Y(Math.max(y1, y2))}" width="${X(x2) - X(x1)}" height="${Math.abs(Y(y1) - Y(y2))}"/></g>`; }
      return '';
    }).join('');
    return `<svg class="lw-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${d.title}"><g class="lw-grid">${[0, 25, 50, 75, 100].map((g) => `<line x1="${PAD}" x2="${W - PAD}" y1="${Y(g)}" y2="${Y(g)}"/>`).join('')}</g><text class="lw-ax" x="${PAD}" y="${H - 10}">time →</text><text class="lw-ax" x="${PAD - 4}" y="${PAD - 12}">price ↑</text>${ov}${segs}${labels}</svg>`;
  }

  // ---------- sound: narration (browser speech) + soft background music (generated, no files) ----------
  const SND = (() => {
    const ls = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch (e) { return d; } };
    const save = (k, v) => { try { localStorage.setItem(k, v ? '1' : '0'); } catch (e) { /* private mode */ } };
    const st = { voice: ls('wf_voice', true), music: ls('wf_music', false) };
    const synth = window.speechSynthesis;
    const canSpeak = !!(synth && window.SpeechSynthesisUtterance);
    let voices = [];
    const loadV = () => { voices = canSpeak ? synth.getVoices() : []; };
    if (canSpeak) { loadV(); synth.addEventListener && synth.addEventListener('voiceschanged', loadV); }
    const pick = () => voices.find((v) => /en[-_]IN/i.test(v.lang)) || voices.find((v) => /en[-_](GB|US)/i.test(v.lang) && /natural|google|samantha|daniel/i.test(v.name)) || voices.find((v) => /^en/i.test(v.lang)) || null;
    const plain = (h) => { const d = document.createElement('div'); d.innerHTML = h; return (d.textContent || '').replace(/\s+/g, ' ').replace(/≤/g, ' at most ').replace(/≥/g, ' at least ').replace(/%/g, ' percent').replace(/(\d)-(\d)/g, '$1 to $2').trim(); };
    let token = 0;
    // speak a text in sentence chunks (long single utterances get cut off in some browsers); cb fires when done
    function say(html, rate, cb) {
      const my = ++token;
      if (!canSpeak || !st.voice) { cb && cb(false); return; }
      synth.cancel();
      const parts = plain(html).match(/[^.!?]+[.!?]*/g) || [];
      let i = 0;
      const next = () => {
        if (my !== token) return;
        if (i >= parts.length) { cb && cb(true); return; }
        const u = new SpeechSynthesisUtterance(parts[i++].trim());
        const v = pick(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-IN';
        u.rate = rate || 1; u.pitch = 1;
        u.onend = next; u.onerror = () => { if (my === token) { cb && cb(false); token++; } };
        synth.speak(u);
      };
      next();
    }
    function hush() { token++; if (canSpeak) synth.cancel(); }
    // music: slow chord pad from oscillators, very low volume
    let ac = null, master = null, chordT = null, live = [];
    const CH = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 207.65, 246.94]];
    function chord(n) {
      const t = ac.currentTime;
      live.forEach((o) => { o.g.gain.cancelScheduledValues(t); o.g.gain.setTargetAtTime(0, t, 1.2); o.o.stop(t + 5); });
      live = CH[n % CH.length].flatMap((f) => [f, f * 2.001]).map((f, j) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = j % 2 ? 'sine' : 'triangle'; o.frequency.value = f / (j % 2 ? 1 : 2);
        g.gain.value = 0; g.gain.setTargetAtTime(j % 2 ? 0.05 : 0.08, t, 1.5);
        o.connect(g).connect(master); o.start(t); return { o, g };
      });
      chordT = setTimeout(() => chord(n + 1), 6500);
    }
    function musicOn() {
      if (!st.music) return;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      if (!ac) { ac = new AC(); const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; master = ac.createGain(); master.gain.value = 0.35; master.connect(lp).connect(ac.destination); }
      if (ac.state === 'suspended') ac.resume();
      if (!chordT) chord(0);
    }
    function musicOff() { clearTimeout(chordT); chordT = null; if (ac) { const t = ac.currentTime; live.forEach((o) => { o.g.gain.setTargetAtTime(0, t, 0.4); o.o.stop(t + 2); }); live = []; } }
    const bar = (extra) => `<div class="lsnd">${extra || ''}<button class="chip lsv${st.voice ? ' on' : ''}" aria-pressed="${st.voice}" ${canSpeak ? '' : 'disabled title="Your browser has no speech voice"'}>🔊 Narration ${canSpeak ? (st.voice ? 'on' : 'off') : 'unavailable'}</button><button class="chip lsm${st.music ? ' on' : ''}" aria-pressed="${st.music}">🎵 Music ${st.music ? 'on' : 'off'}</button></div>`;
    function wire(root, onVoice) {
      const v = $('.lsv', root), m = $('.lsm', root);
      v && v.addEventListener('click', () => { st.voice = !st.voice; save('wf_voice', st.voice); $$('.lsv').forEach((b) => { b.classList.toggle('on', st.voice); b.setAttribute('aria-pressed', st.voice); b.textContent = '🔊 Narration ' + (st.voice ? 'on' : 'off'); }); if (!st.voice) hush(); onVoice && onVoice(st.voice); });
      m && m.addEventListener('click', () => { st.music = !st.music; save('wf_music', st.music); $$('.lsm').forEach((b) => { b.classList.toggle('on', st.music); b.setAttribute('aria-pressed', st.music); b.textContent = '🎵 Music ' + (st.music ? 'on' : 'off'); }); st.music ? musicOn() : musicOff(); });
    }
    return { st, say, hush, musicOn, musicOff, bar, wire, canSpeak, plain };
  })();
  function mountDiagram(host, d) {
    host.innerHTML = `<div class="lw"><div class="lw-stage">${svgFor(d)}</div>
      <div class="lw-leg">${(d.over || []).map((o) => `<span class="lw-li ${o.cls || ''}" data-ov="${o.id}"><i class="${o.t}"></i>${o.label}</span>`).join('')}</div>
      <div class="lw-cap" aria-live="polite"></div>
      <div class="lw-ctl"><button class="btn sm lw-play" aria-label="Play">▶ Play</button><button class="btn sm lw-prev" aria-label="Previous step">‹ Back</button><button class="btn sm lw-next" aria-label="Next step">Next ›</button><button class="btn sm lw-again" aria-label="Replay from the start">↺ Replay</button>
      <span class="lw-prog"></span>${SND.bar()}<label class="lw-speed">Speed <select aria-label="Speed"><option value="1.6">Slow</option><option value="1" selected>Normal</option><option value="0.6">Fast</option></select></label></div></div>`;
    const svg = $('svg', host), cap = $('.lw-cap', host), prog = $('.lw-prog', host), play = $('.lw-play', host);
    let k = 0, timer = null, speed = 1;
    const apply = (n, animate) => {
      k = Math.max(0, Math.min(d.steps.length, n));
      const drawn = new Set([0]), shown = new Set();
      d.steps.slice(0, k).forEach((s) => { if (s.seg) drawn.add(s.seg); if (s.show) [].concat(s.show).forEach((o) => shown.add(o)); });
      $$('.lw-seg', svg).forEach((p) => { const on = drawn.has(+p.dataset.i); p.style.transition = animate && on && !p.classList.contains('on') && !reduce ? `stroke-dashoffset ${0.9 * speed}s ease-in-out` : 'none'; p.classList.toggle('on', on); });
      $$('.lw-lab', svg).forEach((g) => g.classList.toggle('on', drawn.has(+g.dataset.i)));
      $$('.lw-ov, .lw-li', host).forEach((g) => g.classList.toggle('on', shown.has(g.dataset.ov)));
      const s = d.steps[k - 1];
      cap.innerHTML = k === 0 ? `<b>${d.title}.</b> ${d.intro} <span class="dim">Press Play, or step through with Next.</span>` : s.cap;
      prog.textContent = `Step ${k} of ${d.steps.length}`;
      $('.lw-prev', host).disabled = k === 0; $('.lw-next', host).disabled = k === d.steps.length;
    };
    let playing = false;
    const stop = () => { playing = false; clearTimeout(timer); timer = null; SND.hush(); SND.musicOff(); play.textContent = '▶ Play'; };
    // with narration on, the next step starts when the voice finishes; otherwise on a reading-time timer
    const tick = () => {
      if (!playing) return;
      if (k >= d.steps.length) { stop(); return; }
      apply(k + 1, true);
      const capTxt = d.steps[k - 1].cap || '', wait = Math.max(2600, 1200 + capTxt.length * 45) * speed;
      clearTimeout(timer);
      if (SND.st.voice && SND.canSpeak) {
        timer = setTimeout(tick, wait * 3 + 8000); // safety net if the browser never reports the end of speech
        SND.say(capTxt, 1 / Math.sqrt(speed), (ok) => { if (!playing) return; clearTimeout(timer); timer = setTimeout(tick, ok ? 900 * speed : wait); });
      } else timer = setTimeout(tick, wait);
    };
    const start = () => { playing = true; play.textContent = '❚❚ Pause'; SND.musicOn(); if (k === 0 && SND.st.voice) { SND.say(d.title + '. ' + d.intro, 1 / Math.sqrt(speed), () => { if (playing) timer = setTimeout(tick, 500); }); timer = setTimeout(tick, 20000); } else tick(); };
    play.addEventListener('click', () => { if (playing) return stop(); if (k >= d.steps.length) apply(0); start(); });
    // manual steps: stop autoplay but read the new caption aloud if narration is on
    const readCur = () => { if (k > 0) SND.say(d.steps[k - 1].cap || ''); };
    $('.lw-next', host).addEventListener('click', () => { stop(); apply(k + 1, true); readCur(); });
    $('.lw-prev', host).addEventListener('click', () => { stop(); apply(k - 1, false); readCur(); });
    $('.lw-again', host).addEventListener('click', () => { stop(); apply(0); setTimeout(start, 150); });
    SND.wire(host, (on) => { if (playing && on) { clearTimeout(timer); timer = setTimeout(tick, 300); } });
    $('select', host).addEventListener('change', (e) => { speed = +e.target.value; });
    apply(0);
    return stop;
  }

  // ---------- diagrams ----------
  const sub5 = (a, b) => { const dx = (b[0] - a[0]) / 5, dy = b[1] - a[1]; return [[a[0] + dx, a[1] + dy * 0.3], [a[0] + dx * 2, a[1] + dy * 0.18], [a[0] + dx * 3, a[1] + dy * 0.72], [a[0] + dx * 4, a[1] + dy * 0.58]]; };
  const sub3 = (a, b) => { const dx = (b[0] - a[0]) / 3, dy = b[1] - a[1]; return [[a[0] + dx, a[1] + dy * 0.6], [a[0] + dx * 2, a[1] + dy * 0.35]]; };
  const D = {};
  D.impulse = { title: 'Impulse 1-2-3-4-5', intro: 'The trend moves in five steps: three pushes with the trend (1, 3, 5) and two pauses against it (2, 4).',
    pts: [[4, 8, '0'], [20, 38, '1'], [33, 24, '2'], [56, 80, '3'], [68, 60, '4'], [84, 92, '5'], [95, 52, '', null, 'post']], post: 6,
    over: [{ id: 'r618', t: 'line', c: [12, 19.5, 40, 19.5], cls: 'red', label: '61.8% of wave 1', lx: 40 }, { id: 'top1', t: 'line', c: [18, 38, 75, 38], cls: 'amber', label: 'top of wave 1: wave 4 must stay above', lx: 75 },
      { id: 'l24', t: 'line', c: [33, 24, 98, 68.6], cls: 'cyan', label: '2-4 line', lx: 98 }],
    steps: [
      { seg: 1, cap: '<b>Wave 1.</b> The first push up. Most people do not trust it yet, because it starts from a low that looked weak.' },
      { seg: 2, show: 'r618', cap: '<b>Wave 2.</b> A pullback. <b>Rule:</b> it may give back at most 61.8% of wave 1 (red). If it falls lower, this is not wave 2 of an impulse.' },
      { seg: 3, cap: '<b>Wave 3.</b> Usually the longest and strongest leg. <b>Rule:</b> wave 3 can never be the shortest of waves 1, 3 and 5.' },
      { seg: 4, show: 'top1', cap: '<b>Wave 4.</b> A second pause. <b>Rule:</b> it must not drop into wave 1\'s price area (amber). If it does, the pattern is a terminal, not a normal impulse.' },
      { seg: 5, cap: '<b>Wave 5.</b> The last push to a new high. It often comes with less strength than wave 3. <b>Rule:</b> one of waves 1, 3 or 5 must be clearly longer (at least 1.618 times the next longest).' },
      { show: 'l24', cap: '<b>The 2-4 line.</b> Join the ends of waves 2 and 4. This line is how you confirm the impulse has finished.' },
      { seg: 6, cap: '<b>Confirmation.</b> After wave 5, price should break the 2-4 line in the same time wave 5 took, or less. Then expect a correction of the whole 1-5 move, usually back to the wave 4 area.' },
    ] };
  D.terminal = { title: 'Terminal (ending diagonal)', intro: 'A tired, overlapping 5-wave move that ends a bigger trend.',
    pts: [[4, 10, '0'], [22, 50, '1', sub3([4, 10], [22, 50])], [32, 30, '2', sub3([22, 50], [32, 30])], [52, 66, '3', sub3([32, 30], [52, 66])], [62, 46, '4', sub3([52, 66], [62, 46])], [78, 74, '5', sub3([62, 46], [78, 74])], [88, 10, '', null, 'post']], post: 6,
    over: [{ id: 'ov', t: 'zone', c: [22, 46, 66, 50], cls: 'amber', label: 'waves 2 and 4 overlap' }, { id: 'start', t: 'line', c: [4, 10, 96, 10], cls: 'red', label: 'start of the terminal', lx: 96 }],
    steps: [
      { seg: 1, cap: '<b>Wave 1.</b> Notice it moves in three small steps, not five. In a terminal, every leg is a 3-step correction.' },
      { seg: 2, cap: '<b>Wave 2</b> pulls back deeply.' },
      { seg: 3, cap: '<b>Wave 3</b> makes a new high, again in three steps.' },
      { seg: 4, show: 'ov', cap: '<b>Wave 4 overlaps wave 1</b> (amber band). In a normal impulse this is not allowed. In a terminal it is the signature.' },
      { seg: 5, cap: '<b>Wave 5</b> squeezes out a final high. The shape usually narrows like a wedge. Terminals appear only as wave 5 of an impulse or wave C of a correction, so they end a bigger move.' },
      { seg: 6, show: 'start', cap: '<b>What to expect next.</b> Price should fall back to where the terminal started (red) in half the time the terminal took, or less. If it is slow, the count is probably wrong.' },
    ] };
  D.zigzag = { title: 'Zigzag A-B-C (5-3-5)', intro: 'The sharpest correction. A strong drop, a small bounce, then another drop.',
    pts: [[4, 92, '0'], [30, 42, 'A', sub5([4, 92], [30, 42])], [56, 60, 'B', sub3([30, 42], [56, 60])], [82, 18, 'C', sub5([56, 60], [82, 18])], [94, 66, '', null, 'post']], post: 4,
    over: [{ id: 'b618', t: 'line', c: [26, 72.9, 62, 72.9], cls: 'red', label: 'B limit: 61.8% of A', lx: 62 }, { id: 'aend', t: 'line', c: [28, 42, 90, 42], cls: 'amber', label: 'end of A: C must go past it', lx: 90 },
      { id: 'l0b', t: 'line', c: [4, 92, 98, 48.4], cls: 'cyan', label: '0-B line', lx: 98 }],
    steps: [
      { seg: 1, cap: '<b>Wave A</b> falls in five small steps. That 5-step inside is what makes a zigzag sharp.' },
      { seg: 2, show: 'b618', cap: '<b>Wave B</b> bounces in three steps. <b>Rules:</b> B gives back at most 61.8% of A (red), and B takes at least as long as A.' },
      { seg: 3, show: 'aend', cap: '<b>Wave C</b> falls in five steps and must go past the end of A (amber). C is usually 61.8% to 161.8% the size of A.' },
      { show: 'l0b', cap: '<b>The 0-B line.</b> Join the start of the pattern to the end of B. This line confirms the end.' },
      { seg: 4, cap: '<b>Confirmation.</b> Price breaks the 0-B line and then climbs back over all of wave C, each in no more time than C took. Then the correction is very likely finished.' },
    ] };
  D.flat = { title: 'Flat A-B-C (3-3-5)', intro: 'A sideways correction. B climbs back almost to the start, then C drops again.',
    pts: [[4, 86, '0'], [26, 44, 'A', sub3([4, 86], [26, 44])], [56, 82, 'B', sub3([26, 44], [56, 82])], [82, 40, 'C', sub5([56, 82], [82, 40])], [94, 80, '', null, 'post']], post: 4,
    over: [{ id: 'b618', t: 'line', c: [22, 70, 62, 70], cls: 'amber', label: 'B must reach 61.8% of A or more', lx: 62 }, { id: 'c382', t: 'line', c: [52, 66, 88, 66], cls: 'red', label: 'C at least 38.2% of A', lx: 88 }],
    steps: [
      { seg: 1, cap: '<b>Wave A</b> drops in three steps (not five). This is the first clue it is not a zigzag.' },
      { seg: 2, show: 'b618', cap: '<b>Wave B</b> climbs back strongly. <b>Rules:</b> B gives back at least 61.8% of A (amber) and takes at least as long as A, usually much longer.' },
      { seg: 3, show: 'c382', cap: '<b>Wave C</b> falls in five steps, at least 38.2% of A. Here it ends near A\'s low: a common flat.' },
      { cap: '<b>Variants.</b> If B goes above the start and C falls below A\'s end, it is an irregular (expanded) flat. If C stops well short of A\'s end, it is a C-failure, which tells you the next rise should be strong.' },
      { seg: 4, cap: '<b>What to expect next.</b> Flats are medium-strength corrections. After a common flat anything can follow. Confirm with the same 0-B line test as the zigzag.' },
    ] };
  D.triangle = { ymax: 120, title: 'Contracting triangle A-B-C-D-E', intro: 'Five overlapping legs that get smaller. Price is coiling before a fast move.',
    pts: [[4, 84, '0'], [18, 30, 'A', sub3([4, 84], [18, 30])], [32, 74, 'B', sub3([18, 30], [32, 74])], [46, 40, 'C', sub3([32, 74], [46, 40])], [58, 64, 'D', sub3([46, 40], [58, 64])], [68, 48, 'E', sub3([58, 64], [68, 48])], [80, 96, '', null, 'post']], post: 6,
    over: [{ id: 'bd', t: 'line', c: [32, 74, 84, 51.7], cls: 'cyan', label: 'B-D line', lx: 84 }, { id: 'ac', t: 'line', c: [18, 30, 84, 47.7], cls: 'cyan', label: 'A-C line', lx: 84, ly: 40 },
      { id: 'thrust', t: 'zone', c: [74, 89, 98, 116], cls: 'green', label: 'thrust target: 75-125% of A' }],
    steps: [
      { seg: 1, cap: '<b>Wave A</b> is usually the biggest and fastest leg.' },
      { seg: 2, cap: '<b>Wave B</b> takes back a good part of A. <b>Clue:</b> if B takes less time than A, think triangle, not zigzag or flat.' },
      { seg: 3, cap: '<b>Wave C</b> is smaller than A.' },
      { seg: 4, show: 'bd', cap: '<b>Wave D</b>. Join B and D: this B-D line must stay clean, with no part of C or E crossing it.' },
      { seg: 5, show: 'ac', cap: '<b>Wave E</b> is the last and usually the smallest. The two lines converge toward an apex.' },
      { seg: 6, show: 'thrust', cap: '<b>The thrust.</b> After E, price breaks out fast in the direction of the bigger trend, usually 75-125% of the widest leg (green zone), in under half the triangle\'s time. Triangles usually appear as wave 4 or wave B, so the thrust is often the last wave.' },
    ] };
  D.diametric = { title: 'Diametric (7 legs, bow-tie)', intro: 'Seven legs that each take about the same time. The range widens, then narrows.',
    pts: [[4, 56, '0'], [16, 46, 'A'], [28, 66, 'B'], [40, 34, 'C'], [52, 80, 'D'], [64, 38, 'E'], [76, 66, 'F'], [88, 50, 'G'], [97, 92, '', null, 'post']], post: 8,
    over: [{ id: 'eq', t: 'zone', c: [4, 2, 88, 10], cls: 'cyan', label: 'each leg takes about the same time' }],
    steps: [
      { seg: 1, cap: '<b>A</b>: a small move.' }, { seg: 2, cap: '<b>B</b>: a bit bigger.' }, { seg: 3, cap: '<b>C</b>: bigger again. The range is widening.' },
      { seg: 4, show: 'eq', cap: '<b>D</b> is the widest leg, in the middle. <b>Key point:</b> every leg takes roughly the same time. That equal timing is how you spot a diametric.' },
      { seg: 5, cap: '<b>E</b>: now the range starts to narrow.' }, { seg: 6, cap: '<b>F</b>: narrower.' },
      { seg: 7, cap: '<b>G</b> ends the pattern. Limits: G is at most 161.8% of E, and takes no longer than D, E and F together. Unlike other patterns, diametrics do not follow Fibonacci ratios.' },
      { seg: 8, cap: '<b>What to expect next.</b> The move after G should be bigger and faster than any leg inside G pointing the same way. If not, a connecting X-wave may be forming instead.' },
    ] };
  D.symmetrical = { title: 'Symmetrical (9 legs)', intro: 'Nine legs that are almost identical in size and time. Rare, very orderly.',
    pts: [[4, 30, '0'], [14, 48, 'A'], [24, 36, 'B'], [34, 54, 'C'], [44, 42, 'D'], [54, 60, 'E'], [64, 48, 'F'], [74, 66, 'G'], [84, 54, 'H'], [94, 72, 'I']],
    steps: [
      { seg: 1, cap: '<b>A</b> sets the size.' }, { seg: 2, cap: '<b>B</b> is about the same size and time.' }, { seg: 3, cap: '<b>C</b>: same again.' }, { seg: 4, cap: '<b>D</b>' },
      { seg: 5, cap: '<b>E</b>, the middle leg, is not the shortest.' }, { seg: 6, cap: '<b>F</b>' }, { seg: 7, cap: '<b>G</b>' }, { seg: 8, cap: '<b>H</b>' },
      { seg: 9, cap: '<b>I</b> ends it. Rule of thumb: legs in the same direction differ by only 0-10% in price and time. Most real symmetricals slope gently, like this one.' },
    ] };
  D.complex = { title: 'Complex correction W-X-Y', intro: 'Two corrections joined by a small connecting move called X.',
    pts: [[4, 94, '0'], [16, 70, 'a'], [24, 80, 'b'], [34, 56, 'W'], [46, 66, 'X'], [58, 44, 'a'], [66, 52, 'b'], [80, 24, 'Y'], [94, 60, '', null, 'post']], post: 8,
    over: [{ id: 'x618', t: 'line', c: [30, 70.8, 54, 70.8], cls: 'red', label: 'X: at most 61.8% of W', lx: 54 }],
    steps: [
      { seg: 1, cap: 'A first correction starts: <b>a</b>.' }, { seg: 2, cap: '<b>b</b>' }, { seg: 3, cap: '<b>W</b>: the first correction (here a zigzag) is done.' },
      { seg: 4, show: 'x618', cap: '<b>X</b> joins two corrections. <b>Rules:</b> X is smaller and quicker than the patterns either side, and normally gives back no more than 61.8% of W.' },
      { seg: 5, cap: 'A second correction starts: <b>a</b>.' }, { seg: 6, cap: '<b>b</b>' },
      { seg: 7, cap: '<b>Y</b> completes a double correction. The strongest pattern tends to come first (zigzag, then flat, then triangle). At most two X-waves are allowed (W-X-Y-X-Z).' },
      { seg: 8, cap: '<b>What to expect next.</b> After a triple correction the trend must reverse. A double or triple correction is strong: the next move usually does not give back all of it.' },
    ] };
  D.fib = { ymax: 112, title: 'Fibonacci targets for wave 3', intro: 'How the site projects targets from wave 1.',
    pts: [[6, 10, '0'], [24, 40, '1'], [36, 26, '2'], [70, 74.5, '3?']],
    over: [{ id: 'f1', t: 'line', c: [30, 74.5, 98, 74.5], cls: 'green', label: '161.8% of wave 1 (T1)', lx: 98 }, { id: 'f2', t: 'line', c: [30, 104.5, 98, 104.5], cls: 'green', label: '261.8% (T2)', lx: 98 }, { id: 'inv', t: 'line', c: [4, 10, 98, 10], cls: 'red', label: 'invalidation: start of wave 1', lx: 98 }, { id: 'trig', t: 'line', c: [20, 40, 98, 40], cls: 'amber', label: 'trigger: top of wave 1', lx: 98 }],
    steps: [
      { seg: 1, cap: 'Measure <b>wave 1</b>: from 0 to 1.' }, { seg: 2, cap: '<b>Wave 2</b> ends. Now targets can be projected from its low.' },
      { show: 'trig', cap: '<b>Trigger.</b> Wave 3 is only confirmed once price closes above the top of wave 1 (amber).' },
      { show: 'f1', cap: '<b>Target 1:</b> wave 1 × 1.618, added to the end of wave 2.' },
      { show: 'f2', cap: '<b>Target 2:</b> wave 1 × 2.618. Strong wave 3s reach it.' },
      { show: 'inv', cap: '<b>Invalidation.</b> If price falls below the start of wave 1 (red), the count was wrong. These are the same trigger, target and invalidation lines you see on every WaveFolio chart.' },
      { seg: 3, cap: 'Fibonacci ratios used most: 38.2%, 50%, 61.8%, 100%, 161.8%, 261.8%, with about ±4% tolerance.' },
    ] };

  // ---------- lessons ----------
  const L = [
    { id: 'start', t: 'Start here: what a wave count is', d: null, body: `
      <p class="lead">Prices do not move in straight lines. They move in <b>waves</b>: a push, a pause, a push. A wave count gives each of those moves a label, so you can tell <b>where you are</b> in the bigger move and <b>what usually comes next</b>.</p>
      <div class="lgrid">
        <div class="lcard"><h4>Two kinds of waves</h4><p><b>Trend waves</b> move in 5 steps (1-2-3-4-5). They carry price somewhere new.</p><p><b>Corrections</b> move against the trend, usually in 3 steps (A-B-C) or in 5, 7 or 9 overlapping legs (triangles, diametrics, symmetricals). They take back part of the trend.</p></div>
        <div class="lcard"><h4>The one idea to remember</h4><p>Most of the time the market is <b>correcting</b>, not trending. Clean 5-wave trends are the exception. That is why so many counts on the site say zigzag, flat or triangle.</p></div>
        <div class="lcard"><h4>Waves inside waves</h4><p>Every wave is made of smaller waves. Wave 1 on a weekly chart is itself 5 smaller waves on a daily chart. This is why the site shows <b>daily, weekly and monthly</b> counts side by side.</p></div>
        <div class="lcard"><h4>It is about rules, not guesses</h4><p>NEoWave (Glenn Neely's method) adds strict rules to Elliott Wave: exact limits on depth, length and <b>time</b>. A pattern is only accepted if every hard rule passes. That is what the rule tables on each stock page show.</p></div>
      </div>
      <h3>The 3 numbers that matter on every count</h3>
      <ul class="ul"><li><b>Trigger</b>: the price that confirms the count. Before it is crossed, the setup is only "developing".</li><li><b>Invalidation</b>: the price that proves the count wrong. If price goes there, drop the idea.</li><li><b>Targets (T1, T2)</b>: where the next wave tends to reach, from Fibonacci ratios.</li></ul>
      <p>Wave analysis gives <b>probabilities, not certainties</b>. Always keep the primary count, one alternate, and the level that kills each.</p>`,
      quiz: ['Which is more common in markets?', ['Clean 5-wave trends', 'Corrections', 'They are equally common'], 1, 'Corrections. Most price action is corrective, which is why trends with a clear 1-2-3-4-5 are valuable when they appear.'] },
    { id: 'impulse', t: '1-2-3-4-5: the impulse', d: 'impulse', body: `
      <p class="lead">An impulse is a trend in 5 steps: <b>three pushes</b> (1, 3, 5) and <b>two pauses</b> (2, 4). Think of climbing stairs: step up, rest, bigger step up, rest, last step.</p>
      <h3>Hard rules (break one and it is not an impulse)</h3>
      <ol class="ul"><li>Wave 2 gives back <b>at most 61.8%</b> of wave 1.</li><li>Wave 3 is <b>never the shortest</b> of 1, 3 and 5.</li><li>Wave 4 <b>does not overlap</b> wave 1's price area (if it does, see Terminal).</li><li>One of 1, 3, 5 is <b>extended</b>: at least 1.618 times the next longest. No extended wave means it is not an impulse.</li><li>Wave 5 is at least <b>38.2% of wave 4</b>.</li></ol>
      <h3>Good signs (guidelines)</h3>
      <ul class="ul"><li><b>Alternation:</b> waves 2 and 4 look different: one deep and quick, the other shallow and slow, or one a zigzag and the other a flat or triangle.</li><li><b>Time:</b> wave 2 takes longer than wave 1, and wave 4 longer than wave 3 (course rule).</li><li><b>Equality:</b> the two waves that are not extended tend to be similar in size.</li><li>Wave 2 can never be a triangle. Triangles live in wave 4.</li></ul>
      <h3>What each wave feels like</h3>
      <table class="lt"><tr><th>Wave</th><th>What usually happens</th></tr><tr><td>1</td><td>Starts from a low most people ignore. Hard to tell from a bounce.</td></tr><tr><td>2</td><td>Scary pullback. Many think the old trend is back. It must hold above the start of 1.</td></tr><tr><td>3</td><td>Strongest, fastest leg. Breaks the top of wave 1. Often 1.618 to 2.618 times wave 1.</td></tr><tr><td>4</td><td>Slow, choppy, boring. Often a triangle or flat.</td></tr><tr><td>5</td><td>Last new high, often with weaker momentum. Commodities often have long fifth waves.</td></tr></table>
      <h3>What to expect after wave 5</h3>
      <ul class="ul"><li>If <b>wave 1</b> was the long one: the next fall reaches the wave 4 area and often the wave 2 area.</li><li>If <b>wave 3</b> was the long one: the fall usually ends near the wave 4 low.</li><li>If <b>wave 5</b> was the long one: expect at least 61.8% of wave 5 to be given back.</li><li>If wave 5 <b>failed</b> (did not pass wave 3): expect the whole impulse to be given back.</li></ul>`,
      quiz: ['Wave 4 dips into wave 1\'s price area. What does that tell you?', ['It is still a normal impulse', 'It may be a terminal, or a correction', 'Wave 3 is extended'], 1, 'Overlap between waves 2 and 4 is not allowed in a normal (trending) impulse. It points to a terminal (ending diagonal) or a corrective pattern.'] },
    { id: 'terminal', t: 'Terminal: the tired 5-wave ending', d: 'terminal', body: `
      <p class="lead">A terminal looks like 5 waves, but every leg is a 3-step correction and <b>wave 4 overlaps wave 1</b>. It is the market running out of energy.</p>
      <ul class="ul"><li>Appears <b>only</b> as wave 5 of an impulse, or wave C of a zigzag or flat. So it always ends something bigger.</li><li>Usually narrows into a wedge.</li><li><b>Confirmation:</b> price returns to the terminal's starting point in <b>half the time</b> the terminal took, or less (often about a quarter).</li><li>Course method: first entry when the 2-4 line breaks, second entry beyond wave 4's extreme, target the terminal's start.</li></ul>`,
      quiz: ['Where can a terminal appear?', ['As wave 3', 'As wave 5 or wave C', 'Anywhere'], 1, 'Only as wave 5 or wave C, so a terminal always ends a larger pattern.'] },
    { id: 'readb', t: 'Which correction is it? Read wave B', d: null, body: `
      <p class="lead">After the first two legs of a correction (A and B), one question sorts almost everything: <b>how long did B take, and how deep did it go?</b></p>
      <div class="tree">
        <div class="tq">Did B take <b>at least as long</b> as A?</div>
        <div class="tb"><div class="ty"><span class="pill ok">Yes</span><div class="tq">How much of A did B take back?</div><div class="tb"><div><span class="pill">61.8% or less</span><div class="tr">Zigzag</div><a href="#/learn/zigzag">Learn</a></div><div><span class="pill">61.8% or more</span><div class="tr">Flat</div><a href="#/learn/flat">Learn</a></div></div></div>
        <div class="ty"><span class="pill bad">No, B was quicker</span><div class="tq">Zigzag and flat are ruled out. Look at the leg times:</div><div class="tb"><div><span class="pill">Legs shrink, A most violent</span><div class="tr">Triangle</div><a href="#/learn/triangle">Learn</a></div><div><span class="pill">All legs similar time</span><div class="tr">Diametric</div><a href="#/learn/diametric">Learn</a></div><div><span class="pill">Similar time and price</span><div class="tr">Symmetrical</div><a href="#/learn/symmetrical">Learn</a></div></div></div></div>
      </div>
      <p>Most beginners count corrections wrong because they ignore <b>time</b>. NEoWave uses time as much as price.</p>`,
      quiz: ['B took less time than A. Which pattern is ruled out?', ['Triangle', 'Zigzag and flat', 'Diametric'], 1, 'Zigzags and flats need B to take at least as long as A. A quick B points to a triangle, diametric or symmetrical.'] },
    { id: 'zigzag', t: 'A-B-C zigzag: the sharp correction', d: 'zigzag', body: `
      <p class="lead">Drop, small bounce, drop again. Inside, it moves <b>5-3-5</b>: A and C have five small steps, B has three.</p>
      <ul class="ul"><li><b>B</b> gives back no more than 61.8% of A, and takes at least as long as A.</li><li><b>C</b> goes past the end of A. Normal C is 61.8% to 161.8% of A.</li><li>C under 61.8% of A is <b>truncated</b>: price should then recover at least 81% of the whole zigzag.</li><li>C over 161.8% of A is <b>elongated</b>: it can look like an impulse.</li><li>Confirm with the <b>0-B line</b> break and a full recovery of C, each in no more time than C took.</li></ul>
      <h3>What to expect next</h3><ul class="ul"><li>C bigger than A: usually not fully recovered, unless the whole correction ended.</li><li>C about equal to A: anything can follow.</li><li>C smaller than A: almost always fully recovered.</li></ul>`,
      quiz: ['B in a zigzag gives back 75% of A. What now?', ['Still a zigzag', 'Not a zigzag: think flat', 'It is a triangle'], 1, 'Above 61.8% is too deep for a zigzag B. If B also took at least as long as A, it is a flat.'] },
    { id: 'flat', t: 'A-B-C flat: the sideways correction', d: 'flat', body: `
      <p class="lead">A sideways correction: <b>3-3-5</b>. B climbs back most or all of A, then C drops again.</p>
      <table class="lt"><tr><th>B size (of A)</th><th>Name</th><th>Hint</th></tr><tr><td>61.8-80%</td><td>Weak B</td><td>Often a B-failure or double failure</td></tr><tr><td>81-100%</td><td>Normal B</td><td>Common flat or C-failure</td></tr><tr><td>Above 100%</td><td>Strong B</td><td>Irregular (expanded) flat or running correction</td></tr></table>
      <ul class="ul"><li><b>C-failure</b> (C short of A's end): the next move up should be strong.</li><li><b>Irregular flat</b> (B above the start, C below A): the bigger trend usually resumes.</li><li><b>Running correction</b> (C stays above A's low after a strong B): a very bullish sign in an uptrend.</li></ul>`,
      quiz: ['B goes above the start of A and C falls below A\'s end. Name?', ['Common flat', 'Irregular (expanded) flat', 'Zigzag'], 1, 'A strong B followed by a C that passes A\'s end is an irregular, or expanded, flat.'] },
    { id: 'triangle', t: 'A-B-C-D-E triangle: the coil', d: 'triangle', body: `
      <p class="lead">Five overlapping legs, each a 3-step move, usually getting smaller. Energy builds up, then releases in a <b>thrust</b>.</p>
      <ul class="ul"><li>B is 38.2% to 261.8% of A. At least 3 of B, C, D, E give back 50% or more of the leg before.</li><li>The <b>B-D line</b> must be clean. E is never the shortest leg in time.</li><li>Triangles appear in <b>wave 4, wave B or wave X</b>, never in wave 2.</li><li><b>Thrust:</b> breaks the B-D line in no more time than E took, travels 75-125% of the widest leg, and finishes in under half the triangle's time. Running triangles can thrust up to 261.8%.</li><li><b>Expanding</b> triangles grow instead of shrink (E is the largest). <b>Neutral</b> triangles have C as the biggest leg.</li></ul>`,
      quiz: ['A triangle appears where wave 2 should be. Is that allowed?', ['Yes', 'No: triangles cannot be wave 2', 'Only on weekly charts'], 1, 'A triangle in wave 2 would cap wave 3, so NEoWave does not allow it. Triangles belong in wave 4, B or X.'] },
    { id: 'diametric', t: '7 legs: the diametric', d: 'diametric', body: `
      <p class="lead">Seven legs (A to G) where <b>each leg takes about the same time</b>. Price ranges differ: widening then narrowing (bow-tie) or narrowing then widening (diamond).</p>
      <ul class="ul"><li>No Fibonacci price relationships, unlike other patterns.</li><li>Cannot be wave 1, 3 or 5 of an impulse, or wave C. It can be wave 2, 4, B or X.</li><li>Course estimate for targets: G is about A, F about B, E about C. Use as a guide only.</li><li>Tell it from a double zigzag: if A and C are 5-step moves, it is a double zigzag. If every leg is a 3-step move with similar timing, it is a diametric.</li></ul>`,
      quiz: ['What is the signature of a diametric?', ['Fibonacci ratios between legs', 'Legs of similar time', 'Wave 3 extended'], 1, 'Similar time for every leg is the signature. Diametrics do not show Fibonacci relationships.'] },
    { id: 'symmetrical', t: '9 legs: the symmetrical', d: 'symmetrical', body: `
      <p class="lead">Nine legs (A to I), all nearly the <b>same size and time</b>. Rare. A diametric whose legs become very equal can grow into one.</p>
      <ul class="ul"><li>Same-direction legs differ by only 0-10% in price and time.</li><li>The middle leg E is not the shortest.</li><li>I is no more than 161.8% of G and takes no longer than F, G and H together.</li></ul>` },
    { id: 'complex', t: 'W-X-Y: complex corrections', d: 'complex', body: `
      <p class="lead">When one correction is not enough, the market joins two or three of them with small linking moves called <b>X</b>.</p>
      <ul class="ul"><li>X is never longer in time, or more complex, than the corrections next to it. Usually 1/3 to 2/3 of them.</li><li>X normally gives back 61.8% or less of W. A larger X happens only in running corrections, mostly on weekly or monthly charts.</li><li>Maximum two X-waves (W-X-Y-X-Z). After a triple, the trend must reverse.</li><li>Early warning of an X: a zigzag or flat whose C ends exactly on its channel line, or that fails confirmation.</li></ul>` },
    { id: 'confirm', t: 'Confirmation and what to expect next', d: null, body: `
      <p class="lead">A pattern is only "done" when price proves it. NEoWave uses <b>two-stage confirmation</b>, always measured against <b>time</b>.</p>
      <table class="lt"><tr><th>Pattern</th><th>Stage 1</th><th>Stage 2</th><th>Then expect</th></tr>
        <tr><td>Impulse</td><td>Break of the 2-4 line within wave 5's time</td><td>The move back behaves as the extended wave predicts</td><td>Correction to the wave 4 area (or deeper)</td></tr>
        <tr><td>Terminal</td><td>Break of the 2-4 line</td><td>Back to the start in half its time or less</td><td>The bigger pattern is usually fully reversed</td></tr>
        <tr><td>Zigzag / flat</td><td>Break of the 0-B line within C's time</td><td>All of C recovered within C's time</td><td>The trend that came before resumes</td></tr>
        <tr><td>Triangle</td><td>Break of the B-D line within E's time</td><td>Thrust of 75-125% of the widest leg</td><td>Often the last wave of the bigger move</td></tr>
        <tr><td>Diametric</td><td>Next move bigger and faster than any same-way leg in G</td><td></td><td>If not, an X-wave is likely</td></tr></table>
      <h3>How strong was the correction? (power ratings)</h3>
      <p>Stronger corrections limit how much of them the next move gives back:</p>
      <ul class="ul"><li>Zigzag, common flat: no limit, 0-100% can be given back.</li><li>Irregular or C-failure flat, elongated patterns: at most about 90%.</li><li>Double zigzag or double flat: at most about 80%.</li><li>Triples and running corrections: only about 60-70%.</li></ul>
      <p>On WaveFolio, "<b>confirmed</b>" means stage 1 has happened, "<b>developing</b>" means the trigger is not crossed yet, and "<b>invalidated</b>" means price broke the level that kills the count.</p>` },
    { id: 'fib', t: 'Fibonacci: targets, trigger, invalidation', d: 'fib', body: `
      <p class="lead">Waves are often related by the ratios 0.382, 0.618, 1, 1.618 and 2.618. The site uses them to draw the levels you see on charts.</p>
      <ul class="ul"><li>Wave 2: up to 61.8% of wave 1. Wave 4: often near 38.2% of wave 3.</li><li>Wave 3: often 161.8% (sometimes 261.8%) of wave 1.</li><li>If wave 3 is extended, waves 1 and 5 tend to be equal.</li><li>Wave C: often 61.8%, 100% or 161.8% of A.</li><li>Ratios count if they are within about 4%.</li><li>On long charts, measure in <b>percent</b>, not points (use log scale).</li></ul>` },
    { id: 'method', t: 'Where to start counting, and the course method', d: null, body: `
      <h3>Finding point 0</h3>
      <p class="lead">Walk back from today. Point 0 is the end of the <b>last move that was fully reversed faster than it was made</b>. Do not start a count in the middle of a move that is still being slowly reversed.</p>
      <h3>Top-down</h3><p>Look at the monthly and weekly first to know the big structure, then the daily. Identify the <b>pattern</b> first, the labels second. Draw the <b>channel</b> before counting.</p>
      <h3>Same degree</h3><p>Only group waves that are similar in size: each should be at least one third of its neighbours in price and in time. Mixing big and small waves is the most common counting mistake.</p>
      <h3>Ichimoku as a counting aid</h3><p>A swing away from the cloud is one wave, the swing back toward it is the next. Above the cloud and both lines: buyers in control. It is a helper, never a rule.</p>
      <h3>Entries (course method)</h3><ul class="ul"><li>Wait for the trigger: a break, a retest that holds, then a higher high and higher low.</li><li>Stop beyond the last swing or the invalidation level.</li><li>Enter part at stage 1 confirmation, add at stage 2. Book about half at the first target.</li><li>After big events (results, budget), wait for the dust to settle before reading the pattern.</li></ul>
      <h3>Common mistakes</h3><ul class="ul"><li>Forcing a 5-wave count where there is no extended wave or no alternation.</li><li>Calling zigzag or flat when B was quicker than A.</li><li>Putting a triangle in wave 2.</li><li>Using points instead of percent on long charts.</li><li>Letting a news gap override the structure.</li></ul>` },
    { id: 'site', t: 'How to read WaveFolio', d: null, body: `
      <p class="lead">What every label on the site means.</p>
      <table class="lt"><tr><th>Badge</th><th>Meaning</th></tr>
        <tr><td><span class="wbx">C</span></td><td>A correction (zigzag or flat) is complete. The next move should go the other way.</td></tr>
        <tr><td><span class="wbx">C✓</span></td><td>Correction complete and confirmed (0-B line broken). This is the setup that beat random entries in the backtest.</td></tr>
        <tr><td><span class="wbx">2</span> / <span class="wbx">2→3</span></td><td>In wave 2. "2→3" means wave 2 is deep and long enough that wave 3 could start.</td></tr>
        <tr><td><span class="wbx">3</span>, <span class="wbx">4</span>, <span class="wbx">5</span></td><td>That wave of an impulse is in progress.</td></tr>
        <tr><td><span class="wbx">5✓</span></td><td>A 5-wave impulse looks complete. Expect a correction.</td></tr>
        <tr><td><span class="wbx">Tri</span> / <span class="wbx">Dia</span></td><td>Triangle or diametric. After a triangle, watch for the thrust.</td></tr>
        <tr><td>▲ ▼ ◆</td><td>Bullish, bearish or sideways reading on that chart.</td></tr></table>
      <h3>D, W, M</h3><p>Daily, weekly and monthly counts. When all three point the same way, the timeframes are <b>aligned</b>, which is the strongest situation.</p>
      <h3>Research verdicts</h3><ul class="ul"><li><b>Confirmed bullish structure:</b> a confirmed count with acceptable confidence and valid levels.</li><li><b>Bullish setup developing:</b> bullish counts, but the trigger is not crossed yet.</li><li><b>Watch for confirmation:</b> a possible setup that needs price to prove it.</li><li><b>Neutral / Bearish risk:</b> no edge, or counts pointing down.</li></ul>
      <h3>Confidence</h3><p>A rule-based grade (High, Medium, Low) from how many guidelines the count meets. It is not a probability of profit.</p>
      <p class="note warn">Wave counts are made by an algorithm and are not reviewed by an analyst. Use them as a starting point for your own reading, not as a buy or sell call.</p>` },
  ];

  // ---------- page ----------
  let stopAnim = null;
  function render(app, h) {
    if (stopAnim) { stopAnim(); stopAnim = null; }
    SND.hush(); SND.musicOff();
    const id = (h.split('/')[1] || '').trim();
    const i = L.findIndex((x) => x.id === id);
    if (i < 0) {
      document.title = 'Learn NEoWave · WaveFolio';
      app.innerHTML = `<div class="learn">
        <div class="lhero"><h1>Learn NEoWave</h1><p>What the words and wave labels on this site mean, in plain language. Pick a task, look up a word, or take the lessons in order: they have diagrams you can step through and a voice that explains each step.</p></div>
        ${window.WFGuide ? window.WFGuide.tasks() + window.WFGuide.success() + window.WFGuide.glossary() + '<h2>Wave lessons</h2>' : ''}
        <div class="lmap">${L.map((x, k) => `<a class="lmc" href="#/learn/${x.id}"><span class="ln">${k + 1}</span><span><b>${x.t}</b>${x.d ? '<em>▶ animated diagram</em>' : ''}</span></a>`).join('')}</div>
        <div class="card lcheat"><h3>Cheat sheet</h3><div class="lgrid">
          <div><b>Impulse 1-5</b><br>2 ≤ 61.8% of 1 · 3 never shortest · 4 no overlap with 1 · one wave extended</div>
          <div><b>Zigzag 5-3-5</b><br>B ≤ 61.8% of A · B time ≥ A time · C past A</div>
          <div><b>Flat 3-3-5</b><br>B ≥ 61.8% of A · B time ≥ A time · C ≥ 38.2% of A</div>
          <div><b>Triangle A-E</b><br>5 overlapping legs · clean B-D line · thrust 75-125% of widest leg</div>
          <div><b>Diametric 7 legs</b><br>all legs similar time · no Fibonacci</div>
          <div><b>Quick B?</b><br>B faster than A rules out zigzag and flat</div></div></div>
        <p class="dim small">Based on Glenn Neely's NEoWave method (<i>Mastering Elliott Wave</i>) and the course method used by this site's rule engine. Educational only, not investment advice.</p></div>`;
      if (window.WFGuide) window.WFGuide.bind(app);
      return;
    }
    const x = L[i], prev = L[i - 1], next = L[i + 1];
    document.title = x.t + ' · Learn · WaveFolio';
    app.innerHTML = `<div class="learn">
      <nav class="lcrumb"><a href="#/learn">Learn</a> <span class="dim">/ Lesson ${i + 1} of ${L.length}</span></nav>
      <h1>${x.t}</h1>
      <div class="llisten"><button class="btn sm lread"${SND.canSpeak ? '' : ' disabled title="Your browser has no speech voice"'}>🎧 Listen to this lesson</button><span class="dim small">${SND.canSpeak ? 'A voice reads the lesson aloud. Diagrams narrate each step when you press Play.' : 'Audio needs a browser with speech voices (Chrome, Safari, Edge).'}</span></div>
      ${x.d ? '<div class="card lwrap" id="lw"></div>' : ''}
      <div class="lbody">${x.body}</div>
      ${x.quiz ? `<div class="card lquiz"><h3>Check yourself</h3><p><b>${x.quiz[0]}</b></p><div class="lopts">${x.quiz[1].map((o, k) => `<button class="chip" data-k="${k}">${o}</button>`).join('')}</div><p class="lans" hidden></p></div>` : ''}
      <div class="lnav">${prev ? `<a class="btn" href="#/learn/${prev.id}">‹ ${prev.t}</a>` : '<span></span>'}${next ? `<a class="btn" href="#/learn/${next.id}">${next.t} ›</a>` : `<a class="btn" href="#/">Go to the screener ›</a>`}</div>
    </div>`;
    if (x.d) stopAnim = mountDiagram($('#lw'), D[x.d]);
    const rb = $('.lread');
    let reading = false;
    const endRead = () => { reading = false; rb.textContent = '🎧 Listen to this lesson'; SND.musicOff(); };
    rb && rb.addEventListener('click', () => {
      if (reading) { SND.hush(); endRead(); return; }
      if (stopAnim) stopAnim();
      if (!SND.st.voice) { SND.st.voice = true; try { localStorage.setItem('wf_voice', '1'); } catch (e) { /* ignore */ } $$('.lsv').forEach((b) => { b.classList.add('on'); b.textContent = '🔊 Narration on'; }); }
      reading = true; rb.textContent = '■ Stop listening'; SND.musicOn();
      SND.say(x.t + '. ' + $('.lbody').innerHTML, 1, endRead);
    });
    if (x.quiz) $$('.lopts .chip').forEach((b) => b.addEventListener('click', () => {
      const right = +b.dataset.k === x.quiz[2];
      $$('.lopts .chip').forEach((c) => { c.classList.toggle('on', +c.dataset.k === x.quiz[2]); c.classList.toggle('wrong', c === b && !right); });
      const a = $('.lans'); a.hidden = false; a.innerHTML = (right ? '<span class="ok">✓ Right.</span> ' : '<span class="bad">✗ Not quite.</span> ') + x.quiz[3];
    }));
  }
  // map a pattern name from the engine to a lesson
  function lessonFor(name) {
    const n = String(name || '').toLowerCase();
    return /terminal/.test(n) ? 'terminal' : /triangle/.test(n) ? 'triangle' : /diametric/.test(n) ? 'diametric' : /symmetr/.test(n) ? 'symmetrical' : /flat/.test(n) ? 'flat' : /zigzag/.test(n) ? 'zigzag' : /double|triple|complex|x-wave/.test(n) ? 'complex' : /impulse|wave \d/.test(n) ? 'impulse' : 'start';
  }
  // leaving the Learn pages silences everything
  window.addEventListener('hashchange', () => { if (!/^#\/learn/.test(location.hash)) { if (stopAnim) { stopAnim(); stopAnim = null; } SND.hush(); SND.musicOff(); } });
  window.WFLearn = { render, lessonFor, lessons: L.map((x) => x.id) };
})();
