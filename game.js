// Letter Grid — PewPlay
// A tray of letter dice: drag across neighbouring letters (diagonals too) to spell words.
// Solo (4×4 or 5×5, 2 min / 3 min / no clock) and challenges on the same grid:
// against the computer, two players taking turns on one device, or online.
// Plain script (no modules): works by opening index.html directly.
// Zero-bar HUD (Tank Duel standard, adapted): mode panel top-left, big
// scoreboard top-centre (points/words + clock, colour bars), red
// fullscreen + pause/sound top-right (also in the menu), mini ping
// bottom-left online only. Walnut tray, cream tiles, green felt.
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
      bg: '#201812', bg2: '#2b1f16', text: '#f6ead2', muted: '#c4a87e', panel: '#2e2118', line: 'rgba(246,234,210,.16)',
      tray: '#7d5127', tray2: '#5d3a1c', trayInner: '#4a2e16', die: '#fff3d6', die2: '#eed9ae', dieEdge: '#b98d54', dieText: '#3a2a18',
      sel: '#35855a', sel2: '#22613d', selText: '#fff6df', path: 'rgba(95,214,143,.65)',
      ok: '#2e7d4f', bad: '#b23a2e', good: '#5fd68f', warn: '#ff8a7a', long: '#f0b35e', you: '#5fd68f', rival: '#e08a5f',
      chip: '#3d2c1e', plank: 'rgba(0,0,0,.25)',
    },
    light: {
      bg: '#f3e9d2', bg2: '#eeddba', text: '#3a2a18', muted: '#7a6248', panel: '#fffaf0', line: 'rgba(90,60,30,.2)',
      tray: '#a06a35', tray2: '#7d5127', trayInner: '#6e4525', die: '#fffaf0', die2: '#f3e2ba', dieEdge: '#c39a63', dieText: '#3a2a18',
      sel: '#35855a', sel2: '#22613d', selText: '#fff6df', path: 'rgba(46,125,79,.5)',
      ok: '#2e7d4f', bad: '#b23a2e', good: '#22613d', warn: '#b42318', long: '#a85a10', you: '#22613d', rival: '#b2512f',
      chip: '#f7ecd4', plank: 'rgba(110,69,37,.08)',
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
  const btnPause = $('btn-pause'), btnSound = $('btn-sound'), btnFinish = $('btn-finish'), btnFs = $('btn-fullscreen');
  const hudMode = $('hud-mode'), hudModeName = $('hud-mode-name'), hudModeSub = $('hud-mode-sub');
  const scoreEl = $('scoreboard'), pingEl = $('ping'), pingMs = $('ping-ms');
  const sbNameL = $('sb-name-l'), sbNameR = $('sb-name-r'), sbScoreL = $('sb-score-l'), sbScoreR = $('sb-score-r');
  const sbSubL = $('sb-sub-l'), sbSubR = $('sb-sub-r'), sbClock = $('sb-clock'), sbMidSub = $('sb-mid-sub');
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

  // ── mini ping (online only): ping/pong probes, older clients ignore them ──
  let pingRtt = null, pingTimer = null;
  function pingSend(m) { if (room && !room.sendDirect(m, { reliable: true })) room.send(m.k, m); }
  function pingReceive(m) {
    if (!m || (m.k !== 'ping' && m.k !== 'pong')) return false;
    heard();
    if (m.k === 'ping') { pingSend({ k: 'pong', t: m.t }); return true; }
    if (m.t) { const r = performance.now() - m.t; pingRtt = pingRtt == null ? r : pingRtt + (r - pingRtt) * 0.4; }
    return true;
  }
  function startPing() {
    pingRtt = null;
    pingSend({ k: 'ping', t: performance.now() });
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => pingSend({ k: 'ping', t: performance.now() }), 2000);
  }
  function stopPing() {
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    pingRtt = null;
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
    r.on('direct-message', m => { if (m) pingReceive(m); });
    r.on('event', e => {
      if (!e) return;
      // ping/pong: solo quelli dell'altro (l'host conta anche il proprio 'again')
      if ((e.type === 'ping' || e.type === 'pong') && !e.mine) { pingReceive(e.d || { k: e.type }); return; }
      if (!net || e.type !== 'again' || !net.host) return;
      if (!e.d || e.d.r !== net.round) return;
      net.again.add(e.from);
      if (net.again.size >= 2) { net.again.clear(); hostNewRound(); }
    });
    r.on('player-left', () => leftAlone('Your rival left the match.'));
    r.on('closed', ev => { if (ev && ev.reason !== 'left') leftAlone('The match was closed.'); });
    net.timer = setInterval(() => { if (net) sendMine(); }, 2000);
    startPing();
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
    stopPing();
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
  // (margini HUD gestiti in layout(): riga superiore libera per modalità/punteggio/pulsanti)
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
    const L = 20 + SAFE.l, R = W - 20 - SAFE.r, B = H - 20 - SAFE.b;
    const portrait = W <= 640, compact = H <= 520 && W > 560;
    // zero-bar HUD: mode + scoreboard + buttons own the top row
    // (portrait: scoreboard drops to a second row)
    const top = SAFE.t + (portrait ? 148 : compact ? 82 : 110);
    const lineH = 42;                               // riga della parola in costruzione
    const land = W > H * 1.15;
    const finishReserve = btnFinish.classList.contains('hidden') ? 0 : 66;
    let box, bx, by, list, lineX = 0, lineW = 0, lineY = top + lineH / 2;
    if (land) {
      // orizzontale: vassoio a sinistra, a destra parola ed elenco
      box = Math.min(B - top, (R - L) * 0.56, 620);
      const listW = Math.min(420, R - L - box - 28);
      bx = L + Math.max(0, (R - L - box - 28 - listW) / 2);
      by = top + (B - top - box) / 2;
      const colX = bx + box + 28;
      lineX = colX; lineW = listW; lineY = top + lineH / 2;
      list = { x: colX, y: top + lineH + 10, w: listW, h: B - finishReserve - (top + lineH + 10) };
    } else {
      const listMin = Math.min(150, Math.max(84, (B - top) * 0.22));
      box = Math.min(R - L, B - top - lineH - listMin - 22, 600);
      bx = (W - box) / 2;
      by = top + lineH + 10;
      list = { x: L, y: by + box + 12, w: R - L, h: B - finishReserve - (by + box + 12) };
      if (W > 640) { list.x = Math.max(L, (W - Math.max(box, 520)) / 2); list.w = Math.min(R - L, Math.max(box, 520)); }
      lineX = bx; lineW = box;
    }
    const pad = Math.max(8, box * 0.045);
    geo = { land, box, bx, by, pad, cell: (box - pad * 2) / n, n, list, top, lineX, lineW, lineY };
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
    // vassoio di noce: ombra, legno sfumato, incavo interno
    ctx.fillStyle = 'rgba(58,42,24,.28)'; rr(bx, by + 7, box, box, Math.max(14, box * 0.045)); ctx.fill();
    const wg = ctx.createLinearGradient(bx, by, bx, by + box);
    wg.addColorStop(0, COL.tray); wg.addColorStop(1, COL.tray2);
    ctx.fillStyle = wg; rr(bx, by, box, box, Math.max(14, box * 0.045)); ctx.fill();
    ctx.strokeStyle = 'rgba(255,246,223,.18)'; ctx.lineWidth = 1.5;
    for (let i = 1; i < 5; i++) {  // venature
      ctx.beginPath();
      ctx.moveTo(bx + 8, by + box * i / 5);
      ctx.bezierCurveTo(bx + box * .3, by + box * i / 5 - 4, bx + box * .7, by + box * i / 5 + 4, bx + box - 8, by + box * i / 5);
      ctx.stroke();
    }
    ctx.fillStyle = COL.trayInner;
    rr(bx + geo.pad * .45, by + geo.pad * .45, box - geo.pad * .9, box - geo.pad * .9, Math.max(10, box * 0.035)); ctx.fill();
    const fl = G.flash;
    const pth = G.path.length ? G.path : fl ? fl.path : [];
    if (pth.length > 1 && !hidden) {
      ctx.strokeStyle = G.path.length ? COL.path : fl.ok ? 'rgba(46,125,79,.75)' : 'rgba(178,58,46,.75)';
      ctx.lineWidth = cell * 0.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); pth.forEach((i, k) => { const c = cellCenter(i); if (k) ctx.lineTo(c.x, c.y); else ctx.moveTo(c.x, c.y); }); ctx.stroke();
    }
    const S = cell * 0.88, rad = S * 0.18;
    for (let i = 0; i < n * n; i++) {
      const c = cellCenter(i);
      const sel = G.path.includes(i), f = fl && !G.path.length && fl.path.includes(i);
      const lift = sel ? S * 0.045 : 0;
      // spessore della tessera
      ctx.fillStyle = sel || f ? 'rgba(20,40,28,.55)' : COL.dieEdge;
      rr(c.x - S / 2, c.y - S / 2 - lift + S * 0.055, S, S, rad); ctx.fill();
      const tg = ctx.createLinearGradient(c.x, c.y - S / 2 - lift, c.x, c.y + S / 2 - lift);
      if (hidden) { tg.addColorStop(0, COL.die); tg.addColorStop(1, COL.die2); }
      else if (sel) { tg.addColorStop(0, COL.sel); tg.addColorStop(1, COL.sel2); }
      else if (f) { tg.addColorStop(0, fl.ok ? COL.ok : COL.bad); tg.addColorStop(1, fl.ok ? COL.sel2 : '#8c2b21'); }
      else { tg.addColorStop(0, COL.die); tg.addColorStop(1, COL.die2); }
      ctx.fillStyle = tg; rr(c.x - S / 2, c.y - S / 2 - lift, S, S, rad); ctx.fill();
      ctx.strokeStyle = sel || f ? 'rgba(255,246,223,.35)' : 'rgba(90,60,30,.28)';
      ctx.lineWidth = 1.2; rr(c.x - S / 2 + 3, c.y - S / 2 - lift + 3, S - 6, S - 6, rad * .8); ctx.stroke();
      if (hidden) continue;
      const ch = G.grid[i] === 'qu' ? 'Qu' : G.grid[i].toUpperCase();
      text(ch, c.x, c.y - lift + S * 0.03, Math.round(S * (ch.length > 1 ? 0.4 : 0.52)), sel || f ? COL.selText : COL.dieText, 'center', 800);
    }
    ctx.restore();
    if (G.count > 0 && state !== 'pass') {
      const cx = bx + box / 2, cy = by + box / 2, r = Math.min(64, box * 0.18);
      ctx.fillStyle = COL.panel; rr(cx - r, cy - r, r * 2, r * 2, 14); ctx.fill();
      ctx.strokeStyle = COL.tray; ctx.lineWidth = 3; rr(cx - r, cy - r, r * 2, r * 2, 14); ctx.stroke();
      text(String(Math.ceil(G.count)), cx, cy + 2, Math.round(r * 1.1), COL.text, 'center', 800);
      if (mode !== 'solo') {
        const who = mode === 'duo' ? G.players[G.turn].name + ', get ready' : 'Get ready';
        text(who, geo.lineX + geo.lineW / 2, geo.lineY, fit(who, 20, geo.lineW, 800), COL.text, 'center', 800);
      }
    }
  }
  function drawWordLine() {
    if (G.count > 0 || state === 'pass') return;
    ctx.fillStyle = COL.panel; rr(geo.lineX, geo.lineY - 21, geo.lineW, 42, 8); ctx.fill();
    ctx.strokeStyle = COL.line; ctx.lineWidth = 1; rr(geo.lineX, geo.lineY - 21, geo.lineW, 42, 8); ctx.stroke();
    ctx.fillStyle = COL.sel; ctx.fillRect(geo.lineX, geo.lineY - 21, 5, 42);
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
    ctx.fillStyle = COL.panel; rr(Lr.x, Lr.y, Lr.w, Lr.h, 10); ctx.fill();
    ctx.strokeStyle = COL.line; ctx.lineWidth = 1; rr(Lr.x, Lr.y, Lr.w, Lr.h, 10); ctx.stroke();
    ctx.save(); rr(Lr.x, Lr.y, Lr.w, Lr.h, 10); ctx.clip();
    ctx.fillStyle = COL.sel; ctx.fillRect(Lr.x, Lr.y, Lr.w, 5); ctx.restore();
    const title = ((mode === 'duo' ? p.name + ' · ' : 'Your words · ') + p.found.length).toUpperCase();
    text(title, Lr.x + 14, Lr.y + 20, 12.5, COL.muted, 'left', 800);
    if (!p.found.length) {
      const hint = G.tap && G.path.length ? 'Tap the last letter again to submit' : 'Drag across neighbouring letters';
      text(hint, Lr.x + 14, Lr.y + 46, fit(hint, 14, Lr.w - 28, 600), COL.muted, 'left', 600);
      return;
    }
    const colW = 112, rowH = 27;
    const cols = Math.max(1, Math.floor((Lr.w - 14) / colW)), rows = Math.max(1, Math.floor((Lr.h - 44) / rowH));
    const shown = p.found.slice(0, cols * rows);
    shown.forEach((w, k) => {
      const c = Math.floor(k / rows), r = k % rows;
      const t = w.toUpperCase(), x = Lr.x + 12 + c * colW, y = Lr.y + 36 + r * rowH;
      ctx.fillStyle = COL.chip; rr(x, y, colW - 8, 22, 5); ctx.fill();
      ctx.strokeStyle = COL.line; ctx.lineWidth = 1; rr(x, y, colW - 8, 22, 5); ctx.stroke();
      text(t, x + (colW - 8) / 2, y + 11.5, fit(t, 14.5, colW - 20, 800), w.length >= 6 ? COL.long : COL.text, 'center', 800);
    });
  }
  // HUD nel DOM: modalità alto-sinistra, punteggio grande alto-centro,
  // ping mini basso-sinistra solo online. Niente pillole, niente chip.
  let hudCache = '';
  function syncHud() {
    const inGame = state !== 'menu' && !!G;
    hudMode.classList.toggle('hidden', !inGame);
    scoreEl.classList.toggle('hidden', !inGame);
    btnPause.classList.toggle('hidden', !inGame);
    const ping = inGame && mode === 'online' && pingRtt != null;
    pingEl.classList.toggle('hidden', !ping);
    if (ping) {
      const ms = Math.round(pingRtt);
      pingMs.textContent = ms + ' ms';
      pingEl.className = ms <= 150 ? '' : ms <= 400 ? 'warn' : 'bad';
    }
    if (!inGame) { hudCache = ''; return; }
    const clockTxt = !G.limit ? clock(G.elapsed) : clock(G.count > 0 ? G.limit : G.time);
    const warn = !!(G.limit && G.count <= 0 && G.time < 15 && state === 'playing');
    let modeName, modeSub, nameL, nameR, scoreL, scoreR, subL, subR, midSub;
    if (mode === 'solo') {
      modeName = 'Solo'; modeSub = G.n + ' × ' + G.n + ' · ' + (G.limit === 180 ? '3 min' : G.limit ? '2 min' : 'untimed');
      nameL = 'You'; scoreL = G.players[0].score; subL = 'points';
      nameR = 'Words'; scoreR = G.players[0].found.length; subR = 'found';
      midSub = G.limit ? 'FIND WORDS' : 'UNTIMED';
    } else if (mode === 'duo') {
      modeName = '2 Players'; modeSub = 'Same grid · 2 min each';
      nameL = G.players[0].name; scoreL = G.players[0].score; subL = 'points';
      nameR = G.players[1].name; scoreR = G.players[1].score; subR = 'points';
      midSub = G.players[G.turn].name.toUpperCase() + ' TURN';
    } else {
      modeName = mode === 'cpu' ? 'vs Computer' : 'Online';
      modeSub = mode === 'cpu' ? LEVELS[level] + ' · 2 min' : (net && net.silent ? 'Rival offline…' : 'Same grid · 2 min');
      nameL = 'You'; scoreL = G.players[0].found.length; subL = 'words';
      nameR = G.players[1].name; scoreR = G.players[1].found.length; subR = 'words';
      midSub = 'SHARED = 0 PTS';
    }
    const key = [modeName, modeSub, nameL, nameR, scoreL, scoreR, subL, subR, clockTxt, midSub, warn].join('|');
    if (key === hudCache) return;
    hudCache = key;
    hudModeName.textContent = modeName;
    hudModeSub.textContent = modeSub;
    sbNameL.textContent = nameL; sbNameR.textContent = nameR;
    sbScoreL.textContent = scoreL; sbScoreR.textContent = scoreR;
    sbSubL.textContent = subL; sbSubR.textContent = subR;
    sbClock.textContent = clockTxt;
    sbClock.classList.toggle('warn', warn);
    sbMidSub.textContent = midSub;
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, COL.bg2); bg.addColorStop(1, COL.bg);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = COL.plank;
    for (let x = 118; x < W; x += 120) ctx.fillRect(x, 0, 2, H);
    syncHud();
    if (!G || state === 'menu') return;
    layout();
    drawBoard();
    drawWordLine();
    drawList();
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
    if (e.code === 'Escape' && fsElement()) return;               // Esc esce dal fullscreen, niente pausa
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
  // ── fullscreen: pulsante rosso dentro il gioco, anche in menu ──
  // Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
  // Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde.
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    const el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  press(btnFs, () => {
    try {
      let pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        const el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(() => btnFs.classList.add('hidden'));
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  press(btnPause, () => { if (state === 'playing') pause(); else if (state === 'paused') resume(); });
  press(btnSound, () => setSound(!soundOn));
  press(btnFinish, () => { if (state === 'playing' && mode === 'solo') endTurn(); });
  for (const b of [btnPause, btnSound, btnFinish, btnFs]) b.addEventListener('pointerdown', e => e.stopPropagation());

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
