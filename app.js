'use strict';
// Who's Most Likely To — the host's browser runs the game; other players connect to it peer-to-peer (PeerJS).
// Add ?local=1 to the URL to play across tabs of one browser (BroadcastChannel) for testing.

const qs = new URLSearchParams(location.search);
const LOCAL = qs.has('local');
const PREFIX = 'suspick-v1-';
const MIN_PLAYERS = 3;
const DISCUSS_SECS = 90;
const JOIN_TIMEOUT_MS = 8000;
const app = document.getElementById('app');

const rid = (n, abc = 'abcdefghijklmnopqrstuvwxyz0123456789') =>
  [...crypto.getRandomValues(new Uint8Array(n))].map(x => abc[x % abc.length]).join('');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const myId = sessionStorage.getItem('pid') || (() => { const id = rid(10); sessionStorage.setItem('pid', id); return id; })();
let myName = localStorage.getItem('name') || '';
let myPhoto = localStorage.getItem('photo') || '';
let photos = {};        // playerId -> small JPEG data URL (sent separately from game state)
const MAX_PHOTO_CHARS = 60000;
const validPhoto = p => typeof p === 'string' && p.startsWith('data:image/jpeg;base64,') && p.length <= MAX_PHOTO_CHARS;
let role = null;        // 'host' | 'client'
let net = null;
let view = null;        // what this device should show
let G = null;           // full game state (host only)
let status = '';
let errorMsg = '';
let roomToJoin = (qs.get('room') || '').toUpperCase();
let discussEndLocal = 0;
let discussTimer = null;
let joinTimer = null;

// ---------- networking ----------
function hostNet(code, onMsg, onReady, onFail) {
  if (LOCAL) {
    const ch = new BroadcastChannel('suspick-' + code);
    ch.onmessage = e => { if (e.data.to === 'host') onMsg(e.data.from, e.data.msg); };
    setTimeout(onReady, 0);
    return { send(pid, msg) { ch.postMessage({ to: pid, msg }); }, close() { ch.close(); } };
  }
  const conns = new Map();
  const peer = new Peer(PREFIX + code);
  peer.on('open', onReady);
  peer.on('error', onFail);
  peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
  peer.on('connection', conn => {
    let pid = null;
    conn.on('data', msg => {
      if (msg && msg.t === 'join' && typeof msg.pid === 'string') { pid = msg.pid; conns.set(pid, conn); }
      if (pid) onMsg(pid, msg);
    });
    conn.on('close', () => { if (pid && conns.get(pid) === conn) { conns.delete(pid); onMsg(pid, { t: 'leave' }); } });
  });
  return { send(pid, msg) { const c = conns.get(pid); if (c && c.open) c.send(msg); }, close() { peer.destroy(); } };
}

function clientNet(code, onMsg, onReady, onFail) {
  if (LOCAL) {
    const ch = new BroadcastChannel('suspick-' + code);
    ch.onmessage = e => { if (e.data.to === myId) onMsg(e.data.msg); };
    setTimeout(onReady, 0);
    return { send(msg) { ch.postMessage({ to: 'host', from: myId, msg }); }, close() { ch.close(); } };
  }
  const peer = new Peer();
  let conn = null;
  peer.on('error', onFail);
  peer.on('open', () => {
    conn = peer.connect(PREFIX + code, { reliable: true });
    conn.on('open', onReady);
    conn.on('data', onMsg);
    conn.on('close', () => onFail({ type: 'closed' }));
  });
  return { send(msg) { if (conn && conn.open) conn.send(msg); }, close() { peer.destroy(); } };
}

// ---------- host: game logic ----------
function startHosting() {
  if (net) net.close();
  role = 'host';
  const code = rid(4, 'ABCDEFGHJKLMNPQRSTUVWXYZ');
  G = { code, hostId: myId, phase: 'lobby', players: [], round: 0, deck: [], prompt: null,
        imposterId: null, roundPlayers: [], answers: {}, votes: {}, discussEnds: 0, result: null, photos: {} };
  addPlayer(myId, myName);
  if (validPhoto(myPhoto)) G.photos[myId] = myPhoto;
  photos = G.photos;
  status = 'Creating room…'; errorMsg = ''; render();
  net = hostNet(code, hostHandle,
    () => { status = ''; keepAwake(); history.replaceState(null, '', location.pathname + (LOCAL ? '?local=1' : '')); broadcast(); },
    err => {
      if (err && err.type === 'unavailable-id') return startHosting();
      fail('Connection problem (' + (err && err.type || err) + '). Check your internet and try again.');
    });
}

