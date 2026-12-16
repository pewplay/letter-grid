// Letter Grid — PewPlay
// A tray of letter dice: drag across neighbouring letters (diagonals too) to spell words.
// Solo (4×4 or 5×5, 2 min / 3 min / no clock) and challenges on the same grid:
// against the computer, two players taking turns on one device, or online.
// Plain script (no modules): works by opening index.html directly.
(function () {
  'use strict';

  const GAME_ID = 'letter-grid';
  const D = window.DICT;
  // dadi PewPlay: sei facce ciascuno, vocali e consonanti frequenti ben distribuite ("Q" vale "Qu")
  const DICE4 = ['AEINST', 'EEIORT', 'AEHLNR', 'EIOSTD', 'AAEMNP', 'EEILRS', 'OOTUWN', 'ACEHST', 'DEILRY', 'EGINOU', 'BEFLOR', 'AIKMOT', 'CDENOS', 'EHIPRW', 'GLUYBV', 'ACFJKQ'];
  const DICE5 = DICE4.concat(['AEIOUE', 'EENSTR', 'AIOLNT', 'EDHRSA', 'CEIMPT', 'OUNRSL', 'AEGIRT', 'EIOSHY', 'ABDEKZ']);
  const TIMES = [120, 180, 0];
  const TIME_NAMES = ['2 min', '3 min', 'untimed'];
  const DUEL_TIME = 120;
  const LEVELS = ['Easy', 'Normal', 'Hard'];
  const CPU_SHARE = [0.16, 0.3, 0.5];     // parte delle parole della griglia che il computer trova in 2 minuti
  const CPU_MAXLEN = [5, 7, 16];          // lunghezza massima delle parole del computer
  const POINTS = l => (l <= 4 ? 1 : l === 5 ? 2 : l === 6 ? 3 : l === 7 ? 5 : 11);

  // ── colori (chiaro / scuro, come il sito) ───────────────
  const THEMES = {
    dark: {
      bg: '#0a0a0f', text: '#f2f2f7', muted: '#a1a1b3', panel: '#14141d', line: '#252532',
      tray: '#b8732a', die: '#f6efe0', dieText: '#1c2240', sel: '#6a4af0', selText: '#ffffff', path: 'rgba(150,128,255,.75)',
      ok: '#157a43', bad: '#c0392b', good: '#5fd68f', warn: '#ff8a7a', long: '#b4a4ff', you: '#b4a4ff', rival: '#4fd1c5',
    },
    light: {
      bg: '#f7f7fa', text: '#161622', muted: '#5f5f73', panel: '#ffffff', line: '#e2e1e8',
      tray: '#f2a541', die: '#fffaf0', dieText: '#1c2240', sel: '#6a4af0', selText: '#ffffff', path: 'rgba(106,74,240,.55)',
      ok: '#157a43', bad: '#c0392b', good: '#157a43', warn: '#b42318', long: '#5b3bd9', you: '#5b3bd9', rival: '#0b7268',
    },
  };
  let COL = THEMES.dark;
  function applyTheme() {
    const t = (window.PewPlayTheme && window.PewPlayTheme.get()) || 'dark';
    COL = THEMES[t] || THEMES.dark;
  }
  applyTheme();
  window.addEventListener('pewplay-theme', applyTheme);

  const store = {
    get(k, d) { try { const v = localStorage.getItem(GAME_ID + ':' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v)); } catch (e) { /* blocked */ } },
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ── DOM ───────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const overlay = $('overlay'), ovTitle = $('ov-title'), ovText = $('ov-text');
  const ovPrimary = $('ov-primary'), ovSecondary = $('ov-secondary'), ovThird = $('ov-third');
  const startEl = $('start'), recordEl = $('record');
  const btnPause = $('btn-pause'), btnSound = $('btn-sound'), btnFinish = $('btn-finish');
  const segBtns = Array.from(document.querySelectorAll('.seg-btn'));

  // ── stato ─────────────────────────────────────────
  let W = 0, H = 0, dpr = 1;
  let mode = 'solo';               // solo | cpu | duo | online
  let state = 'menu';              // menu | playing | paused | pass | waiting | over
  let size = store.get('size', 0), timeOpt = store.get('time', 0), level = store.get('level', 1);
  let soundOn = store.get('sound', true);
  let G = null;
  let ovActions = {}, ovShownAt = 0;
  let room = null, net = null;
  let last = 0;

  // ── suoni ─────────────────────────────────────────
  let actx = null;
  function audio() {
    if (!soundOn) return null;
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { actx = new AC(); } catch (e) { return null; }
    }
    if (actx.state === 'suspended') actx.resume();
    return actx;
  }
  function tone(f, dur, type, vol, delay) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + (delay || 0);
    const o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.1, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  const sfx = {
    pick(k) { tone(480 + k * 45, 0.04, 'triangle', 0.05); },
    word(l) { tone(600 + l * 60, 0.1, 'triangle', 0.1); if (l >= 6) tone(900 + l * 60, 0.14, 'triangle', 0.08, 0.08); },
    bad() { tone(170, 0.16, 'sawtooth', 0.05); },
    dup() { tone(240, 0.08, 'square', 0.04); },
    rival() { tone(330, 0.05, 'sine', 0.035); },
    tick() { tone(880, 0.05, 'sine', 0.05); },
    go() { tone(660, 0.08, 'triangle', 0.08); tone(990, 0.12, 'triangle', 0.08, 0.08); },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.25, 'triangle', 0.11, i * 0.1)); },
    lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.3, 'sine', 0.09, i * 0.13)); },
    end() { [660, 523].forEach((f, i) => tone(f, 0.2, 'triangle', 0.09, i * 0.12)); },
    click() { tone(660, 0.04, 'sine', 0.05); },
  };

  // ── griglia: dadi con seme, soluzioni ─────────────
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let prefixes = null;
  function buildPrefixes() {
    if (prefixes) return;
    prefixes = new Set();
    for (const w of D.core) if (w.length <= 16) for (let i = 1; i < w.length; i++) prefixes.add(w.slice(0, i));
  }
  const adjN = (a, b, n) => a !== b && Math.abs(a % n - b % n) <= 1 && Math.abs(Math.floor(a / n) - Math.floor(b / n)) <= 1;
  function solve(grid, n) {
    buildPrefixes();
    const found = new Set(), used = new Array(n * n).fill(false);
    const dfs = (i, s) => {
      s += grid[i];
      if (s.length >= 3 && D.isCore(s)) found.add(s);
      if (!prefixes.has(s)) return;
      used[i] = true;
      const r = Math.floor(i / n), c = i % n;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if ((dr || dc) && rr >= 0 && cc >= 0 && rr < n && cc < n && !used[rr * n + cc]) dfs(rr * n + cc, s);
      }
      used[i] = false;
    };
    for (let i = 0; i < n * n; i++) dfs(i, '');
    return [...found].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  }
  // stessa griglia per lo stesso seme (online e "2 players")
  function makeGrid(n, seed, want) {
    const r = rng(seed);
    let best = null;
    for (let k = 0; k < 14; k++) {
      const dice = (n === 5 ? DICE5 : DICE4).slice();
      for (let i = dice.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = dice[i]; dice[i] = dice[j]; dice[j] = t; }
      const grid = dice.map(d => { const f = d[Math.floor(r() * 6)]; return f === 'Q' ? 'qu' : f.toLowerCase(); });
      const all = solve(grid, n);
      if (!best || all.length > best.all.length) best = { grid, all };
      if (all.length >= want) break;
    }
    return best;
  }
  const newSeed = () => (Math.random() * 4294967296) >>> 0;

  // ── partita ───────────────────────────────────────
  function names() {
    if (mode === 'cpu') return ['You', 'CPU'];
    if (mode === 'duo') return ['Player 1', 'Player 2'];
    if (mode === 'online') return ['You', 'Rival'];
    return ['You'];
  }
  function newGame(seed) {
    const duel = mode !== 'solo';
    const n = duel || !size ? 4 : 5;
    const g = makeGrid(n, seed, duel ? 40 : n === 5 ? 70 : 32);
    const limit = duel ? DUEL_TIME : TIMES[timeOpt];
    G = {
      n, seed, grid: g.grid, all: g.all, allSet: new Set(g.all),
      limit, time: limit, elapsed: 0, endAt: 0,
      players: names().map(name => ({ name, found: [], score: 0 })), turn: 0,
      path: [], typed: '', tap: false, msg: '', msgT: 0, msgCol: '', flash: null, shake: 0,
      count: duel ? 3 : 0, countShown: 4, cpu: null,
    };
    if (mode === 'cpu') setupCpu();
    const sr = document.getElementById('sr');
    if (sr) {
      const rows = [];
      for (let r = 0; r < n; r++) rows.push(G.grid.slice(r * n, r * n + n)
        .map(c => c === 'qu' ? 'Qu' : c.toUpperCase()).join(' '));
      sr.textContent = 'Grid ' + n + ' by ' + n + ': ' + rows.join(', ') + '. Type a word or drag across neighbouring letters.';
    }
  }
  const me = () => G.players[G.turn];
  const word = () => G.path.map(i => G.grid[i]).join('');
  function say(t, c) { G.msg = t; G.msgT = 1.2; G.msgCol = c; }
  const plural = (k, w) => k + ' ' + w + (k === 1 ? '' : w.endsWith('s') ? 'es' : 's');
  function scoreOf(list) { return list.reduce((s, w) => s + POINTS(w.length), 0); }

  function submit() {
    const w = word(), path = G.path.slice();
    G.path = []; G.typed = ''; G.tap = false;
    if (path.length < 2) return;
    if (w.length < 3) { say('Too short', COL.muted); G.flash = { path, ok: false, t: 0.35 }; sfx.dup(); return; }
    const p = me();
    if (p.found.includes(w)) { say('Already found', COL.muted); G.flash = { path, ok: false, t: 0.35 }; sfx.dup(); return; }
    if (!D.has(w)) { say(w.toUpperCase() + ' is not in the list', COL.warn); G.flash = { path, ok: false, t: 0.4 }; G.shake = 0.3; sfx.bad(); return; }
    p.found.unshift(w);
    const pts = POINTS(w.length);
    p.score += pts;
    say(w.toUpperCase() + '  +' + pts, COL.good);
    G.flash = { path, ok: true, t: 0.45 };
    sfx.word(w.length);
    if (mode === 'online') sendMine();
  }

  // ── computer ──────────────────────────────────────
  function setupCpu() {
    const r = rng(G.seed ^ 0x5bd1e995);
    const pool = G.all.filter(w => w.length <= CPU_MAXLEN[level]);
    // Easy e Normal preferiscono le parole corte, Hard cerca anche le lunghe
    const keyed = pool.map(w => ({ w, k: r() * 3 + (level === 2 ? -Math.min(w.length, 8) * 0.35 : w.length * (level === 0 ? 0.9 : 0.45)) }));
    keyed.sort((a, b) => a.k - b.k);
    const target = Math.max(4, Math.round(G.all.length * CPU_SHARE[level]));
    G.cpu = { list: keyed.map(o => o.w).slice(0, target), gap: DUEL_TIME / (target + 1), next: 0, r };
    G.cpu.next = G.cpu.gap * (0.6 + r() * 0.8);
  }
  function cpuStep(dt) {
    const c = G.cpu;
    if (!c || !c.list.length) return;
    c.next -= dt;
    if (c.next > 0) return;
    c.next = c.gap * (0.5 + c.r() * 1.0);
    const w = c.list.shift(), p = G.players[1];
    p.found.unshift(w); p.score += POINTS(w.length);
    sfx.rival();
  }

  // ── tempo e turni ─────────────────────────────────
  function update(dt) {
    if (!G) return;
    G.msgT -= dt;
    G.shake = Math.max(0, G.shake - dt);
    if (G.flash) { G.flash.t -= dt; if (G.flash.t <= 0) G.flash = null; }
    if (mode === 'online' && net) watchdog();
    if (state !== 'playing' && !(mode === 'online' && state === 'paused')) return;
    if (G.count > 0) {
      G.count -= dt;
      const s = Math.ceil(G.count);
      if (s !== G.countShown) { G.countShown = s; if (s > 0) sfx.tick(); else sfx.go(); }
      if (G.count <= 0) { G.count = 0; if (mode === 'online') G.endAt = performance.now() + G.limit * 1000; }
      return;
    }
    if (mode === 'online') G.time = Math.max(0, (G.endAt - performance.now()) / 1000);
    else if (G.limit) G.time = Math.max(0, G.time - dt);
    else G.elapsed += dt;
    if (mode === 'cpu') cpuStep(dt);
    if (G.limit && G.time <= 0) endTurn();
  }
  function endTurn() {
    G.path = []; G.typed = ''; G.tap = false;
    if (mode === 'solo') return finishSolo();
    if (mode === 'cpu') return finishDuel(G.players[0].found, G.players[1].found);
    if (mode === 'duo') {
      if (G.turn === 0) {
        state = 'pass';
        sfx.end();
        const p = G.players[0];
        overlay.classList.add('cover');
        showActions('Player 1 done', 'Pass to Player 2',
          'Player 1 found ' + p.found.length + ' word' + (p.found.length === 1 ? '' : 's') + '.\nPlayer 2: same grid, two minutes. Tap when you are ready.',
          'I\'m ready', startTurn2, 'Main menu', openMenu);
        return;
      }
      return finishDuel(G.players[0].found, G.players[1].found);
    }
    if (mode === 'online') return onlineDone();
  }
  function startTurn2() {
    overlay.classList.remove('cover');
    G.turn = 1; G.time = G.limit; G.count = 3; G.countShown = 4; G.msgT = 0; G.flash = null;
    state = 'playing';
    hideOverlay();
  }

  // ── fine partita ──────────────────────────────────
  function finishSolo() {
    state = 'over';
    const p = G.players[0];
    const key = 'best-' + size + '-' + timeOpt, best = store.get(key, 0), rec = p.score > best && p.found.length > 0;
    if (rec) store.set(key, p.score);
    store.set('played', store.get('played', 0) + 1);
    const inGrid = p.found.filter(w => G.allSet.has(w)).length;
    const pct = Math.round(inGrid / Math.max(1, G.all.length) * 100);
    const missed = G.all.filter(w => !p.found.includes(w)).slice(0, 4).map(w => w.toUpperCase());
    let text = p.score + ' point' + (p.score === 1 ? '' : 's') + ' · ' + p.found.length + ' word' + (p.found.length === 1 ? '' : 's') + ' (' + pct + '% of the grid)';
    text += '\n' + (rec && best > 0 ? 'Previous best: ' + best : 'Best: ' + Math.max(best, p.score));
    text += missed.length ? '\nLongest words you missed: ' + missed.join(', ') : '\nYou found every word in the grid!';
    if (rec) sfx.win(); else sfx.end();
    showActions(rec ? 'New best!' : (G.limit ? 'Time\'s up' : 'Game over'), 'Letter Grid', text, 'Play again', () => startLocal('solo'), 'Main menu', openMenu);
  }
  // regola della sfida: le parole trovate da tutti e due non valgono punti
  function duelResult(a, b) {
    const sb = new Set(b), sa = new Set(a);
    const shared = a.filter(w => sb.has(w));
    const ua = a.filter(w => !sb.has(w)), ub = b.filter(w => !sa.has(w));
    const best = ua.concat(ub).sort((x, y) => y.length - x.length || (x < y ? -1 : 1))[0] || '';
    return { pa: scoreOf(ua), pb: scoreOf(ub), shared: shared.length, na: a.length, nb: b.length, best, bestMine: ua.includes(best) };
  }
  function finishDuel(a, b) {
    state = 'over';
    overlay.classList.remove('cover');
    const nm = names(), r = duelResult(a, b);
    const win = r.pa > r.pb ? 0 : r.pb > r.pa ? 1 : -1;
    let title;
    if (win < 0) title = 'It\'s a draw';
    else if (mode === 'duo') title = nm[win] + ' wins!';
    else if (mode === 'cpu') title = win === 0 ? 'You win!' : 'The computer wins';
    else title = win === 0 ? 'You win!' : 'Your rival wins';
    let text = nm[0] + ' ' + r.pa + ' – ' + r.pb + ' ' + nm[1];
    text += '\nWords: ' + r.na + ' and ' + r.nb + ' · ' + r.shared + ' found by both (no points)';
    if (r.best) text += '\nBest word: ' + r.best.toUpperCase() + ' (' + (r.bestMine ? nm[0] : nm[1]) + ')';
    if (mode === 'cpu') {
      const st = store.get('stats-' + level, { w: 0, l: 0 });
      if (win === 0) st.w++; else if (win === 1) st.l++;
      store.set('stats-' + level, st);
      text += '\n' + LEVELS[level] + ': ' + plural(st.w, 'win') + ' · ' + plural(st.l, 'loss');
    }
    if (win === 0 || mode === 'duo') sfx.win(); else if (win === 1) sfx.lose(); else sfx.end();
    if (mode === 'online') {
      showActions(title, 'Letter Grid', text, 'Rematch', () => {
        if (!room || !net) return;
        room.send('again', { r: net.round }).catch(() => {});
        ovText.textContent = 'Waiting for your rival…';
      }, 'Leave', () => { leaveOnline(); openMenu(); });
    } else {
      showActions(title, 'Letter Grid', text, 'Play again', () => startLocal(mode), 'Main menu', openMenu);
    }
  }

  // ── online ────────────────────────────────────────
  // L'host sceglie il seme: tutti e due giocano la stessa griglia nello stesso momento, ognuno col suo
  // orologio di 2 minuti. Ognuno manda le parole trovate (setMine, con un battito ogni 2 s); l'host,
  // quando tutti e due hanno finito, scrive il risultato nello stato condiviso.
  const WAIT_AFTER = 9000, GIVE_UP_AFTER = 30000;
  function validWord(w) { return typeof w === 'string' && /^[a-z]{3,16}$/.test(w) && D.has(w) && !!findPath(w); }
  function cleanList(s) {
    if (typeof s !== 'string') return [];
    const out = [];
    for (const w of s.split(' ').slice(0, 400)) if (validWord(w) && !out.includes(w)) out.push(w);
    return out;
  }
  function startOnline(r) {
    room = r;
    mode = 'online';
    net = { host: r.isHost, round: 0, rivalBeat: null, rival: [], rivalDone: false, done: false, shown: false, beat: 0, lastSeen: performance.now(), silent: false, again: new Set(), timer: 0 };
    if (net.host) r.markPlaying();
    r.on('players-data', all => {
      for (const uid in all) if (uid !== r.uid && all[uid]) onRival(all[uid]);
    });
    r.on('state', s => { if (net && s) onState(s); });
    r.on('event', e => {
      if (!net || e.type !== 'again' || !net.host) return;
      if (!e.d || e.d.r !== net.round) return;
      net.again.add(e.from);
      if (net.again.size >= 2) { net.again.clear(); hostNewRound(); }
    });
    r.on('player-left', () => leftAlone('Your rival left the match.'));
    r.on('closed', ev => { if (ev && ev.reason !== 'left') leftAlone('The match was closed.'); });
    net.timer = setInterval(() => { if (net) sendMine(); }, 2000);
    hideOverlay();
    if (net.host) hostNewRound();
    else {
      state = 'waiting'; showActions('Online match', 'Letter Grid', 'Getting the grid ready…', 'Leave match', () => { leaveOnline(); openMenu(); }, null, null);
      // The host may have already written the round state before this
      // listener attached: replay the room's current state, or the guest
      // waits for a grid that already arrived.
      if (r.state) onState(r.state);
    }
  }
  function hostNewRound() {
    const round = (net.round || 0) + 1, seed = newSeed();
    room.replaceState({ phase: 'play', round, seed }).catch(() => {});
    startRound(seed, round);
  }
  function startRound(seed, round) {
    net.round = round; net.rival = []; net.rivalDone = false; net.done = false; net.shown = false; net.again.clear();
    newGame(seed);
    state = 'playing';
    hideOverlay();
    sendMine();
  }
  function onState(s) {
    if (s.phase === 'play' && typeof s.seed === 'number' && typeof s.round === 'number' && s.round > net.round && !net.host) startRound(s.seed >>> 0, s.round);
    if (s.phase === 'result' && s.round === net.round && !net.shown && !net.host) {
      net.shown = true;
      finishDuel(cleanList(s.b), cleanList(s.a));    // per l'ospite: le sue parole sono "b"
    }
  }
  function onRival(d) {
    // "players-data" arriva anche quando scrivo io: conta solo un battito nuovo dell'avversario
    if (d.b === net.rivalBeat) return;
    net.rivalBeat = d.b;
    heard();
    if (!G || d.r !== net.round) return;
    const list = cleanList(d.w);
    if (list.length > net.rival.length) sfx.rival();
    net.rival = list;
    G.players[1].found = list; G.players[1].score = scoreOf(list);
    net.rivalDone = d.d === 1;
    if (net.host && net.done && net.rivalDone) hostResult();
  }
  function sendMine() {
    if (!room || !net || !G) return;
    net.beat++;
    room.setMine({ r: net.round, w: G.players[0].found.join(' '), d: net.done ? 1 : 0, b: net.beat }).catch(() => {});
  }
  function onlineDone() {
    net.done = true;
    sendMine();
    sfx.end();
    state = 'waiting';
    showActions('Time\'s up', 'Letter Grid', 'You found ' + G.players[0].found.length + ' words.\nWaiting for your rival to finish…', 'Leave match', () => { leaveOnline(); openMenu(); }, null, null);
    if (net.host && net.rivalDone) hostResult();
  }
  function hostResult() {
    if (net.shown) return;
    net.shown = true;
    const a = G.players[0].found.slice(), b = net.rival.slice();
    room.replaceState({ phase: 'result', round: net.round, seed: G.seed, a: a.join(' '), b: b.join(' ') }).catch(() => {});
    finishDuel(a, b);
  }
  function heard() {
    if (!net) return;
    net.lastSeen = performance.now();
    if (net.silent) {
      net.silent = false;
      if (state === 'waiting' && net.done) ovText.textContent = 'You found ' + G.players[0].found.length + ' words.\nWaiting for your rival to finish…';
    }
  }
  function watchdog() {
    const silent = performance.now() - net.lastSeen;
    if (silent > GIVE_UP_AFTER) { leftAlone('Your rival lost the connection or closed the game.'); return; }
    if (silent > WAIT_AFTER && !net.silent) {
      net.silent = true;
      if (state === 'waiting' && net.done) ovText.textContent = 'Waiting for your rival…\nThe match ends if they do not come back.';
    }
  }
  function leftAlone(msg) {
    if (!net) return;
    leaveOnline();
    if (state === 'over') {                                       // risultato già sullo schermo: lo lascio
      showActions(ovTitle.textContent, 'Letter Grid', ovText.textContent.replace(/\nWaiting for your rival…$/, '') + '\n' + msg, 'Main menu', openMenu, null, null);
      return;
    }
    state = 'over';
    overlay.classList.remove('cover');
    showActions('Match over', 'Letter Grid', msg, 'Main menu', openMenu, null, null);
  }
  function leaveOnline() {
    const r = room;
    if (net && net.timer) clearInterval(net.timer);
    net = null; room = null;
    if (r) r.leave().catch(() => {});
  }

  // ── flusso e pannelli ─────────────────────────────
  function startLocal(m) {
    leaveOnline();
    mode = m;
    overlay.classList.remove('cover');
    newGame(newSeed());
    if (m === 'solo') { store.set('size', size); store.set('time', timeOpt); }
    state = 'playing';
    last = performance.now();
    hideOverlay();
  }
  function openMenu() {
    leaveOnline();
    state = 'menu';
    mode = 'solo';
    overlay.classList.add('hidden');
    overlay.classList.remove('cover');
    startEl.classList.remove('hidden');
    startEl.scrollTop = 0;
    paintSeg();
    syncFinish();
  }
  function paintSeg() {
    segBtns.forEach(b => {
      const on = b.dataset.size !== undefined ? Number(b.dataset.size) === size : b.dataset.time !== undefined ? Number(b.dataset.time) === timeOpt : Number(b.dataset.level) === level;
      b.setAttribute('aria-pressed', String(on));
    });
    const best = store.get('best-' + size + '-' + timeOpt, 0), st = store.get('stats-' + level, { w: 0, l: 0 });
    const parts = [];
    if (best) parts.push('Best ' + (size ? '5×5' : '4×4') + ' · ' + TIME_NAMES[timeOpt] + ': ' + best + ' points');
    if (st.w + st.l) parts.push(LEVELS[level] + ' CPU: ' + plural(st.w, 'win') + ' · ' + plural(st.l, 'loss'));
    recordEl.textContent = parts.join('   ·   ');
  }
  function showActions(eyebrow, title, text, primary, onPrimary, secondary, onSecondary, third, onThird) {
    ovTitle.textContent = eyebrow;
    $('ov-name').textContent = title || 'Letter Grid';
    ovText.textContent = text;
    ovPrimary.textContent = primary;
    ovSecondary.textContent = secondary || '';
    ovSecondary.classList.toggle('hidden', !secondary);
    ovThird.textContent = third || '';
    ovThird.classList.toggle('hidden', !third);
    ovActions = { primary: onPrimary, secondary: onSecondary, third: onThird };
    ovShownAt = performance.now();
    overlay.classList.remove('hidden');
    syncFinish();
  }
  function hideOverlay() { overlay.classList.add('hidden'); startEl.classList.add('hidden'); syncFinish(); }
  function syncFinish() { btnFinish.classList.toggle('hidden', !(state === 'playing' && mode === 'solo' && G && !G.limit)); }
  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    G.path = []; G.typed = ''; G.tap = false; drag = null;
    if (mode === 'online') {
      showActions('Online match', 'Letter Grid', 'The clock keeps running while this is open.', 'Back to the grid', resume, 'Leave match', () => { leaveOnline(); openMenu(); });
    } else {
      const p = me();
      const who = mode === 'duo' ? p.name + ': ' : '';
      showActions('Paused', 'Letter Grid', who + p.found.length + ' words · ' + p.score + ' points', 'Resume', resume, 'Main menu', openMenu,
        mode === 'solo' && !G.limit ? 'Finish game' : null, () => { state = 'playing'; endTurn(); });
    }
  }
  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    last = performance.now();
    hideOverlay();
    if (mode === 'online' && G.limit && G.count <= 0 && G.time <= 0) endTurn();
  }
  function setSound(on) {
    soundOn = on; store.set('sound', on);
    btnSound.setAttribute('aria-pressed', String(on));
    btnSound.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
  }

  // ── disegno ───────────────────────────────────────
  // margini: barra in alto a 24 px dai lati e 16 px dall'alto, campo e scritte a 16 px dai bordi, più la zona sicura
  const EDGE = 16, HEAD_X = 24, HEAD_Y = 16;
  let SAFE = { t: 0, r: 0, b: 0, l: 0 };
  let geo = null;
  function readSafe() {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(d);
    const cs = getComputedStyle(d);
    SAFE = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    d.remove();
  }
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    readSafe();
  }
  function layout() {
    const n = G ? G.n : 4;
    const L = EDGE + SAFE.l, R = W - EDGE - SAFE.r, B = H - EDGE - SAFE.b;
    const top = HEAD_Y + SAFE.t + 44 + 8;           // sotto la barra in alto
    const lineH = 38;                               // riga della parola in costruzione
    const land = W > H * 1.15;
    let box, bx, by, list;
    let hudX = HEAD_X + SAFE.l, lineX = 0, lineW = 0, lineY = top + lineH / 2;
    if (land) {
      // orizzontale: griglia a sinistra alta quanto lo schermo, a destra tempo, parola e elenco
      const T = EDGE + SAFE.t, CORNER = 56;
      box = Math.min(B - T, (R - L) * 0.58, 600);
      let listW = Math.min(400, R - L - box - 24);
      bx = L + Math.max(0, (R - L - box - 24 - listW) / 2);
      by = T + (B - T - box) / 2;
      if (by < CORNER && bx < CORNER + SAFE.l) {                 // fuori dall'angolo arrotondato dello schermo
        bx = CORNER + SAFE.l;
        listW = Math.min(400, R - (bx + box + 24));
        if (listW < 200) { box -= 200 - listW; listW = 200; by = T + (B - T - box) / 2; }
      }
      const colX = bx + box + 24;
      hudX = colX;
      lineX = colX; lineW = listW; lineY = top + lineH / 2;
      list = { x: colX, y: top + lineH, w: listW, h: B - top - lineH };
    } else {
      const listMin = Math.min(150, Math.max(84, (B - top) * 0.22));
      box = Math.min(R - L, B - top - lineH - listMin - 12, 600);
      bx = (W - box) / 2;
      by = top + lineH;
      list = { x: L, y: by + box + 12, w: R - L, h: B - (by + box + 12) };
      if (W > 640) { list.x = Math.max(L, (W - Math.max(box, 520)) / 2); list.w = Math.min(R - L, Math.max(box, 520)); }
    }
    if (!land) { lineX = bx; lineW = box; }
    const pad = Math.max(6, box * 0.035);
    geo = { land, box, bx, by, pad, cell: (box - pad * 2) / n, n, list, top, lineX, lineW, lineY, hudX };
  }
  const cellCenter = i => ({ x: geo.bx + geo.pad + (i % geo.n + 0.5) * geo.cell, y: geo.by + geo.pad + (Math.floor(i / geo.n) + 0.5) * geo.cell });
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
  function text(t, x, y, sz, col, align, weight) {
    ctx.font = (weight || 700) + ' ' + sz + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = col; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(t, x, y);
    return ctx.measureText(t).width;
  }
  function fit(t, sz, maxW, weight) {
    let s = sz;
    ctx.font = (weight || 700) + ' ' + s + 'px system-ui, sans-serif';
    while (s > 10 && ctx.measureText(t).width > maxW) { s -= 1; ctx.font = (weight || 700) + ' ' + s + 'px system-ui, sans-serif'; }
    return s;
  }
  const clock = t => { const s = Math.max(0, Math.ceil(t)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  function drawBoard() {
    const { bx, by, box, n, cell } = geo;
    const hidden = G.count > 0 || state === 'pass' || (state === 'waiting' && mode === 'online' && !net.round);
    ctx.save();
    if (G.shake > 0) ctx.translate(Math.sin(G.shake * 70) * 5 * G.shake, 0);
    ctx.fillStyle = COL.tray; rr(bx, by, box, box, Math.max(12, box * 0.04)); ctx.fill();
    const fl = G.flash;
    const pth = G.path.length ? G.path : fl ? fl.path : [];
    // linea del percorso sotto i dadi
    if (pth.length > 1 && !hidden) {
      ctx.strokeStyle = G.path.length ? COL.path : fl.ok ? 'rgba(21,122,67,.7)' : 'rgba(192,57,43,.7)';
      ctx.lineWidth = cell * 0.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); pth.forEach((i, k) => { const c = cellCenter(i); if (k) ctx.lineTo(c.x, c.y); else ctx.moveTo(c.x, c.y); }); ctx.stroke();
    }
    const S = cell * 0.86, rad = S * 0.2;
    for (let i = 0; i < n * n; i++) {
      const c = cellCenter(i);
      const sel = G.path.includes(i), f = fl && !G.path.length && fl.path.includes(i);
      ctx.fillStyle = hidden ? COL.die : sel ? COL.sel : f ? (fl.ok ? COL.ok : COL.bad) : COL.die;
      rr(c.x - S / 2, c.y - S / 2, S, S, rad); ctx.fill();
      if (hidden) continue;
      const ch = G.grid[i] === 'qu' ? 'Qu' : G.grid[i].toUpperCase();
      text(ch, c.x, c.y + S * 0.03, Math.round(S * (ch.length > 1 ? 0.4 : 0.52)), sel || f ? COL.selText : COL.dieText, 'center', 800);
    }
    ctx.restore();
    if (G.count > 0 && state !== 'pass') {
      const cx = bx + box / 2, cy = by + box / 2, r = Math.min(64, box * 0.18);
      ctx.fillStyle = COL.panel; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = COL.line; ctx.lineWidth = 1; ctx.stroke();
      text(String(Math.ceil(G.count)), cx, cy + 2, Math.round(r * 1.1), COL.text, 'center', 800);
      if (mode !== 'solo') {
        const who = mode === 'duo' ? G.players[G.turn].name + ', get ready' : 'Get ready';
        text(who, geo.lineX + geo.lineW / 2, geo.lineY, fit(who, 20, geo.lineW, 800), COL.text, 'center', 800);
      }
    }
  }
  function drawWordLine() {
    if (G.count > 0 || state === 'pass') return;
    const cx = geo.lineX + geo.lineW / 2, y = geo.lineY, mw = geo.lineW;
    const w = word();
    if (w) {
      const ok = w.length >= 3 && D.has(w) && !me().found.includes(w);
      const t = w.toUpperCase();
      text(t, cx, y, fit(t, 26, mw, 800), ok ? COL.good : COL.text, 'center', 800);
    } else if (G.msgT > 0) {
      ctx.globalAlpha = clamp(G.msgT * 2, 0, 1);
      text(G.msg, cx, y, fit(G.msg, 20, mw, 800), G.msgCol || COL.text, 'center', 800);
      ctx.globalAlpha = 1;
    }
  }
  function drawList() {
    const Lr = geo.list;
    if (Lr.h < 40 || state === 'pass') return;
    const p = me();
    ctx.fillStyle = COL.panel; rr(Lr.x, Lr.y, Lr.w, Lr.h, 14); ctx.fill();
    ctx.strokeStyle = COL.line; ctx.lineWidth = 1; ctx.stroke();
    const title = (mode === 'duo' ? p.name + ' · ' : 'Your words · ') + p.found.length;
    text(title, Lr.x + 14, Lr.y + 18, 13, COL.muted, 'left', 700);
    if (!p.found.length) {
      const hint = G.tap && G.path.length ? 'Tap the last letter again to submit' : 'Drag across neighbouring letters';
      text(hint, Lr.x + 14, Lr.y + 42, fit(hint, 14, Lr.w - 28, 600), COL.muted, 'left', 600);
      return;
    }
    const colW = 108, rowH = 21;
    const cols = Math.max(1, Math.floor((Lr.w - 14) / colW)), rows = Math.max(1, Math.floor((Lr.h - 42) / rowH));
    const shown = p.found.slice(0, cols * rows);
    shown.forEach((w, k) => {
      const c = Math.floor(k / rows), r = k % rows;
      const t = w.toUpperCase();
      text(t, Lr.x + 14 + c * colW, Lr.y + 42 + r * rowH, fit(t, 15, colW - 10, 800), w.length >= 6 ? COL.long : COL.text, 'left', 800);
    });
  }
  function drawHud() {
    const x = geo.hudX, y = HEAD_Y + SAFE.t;
    const right = W - HEAD_X - SAFE.r - (btnFinish.classList.contains('hidden') ? 96 : 190) - 8;
    const maxW = Math.max(80, right - x);
    let line1;
    if (!G.limit) line1 = clock(G.elapsed);
    else line1 = clock(G.count > 0 ? G.limit : G.time);
    if (mode === 'duo') line1 = G.players[G.turn].name + ' · ' + line1;
    const warn = G.limit && G.count <= 0 && G.time < 15 && state === 'playing';
    text(line1, x, y + 12, fit(line1, 20, maxW, 800), warn ? COL.warn : COL.text, 'left', 800);
    // seconda riga: punti (e avversario)
    const y2 = y + 34;
    if (mode === 'solo' || mode === 'duo') {
      const p = me();
      const t = p.score + ' points · ' + p.found.length + ' words';
      text(t, x, y2, fit(t, 13, maxW, 700), COL.muted, 'left', 700);
    } else {
      const a = G.players[0], b = G.players[1];
      const sz = 13;
      let cx = x;
      cx += text('You ' + a.found.length, cx, y2, sz, COL.you, 'left', 800);
      cx += text('  ·  ', cx, y2, sz, COL.muted, 'left', 700);
      cx += text(b.name + ' ' + b.found.length, cx, y2, sz, COL.rival, 'left', 800);
      const tail = mode === 'online' && net && net.silent ? '  ·  rival offline' : '  words';
      if (cx + 40 < x + maxW) text(tail, cx, y2, fit(tail, sz, x + maxW - cx, 700), COL.muted, 'left', 700);
    }
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H);
    if (!G || state === 'menu') return;
    layout();
    drawBoard();
    drawWordLine();
    drawList();
    drawHud();
  }
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0);
    last = t;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  // ── input ─────────────────────────────────────────
  function cellAt(px, py, strict) {
    if (!geo) return -1;
    const c = Math.floor((px - geo.bx - geo.pad) / geo.cell), r = Math.floor((py - geo.by - geo.pad) / geo.cell);
    if (c < 0 || r < 0 || c >= G.n || r >= G.n) return -1;
    const i = r * G.n + c, cc = cellCenter(i);
    // trascinando bisogna avvicinarsi al centro del dado, così le diagonali funzionano
    if (strict && Math.hypot(px - cc.x, py - cc.y) > geo.cell * 0.42) return -1;
    return i;
  }
  const adj = (a, b) => adjN(a, b, G.n);
  function findPath(s) {
    if (!s || !G) return null;
    const n = G.n, used = new Array(n * n).fill(false);
    const go = (i, k, path) => {
      const ch = G.grid[i];
      if (s.slice(k, k + ch.length) !== ch) return null;
      const np = path.concat(i), nk = k + ch.length;
      if (nk === s.length) return np;
      used[i] = true;
      for (let j = 0; j < n * n; j++) if (!used[j] && adj(i, j)) { const r = go(j, nk, np); if (r) { used[i] = false; return r; } }
      used[i] = false;
      return null;
    };
    for (let i = 0; i < n * n; i++) { const r = go(i, 0, []); if (r) return r; }
    return null;
  }
  const canPlay = () => G && state === 'playing' && G.count <= 0 && !(G.limit && G.time <= 0);
  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    audio();
    if (!canPlay()) return;
    const i = cellAt(e.clientX, e.clientY, false);
    if (i < 0) { G.path = []; G.tap = false; G.typed = ''; return; }
    const path = G.path, lastI = path[path.length - 1];
    G.typed = '';
    if (path.length && G.tap) {
      if (i === lastI) { submit(); return; }                       // tocco sull'ultima lettera: conferma
      if (path.length > 1 && i === path[path.length - 2]) path.pop();
      else if (!path.includes(i) && adj(i, lastI)) path.push(i);
      else G.path = [i];
    } else G.path = [i];
    sfx.pick(G.path.length);
    drag = { id: e.pointerId, moved: false };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id || !canPlay()) return;
    const i = cellAt(e.clientX, e.clientY, true);
    if (i < 0) return;
    const path = G.path, lastI = path[path.length - 1];
    if (i === lastI) return;
    if (path.length > 1 && i === path[path.length - 2]) { path.pop(); drag.moved = true; sfx.pick(path.length); return; }
    if (!path.includes(i) && adj(i, lastI)) { path.push(i); drag.moved = true; sfx.pick(path.length); }
  });
  const up = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const moved = drag.moved;
    drag = null;
    if (!canPlay()) return;
    if (moved) submit(); else G.tap = true;                      // un tocco senza trascinare: si continua a toccare
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) { drag = null; if (G) { G.path = []; G.tap = false; } } });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  document.addEventListener('keydown', e => {
    if (document.querySelector('.ppl')) return;                   // lobby online aperta
    const onButton = e.target && e.target.tagName === 'BUTTON';
    if (!startEl.classList.contains('hidden')) return;           // schermata iniziale: tastiera ai pulsanti
    if (!overlay.classList.contains('hidden')) {
      if (e.code === 'Escape' && state === 'paused') { e.preventDefault(); resume(); return; }
      // un Invio appena dopo la fine del tempo serviva a confermare una parola: non deve far ripartire
      if ((e.code === 'Enter' || e.code === 'Space') && !onButton) { e.preventDefault(); if (ovActions.primary && performance.now() - ovShownAt > 700) ovActions.primary(); }
      return;
    }
    if (onButton) e.target.blur();
    if (e.code === 'Escape') {
      e.preventDefault();
      if (G && (G.path.length || G.typed)) { G.path = []; G.typed = ''; G.tap = false; } else pause();
      return;
    }
    if (!canPlay() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^Key[A-Z]$/.test(e.code)) {
      e.preventDefault();
      const typed = G.typed + e.code.slice(3).toLowerCase();
      const p = findPath(typed);
      if (p) { G.typed = typed; G.path = p; G.tap = false; sfx.pick(p.length); }
      else if (typed.endsWith('q') && findPath(typed + 'u')) { G.typed = typed + 'u'; G.path = findPath(G.typed); }
      else sfx.dup();
    } else if (e.code === 'Backspace') {
      e.preventDefault();
      if (G.typed) { G.typed = G.typed.slice(0, -1); G.path = findPath(G.typed) || []; } else if (G.path.length) G.path.pop();
    } else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
      e.preventDefault();
      submit();
    }
  });

  function press(btn, fn) { btn.addEventListener('click', e => { audio(); sfx.click(); btn.blur(); fn(e); }); }
  segBtns.forEach(b => press(b, () => {
    if (b.dataset.size !== undefined) { size = Number(b.dataset.size); store.set('size', size); }
    else if (b.dataset.time !== undefined) { timeOpt = Number(b.dataset.time); store.set('time', timeOpt); }
    else { level = Number(b.dataset.level); store.set('level', level); }
    paintSeg();
  }));
  press($('btn-solo'), () => startLocal('solo'));
  press($('btn-cpu'), () => startLocal('cpu'));
  press($('btn-duo'), () => startLocal('duo'));
  press($('btn-online'), () => {
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Letter Grid', onReady: startOnline, onCancel: openMenu });
  });
  press(ovPrimary, () => ovActions.primary && ovActions.primary());
  press(ovSecondary, () => ovActions.secondary && ovActions.secondary());
  press(ovThird, () => ovActions.third && ovActions.third());
  press(btnPause, () => { if (state === 'playing') pause(); else if (state === 'paused') resume(); });
  press(btnSound, () => setSound(!soundOn));
  press(btnFinish, () => { if (state === 'playing' && mode === 'solo') endTurn(); });
  for (const b of [btnPause, btnSound, btnFinish]) b.addEventListener('pointerdown', e => e.stopPropagation());

  // online: chi resta via troppo a lungo esce dalla partita, così l'altro non resta bloccato
  let awayTimer = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (mode !== 'online') pause();
      if (room) awayTimer = setTimeout(() => {
        if (document.hidden && room) { leaveOnline(); state = 'over'; showActions('Match over', 'Letter Grid', 'You were away too long and left the online match.', 'Main menu', openMenu, null, null); }
      }, 15000);
    } else clearTimeout(awayTimer);
  });
  window.addEventListener('pagehide', () => leaveOnline());
  window.addEventListener('beforeunload', () => leaveOnline());
  window.addEventListener('resize', resize);

  // ── avvio ─────────────────────────────────────────
  setSound(soundOn);
  resize();
  openMenu();
  requestAnimationFrame(t => { last = t; frame(t); });
})();
