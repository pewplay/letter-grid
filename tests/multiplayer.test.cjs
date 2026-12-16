// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// letter-grid online relay, finto Firebase semantica RTDB vera, diretto off.
// Due partite complete (2 min, clock performance.now x4 => ~30 s reali a partita)
// + rivincita doppio consenso (ospite accetta per primo) giocata fino in fondo,
// vincitore invertito. Match 1: host 6 parole, ospite 2 (1 condivisa azzerata).
// Match 2: ospite 6 parole, host 0 (lista vuota a:'' nel result).
// Parole vere risolte dalla griglia annunciata SR e digitate da tastiera.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
let errCount = 0;
function logErr(s) { errCount++; if (logs.length < 25) logs.push(s); }

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 760 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => {
    delete window.RTCPeerConnection;
    try { localStorage.setItem('letter-grid:sound', 'false'); } catch (e) {}
    const orig = performance.now.bind(performance);
    performance.now = () => orig() * 4;   // partita 120 s -> ~30 s reali, countdown 3 s -> 0,75 s
  });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logErr(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logErr(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(1500);

  const dom = p => p.evaluate(() => ({
    overlay: !document.getElementById('overlay').classList.contains('hidden'),
    title: document.getElementById('ov-title').textContent,
    text: document.getElementById('ov-text').textContent,
    primary: document.getElementById('ov-primary').textContent,
    sr: (document.getElementById('sr') || {}).textContent || '',
    ping: (document.getElementById('ping') || {}).textContent || '',
    stats: window.__pewplayNetStats ? window.__pewplayNetStats() : null,
    p0: window.__pewplayNetProbes ? window.__pewplayNetProbes.p0() : null,
    p1: window.__pewplayNetProbes ? window.__pewplayNetProbes.p1() : null,
  }));
  console.log('join HOST', JSON.stringify(await dom(host)));
  console.log('join GUEST', JSON.stringify(await dom(guest)));
  console.log('errors at join', errCount); logs.slice(0, 5).forEach(l => console.log(l));

  const parseGrid = sr => {
    const m = sr.match(/^Grid 4 by 4: (.+)\. Type a word/);
    if (!m) return null;
    const cells = m[1].split(', ').flatMap(r => r.split(' ')).map(c => c.toLowerCase());
    return cells.length === 16 ? cells : null;
  };
  async function waitGrid(prevSr) {
    const t0 = Date.now();
    for (let i = 0; i < 200; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      const hg = parseGrid(h.sr), gg = parseGrid(g.sr);
      if (hg && gg && h.sr !== prevSr) return { h, g, hg, gg, same: h.sr === g.sr };
      await sleep(150);
    }
    console.log('waitGrid TIMEOUT', ((Date.now() - t0) / 1000).toFixed(1));
    return null;
  }
  const solve = (p, cells) => p.evaluate(cells => {
    const D = window.DICT, prefixes = new Set();
    for (const w of D.words) if (w.length <= 10) for (let i = 1; i < w.length; i++) prefixes.add(w.slice(0, i));
    const found = new Set(), used = new Array(16).fill(false);
    const dfs = (i, s) => {
      s += cells[i];
      if (s.length >= 3 && D.has(s) && !s.includes('q')) found.add(s);
      if (s.length >= 10 || !prefixes.has(s)) return;
      used[i] = true;
      const r = Math.floor(i / 4), c = i % 4;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr, cc = c + dc;
        if ((dr || dc) && rr >= 0 && cc >= 0 && rr < 4 && cc < 4 && !used[rr * 4 + cc]) dfs(rr * 4 + cc, s);
      }
      used[i] = false;
    };
    for (let i = 0; i < 16; i++) dfs(i, '');
    const pts = l => (l <= 4 ? 1 : l === 5 ? 2 : l === 6 ? 3 : l === 7 ? 5 : 11);
    return [...found].sort((a, b) => pts(b.length) - pts(a.length) || b.length - a.length || (a < b ? -1 : 1));
  }, cells);
  async function typeWords(page, words) {
    for (const w of words) {
      await page.keyboard.type(w, { delay: 15 });
      await page.keyboard.press('Enter');
      await sleep(160);
    }
  }

  async function playMatch(label, winner, prevSr, loserWords) {
    const t0 = Date.now();
    const wg = await waitGrid(prevSr);
    if (!wg) return null;
    console.log(label, 'grid same on both:', wg.same, '|', wg.h.sr, 'errors', errCount);
    await sleep(3600); // countdown 3s: typing earlier is ignored by canPlay
    const words = await solve(host, wg.hg);
    console.log(label, 'solvable words', words.length, 'top', words.slice(0, 8).join(' '));
    const winWords = words.slice(0, 6);
    const short = [...words].reverse().find(w => !winWords.includes(w));
    const loseWords = loserWords === 0 ? [] : [words[0], short];
    const winPage = winner === 'host' ? host : guest;
    const losePage = winner === 'host' ? guest : host;
    await typeWords(winPage, winWords);
    if (loseWords.length) await typeWords(losePage, loseWords);
    const mid = await Promise.all([dom(host), dom(guest)]);
    console.log(label, 'typed winner', winWords.join(' '), 'loser', loseWords.join(' ') || '(none)',
      'probes HOST', JSON.stringify(mid[0].p0), JSON.stringify(mid[0].p1),
      'GUEST', JSON.stringify(mid[1].p0), JSON.stringify(mid[1].p1), 'errors', errCount);
    for (let i = 0; i < 400; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      if (h.overlay && g.overlay && /You win!|Your rival wins|draw/.test(h.title) && /You win!|Your rival wins|draw/.test(g.title)
          && /Words:/.test(h.text) && /Words:/.test(g.text)) {
        console.log(label, 'finished in', ((Date.now() - t0) / 1000).toFixed(1), 's HOST', h.title, '|', h.text.replace(/\n/g, ' / '),
          '|', h.primary, ' GUEST', g.title, '|', g.text.replace(/\n/g, ' / '), '|', g.primary, 'errors', errCount);
        return { h, g, sameGrid: wg.same, gridSr: wg.h.sr, winWords, loseWords };
      }
      await sleep(250);
    }
    console.log(label, 'TIMEOUT', JSON.stringify(await dom(host)), JSON.stringify(await dom(guest)));
    return null;
  }

  const end1 = await playMatch('match1', 'host', '', 2);

  let rematchStarted = false, end2 = null;
  if (end1) {
    await guest.click('#ov-primary');
    await sleep(900);
    const gWait = await dom(guest);
    console.log('rematch guest waiting:', gWait.overlay, '|', gWait.title, '|', gWait.text.replace(/\n/g, ' / '), '|', gWait.primary, 'errors', errCount);
    await host.click('#ov-primary');
    for (let i = 0; i < 60 && !rematchStarted; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      rematchStarted = !h.overlay && !g.overlay;
      if (!rematchStarted) await sleep(200);
    }
    console.log('rematch started:', rematchStarted, 'errors', errCount);
    if (rematchStarted) end2 = await playMatch('match2', 'guest', end1.gridSr, 0);
  }

  const mirrored = (e, winner) => {
    if (!e || !e.sameGrid) return false;
    const parse = t => {
      const m = t.match(/You (\d+) – (\d+) Rival\nWords: (\d+) and (\d+) · (\d+) found by both/);
      return m ? m.slice(1).map(Number) : null;
    };
    const h = parse(e.h.text), g = parse(e.g.text);
    if (!h || !g) return false;
    const scoreOk = h[0] === g[1] && h[1] === g[0] && h[2] === g[3] && h[3] === g[2] && h[4] === g[4];
    const winOk = winner === 'host'
      ? (/You win!/.test(e.h.title) && /Your rival wins/.test(e.g.title) && h[0] > h[1])
      : (/Your rival wins/.test(e.h.title) && /You win!/.test(e.g.title) && h[1] > h[0]);
    return scoreOk && winOk;
  };
  const statsH = (await dom(host)).stats, statsG = (await dom(guest)).stats;
  console.log('stats HOST', JSON.stringify(statsH), 'GUEST', JSON.stringify(statsG));
  const ok = !!(end1 && end2 && rematchStarted && mirrored(end1, 'host') && mirrored(end2, 'guest')
    && (!statsH || statsH.direct === false) && (!statsG || statsG.direct === false)); // no pewplay-net: relay is the only path
  console.log('complete:', ok, 'mirrored1', mirrored(end1, 'host'), 'mirrored2', mirrored(end2, 'guest'));
  console.log('ERRORS', errCount);
  logs.slice(0, 20).forEach(l => console.log(l));
  await browser.close();
  server.close();
  process.exit(ok && errCount === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); logs.slice(0, 20).forEach(l => console.log(l)); process.exit(2); });