function addPlayer(pid, name) {
  name = String(name || '').trim().slice(0, 16) || 'Player';
  const base = name; let n = 2;
  while (G.players.some(p => p.name.toLowerCase() === name.toLowerCase())) name = base + ' ' + n++;
  G.players.push({ id: pid, name, score: 0, connected: true });
}

const player = id => G.players.find(p => p.id === id);
const activeRoundPlayers = () => G.roundPlayers.filter(id => player(id) && player(id).connected);

function hostHandle(pid, msg) {
  if (!msg || typeof msg.t !== 'string') return;
  const p = player(pid);
  const isHost = pid === G.hostId;
  switch (msg.t) {
    case 'join':
      if (p) p.connected = true; else addPlayer(pid, msg.name);
      if (validPhoto(msg.photo)) G.photos[pid] = msg.photo;
      sendPhotos();
      break;
    case 'leave':
      if (!p) return;
      if (G.phase === 'lobby' && !isHost) G.players = G.players.filter(x => x !== p);
      else p.connected = false;
      break;
    case 'answer':
      if (G.phase === 'answer' && G.roundPlayers.includes(pid) && G.roundPlayers.includes(msg.target)) G.answers[pid] = msg.target;
      break;
    case 'vote':
      if (G.phase === 'vote' && G.roundPlayers.includes(pid) && msg.target !== pid && G.roundPlayers.includes(msg.target)) G.votes[pid] = msg.target;
      break;
    case 'start':
      if (isHost && (G.phase === 'lobby' || G.phase === 'result') && G.players.filter(x => x.connected).length >= MIN_PLAYERS) startRound();
      break;
    case 'toVote':
      if (isHost && G.phase === 'reveal') startVote();
      break;
    default: return;
  }
  checkProgress();
  broadcast();
}

function startRound() {
  G.roundPlayers = G.players.filter(p => p.connected).map(p => p.id);
  G.round++;
  if (!G.deck.length) G.deck = shuffle(PROMPTS.map((_, i) => i));
  const pair = PROMPTS[G.deck.pop()];
  const flip = Math.random() < 0.5;
  G.prompt = { real: pair[flip ? 1 : 0], imp: pair[flip ? 0 : 1] };
  G.imposterId = G.roundPlayers[Math.floor(Math.random() * G.roundPlayers.length)];
  G.answers = {}; G.votes = {}; G.result = null;
  G.phase = 'answer';
}

function startVote() {
  clearTimeout(discussTimer);
  G.phase = 'vote';
}

function checkProgress() {
  const active = activeRoundPlayers();
  if (G.phase === 'answer' && active.every(id => id in G.answers)) {
    G.phase = 'reveal';
    G.discussEnds = Date.now() + DISCUSS_SECS * 1000;
    clearTimeout(discussTimer);
    discussTimer = setTimeout(() => { if (G.phase === 'reveal') { startVote(); broadcast(); } }, DISCUSS_SECS * 1000);
  }
  if (G.phase === 'vote' && active.every(id => id in G.votes)) resolveVote();
}

function resolveVote() {
  const tally = {};
  for (const t of Object.values(G.votes)) tally[t] = (tally[t] || 0) + 1;
  const max = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter(k => tally[k] === max);
  const outId = top.length === 1 ? top[0] : null;   // a tie means nobody is voted out
  const caught = outId === G.imposterId;
  for (const [voter, target] of Object.entries(G.votes)) {
    if (voter !== G.imposterId && target === G.imposterId && player(voter)) player(voter).score += 1;
  }
  if (!caught && player(G.imposterId)) player(G.imposterId).score += 3;
  G.result = { tally, outId, caught };
  G.phase = 'result';
}

function viewFor(pid) {
  const v = { code: G.code, phase: G.phase, hostId: G.hostId, me: pid, round: G.round,
    players: G.players.map(({ id, name, score, connected }) => ({ id, name, score, connected })),
    roundPlayers: G.roundPlayers, inRound: G.roundPlayers.includes(pid) };
  if (G.phase !== 'lobby') {
    if (v.inRound) v.myQuestion = pid === G.imposterId ? G.prompt.imp : G.prompt.real;
    v.answered = Object.keys(G.answers);
    v.myAnswer = G.answers[pid] || null;
  }
  if (G.phase === 'reveal' || G.phase === 'vote' || G.phase === 'result') { v.realQuestion = G.prompt.real; v.answers = G.answers; }
  if (G.phase === 'reveal') v.discussLeft = Math.max(0, G.discussEnds - Date.now());
  if (G.phase === 'vote') { v.voted = Object.keys(G.votes); v.myVote = G.votes[pid] || null; }
  if (G.phase === 'result') { v.votes = G.votes; v.result = G.result; v.imposterId = G.imposterId; v.imposterQuestion = G.prompt.imp; }
  return v;
}

