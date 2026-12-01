// ================================================================
//  LETTER GRID — PewPlay
//  @bg #1c2430
//  @accent #f0a43a
//  @files art.js dict.js
//  Dadi con le lettere in un vassoio: si trascina il dito tra lettere
//  vicine (anche in diagonale) per comporre parole. Tre minuti, griglia
//  4×4 o 5×5; alla fine si vedono le parole più lunghe che c'erano.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;
  const GAME_ID = 'letter-grid';
  const D = window.DICT;
  // dadi classici del gioco di parole 4×4 (lettere per faccia; Q vale "QU")
  const DICE4 = ['AAEEGN', 'ABBJOO', 'ACHOPS', 'AFFKPS', 'AOOTTW', 'CIMOTU', 'DEILRX', 'DELRVY', 'DISTTY', 'EEGHNW', 'EEINSU', 'EHRTVW', 'EIOSST', 'ELRTTY', 'HIMNQU', 'HLNNRZ'];
  const DICE5 = ['AAAFRS', 'AAEEEE', 'AAFIRS', 'ADENNN', 'AEEEEM', 'AEEGMU', 'AEGMNN', 'AFIRSY', 'BJKQXZ', 'CCENST', 'CEIILT', 'CEILPT', 'CEIPST', 'DDHNOT', 'DHHLOR', 'DHLNOR', 'DHLNOR', 'EIIITT', 'EMOTTT', 'ENSSSU', 'FIPRSY', 'GORRVW', 'IPRRRY', 'NOOTUW', 'OOOTTU'];
  const TIMES = [120, 180, 0];

  let size = 0, timeOpt = 1, frozen = false, auto = false;
  let G = null, geo = {};
  let prefixes = null;

  function buildPrefixes() {
    if (prefixes) return;
    prefixes = new Set();
    for (const w of D.core) if (w.length <= 12) for (let i = 1; i < w.length; i++) prefixes.add(w.slice(0, i));
  }
  function roll() {
    const dice = PP.shuffle((size ? DICE5 : DICE4).slice());
    return dice.map(d => { const f = d[Math.floor(Math.random() * 6)]; return { ch: f === 'Q' ? 'qu' : f.toLowerCase(), rot: rand(-0.12, 0.12), turn: Math.floor(Math.random() * 4) }; });
  }
  function solve(grid, n) {
    buildPrefixes();
    const found = new Set(), used = new Array(n * n).fill(false);
    const dfs = (i, s) => {
      s += grid[i].ch; if (s.length > 12) return;
      if (s.length >= 3 && D.isCore(s)) found.add(s);
      if (!prefixes.has(s)) return;
      used[i] = true;
      const r = Math.floor(i / n), c = i % n;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc; if ((dr || dc) && rr >= 0 && cc >= 0 && rr < n && cc < n && !used[rr * n + cc]) dfs(rr * n + cc, s); }
      used[i] = false;
    };
    for (let i = 0; i < n * n; i++) dfs(i, '');
    return [...found].sort((a, b) => b.length - a.length || a.localeCompare(b));
  }
  function newGame() {
    const n = size ? 5 : 4;
    let grid, all;
    for (let k = 0; k < 8; k++) { grid = roll(); all = solve(grid, n); if (all.length >= (size ? 60 : 30)) break; }
    G = { n, grid, all, found: [], path: [], score: 0, time: TIMES[timeOpt], over: false, msg: '', msgT: 0, flash: null, shakeT: 0 };
  }
  function prep() { newGame(); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }
  const POINTS = l => (l <= 4 ? 1 : l === 5 ? 2 : l === 6 ? 3 : l === 7 ? 5 : 11);

  const word = () => G.path.map(i => G.grid[i].ch).join('');
  function say(t, c) { G.msg = t; G.msgT = 1.1; G.msgCol = c; }
  function submit() {
    const w = word(), path = G.path.slice(); G.path = [];
    if (w.length < 3) return;
    if (G.found.includes(w)) { say('Already found', '#ffd0a8'); G.flash = { path, ok: false, t: 0.4 }; sfx.tone(220, 0.1, 'square', 0.05); return; }
    if (!D.has(w)) { say(`${w.toUpperCase()}?`, '#ffb0a0'); G.flash = { path, ok: false, t: 0.4 }; G.shakeT = 0.3; sfx.tone(160, 0.2, 'sawtooth', 0.06); return; }
    G.found.unshift(w); const p = POINTS(w.length); G.score += p;
    say(`${w.toUpperCase()}  +${p}`, w.length >= 6 ? '#ffe08a' : '#c8f0a0'); G.flash = { path, ok: true, t: 0.45 };
    sfx.tone(600 + w.length * 60, 0.1, 'triangle', 0.1); if (w.length >= 6) sfx.win();
  }
  function finish() {
    if (G.over) return;
    G.over = true; G.path = [];
    const k = `best${size}${timeOpt}`, best = store.get(k, 0), rec = G.score > best; if (rec) store.set(k, G.score);
    PP.game.overDelay = 300; sfx.lose();
    const missed = G.all.filter(w => !G.found.includes(w)).slice(0, 5).map(w => w.toUpperCase()).join(', ');
    const pct = Math.round(G.found.filter(w => G.all.includes(w)).length / Math.max(1, G.all.length) * 100);
    PP.result({ title: rec ? 'New high score!' : 'Time’s up!', score: G.score, label: 'points', record: rec && best > 0, best: Math.max(best, G.score), stats: [{ label: 'Words', value: G.found.length }, { label: 'Of the grid', value: `${pct}%` }], text: missed ? `Longest words you missed: ${missed}` : 'You found every word in the grid!' });
  }

  function update(dt) {
    if (!G) return;
    G.msgT -= dt; G.shakeT = Math.max(0, G.shakeT - dt); if (G.flash) { G.flash.t -= dt; if (G.flash.t <= 0) G.flash = null; }
    if (frozen || G.over) return;
    if (G.time > 0 || TIMES[timeOpt] === 0) { if (TIMES[timeOpt]) { G.time -= dt; if (G.time <= 0) { G.time = 0; finish(); } } }
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, land = W > H * 1.1, n = G.n;
    const box = land ? Math.min(H - 110, W * 0.55) : Math.min(W - 24, H * 0.56);
    const bx = land ? Math.max(20, W * 0.34 - box / 2) : (W - box) / 2, by = land ? 80 + (H - 100 - box) / 2 : 116;
    const cell = (box - 28) / n;
    geo = { W, H, land, box, bx, by, cell, n, list: land ? { x: bx + box + 30, y: 80, w: W - (bx + box + 30) - 16, h: H - 100 } : { x: 12, y: by + box + 14, w: W - 24, h: H - (by + box + 14) - 10 } };
  }
  const cellCenter = i => ({ x: geo.bx + 14 + (i % geo.n + 0.5) * geo.cell, y: geo.by + 14 + (Math.floor(i / geo.n) + 0.5) * geo.cell });
  function tray(ctx) {
    const { bx, by, box } = geo;
    // vassoio di plastica arancione con alveoli
    A.shadow(ctx, bx + box / 2 + 6, by + box / 2 + 10, box * 0.55, box * 0.55, 0.5);
    const g = ctx.createLinearGradient(bx, by, bx + box, by + box); g.addColorStop(0, '#f6a94a'); g.addColorStop(1, '#c66a14');
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(bx, by, box, box, 22); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(bx + 2, by + 2, box - 4, box - 4, 20); ctx.stroke();
    for (let i = 0; i < geo.n * geo.n; i++) {
      const c = cellCenter(i), s = geo.cell * 0.9;
      const hg = ctx.createRadialGradient(c.x, c.y, s * 0.2, c.x, c.y, s * 0.7); hg.addColorStop(0, '#8a4a0c'); hg.addColorStop(1, '#b8640e');
      ctx.fillStyle = hg; ctx.beginPath(); ctx.roundRect(c.x - s / 2, c.y - s / 2, s, s, s * 0.18); ctx.fill();
    }
  }
  function dieSprite(ch, turn) {
    return (c, S) => {
      const r = S * 0.16, m = S * 0.04;
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.roundRect(m + S * 0.03, m + S * 0.05, S - m * 2, S - m * 2, r); c.fill();
      // faccia superiore e smussi laterali
      const g = c.createLinearGradient(0, 0, 0, S); g.addColorStop(0, '#fffdf6'); g.addColorStop(1, '#d9d2c2');
      c.fillStyle = g; c.beginPath(); c.roundRect(m, m, S - m * 2, S - m * 2, r); c.fill();
      const f = c.createRadialGradient(S * 0.45, S * 0.42, S * 0.1, S / 2, S / 2, S * 0.48); f.addColorStop(0, '#fbf8ee'); f.addColorStop(0.75, '#f0ebdd'); f.addColorStop(1, '#ddd5c2');
      c.fillStyle = f; c.beginPath(); c.roundRect(S * 0.12, S * 0.12, S * 0.76, S * 0.76, S * 0.2); c.fill();
      c.save(); c.translate(S / 2, S / 2); c.rotate(turn * Math.PI / 2 * 0); // lettere sempre leggibili
      c.font = `800 ${ch.length > 1 ? S * 0.38 : S * 0.5}px ${PP.FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      const t = ch === 'qu' ? 'Qu' : ch.toUpperCase();
      c.fillStyle = 'rgba(255,255,255,.8)'; c.fillText(t, 0, S * 0.03 + 1);
      c.fillStyle = '#1c2a4a'; c.fillText(t, 0, S * 0.03);
      c.restore();
    };
  }
  function drawDie(ctx, i, sel, flash) {
    const d = G.grid[i], c = cellCenter(i), S = Math.round(geo.cell * 0.86), lift = sel ? 3 : 0;
    ctx.save(); ctx.translate(c.x, c.y - lift); ctx.rotate(d.rot);
    ctx.drawImage(A.sprite(`die_${d.ch}_${S}`, S, S, dieSprite(d.ch, d.turn)), -S / 2, -S / 2, S, S);
    if (sel || flash) { ctx.fillStyle = flash ? (flash === 'ok' ? 'rgba(90,200,110,.4)' : 'rgba(230,70,60,.4)') : 'rgba(255,190,70,.38)'; ctx.beginPath(); ctx.roundRect(-S / 2 + S * 0.06, -S / 2 + S * 0.06, S * 0.88, S * 0.88, S * 0.16); ctx.fill(); }
    ctx.restore();
  }
  function wordList(ctx) {
    const L = geo.list;
    if (L.h < 40) return;
    ctx.fillStyle = 'rgba(10,14,20,.45)'; ctx.beginPath(); ctx.roundRect(L.x, L.y, L.w, L.h, 12); ctx.fill();
    const mine = G.found.filter(w => G.all.includes(w)).length;
    PP.text(`${G.found.length} words · ${mine}/${G.all.length} in this grid`, L.x + 12, L.y + 18, 12, 'rgba(255,255,255,.7)', 'left', 800);
    const colW = 104, cols = Math.max(1, Math.floor((L.w - 12) / colW)), rows = Math.max(1, Math.floor((L.h - 40) / 20));
    G.found.slice(0, cols * rows).forEach((w, k) => { const c = Math.floor(k / rows), r = k % rows; PP.text(w.toUpperCase(), L.x + 12 + c * colW, L.y + 42 + r * 20, 14, w.length >= 6 ? '#ffd86a' : '#fff', 'left', 800); });
  }
  function draw(ctx, W, H) {
    if (!G) prep();
    layout();
    ctx.fillStyle = '#1c2430'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = A.pat(ctx, 'wood', { color: '#3a2a20', scale: 0.9, rings: 0.2 }); ctx.fillRect(0, 0, W, H);
    A.vignette(ctx, W, H, 0.7);
    ctx.save(); if (G.shakeT > 0) ctx.translate(Math.sin(G.shakeT * 70) * 5 * G.shakeT, 0);
    tray(ctx);
    const fl = G.flash;
    const pth = G.path.length ? G.path : fl ? fl.path : [];
    if (pth.length > 1) {
      ctx.strokeStyle = G.path.length ? 'rgba(255,170,60,.95)' : fl.ok ? 'rgba(80,190,100,.95)' : 'rgba(220,70,60,.95)'; ctx.lineWidth = geo.cell * 0.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); pth.forEach((i, k) => { const c = cellCenter(i); k ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y); }); ctx.stroke();
    }
    for (let i = 0; i < G.n * G.n; i++) drawDie(ctx, i, G.path.includes(i), fl && fl.path.includes(i) ? (fl.ok ? 'ok' : 'no') : null);
    ctx.restore();
    wordList(ctx);
    // parola corrente, punti e tempo
    const cw = word();
    const topY = geo.land ? 34 : 70;
    if (cw) PP.text(cw.toUpperCase(), geo.bx + geo.box / 2, geo.by - 22, 26, cw.length >= 3 && D.has(cw) && !G.found.includes(cw) ? '#9ef0a8' : '#fff', 'center', 900);
    else if (G.msgT > 0) { ctx.globalAlpha = clamp(G.msgT * 2, 0, 1); PP.text(G.msg, geo.bx + geo.box / 2, geo.by - 22, 22, G.msgCol, 'center', 900); ctx.globalAlpha = 1; }
    PP.text(`${G.score}`, 16, 28, 26, '#ffd86a', 'left', 900); PP.text('points', 16, 50, 11, 'rgba(255,255,255,.55)', 'left', 800);
    if (TIMES[timeOpt]) { const m = Math.floor(G.time / 60), s = Math.floor(G.time % 60); PP.text(`${m}:${String(s).padStart(2, '0')}`, W / 2, 30, 24, G.time < 15 ? '#ff8a7a' : '#fff', 'center', 900); }
    else { const r = A.button(ctx, W / 2 - 60, 12, 120, 38, 'Finish', { primary: true, color: '#f0a43a' }); G.finishBtn = r; }
    void topY;
    if (!G.found.length && !G.path.length && !frozen) PP.text('Drag across neighbouring letters to make words', W / 2, H - 14, 13, 'rgba(255,255,255,.8)', 'center', 750);
  }

  // ── INPUT ───────────────────────────────────────
  function cellAt(p, strict) {
    const c = Math.floor((p.x - geo.bx - 14) / geo.cell), r = Math.floor((p.y - geo.by - 14) / geo.cell);
    if (c < 0 || r < 0 || c >= G.n || r >= G.n) return -1;
    const i = r * G.n + c, cc = cellCenter(i);
    // durante il trascinamento serve stare vicino al centro, così le diagonali funzionano
    if (strict && Math.hypot(p.x - cc.x, p.y - cc.y) > geo.cell * 0.42) return -1;
    return i;
  }
  const adj = (a, b) => Math.abs(a % G.n - b % G.n) <= 1 && Math.abs(Math.floor(a / G.n) - Math.floor(b / G.n)) <= 1;
  let dragging = false;
  function pointerDown(p) {
    if (!G || G.over || frozen) return;
    if (G.finishBtn && A.hit(p, G.finishBtn) && !TIMES[timeOpt]) return finish();
    const i = cellAt(p, false); if (i < 0) return;
    G.path = [i]; dragging = true; sfx.tone(500, 0.03, 'triangle', 0.05);
  }
  function pointerMove(p) {
    if (!dragging || !G || G.over) return;
    const i = cellAt(p, true); if (i < 0) return;
    const last = G.path[G.path.length - 1];
    if (i === last) return;
    if (G.path.length > 1 && i === G.path[G.path.length - 2]) { G.path.pop(); return; }
    if (!G.path.includes(i) && adj(i, last)) { G.path.push(i); sfx.tone(500 + G.path.length * 50, 0.03, 'triangle', 0.05); }
  }
  function pointerUp() { if (!dragging) return; dragging = false; if (G && !G.over) submit(); }
  function keyDown(code) {
    if (!G || G.over || frozen) return;
    if (/^Key[A-Z]$/.test(code)) {
      // digitazione: cerca un percorso valido per le lettere scritte
      const typed = (G.typed || '') + code.slice(3).toLowerCase(); const p = findPath(typed);
      if (p) { G.typed = typed; G.path = p; } else sfx.tone(180, 0.05, 'square', 0.04);
    } else if (code === 'Backspace') { G.typed = (G.typed || '').slice(0, -1); G.path = findPath(G.typed) || []; }
    else if (code === 'Enter') { G.typed = ''; submit(); }
    else if (code === 'Escape') { G.typed = ''; G.path = []; }
  }
  function findPath(s) {
    if (!s) return [];
    const n = G.n, used = new Array(n * n).fill(false);
    const go = (i, k, path) => {
      const ch = G.grid[i].ch; if (s.slice(k, k + ch.length) !== ch) return null;
      const np = path.concat(i), nk = k + ch.length; if (nk === s.length) return np;
      used[i] = true;
      for (let j = 0; j < n * n; j++) if (!used[j] && adj(i, j)) { const r = go(j, nk, np); if (r) { used[i] = false; return r; } }
      used[i] = false; return null;
    };
    for (let i = 0; i < n * n; i++) { const r = go(i, 0, []); if (r) return r; }
    return null;
  }

  function demo(n) {
    size = n === 2 ? 1 : 0; timeOpt = 1; start(); frozen = true;
    const grids = { 1: 'stareplonidhmcug', 2: 'traincolesmaphdgrintbuksy', 3: 'hearwintsolpdcmb' };
    const s = grids[n], nn = size ? 5 : 4;
    G.grid = s.split('').map(ch => ({ ch, rot: rand(-0.1, 0.1), turn: 0 })); G.all = solve(G.grid, nn);
    const friendly = new Set(D.common.concat('star stare rate tear rest pole line lion hold coin mice rain train coil tail mail lamp maps snap rose tore horn worn swim stew stone tone note pond song ring sing word wind bird hint card'.split(' ')));
    const nice = G.all.filter(w => friendly.has(w));
    G.found = nice.slice(-(n === 1 ? 12 : n === 2 ? 20 : 8)).reverse();
    G.score = G.found.reduce((t, w) => t + POINTS(w.length), 0); G.time = [0, 97, 44, 151][n];
    const target = nice.find(w => w.length >= 5 && !G.found.includes(w)) || nice[0];
    if (n === 1 || n === 3) { const p = findPath(target); if (p) G.path = p.slice(0, n === 1 ? p.length : p.length - 1); }
    if (n === 2) { const w = nice[0], p = findPath(w); if (p) { G.flash = { path: p, ok: true, t: 99 }; G.msg = `${w.toUpperCase()}  +${POINTS(w.length)}`; G.msgT = 99; G.msgCol = '#ffe08a'; } }
  }
  function icon(c, S) {
    const g = c.createLinearGradient(0, 0, S, S); g.addColorStop(0, '#f6a94a'); g.addColorStop(1, '#c66a14'); c.fillStyle = g; c.fillRect(0, 0, S, S);
    const s = Math.round(S * 0.44);
    ['w', 'o', 'r', 'd'].forEach((ch, i) => { const x = (i % 2) * S * 0.5 + S * 0.04, y = Math.floor(i / 2) * S * 0.5 + S * 0.04; c.drawImage(A.sprite(`die_${ch}_${s}`, s, s, dieSprite(ch, 0)), x, y, s, s); });
  }

  PP.run({
    id: GAME_ID,
    title: 'Letter Grid',
    intro: 'Shake the letter dice, then drag across neighbouring letters, diagonals included, to spell words.\nLonger words score much more.',
    stats: () => [{ label: 'Best', value: store.get(`best${size}${timeOpt}`, 0), hi: true }, { label: 'Games', value: store.get('played', 0) }],
    choices: () => [
      { label: 'Grid', style: 'cards', value: size, onChange: i => { size = i; PP.showMain(); }, options: [{ label: '4 × 4', desc: 'The classic sixteen dice' }, { label: '5 × 5', desc: 'Twenty-five dice, room for long words' }] },
      { label: 'Time', options: ['2 min', '3 min', 'Untimed'], value: timeOpt, onChange: i => { timeOpt = i; PP.showMain(); } },
    ],
    playLabel: 'Shake the dice',
    pauseText: () => `${G.found.length} words · ${G.score} points`,
    init() { size = store.get('size', 0); timeOpt = store.get('time', 1); },
    start() { auto = false; frozen = false; store.set('size', size); store.set('time', timeOpt); start(); },
    update, draw, pointerDown, pointerMove, pointerUp, keyDown, demo, icon,
  });
})();