function sendPhotos() {
  photos = G.photos;
  for (const p of G.players) if (p.id !== myId && p.connected) net.send(p.id, { t: 'photos', map: G.photos });
}

function broadcast() {
  for (const p of G.players) {
    if (p.id === myId) receive(viewFor(p.id));
    else if (p.connected) net.send(p.id, { t: 'state', s: viewFor(p.id) });
  }
}

// ---------- client ----------
function joinRoom(code) {
  if (net) net.close();
  code = code.trim().toUpperCase();
  role = 'client'; view = null; errorMsg = '';
  status = 'Joining room ' + code + '…'; render();
  history.replaceState(null, '', '?room=' + code + (LOCAL ? '&local=1' : ''));
  clearTimeout(joinTimer);
  joinTimer = setTimeout(() => { if (!view) fail('Could not reach room ' + code + '. Check the code — the host must keep the game open on screen.'); }, JOIN_TIMEOUT_MS);
  net = clientNet(code,
    msg => {
      if (msg && msg.t === 'state') { clearTimeout(joinTimer); receive(msg.s); }
      else if (msg && msg.t === 'photos' && msg.map && typeof msg.map === 'object') { photos = msg.map; if (view) render(); }
    },
    () => net.send({ t: 'join', pid: myId, name: myName, photo: myPhoto }),
    err => fail(err && err.type === 'peer-unavailable'
      ? 'Room ' + code + ' not found. Check the code — the host must keep the game open on screen.'
      : 'Lost connection to the room.'));
}

function receive(v) {
  view = v;
  if (v.phase === 'reveal') discussEndLocal = Date.now() + v.discussLeft;
  render();
}

function act(msg) {
  if (role === 'host') hostHandle(myId, msg); else net.send(msg);
}

function fail(msg) {
  clearTimeout(joinTimer);
  errorMsg = msg; status = '';
  if (role === 'client') view = null;
  render();
}

// ---------- screen wake lock (keeps the host's iPhone awake) ----------
let wakeLock = null;
async function keepAwake() { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && role === 'host') keepAwake(); });
addEventListener('beforeunload', e => { if (role === 'host' && G && G.players.length > 1) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('pagehide', () => { if (role === 'client' && net) net.send({ t: 'leave' }); });

// ---------- rendering ----------
const AV_COLORS = ['#005f73', '#0a9396', '#ee9b00', '#ca6702', '#bb3e03', '#ae2012', '#9b2226'];
function av(id, cls = '') {
  const src = photos[id];
  if (validPhoto(src)) return `<img class="av ${cls}" src="${src}" alt="">`;
  const n = nameOf(id); let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return `<span class="av ${cls}" style="background:${AV_COLORS[Math.abs(h) % AV_COLORS.length]}">${esc(n[0] || '?').toUpperCase()}</span>`;
}
const nameOf = id => { const p = view.players.find(x => x.id === id); return p ? p.name : '?'; };
const joinUrl = code => location.origin + location.pathname + '?room=' + code + (LOCAL ? '&local=1' : '');
const mlt = q => 'Who is most likely to ' + esc(q) + '?';

// Animations play only when the screen changes (new phase/round), not on every state update.
let lastKey = '';
let seenPlayers = new Set();
let justPicked = null;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

function render() {
  if (errorMsg) return renderError();
  if (!role) return renderHome();
  if (!view) { app.innerHTML = `<h1>Who's Most <span>Likely To</span></h1><div class="card center">${esc(status)}</div>`; return; }
  const v = view;
  const isHost = v.hostId === v.me;
  const header = `<div class="row"><div><span class="pill">Room ${esc(v.code)}${v.round ? ' · Round ' + v.round : ''}</span></div><div style="text-align:right"><span class="who">${esc(nameOf(v.me))}${av(v.me)}</span></div></div>`;
  let body = '';
  if (v.phase === 'lobby') body = lobby(v, isHost);
  else if (!v.inRound) body = `<div class="card center"><h2>Round in progress</h2><p class="mute">You'll join from the next round.</p></div>` + scoreboard(v);
  else if (v.phase === 'answer') body = answerScreen(v);
  else if (v.phase === 'reveal') body = revealScreen(v, isHost);
  else if (v.phase === 'vote') body = voteScreen(v);
  else if (v.phase === 'result') body = resultScreen(v, isHost);
  const key = v.phase + ':' + v.round + ':' + v.inRound;
  const fresh = key !== lastKey;
  lastKey = key;
  app.className = (fresh ? 'enter ' : '') + 'ph-' + v.phase;
  app.innerHTML = header + body;
  for (const p of v.players) seenPlayers.add(p.id);
  justPicked = null;
  if (fresh && v.phase === 'result' && v.inRound && !REDUCED) {
    setTimeout(() => v.result.caught ? confetti() : document.body.animate(
      [{ background: '#ae2012' }, { background: 'var(--cream)' }], { duration: 700, easing: 'ease-out' }), 2700);
  }
  const qr = document.getElementById('qr');
  if (qr && window.qrcode) { const q = qrcode(0, 'M'); q.addData(joinUrl(v.code)); q.make(); qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
  tick();
}

function renderHome() {
  app.className = 'enter';
  lastKey = '';
  const joining = !!roomToJoin;
  app.innerHTML = `
    <h1>Who's Most <span>Likely To</span></h1>
    <p class="sub">Everyone answers "who is most likely to…". One player secretly got a different question. Find them.</p>
    <div class="card">
      <div class="center"><label class="pickphoto">${myPhoto ? `<img class="av xl" src="${myPhoto}" alt="">` : `<span class="av xl empty">📷</span>`}
        <input id="photo" type="file" accept="image/*" hidden></label>
        <div class="tag">${myPhoto ? 'Tap to change your photo' : 'Tap to add your photo'}</div></div>
      <label class="tag" for="name">Your name</label>
      <input id="name" maxlength="16" placeholder="e.g. Tanmay" value="${esc(myName)}" autocomplete="off">
      ${joining
        ? `<button data-a="join">Join room ${esc(roomToJoin)}</button>`
        : `<button data-a="host">Host a game</button>
           <div class="row" style="margin-top:8px"><input id="code" maxlength="4" placeholder="CODE" style="text-transform:uppercase;margin:6px 0" autocomplete="off">
           <button class="alt" data-a="join" style="flex:.7">Join</button></div>`}
    </div>
    <div class="card"><h2>How to play</h2>
      <ol class="mute" style="padding-left:20px;margin:0">
        <li>Everyone secretly picks a player for their question.</li>
        <li>The real question and all picks are revealed. One player had a different question: the imposter.</li>
        <li>Argue. The imposter tries to blend in and blame someone else.</li>
        <li>Vote. Catch the imposter for +1, or as the imposter, escape for +3.</li>
      </ol></div>`;
}

function renderError() {
  app.className = 'enter';
  lastKey = '';
  app.innerHTML = `<h1>Who's Most <span>Likely To</span></h1>
    <div class="card"><p class="err">${esc(errorMsg)}</p>
    ${role === 'client' && roomToJoin ? `<button data-a="rejoin">Try again</button>` : ''}
    <button class="alt" data-a="home">Back to start</button></div>`;
}

function lobby(v, isHost) {
  const n = v.players.filter(p => p.connected).length;
  return `
    <div class="card center">
      <div class="tag">Scan or open the link to join</div>
      <div class="code">${esc(v.code)}</div>
      <div class="qr" id="qr"></div>
      <div class="tag" style="word-break:break-all">${esc(joinUrl(v.code))}</div>
      <button class="alt" data-a="share">Share invite link</button>
    </div>
    <div class="card"><h2>Players (${n})</h2><ul class="list">
      ${v.players.map(p => `<li class="${p.connected ? '' : 'off'}${seenPlayers.has(p.id) ? '' : ' new'}"><span class="who">${av(p.id)}${esc(p.name)}${p.id === v.hostId ? ' 👑' : ''}</span><span class="tag">${p.connected ? '' : 'offline'}</span></li>`).join('')}
    </ul></div>
    ${isHost
      ? `<button data-a="start" ${n < MIN_PLAYERS ? 'disabled' : ''}>${n < MIN_PLAYERS ? `Need ${MIN_PLAYERS - n} more player${MIN_PLAYERS - n > 1 ? 's' : ''}` : 'Start game'}</button>
         <p class="tag center">Keep this screen open. You're hosting from this phone.</p>`
      : `<p class="center mute">Waiting for the host to start…</p>`}`;
}

function pickGrid(ids, selected, action) {
  return `<div class="grid">${ids.map((id, i) => `<button class="${id === selected ? 'on' : ''}${id === justPicked ? ' pop' : ''}" style="--i:${i}" data-a="${action}" data-id="${esc(id)}">${av(id, 'lg')}<span>${esc(nameOf(id))}</span></button>`).join('')}</div>`;
}

function answerScreen(v) {
  const done = v.answered.filter(id => v.roundPlayers.includes(id)).length;
  return `
    <div class="flash"><div><small>Round</small>${v.round}</div></div>
    <div class="card qcard"><div class="q"><small>Your secret question</small>${mlt(v.myQuestion)}</div></div>
    <p class="mute">${v.myAnswer ? 'Locked in. You can still change your pick.' : 'Pick a player. Nobody can see your question.'}</p>
    ${pickGrid(v.roundPlayers, v.myAnswer, 'answer')}
    <p class="tag center" style="margin-top:14px">${done}/${v.roundPlayers.length} answered</p>`;
}

function picksList(v) {
  return `<ul class="list">${v.roundPlayers.map((id, i) => `<li style="--i:${i}"><span class="who">${av(id)}${esc(nameOf(id))}</span><span class="who">→ ${v.answers[id] ? av(v.answers[id]) + '<b>' + esc(nameOf(v.answers[id])) + '</b>' : '—'}</span></li>`).join('')}</ul>`;
}

function revealScreen(v, isHost) {
  return `
    <div class="flash"><div>Picks are in!</div></div>
    <div class="card qcard"><div class="q"><small>The question was</small>${mlt(v.realQuestion)}</div>
      <div class="tag" style="margin-top:8px">One player secretly had a different question. Whose pick doesn't fit?</div></div>
    <div class="card picks"><h2>Everyone's picks</h2>${picksList(v)}</div>
    <div class="cd" id="cd"></div><p class="tag center">Discuss out loud, then vote</p>
    ${isHost ? `<button data-a="toVote">Start voting now</button>` : ''}`;
}

function voteScreen(v) {
  const done = v.voted.filter(id => v.roundPlayers.includes(id)).length;
  return `
    <div class="card"><div class="q"><small>Vote</small>Who's the imposter?</div>
      <div class="tag" style="margin-top:6px">Real question: ${mlt(v.realQuestion)}</div></div>
    ${pickGrid(v.roundPlayers.filter(id => id !== v.me), v.myVote, 'vote')}
    <div class="card"><h2>Picks</h2>${picksList(v)}</div>
    <p class="tag center">${done}/${v.roundPlayers.length} voted</p>`;
}

function resultScreen(v, isHost) {
  const r = v.result;
  const imp = nameOf(v.imposterId);
  const headline = r.caught
    ? `<div class="big good stamp">Caught! 🎯</div><p class="center">${esc(imp)} was the imposter.</p>`
    : `<div class="big bad stamp">Escaped! 😈</div><p class="center">${esc(imp)} was the imposter${r.outId ? `, and you voted out ${esc(nameOf(r.outId))}` : ' and the vote was a tie'}.</p>`;
  const tally = v.roundPlayers.map(id => [id, r.tally[id] || 0]).sort((a, b) => b[1] - a[1]);
  const most = Math.max(1, ...tally.map(t => t[1]));
  return `
    <div class="flash suspense"><div>The imposter was<span class="dots"><i>.</i><i>.</i><i>.</i></span></div></div>
    <div class="card verdict"><div class="center imp">${av(v.imposterId, 'xl')}</div>${headline}
      <div class="q" style="font-size:18px"><small>Imposter's question</small>${mlt(v.imposterQuestion)}</div>
      <div class="tag" style="margin-top:8px">Everyone else: ${mlt(v.realQuestion)}</div></div>
    <div class="card"><h2>Votes</h2><ul class="list">
      ${tally.map(([id, n], i) => `<li class="vrow" style="--i:${i};--w:${n / most * 100}%"><span class="who">${av(id)}${esc(nameOf(id))}${id === v.imposterId ? ' 😈' : ''}</span><span>${n} vote${n === 1 ? '' : 's'}</span></li>`).join('')}
    </ul></div>
    ${scoreboard(v)}
    ${isHost
      ? `<button data-a="start" ${v.players.filter(p => p.connected).length < MIN_PLAYERS ? 'disabled' : ''}>Next round</button>`
      : `<p class="center mute">Waiting for the host to start the next round…</p>`}`;
}

function scoreboard(v) {
  const ps = [...v.players].sort((a, b) => b.score - a.score);
  return `<div class="card"><h2>Scores</h2><ul class="list">
    ${ps.map(p => `<li class="${p.connected ? '' : 'off'}"><span class="who">${av(p.id)}${esc(p.name)}</span><b>${p.score}</b></li>`).join('')}</ul></div>`;
}

function tick() {
  const el = document.getElementById('cd');
  if (!el) return;
  const s = Math.max(0, Math.ceil((discussEndLocal - Date.now()) / 1000));
  el.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
setInterval(tick, 250);

// ---------- photo: crop to a square and shrink so it's tiny to send ----------
function loadPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const S = 160, c = document.createElement('canvas'); c.width = c.height = S;
      const m = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S);
      URL.revokeObjectURL(img.src);
      let q = 0.8, out = c.toDataURL('image/jpeg', q);
      while (out.length > MAX_PHOTO_CHARS && q > 0.3) out = c.toDataURL('image/jpeg', q -= 0.15);
      resolve(out);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
app.addEventListener('change', async e => {
  if (e.target.id !== 'photo' || !e.target.files[0]) return;
  const nameEl = document.getElementById('name'); if (nameEl) myName = nameEl.value.trim().slice(0, 16);
  try { myPhoto = await loadPhoto(e.target.files[0]); localStorage.setItem('photo', myPhoto); } catch { /* unreadable image */ }
  render();
});

// ---------- confetti in the palette colours ----------
function confetti() {
  const c = document.createElement('canvas');
  c.className = 'confetti'; c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio;
  document.body.appendChild(c);
  const x = c.getContext('2d'); x.scale(devicePixelRatio, devicePixelRatio);
  const cols = ['#005f73', '#0a9396', '#94d2bd', '#ee9b00', '#ca6702', '#bb3e03', '#ae2012'];
  const bits = Array.from({ length: 140 }, () => ({
    x: innerWidth / 2 + (Math.random() - .5) * 80, y: innerHeight * .35,
    vx: (Math.random() - .5) * 14, vy: -Math.random() * 14 - 4, r: Math.random() * 6.28, vr: (Math.random() - .5) * .4,
    w: 6 + Math.random() * 6, h: 10 + Math.random() * 8, col: cols[Math.floor(Math.random() * cols.length)] }));
  const t0 = performance.now();
  (function frame(t) {
    x.clearRect(0, 0, innerWidth, innerHeight);
    for (const b of bits) {
      b.vy += .35; b.vx *= .99; b.x += b.vx; b.y += b.vy; b.r += b.vr;
      x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.fillStyle = b.col; x.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.r * 2))); x.restore();
    }
    if (t - t0 < 3200) requestAnimationFrame(frame); else c.remove();
  })(t0);
}

// ---------- input ----------
app.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  const a = b.dataset.a;
  const nameEl = document.getElementById('name');
  if (nameEl) { myName = nameEl.value.trim().slice(0, 16); localStorage.setItem('name', myName); }
  if ((a === 'host' || a === 'join') && !myName) { nameEl.focus(); nameEl.placeholder = 'Enter your name first'; return; }
  if (a === 'host') startHosting();
  else if (a === 'join') {
    const codeEl = document.getElementById('code');
    if (codeEl) roomToJoin = codeEl.value.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(roomToJoin)) { codeEl && codeEl.focus(); return; }
    joinRoom(roomToJoin);
  }
  else if (a === 'rejoin') joinRoom(roomToJoin);
  else if (a === 'home') { if (net) net.close(); net = null; role = null; view = null; errorMsg = ''; roomToJoin = ''; history.replaceState(null, '', location.pathname + (LOCAL ? '?local=1' : '')); render(); }
  else if (a === 'start') act({ t: 'start' });
  else if (a === 'toVote') act({ t: 'toVote' });
  else if (a === 'answer' || a === 'vote') justPicked = b.dataset.id;
  if (a === 'answer') act({ t: 'answer', target: b.dataset.id });
  else if (a === 'vote') act({ t: 'vote', target: b.dataset.id });
  else if (a === 'share') {
    const url = joinUrl(view.code);
    try {
      if (navigator.share) await navigator.share({ title: 'Who\'s Most Likely To', text: 'Join my Who\'s Most Likely To game!', url });
      else { await navigator.clipboard.writeText(url); b.textContent = 'Link copied!'; }
    } catch { /* share sheet dismissed */ }
  }
});

render();
