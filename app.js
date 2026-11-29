'use strict';
// Who's Most Likely To — the host's browser runs the game; other players connect to it peer-to-peer (PeerJS).
// ?local=1 plays across tabs of one browser (BroadcastChannel). It's for development only.

const qs = new URLSearchParams(location.search);
const LOCAL = qs.has('local');
const PREFIX = 'wmlt-v2-';
const MIN_PLAYERS = 3;
const PING_MS = 4000;
const STALE_MS = 15000;
const RECONNECT_GIVE_UP_MS = 120000;
const SAVE_KEY = 'wmlt-host-game';
const SAVE_MAX_AGE = 3 * 3600 * 1000;
const REACTIONS = ['😂', '😱', '🤥', '🤔', '🔥', '👀'];
const MAX_PHOTO_CHARS = 60000;
const app = document.getElementById('app');
const fxLayer = document.getElementById('fx');
const toastEl = document.getElementById('toast');

const rid = (n, abc = 'abcdefghijklmnopqrstuvwxyz0123456789') =>
  [...crypto.getRandomValues(new Uint8Array(n))].map(x => abc[x % abc.length]).join('');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const validPhoto = p => typeof p === 'string' && p.startsWith('data:image/jpeg;base64,') && p.length <= MAX_PHOTO_CHARS;
const now = () => Date.now();

let myId = sessionStorage.getItem('pid') || (() => { const id = rid(10); sessionStorage.setItem('pid', id); return id; })();
let myName = localStorage.getItem('name') || '';
let myPhoto = localStorage.getItem('photo') || '';
let role = null;        // 'host' | 'client'
let net = null;
let view = null;        // what this device shows (built by the host for each player)
let photos = {};        // playerId -> photo, sent separately from game state
let G = null;           // full game state (host only)
let status = '';
let errorMsg = '';
let roomToJoin = (qs.get('room') || '').toUpperCase();

// ======================================================================
// Networking
// ======================================================================
function hostNet(code, onMsg, onReady, onFail) {
  if (LOCAL) {
    const ch = new BroadcastChannel('wmlt-' + code);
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
    const ch = new BroadcastChannel('wmlt-' + code);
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

// ======================================================================
// Host: game engine
// ======================================================================
const DEFAULT_SETTINGS = { rounds: 5, imposters: 1, explain: 'all', packs: ['personal', 'classic'], custom: [] };

function newGame(code) {
  return { v: 2, code, hostId: myId, phase: 'lobby', settings: structuredClone(DEFAULT_SETTINGS),
    players: [], photos: {}, round: 0, deck: [], deckSig: '', prompt: null, imposters: [], roundPlayers: [],
    answers: {}, votes: {}, order: [], spot: 0, guess: null, result: null,
    highlight: null, ready: {}, titles: null, shame: [], voteOrder: [], tallyEnds: 0 };
}

function startHosting(resumed) {
  if (net) net.close();
  role = 'host'; errorMsg = '';
  if (!resumed) {
    G = newGame(rid(4, 'ABCDEFGHJKLMNPQRSTUVWXYZ'));
    addPlayer(myId, myName);
    if (validPhoto(myPhoto)) G.photos[myId] = myPhoto;
  }
  photos = G.photos;
  status = resumed ? 'Restoring room ' + G.code + '…' : 'Creating room…';
  render();
  let attempts = 0;
  const open = () => {
    net = hostNet(G.code, hostHandle,
      () => { status = ''; keepAwake(); history.replaceState(null, '', location.pathname + (LOCAL ? '?local=1' : '')); broadcast(); },
      err => {
        if (err && err.type === 'unavailable-id') {
          // On resume, the signalling server can hold the old id for a few seconds.
          if (resumed && attempts++ < 15) { net.close(); setTimeout(open, 2000); return; }
          if (!resumed) { G.code = rid(4, 'ABCDEFGHJKLMNPQRSTUVWXYZ'); net.close(); return open(); }
        }
        if (err && (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')) { toast('Connection hiccup, retrying…'); return; }
        fail('Connection problem (' + (err && err.type || err) + '). Check your internet and try again.');
      });
  };
  open();
}

function addPlayer(pid, name) {
  name = String(name || '').trim().slice(0, 16) || 'Player';
  const base = name; let n = 2;
  while (G.players.some(p => p.name.toLowerCase() === name.toLowerCase())) name = base + ' ' + n++;
  G.players.push({ id: pid, name, score: 0, connected: true, lastSeen: now(),
    stats: { imp: 0, lastImp: 0, escaped: 0, caught: 0, guessed: 0, correctVotes: 0, accused: 0, picked: 0, streak: 0, impStreak: 0 } });
}

const player = id => G.players.find(p => p.id === id);
const connectedPlayers = () => G.players.filter(p => p.connected);
const activeRoundPlayers = () => G.roundPlayers.filter(id => player(id) && player(id).connected);
const lastRound = () => G.round >= G.settings.rounds;

const lastReact = {};
function hostHandle(pid, msg) {
  if (!msg || typeof msg.t !== 'string') return;
  let p = player(pid);
  const isHost = pid === G.hostId;
  const cameBack = !!p && !p.connected && msg.t !== 'leave';
  if (p) { p.lastSeen = now(); if (cameBack) p.connected = true; }
  switch (msg.t) {
    case 'ping':
      net.send(pid, { t: 'pong' });
      if (cameBack) break;   // tell everyone they're back
      return;
    case 'join':
      if (p) p.connected = true;
      else { addPlayer(pid, msg.name); p = player(pid); }
      if (validPhoto(msg.photo)) G.photos[pid] = msg.photo;
      sendPhotos();
      break;
    case 'leave':
      if (!p || isHost) return;
      if (G.phase === 'lobby') removePlayer(pid); else p.connected = false;
      break;
    case 'react':
      if (!p || !REACTIONS.includes(msg.e) || now() - (lastReact[pid] || 0) < 350) return;
      lastReact[pid] = now();
      for (const q of connectedPlayers()) {
        if (q.id === myId) showReaction(pid, msg.e); else net.send(q.id, { t: 'react', from: pid, e: msg.e });
      }
      return;
    case 'settings':
      if (isHost && G.phase === 'lobby') applySettings(msg.s);
      break;
    case 'addCustom': {
      if (!p || G.phase !== 'lobby') return;
      const clean = s => String(s || '').trim().replace(/^who('s| is)? most likely to\s*/i, '').replace(/\?+$/, '').slice(0, 90);
      const a = clean(msg.real), b = clean(msg.imp);
      const mine = G.settings.custom.filter(c => c[2] === pid).length;
      if (a && b && a.toLowerCase() !== b.toLowerCase() && G.settings.custom.length < 60 && (isHost || mine < 3)) {
        G.settings.custom.push([a, b, pid]);
        if (!isHost) toastAll(`${p.name} added an inside joke ✏️`);
      }
      break;
    }
    case 'removeCustom': {
      const c = G.settings.custom[msg.i | 0];
      if (c && G.phase === 'lobby' && (isHost || c[2] === pid)) G.settings.custom.splice(msg.i | 0, 1);
      break;
    }
    case 'kick':
      if (isHost && msg.target !== G.hostId && player(msg.target)) {
        net.send(msg.target, { t: 'kicked' });
        removePlayer(msg.target);
      }
      break;
    case 'start':
      if (isHost && G.phase === 'lobby' && connectedPlayers().length >= MIN_PLAYERS && deckSize() > 0) startRound();
      break;
    case 'answer':
      if (G.phase === 'answer' && G.roundPlayers.includes(pid) && G.roundPlayers.includes(msg.target)) G.answers[pid] = msg.target;
      break;
    case 'doneExplain':
      if (G.phase === 'explain' && isHost) nextSpot();
      break;
    case 'vote':
      if (G.phase === 'vote' && G.roundPlayers.includes(pid) && msg.target !== pid && G.roundPlayers.includes(msg.target)) G.votes[pid] = msg.target;
      break;
    case 'guess':
      if (G.phase === 'guess' && pid === G.guess.who && G.guess.choice === null && msg.i >= 0 && msg.i < G.guess.options.length) {
        G.guess.choice = msg.i | 0;
        finishRound();
      }
      break;
    case 'ready':
      if (G.phase === 'result' && p) G.ready[pid] = true;
      break;
    case 'next':
      if (isHost && G.phase === 'result') advance();
      break;
    case 'skip':
      if (!isHost) return;
      if (G.phase === 'answer') toExplain();
      else if (G.phase === 'explain') nextSpot();
      else if (G.phase === 'vote') resolveVote();
      else if (G.phase === 'guess') finishRound();
      break;
    case 'again':
      if (isHost && G.phase === 'gameover') resetToLobby();
      break;
    default: return;
  }
  checkProgress();
  broadcast();
}

function removePlayer(pid) {
  G.players = G.players.filter(x => x.id !== pid);
  delete G.photos[pid]; delete G.answers[pid]; delete G.votes[pid]; delete G.ready[pid];
  G.order = G.order.filter(x => x !== pid);
  const wasImposter = G.imposters.includes(pid);
  G.roundPlayers = G.roundPlayers.filter(x => x !== pid);
  const midRound = ['answer', 'explain', 'vote', 'tally', 'guess'].includes(G.phase);
  if (midRound && (wasImposter || G.roundPlayers.length < MIN_PLAYERS)) {
    G.round--;
    if (connectedPlayers().length >= MIN_PLAYERS) startRound(); else G.phase = 'lobby';
    toastAll('Round restarted, a player left');
  }
  sendPhotos();
}

function applySettings(s) {
  if (!s || typeof s !== 'object') return;
  const st = G.settings;
  if ([3, 5, 8, 10].includes(s.rounds)) st.rounds = s.rounds;
  if ([1, 2].includes(s.imposters)) st.imposters = s.imposters;
  if (['all', 'quick'].includes(s.explain)) st.explain = s.explain;
  if (Array.isArray(s.packs)) st.packs = s.packs.filter(k => PACKS[k]).slice(0, 10);
}

function deckSize() {
  return G.settings.packs.reduce((n, k) => n + (PACKS[k] ? PACKS[k].pairs.length : 0), 0) + G.settings.custom.length;
}

function drawPair() {
  const sig = G.settings.packs.join(',') + '|' + G.settings.custom.length;
  if (sig !== G.deckSig || !G.deck.length) {
    const keys = [];
    for (const k of G.settings.packs) if (PACKS[k]) PACKS[k].pairs.forEach((_, i) => keys.push(k + ':' + i));
    G.settings.custom.forEach((_, i) => keys.push('custom:' + i));
    G.deck = shuffle(keys); G.deckSig = sig;
  }
  const [k, i] = G.deck.pop().split(':');
  return k === 'custom' ? G.settings.custom[+i] : PACKS[k].pairs[+i];
}

function allQuestions() {
  const out = [];
  for (const k of G.settings.packs) if (PACKS[k]) for (const pr of PACKS[k].pairs) out.push(...pr);
  for (const pr of G.settings.custom) out.push(pr[0], pr[1]);
  if (out.length < 8) for (const pr of PACKS.classic.pairs) out.push(...pr);
  return out;
}

function startRound() {
  G.roundPlayers = connectedPlayers().map(p => p.id);
  G.round++;
  const pair = drawPair();
  const flip = Math.random() < 0.5;
  // {name} in a question becomes a random player's name (the same one in both questions)
  const subject = player(G.roundPlayers[Math.floor(Math.random() * G.roundPlayers.length)]).name;
  const fill = q => q.replace(/\{name\}/gi, subject);
  G.prompt = { real: fill(pair[flip ? 1 : 0]), imp: fill(pair[flip ? 0 : 1]), subject };
  const count = G.settings.imposters === 2 && G.roundPlayers.length >= 7 ? 2 : 1;
  // Whoever has been imposter least (and longest ago) goes next; ties are random.
  const stat = id => player(id).stats;
  G.imposters = shuffle([...G.roundPlayers])
    .sort((a, b) => (stat(a).imp - stat(b).imp) || ((stat(a).lastImp || 0) - (stat(b).lastImp || 0)))
    .slice(0, count);
  for (const id of G.imposters) { stat(id).imp++; stat(id).lastImp = G.round; }
  G.answers = {}; G.votes = {}; G.order = []; G.spot = 0; G.guess = null; G.result = null; G.highlight = null; G.ready = {};
  G.phase = 'answer';
}

function toExplain() {
  for (const t of Object.values(G.answers)) if (player(t)) player(t).stats.picked++;
  G.order = shuffle(activeRoundPlayers().filter(id => G.answers[id]));
  if (G.settings.explain === 'quick' && G.order.length > 3) {
    // the rarer your pick, the more suspicious it looks: those players explain
    const picks = {};
    for (const t of Object.values(G.answers)) picks[t] = (picks[t] || 0) + 1;
    G.order = shuffle(G.order.sort((a, b) => picks[G.answers[a]] - picks[G.answers[b]]).slice(0, 3));
  }
  if (!G.order.length) return toVote();
  G.spot = 0;
  G.phase = 'explain';
}

function nextSpot() {
  G.spot++;
  if (G.spot >= G.order.length) return toVote();
}

function toVote() {
  G.votes = {};
  G.phase = 'vote';
}

function resolveVote() {
  const tally = {};
  for (const t of Object.values(G.votes)) tally[t] = (tally[t] || 0) + 1;
  const max = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter(k => tally[k] === max);
  const outId = max > 0 && top.length === 1 ? top[0] : null;   // a tie means nobody is voted out
  const gains = {};
  const gain = (id, n) => { if (player(id)) { player(id).score += n; gains[id] = (gains[id] || 0) + n; } };
  for (const [voter, target] of Object.entries(G.votes)) {
    if (!G.imposters.includes(voter) && G.imposters.includes(target)) { gain(voter, 1); player(voter) && player(voter).stats.correctVotes++; }
  }
  for (const [id, n] of Object.entries(tally)) if (!G.imposters.includes(id) && player(id)) player(id).stats.accused += n;
  G.result = { tally, outId, gains, caughtId: G.imposters.includes(outId) ? outId : null, guessed: null };
  if (G.result.caughtId) {
    const decoys = shuffle(allQuestions().map(q => q.replace(/\{name\}/gi, G.prompt.subject || 'them')).filter(q => q !== G.prompt.real && q !== G.prompt.imp)).slice(0, 3);
    G.guess = { who: outId, options: shuffle([G.prompt.real, ...decoys]), choice: null };
  }
  // Votes flip in one at a time, then the verdict follows on its own.
  G.voteOrder = shuffle(Object.keys(G.votes));
  G.tallyEnds = now() + tallyMs(G.voteOrder.length);
  G.phase = 'tally';
}

const tallyMs = n => (1.5 + n * 0.6 + 2.4) * 1000;
let tallyTimer = null;
function armTally() {
  clearTimeout(tallyTimer);
  if (G.phase !== 'tally') return;
  tallyTimer = setTimeout(() => {
    if (G.phase !== 'tally') return;
    if (G.result.caughtId) G.phase = 'guess'; else finishRound();
    broadcast();
  }, Math.max(0, G.tallyEnds - now()));
}

function finishRound() {
  const r = G.result;
  const gain = (id, n) => { if (player(id)) { player(id).score += n; r.gains[id] = (r.gains[id] || 0) + n; } };
  if (G.guess) {
    r.guessed = G.guess.choice !== null && G.guess.options[G.guess.choice] === G.prompt.real;
    r.guessChoice = G.guess.choice === null ? null : G.guess.options[G.guess.choice];
  }
  for (const id of G.imposters) {
    const p = player(id); if (!p) continue;
    if (id === r.caughtId) { p.stats.caught++; if (r.guessed) { p.stats.guessed++; gain(id, 2); } }
    else { p.stats.escaped++; gain(id, 3); }
  }
  r.crewWin = !!r.caughtId && !r.guessed && G.imposters.length === 1;
  r.streaks = [];
  for (const id of G.roundPlayers) {
    const p = player(id); if (!p) continue;
    if (G.imposters.includes(id)) p.stats.impStreak = id === r.caughtId ? 0 : (p.stats.impStreak || 0) + 1;
    else p.stats.streak = G.imposters.includes(G.votes[id]) ? (p.stats.streak || 0) + 1 : 0;
    const n = G.imposters.includes(id) ? p.stats.impStreak : p.stats.streak;
    if (n >= 2) r.streaks.push({ id, n, liar: G.imposters.includes(id) });
  }
  // "4 of you think Asha is most likely to…" (crew answers only, so it's about the real question)
  const counts = {};
  for (const [voter, t] of Object.entries(G.answers)) if (!G.imposters.includes(voter)) counts[t] = (counts[t] || 0) + 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  G.highlight = best && best[1] >= 2 ? { id: best[0], n: best[1], crew: Object.values(counts).reduce((a, b) => a + b, 0) } : null;
  if (G.highlight) (G.shame = G.shame || []).push({ ...G.highlight, q: G.prompt.real, round: G.round });
  G.ready = {};
  G.phase = 'result';
}

function advance() {
  if (lastRound()) { G.titles = computeTitles(); G.phase = 'gameover'; }
  // never throw away a game in progress: wait for people to reconnect instead
  else if (connectedPlayers().length >= MIN_PLAYERS) startRound();
  else toastAll(`Waiting for players to reconnect (need ${MIN_PLAYERS})`);
}

function computeTitles() {
  const defs = [
    ['Master Liar', '😈', p => p.stats.escaped * 2 + p.stats.guessed, p => `escaped ${p.stats.escaped}× as the imposter`],
    ['Detective', '🕵️', p => p.stats.correctVotes, p => `spotted the imposter ${p.stats.correctVotes}×`],
    ['Always Sus', '👀', p => p.stats.accused, p => `got ${plural(p.stats.accused, 'vote')} while innocent`],
    ["Everyone's Pick", '⭐', p => p.stats.picked, p => `picked ${p.stats.picked}× by the group`],
    ['Caught Red-Handed', '🚨', p => p.stats.caught, p => `caught ${p.stats.caught}× as the imposter`],
  ];
  const out = [];
  for (const [title, emoji, score, detail] of defs) {
    const best = [...G.players].sort((a, b) => score(b) - score(a))[0];
    if (best && score(best) > 0) out.push({ title, emoji, id: best.id, detail: detail(best) });
  }
  return out;
}

function resetToLobby() {
  for (const p of G.players) { p.score = 0; for (const k in p.stats) p.stats[k] = 0; }
  G.players = G.players.filter(p => p.connected);
  Object.assign(G, { phase: 'lobby', round: 0, prompt: null, imposters: [], roundPlayers: [], answers: {}, votes: {},
    order: [], guess: null, result: null, highlight: null, ready: {}, titles: null, shame: [] });
}

function checkProgress() {
  const active = activeRoundPlayers();
  if (G.phase === 'answer' && active.length && active.every(id => id in G.answers)) toExplain();
  if (G.phase === 'result') {
    const cp = connectedPlayers();
    if (cp.length >= MIN_PLAYERS && cp.every(p => G.ready[p.id])) advance();
  }
}

// Mark players who stopped pinging as offline so the game doesn't wait on them.
setInterval(() => {
  if (role !== 'host' || !G || !net) return;
  let changed = false;
  for (const p of G.players) {
    if (p.id !== myId && p.connected && now() - p.lastSeen > STALE_MS) { p.connected = false; changed = true; }
  }
  if (changed) { checkProgress(); broadcast(); }
}, 2000);

function viewFor(pid) {
  const inRound = G.roundPlayers.includes(pid);
  const v = { code: G.code, phase: G.phase, hostId: G.hostId, me: pid, round: G.round, rounds: G.settings.rounds,
    settings: G.settings, deckSize: deckSize(),
    players: G.players.map(({ id, name, score, connected, stats }) => ({ id, name, score, connected, streak: stats.streak || 0, impStreak: stats.impStreak || 0 })),
    roundPlayers: G.roundPlayers, inRound };
  const ph = G.phase;
  if (ph !== 'lobby' && ph !== 'gameover') {
    if (inRound) v.myQuestion = G.imposters.includes(pid) ? G.prompt.imp : G.prompt.real;
    v.answered = Object.keys(G.answers);
    v.myAnswer = G.answers[pid] || null;
  }
  if (['explain', 'vote', 'tally', 'guess', 'result'].includes(ph)) { v.realQuestion = G.prompt.real; v.answers = G.answers; }
  if (ph === 'tally') { v.votes = G.votes; v.voteOrder = G.voteOrder; v.outId = G.result.outId; }
  if (ph === 'explain') { v.order = G.order; v.spot = G.spot; }
  if (ph === 'vote') { v.voted = Object.keys(G.votes); v.myVote = G.votes[pid] || null; }
  if (ph === 'guess') {
    v.guess = { who: G.guess.who, options: G.guess.options };
    v.result = { tally: G.result.tally, outId: G.result.outId };
  }
  if (ph === 'result') {
    v.result = G.result; v.imposters = G.imposters; v.imposterQuestion = G.prompt.imp; v.votes = G.votes;
    v.highlight = G.highlight; v.ready = Object.keys(G.ready); v.last = lastRound();
  }
  if (ph === 'gameover') { v.titles = G.titles; v.shame = G.shame || []; }
  return v;
}

function sendPhotos() {
  photos = G.photos;
  for (const p of G.players) if (p.id !== myId && p.connected) net.send(p.id, { t: 'photos', map: G.photos });
}

function broadcast() {
  if (!net) return;
  armTally();
  save();
  for (const p of G.players) {
    if (p.id === myId) receive(viewFor(p.id));
    else if (p.connected) net.send(p.id, { t: 'state', s: viewFor(p.id) });
  }
}

function toastAll(text) {
  for (const p of connectedPlayers()) { if (p.id === myId) toast(text); else net.send(p.id, { t: 'toast', text }); }
}

// ---------- host save / resume (survives Safari reloading the page) ----------
function save() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ at: now(), G })); } catch { /* storage full */ }
}
function savedGame() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && s.G && s.G.v === 2 && now() - s.at < SAVE_MAX_AGE && s.G.players.length) return s;
  } catch { /* corrupt save */ }
  return null;
}
function resumeHosting() {
  const s = savedGame(); if (!s) return;
  G = s.G;
  myId = G.hostId; sessionStorage.setItem('pid', myId);
  for (const p of G.players) { p.connected = p.id === myId; p.lastSeen = now(); }
  startHosting(true);
}

// ======================================================================
// Client: join, auto-reconnect
// ======================================================================
const link = { code: '', joined: false, lastHeard: 0, reconnecting: false, since: 0, retry: null, joinTimer: null };

// Remember which player this phone is in each room, so reopening the link keeps your seat and score.
function takeSeat(code) {
  if (LOCAL) return;   // tabs share localStorage in local test mode
  const key = 'wmlt-seat-' + code;
  const saved = localStorage.getItem(key);
  if (saved) myId = saved; else localStorage.setItem(key, myId);
  sessionStorage.setItem('pid', myId);
}

function joinRoom(code) {
  link.code = code.trim().toUpperCase();
  takeSeat(link.code);
  link.joined = false; link.reconnecting = false;
  role = 'client'; view = null; errorMsg = '';
  status = 'Joining room ' + link.code + '…'; render();
  history.replaceState(null, '', '?room=' + link.code + (LOCAL ? '&local=1' : ''));
  clearTimeout(link.joinTimer);
  link.joinTimer = setTimeout(() => { if (!link.joined) fail('Could not reach room ' + link.code + '. Check the code, and that the host still has the game open.'); }, 10000);
  connect();
}

function connect() {
  if (net) net.close();
  net = clientNet(link.code, onHostMsg,
    () => net.send({ t: 'join', pid: myId, name: myName, photo: myPhoto }),
    err => {
      if (!link.joined) {
        if (err && err.type === 'peer-unavailable') fail('Room ' + link.code + " doesn't exist. Check the code, and that the host still has the game open.");
        return;
      }
      startReconnect();
    });
}

function onHostMsg(msg) {
  if (!msg) return;
  link.lastHeard = now();
  if (link.reconnecting) { link.reconnecting = false; clearTimeout(link.retry); toast('Back in the game', 1500); }
  if (msg.t === 'state') { clearTimeout(link.joinTimer); link.joined = true; receive(msg.s); }
  else if (msg.t === 'photos' && msg.map && typeof msg.map === 'object') { photos = msg.map; if (view) render(); }
  else if (msg.t === 'react') showReaction(msg.from, msg.e);
  else if (msg.t === 'toast') toast(String(msg.text).slice(0, 80));
  else if (msg.t === 'kicked') { link.joined = false; if (net) net.close(); net = null; fail('The host removed you from the room.'); }
}

function startReconnect() {
  if (!link.joined || errorMsg) return;
  if (!link.reconnecting) { link.reconnecting = true; link.since = now(); }
  toast('Reconnecting…', 0);
  clearTimeout(link.retry);
  if (now() - link.since > RECONNECT_GIVE_UP_MS) { link.reconnecting = false; return fail('Lost connection to the room. Is the host still playing?'); }
  link.retry = setTimeout(() => { connect(); setTimeout(() => { if (link.reconnecting) startReconnect(); }, 4000); }, 1500);
}

setInterval(() => {
  if (role !== 'client' || !link.joined || link.reconnecting || !net) return;
  net.send({ t: 'ping' });
  if (now() - link.lastHeard > STALE_MS) startReconnect();
}, PING_MS);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (role === 'host') keepAwake();
  if (role === 'client' && link.joined && now() - link.lastHeard > PING_MS * 1.5) startReconnect();
});

function receive(v) {
  view = v;
  render();
}

function act(msg) {
  if (role === 'host') hostHandle(myId, msg); else if (net) net.send(msg);
}

function fail(msg) {
  clearTimeout(link.joinTimer);
  errorMsg = msg; status = '';
  if (role === 'client') view = null;
  toast('');
  render();
}

// ---------- wake lock keeps the host's phone awake ----------
async function keepAwake() { try { await navigator.wakeLock?.request('screen'); } catch { /* unsupported */ } }
addEventListener('beforeunload', e => { if (role === 'host' && G && G.players.length > 1) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('pagehide', () => { if (role === 'client' && net && G === null && view && view.phase === 'lobby') net.send({ t: 'leave' }); });

// ======================================================================
// UI helpers: toast, reactions, avatars
// ======================================================================
let toastTimer = null;
function toast(text, ms = 2200) {
  clearTimeout(toastTimer);
  if (!text) { toastEl.className = ''; return; }
  toastEl.textContent = text; toastEl.className = 'show';
  if (ms) toastTimer = setTimeout(() => { toastEl.className = ''; }, ms);
}

function showReaction(from, e) {
  if (!REACTIONS.includes(e)) return;
  Sound.play('react');
  const el = document.createElement('div');
  el.className = 'float';
  el.style.left = (8 + Math.random() * 78) + '%';
  el.style.setProperty('--drift', (Math.random() * 60 - 30) + 'px');
  el.innerHTML = `<span class="e">${e}</span>${view && view.players.some(p => p.id === from) ? av(from, 'xs') : ''}`;
  fxLayer.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function av(id, cls = '') {
  const src = photos[id];
  if (validPhoto(src)) return `<img class="av ${cls}" src="${src}" alt="">`;
  const n = nameOf(id);
  return `<span class="av ${cls}" style="background:${colorFor(id)}">${esc((n[0] || '?').toUpperCase())}</span>`;
}
function badge(id) {
  const p = view && view.players.find(x => x.id === id);
  if (!p) return '';
  return (p.streak >= 2 ? `<span class="streak" title="Caught the imposter ${p.streak} rounds in a row">🔥${p.streak}</span>` : '')
    + (p.impStreak >= 2 ? `<span class="streak liar" title="Escaped ${p.impStreak} rounds in a row">🍀${p.impStreak}</span>` : '');
}
function nameOf(id) { const p = view && view.players.find(x => x.id === id); return p ? p.name : '?'; }
const joinUrl = code => location.origin + location.pathname + '?room=' + code + (LOCAL ? '&local=1' : '');
const mlt = q => 'Who is most likely to ' + esc(q) + '?';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ======================================================================
// Rendering. Animations play when the screen changes, not on every update.
// ======================================================================
let lastKey = '', lastSpotKey = '', seenPlayers = new Set(), justPicked = null, firstLobby = true;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const title = `<h1 class="logo">Who's Most<span>Likely To</span></h1>`;

function render() {
  const keep = captureInputs();
  if (errorMsg) renderError();
  else if (!role) renderHome();
  else if (!view) { app.className = 'enter'; app.innerHTML = `${title}<div class="card center"><div class="spinner"></div>${esc(status)}</div>`; }
  else renderGame();
  restoreInputs(keep);
  document.body.classList.toggle('reacting', !!document.querySelector('.reactbar'));
}

// Keep typed text and focus when a state update re-renders the screen.
function captureInputs() {
  const a = document.activeElement;
  const vals = {};
  app.querySelectorAll('input[id]:not([type=file])').forEach(i => { vals[i.id] = i.value; });
  return { vals, focus: a && a.id && app.contains(a) ? a.id : null, sel: a && a.selectionStart };
}
function restoreInputs(k) {
  for (const [id, val] of Object.entries(k.vals)) { const i = document.getElementById(id); if (i && i.dataset.keep !== 'no') i.value = val; }
  if (k.focus) { const f = document.getElementById(k.focus); if (f) { f.focus(); try { f.setSelectionRange(k.sel, k.sel); } catch { /* not a text input */ } } }
}

function renderGame() {
  const v = view;
  const isHost = v.hostId === v.me;
  const key = v.phase + ':' + v.round + ':' + v.inRound;
  const fresh = key !== lastKey;
  lastKey = key;
  const roundLabel = v.round && v.phase !== 'lobby' && v.phase !== 'gameover' ? ` · ${v.round}/${v.rounds}` : '';
  const header = `<header class="top">
      <span class="pill">Room ${esc(v.code)}${roundLabel}</span>
      <button class="icon" data-a="mute" aria-label="Sound">${Sound.muted ? '🔇' : '🔊'}</button>
      <span class="who me">${esc(nameOf(v.me))}${av(v.me)}</span></header>`;
  let body;
  if (v.phase === 'lobby') body = lobby(v, isHost);
  else if (v.phase === 'gameover') body = gameOver(v, isHost);
  else if (!v.inRound) body = spectator(v);
  else body = { answer: answerScreen, explain: explainScreen, vote: voteScreen, tally: tallyScreen, guess: guessScreen, result: resultScreen }[v.phase](v, isHost);
  const reacts = ['explain', 'vote', 'tally', 'guess', 'result', 'gameover'].includes(v.phase) || (!v.inRound && v.phase !== 'lobby')
    ? `<nav class="reactbar">${REACTIONS.map(e => `<button data-a="react" data-e="${e}">${e}</button>`).join('')}</nav>` : '';
  app.className = (fresh && !REDUCED ? 'enter ' : '') + 'ph-' + v.phase;
  app.innerHTML = header + body + reacts;
  if (fresh) phaseSounds(v);
  for (const p of v.players) seenPlayers.add(p.id);
  justPicked = null;
  const qr = document.getElementById('qr');
  if (qr && window.qrcode) { const q = qrcode(0, 'M'); q.addData(joinUrl(v.code)); q.make(); qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
}

function phaseSounds(v) {
  if (REDUCED) return;
  const inR = v.inRound;
  if (v.phase === 'answer' && inR) { Sound.play('whoosh'); Sound.play('deal', 1.05); }
  if (v.phase === 'explain') { Sound.play('whoosh'); Sound.play('deal', 1.05); v.roundPlayers.forEach((_, i) => Sound.play('tap', 1.9 + i * 0.35)); }
  if (v.phase === 'vote') Sound.play('pop');
  if (v.phase === 'tally') {
    Sound.play('whoosh');
    v.voteOrder.forEach((_, i) => Sound.play('deal', 1.5 + i * 0.6));
    Sound.play('stamp', 1.5 + v.voteOrder.length * 0.6 + 0.3);
  }
  if (v.phase === 'guess') { Sound.play('drumroll', 2.3); Sound.play('stamp', 2.9); }
  if (v.phase === 'result') {
    const r = v.result, fromGuess = !!r.caughtId;
    const iWon = v.imposters.includes(v.me) ? !r.crewWin : r.crewWin;
    if (!fromGuess) { Sound.play('drumroll', 2.3); Sound.play('stamp', 2.9); }
    else Sound.play('stamp', 1.2);
    Sound.play(iWon ? 'win' : 'lose', fromGuess ? 1.5 : 3.1);
    setTimeout(() => { if (iWon) confetti(); else document.body.animate([{ background: '#ae2012' }, { background: 'var(--cream)' }], { duration: 700, easing: 'ease-out' }); }, fromGuess ? 1300 : 2950);
  }
  if (v.phase === 'gameover') { Sound.play('fanfare', 1.2); setTimeout(confetti, 1300); }
}

function renderHome() {
  app.className = 'enter'; lastKey = '';
  const joining = !!roomToJoin;
  const s = !joining && savedGame();
  app.innerHTML = `
    ${title}
    <p class="sub">Everyone answers the same question about the group, except one secret imposter who got a different one. Can you spot them?</p>
    ${s ? `<div class="card resume"><div class="row"><div><div class="label">Game in progress</div>
        <b>Room ${esc(s.G.code)}</b> · ${plural(s.G.players.length, 'player')}${s.G.round ? ` · round ${s.G.round}/${s.G.settings.rounds}` : ''}</div></div>
        <div class="row"><button data-a="resume">Resume hosting</button><button class="alt" data-a="discard" style="flex:.6">Discard</button></div></div>` : ''}
    <div class="card">
      <div class="center"><label class="pickphoto">${myPhoto ? `<img class="av xl" src="${myPhoto}" alt="">` : `<span class="av xl empty">📷</span>`}
        <input id="photo" type="file" accept="image/*" hidden></label>
        <div class="tag">${myPhoto ? 'Tap to change your photo' : 'Add a photo so friends know it’s you'}</div></div>
      <label class="label" for="name">Your name</label>
      <input id="name" maxlength="16" placeholder="e.g. Tanmay" value="${esc(myName)}" autocomplete="off" data-keep="no">
      ${joining
        ? `<button data-a="join">Join room ${esc(roomToJoin)}</button>
           <button class="link" data-a="home">Host your own game instead</button>`
        : `<button data-a="host">Host a game</button>
           <div class="or"><span>or join a friend</span></div>
           <div class="row"><input id="code" maxlength="4" placeholder="CODE" class="codein" autocomplete="off" autocapitalize="characters" data-keep="no">
           <button class="alt" data-a="join" style="flex:.7">Join</button></div>`}
    </div>
    <div class="card howto"><h2>How it works</h2>
      <div class="steps">
        <div><b>1</b><span><strong>Pick.</strong> Everyone secretly picks who fits their question. One player's question is different.</span></div>
        <div><b>2</b><span><strong>Explain.</strong> The real question and all picks are revealed. Everyone defends their pick.</span></div>
        <div><b>3</b><span><strong>Vote.</strong> Find the imposter. If they're caught, they get one last chance to guess the real question.</span></div>
      </div>
      <p class="tag">+1 for catching the imposter · +3 for escaping as the imposter · +2 for a correct last-chance guess</p>
    </div>`;
}

function renderError() {
  app.className = 'enter'; lastKey = '';
  app.innerHTML = `${title}
    <div class="card"><p class="err">${esc(errorMsg)}</p>
    ${role === 'client' && link.code ? `<button data-a="rejoin">Try again</button>` : ''}
    <button class="alt" data-a="home">Back to start</button></div>`;
}

// ---------- lobby ----------
function lobby(v, isHost) {
  const n = v.players.filter(p => p.connected).length;
  const st = v.settings;
  const need = MIN_PLAYERS - n;
  return `
    <div class="card center invite">
      <div class="label">Scan to join</div>
      <div class="qr" id="qr"></div>
      <div class="code">${esc(v.code)}</div>
      <button class="alt" data-a="share">Share invite link</button>
    </div>
    <div class="card"><h2>Players <span class="count">${n}</span></h2><ul class="list">
      ${v.players.map(p => `<li class="${p.connected ? '' : 'off'}${seenPlayers.has(p.id) ? '' : ' new'}"><span class="who">${av(p.id)}${esc(p.name)}${p.id === v.hostId ? ' <span class="crown">👑</span>' : ''}${p.id === v.me ? ' <span class="tag">(you)</span>' : ''}</span>
        ${isHost && p.id !== v.me ? `<button class="x" data-a="kick" data-id="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">✕</button>` : `<span class="tag">${p.connected ? '' : 'offline'}</span>`}</li>`).join('')}
    </ul>${need > 0 ? `<p class="tag center waitmore">Waiting for ${plural(need, 'more player')}…</p>` : ''}</div>
    ${jokesCard(v, isHost)}
    ${isHost ? settingsCard(v) : `<div class="card"><h2>Game settings</h2><p class="mute">${st.rounds} rounds · ${st.explain === 'quick' ? 'quick explain' : 'everyone explains'} · ${st.packs.filter(k => PACKS[k]).map(k => PACKS[k].emoji + ' ' + PACKS[k].name).join(', ')}</p></div>`}
    ${isHost
      ? `<button class="go" data-a="start" ${n < MIN_PLAYERS || !v.deckSize ? 'disabled' : ''}>${n < MIN_PLAYERS ? `Need ${plural(need, 'more player')}` : !v.deckSize ? 'Pick a question pack' : 'Start game'}</button>
         <p class="tag center">You're hosting. Keep this screen open during the game.</p>`
      : `<div class="card center waiting"><div class="dots"><i></i><i></i><i></i></div>Waiting for the host to start</div>`}`;
}

function seg(name, value, options, fmt = x => x) {
  return `<div class="seg">${options.map(o => `<button class="${o === value ? 'on' : ''}" data-a="set" data-k="${name}" data-v="${o}">${fmt(o)}</button>`).join('')}</div>`;
}

function settingsCard(v) {
  const st = v.settings;
  const n = v.players.filter(p => p.connected).length;
  return `<div class="card settings"><h2>Game settings</h2>
    <div class="label">Rounds</div>${seg('rounds', st.rounds, [3, 5, 8, 10])}
    <div class="label">Imposters</div>${seg('imposters', st.imposters, [1, 2])}
    ${st.imposters === 2 ? `<p class="tag">${n >= 7 ? 'Two imposters with 7+ players.' : `Two imposters starts at 7 players (${n} now). Until then there's one.`}</p>` : ''}
    <div class="label">Question packs</div>
    <div class="chips">${Object.entries(PACKS).map(([k, p]) => `<button class="chip ${st.packs.includes(k) ? 'on' : ''}" data-a="pack" data-k="${k}">${p.emoji} ${p.name}</button>`).join('')}</div>
    <div class="label">Explain turns</div>${seg('explain', st.explain || 'all', ['all', 'quick'], x => x === 'all' ? 'Everyone' : 'Quick · 3 most sus')}
    ${st.explain === 'quick' ? `<p class="tag">Only the 3 players with the most unusual picks explain. Good for big groups.</p>` : ''}
  </div>`;
}

// Everyone can add up to 3 inside-joke questions. Players only see their own (no spoilers); the host sees all.
function jokesCard(v, isHost) {
  const all = v.settings.custom.map((c, i) => ({ real: c[0], imp: c[1], by: c[2], i }));
  const mine = all.filter(c => c.by === v.me);
  const shown = isHost ? all : mine;
  const others = all.length - mine.length;
  const canAdd = isHost || mine.length < 3;
  return `<div class="card jokes"><h2>✏️ Inside jokes${all.length ? ` <span class="count">${all.length}</span>` : ''}</h2>
    <p class="tag">Add questions about your group. Make the two point at opposite kinds of people, so the imposter has to bluff.</p>
    ${shown.map(c => `<div class="cq">${c.by ? av(c.by, 'sm') : ''}<div><b>…${esc(c.real)}?</b><span>vs …${esc(c.imp)}?</span></div>${isHost || c.by === v.me ? `<button class="x" data-a="delCustom" data-i="${c.i}" aria-label="Remove">✕</button>` : ''}</div>`).join('')}
    ${!isHost && others ? `<p class="tag">+ ${plural(others, 'secret question')} from others 🤫</p>` : ''}
    ${canAdd ? `<details ${all.length ? '' : 'open'}><summary>Add a question</summary>
      <p class="tag">Tip: write <b>{name}</b> and a random player's name gets dropped in, e.g. "borrow {name}'s charger".</p>
      <input id="cReal" maxlength="90" placeholder="Most likely to… (everyone gets this)">
      <input id="cImp" maxlength="90" placeholder="Most likely to… (the imposter gets this)">
      <button class="alt" data-a="addCustom">Add question</button></details>` : `<p class="tag">You've added 3, nice.</p>`}
  </div>`;
}

// ---------- round screens ----------
function pickGrid(ids, selected, action) {
  return `<div class="grid">${ids.map((id, i) => `<button class="${id === selected ? 'on' : ''}${id === justPicked ? ' pop' : ''}" style="--i:${i}" data-a="${action}" data-id="${esc(id)}">${av(id, 'lg')}<span>${esc(nameOf(id))}${badge(id)}</span></button>`).join('')}</div>`;
}

function waitingFor(v, doneIds, isHost) {
  const missing = v.roundPlayers.filter(id => !doneIds.includes(id) && v.players.find(p => p.id === id && p.connected));
  if (!missing.length) return '';
  return `<div class="waitrow"><span class="faces">${missing.map(id => av(id, 'sm')).join('')}</span>
    <span class="tag">Waiting for ${missing.map(id => esc(nameOf(id))).join(', ')}</span>
    ${isHost ? `<button class="link" data-a="skip">Skip</button>` : ''}</div>`;
}

function answerScreen(v, isHost) {
  return `
    <div class="flash"><div><small>Round</small>${v.round}</div></div>
    <div class="card qcard"><div class="q"><small>Your secret question</small>${mlt(v.myQuestion)}</div></div>
    <p class="hint">${v.myAnswer ? '🔒 Locked in. You can still change your pick.' : 'Pick a player. Only you can see your question.'}</p>
    ${pickGrid(v.roundPlayers, v.myAnswer, 'answer')}
    ${waitingFor(v, v.answered, isHost)}`;
}

function picksList(v, cur = null, doneUpTo = -1) {
  return `<ul class="list picks">${v.roundPlayers.map((id, i) => {
    const pos = v.order ? v.order.indexOf(id) : -1;
    const cls = id === cur ? 'cur' : pos >= 0 && pos < doneUpTo ? 'done' : '';
    return `<li class="${cls}" style="--i:${i}"><span class="who">${av(id)}${esc(nameOf(id))}</span><span class="who arrow">${v.answers[id] ? av(v.answers[id]) + '<b>' + esc(nameOf(v.answers[id])) + '</b>' : '<span class="tag">no pick</span>'}</span></li>`;
  }).join('')}</ul>`;
}

function explainScreen(v, isHost) {
  const cur = v.order[v.spot];
  const mine = cur === v.me;
  const spotKey = v.round + ':' + v.spot;
  const spotNew = spotKey !== lastSpotKey;
  lastSpotKey = spotKey;
  return `
    <div class="flash"><div>Picks are in!</div></div>
    <div class="card qcard"><div class="q"><small>The question was</small>${mlt(v.realQuestion)}</div>
      <div class="tag">One of you answered a different question. Whose pick doesn't fit?</div></div>
    <div class="card spot ${spotNew ? 'spotnew' : ''}" style="--n:${v.roundPlayers.length}">
      <div class="spothead">${av(cur, 'lg')}<div><div class="label">${mine ? 'Your turn' : 'Explaining'} · ${v.spot + 1}/${v.order.length}</div>
        <div class="spotname">${mine ? 'Why did you pick' : esc(nameOf(cur)) + ' picked'} ${v.answers[cur] ? `<span class="who">${av(v.answers[cur], 'sm')}<b>${esc(nameOf(v.answers[cur]))}</b></span>` : '…'}${mine ? '?' : ''}</div></div>
        </div>
      ${mine ? `<p class="hint">Explain out loud. Take your time.</p>` : ''}
      ${isHost ? `<button class="go" data-a="doneExplain">${v.spot + 1 < v.order.length ? `Next: ${esc(nameOf(v.order[v.spot + 1]))} →` : 'Everyone’s explained. Start voting →'}</button>`
        : `<p class="tag center">The host moves to the next player.</p>`}
    </div>
    <div class="card"><h2>Everyone's picks</h2>${picksList(v, cur, v.spot)}</div>`;
}

function voteScreen(v, isHost) {
  return `
    <div class="card qcard"><div class="q"><small>Vote</small>Who's the imposter?</div>
      <div class="tag">The question was: ${mlt(v.realQuestion)}</div>
      <div class="tag">Discuss as long as you like. You can change your vote until the host reveals.</div></div>
    ${pickGrid(v.roundPlayers.filter(id => id !== v.me), v.myVote, 'vote')}
    ${voteStatus(v, isHost)}
    <div class="card"><h2>Picks</h2>${picksList(v)}</div>`;
}

function voteStatus(v, isHost) {
  const done = v.voted.filter(id => v.roundPlayers.includes(id)).length;
  const all = done >= v.roundPlayers.length;
  return `<div class="card center votestatus">
    <div class="faces big">${v.roundPlayers.map(id => `<span class="rf ${v.voted.includes(id) ? 'ok' : ''}">${av(id, 'sm')}</span>`).join('')}</div>
    <p class="tag">${all ? 'Everyone has voted.' : `${done}/${v.roundPlayers.length} voted`}</p>
    ${isHost ? `<button class="${all ? 'go' : 'alt'}" data-a="skip" ${done ? '' : 'disabled'}>${all ? 'Reveal the imposter 🎭' : 'Close voting and reveal'}</button>`
      : `<p class="tag">${all ? 'Waiting for the host to reveal…' : 'The host reveals when everyone’s ready.'}</p>`}
  </div>`;
}

// Blind reveal: each vote flips in one at a time, then the most-voted player is stamped.
function tallyScreen(v) {
  const n = v.voteOrder.length;
  const pos = {}; v.voteOrder.forEach((voter, i) => { pos[voter] = i; });
  const end = 1.5 + n * 0.6;
  const rows = v.roundPlayers.map(id => {
    const voters = v.voteOrder.filter(voter => v.votes[voter] === id);
    return `<li class="trow ${id === v.outId ? 'out' : ''}"><span class="who">${av(id)}${esc(nameOf(id))}${badge(id)}</span>
      <div class="voters">${voters.map(voter => `<span class="vchip flipin" style="--d:${pos[voter]}">${av(voter, 'xs')}${esc(nameOf(voter))}</span>`).join('')}</div></li>`;
  }).join('');
  return `
    <div class="flash"><div>The votes are in</div></div>
    <div class="card qcard"><div class="q"><small>The question was</small>${mlt(v.realQuestion)}</div></div>
    <div class="card"><h2>Who voted for who</h2><ul class="list tally" style="--end:${end}s">${rows}</ul></div>
    <div class="card center outcard" style="--end:${end}s">
      ${v.outId ? `<div class="label">Most votes</div><div class="outname">${av(v.outId, 'lg')}<b>${esc(nameOf(v.outId))}</b></div><p class="tag">But were they the imposter…?</p>`
        : `<div class="big warm">It's a tie!</div><p class="tag">Nobody gets voted out…</p>`}
    </div>`;
}

function guessScreen(v, isHost) {
  const who = v.guess.who;
  const mine = who === v.me;
  return `
    <div class="flash suspense"><div>The imposter was<span class="dots"><i></i><i></i><i></i></span></div></div>
    <div class="card verdict"><div class="center imp">${av(who, 'xl')}</div>
      <div class="big good stamp">Caught! 🎯</div>
      <p class="center"><b>${esc(nameOf(who))}</b> was the imposter. ${mine ? 'But you have one last chance.' : `But ${esc(nameOf(who))} gets one last chance.`}</p></div>
    <div class="card lastchance">
      <div class="row"><div><div class="label">Last chance · +2 if right</div>
        <h2>${mine ? 'What was the real question?' : `${esc(nameOf(who))} is guessing the real question…`}</h2></div>
        </div>
      <div class="opts">${v.guess.options.map((q, i) => `<button class="opt" style="--i:${i}" data-a="guess" data-i="${i}" ${mine ? '' : 'disabled'}>…${esc(q)}?</button>`).join('')}</div>
      ${isHost && !mine ? `<button class="link" data-a="skip">Skip their guess</button>` : ''}
    </div>`;
}

function resultScreen(v, isHost) {
  const r = v.result;
  const fromGuess = !!r.caughtId;
  const imps = v.imposters;
  const impNames = imps.map(id => esc(nameOf(id))).join(' & ');
  let stamp, line;
  if (fromGuess && r.guessed) { stamp = `<div class="big warm stamp">Guessed it! 🧠</div>`; line = `<b>${esc(nameOf(r.caughtId))}</b> got caught but worked out the real question. +2`; }
  else if (fromGuess) { stamp = `<div class="big good stamp">Busted! 🎯</div>`; line = `<b>${esc(nameOf(r.caughtId))}</b> was caught${r.guessChoice ? ` and guessed "…${esc(r.guessChoice)}?"` : ' and ran out of time'}.`; }
  else { stamp = `<div class="big bad stamp">Escaped! 😈</div>`; line = `<b>${impNames}</b> ${imps.length > 1 ? 'were the imposters' : 'was the imposter'}${r.outId ? `, and you voted out ${esc(nameOf(r.outId))}` : ', and the vote was a tie'}.`; }
  if (fromGuess && imps.length > 1) line += ` <b>${esc(nameOf(imps.find(id => id !== r.caughtId)))}</b> was also an imposter and escaped.`;
  const tally = v.roundPlayers.map(id => [id, r.tally[id] || 0]).sort((a, b) => b[1] - a[1]);
  const most = Math.max(1, ...tally.map(t => t[1]));
  const cp = v.players.filter(p => p.connected);
  const iAmReady = v.ready.includes(v.me);
  const h = v.highlight;
  return `
    <div class="flash ${fromGuess ? '' : 'suspense'}"><div>${fromGuess ? 'Did they get it?' : 'The imposter was'}<span class="dots"><i></i><i></i><i></i></span></div></div>
    <div class="card verdict"><div class="center imp">${imps.map(id => av(id, 'xl')).join('')}</div>
      ${stamp}<p class="center">${line}</p>
      <div class="qpair"><div><small>Imposter's question</small>${mlt(v.imposterQuestion)}</div><div><small>Everyone else</small>${mlt(v.realQuestion)}</div></div></div>
    ${streakCard(r.streaks)}
    ${h ? `<div class="card highlight"><div class="label">The group has spoken</div>
      <div class="hl">${av(h.id, 'lg')}<div><b>${h.n} of ${h.crew}</b> of you think <b>${esc(nameOf(h.id))}</b> is most likely to ${esc(v.realQuestion)}.</div></div></div>` : ''}
    <div class="card"><h2>Who voted for who</h2><ul class="list">
      ${tally.map(([id, n], i) => {
        const voters = Object.keys(v.votes).filter(voter => v.votes[voter] === id);
        return `<li class="vrow" style="--i:${i};--w:${n / most * 100}%"><span class="who">${av(id)}${esc(nameOf(id))}${imps.includes(id) ? ' 😈' : ''}</span><span class="vcount">${plural(n, 'vote')}</span>
          ${voters.length ? `<div class="voters">${voters.map(voter => `<span class="vchip ${imps.includes(id) ? 'right' : ''}">${av(voter, 'xs')}${esc(nameOf(voter))}</span>`).join('')}</div>` : ''}</li>`;
      }).join('')}
      ${(() => { const none = v.roundPlayers.filter(id => !(id in v.votes)); return none.length ? `<li class="novote"><span class="tag">Didn't vote: ${none.map(id => esc(nameOf(id))).join(', ')}</span></li>` : ''; })()}
    </ul></div>
    ${scoreboard(v, r.gains, isHost)}
    <div class="card readycard">
      <div class="faces big">${cp.map(p => `<span class="rf ${v.ready.includes(p.id) ? 'ok' : ''}">${av(p.id, 'sm')}</span>`).join('')}</div>
      <p class="tag center">${v.ready.length}/${cp.length} ready${v.last ? ' for the final results' : ' for the next round'}</p>
      ${iAmReady ? `<button disabled>Waiting for others…</button>` : `<button class="go" data-a="ready">${v.last ? "I'm ready, show results 🏆" : "I'm ready ✋"}</button>`}
      ${isHost ? `<button class="link" data-a="next">${v.last ? 'Show results now' : 'Start next round now'}</button>` : ''}
    </div>`;
}

// Group matching streaks so 4 people on a 2-round streak is one line, not four.
function streakCard(streaks) {
  if (!streaks || !streaks.length) return '';
  const groups = {};
  for (const st of streaks) (groups[(st.liar ? 'L' : 'C') + st.n] ||= []).push(st);
  const names = ids => { const n = ids.map(id => `<b>${esc(nameOf(id))}</b>`); return n.length > 1 ? n.slice(0, -1).join(', ') + ' & ' + n[n.length - 1] : n[0]; };
  return `<div class="card streaks">${Object.values(groups).sort((a, b) => b[0].n - a[0].n).map(g => {
    const ids = g.map(st => st.id), many = ids.length > 1, { n, liar } = g[0];
    return `<div class="hl"><span class="faces">${ids.map(id => av(id, 'sm')).join('')}</span><div>${names(ids)} ${many ? 'are' : 'is'} ${liar ? `a lucky liar 🍀 <b>${n} escapes in a row</b>` : `on fire 🔥 <b>${n} catches in a row</b>`}</div></div>`;
  }).join('')}</div>`;
}

function scoreboard(v, gains = {}, isHost = false) {
  const ps = [...v.players].sort((a, b) => b.score - a.score);
  return `<div class="card"><h2>Scores</h2><ul class="list">
    ${ps.map((p, i) => `<li class="${p.connected ? '' : 'off'}" style="--i:${i}"><span class="who"><span class="rank">${i + 1}</span>${av(p.id)}${esc(p.name)}${badge(p.id)}</span>
      <span class="score">${gains[p.id] ? `<span class="gain">+${gains[p.id]}</span>` : ''}<b>${p.score}</b>${isHost && p.id !== v.me && !p.connected ? `<button class="x" data-a="kick" data-id="${esc(p.id)}" aria-label="Remove">✕</button>` : ''}</span></li>`).join('')}</ul></div>`;
}

function spectator(v) {
  return `<div class="card center"><div class="spinner"></div><h2>Round ${v.round} in progress</h2><p class="mute">You'll be dealt in from the next round. React while you wait!</p></div>${scoreboard(v)}`;
}

function gameOver(v, isHost) {
  const ranked = [...v.players].sort((a, b) => b.score - a.score);
  const pod = [[ranked[1], 2, 'p2'], [ranked[0], 1, 'p1'], [ranked[2], 3, 'p3']].filter(x => x[0]);
  return `
    <div class="flash"><div><small>Game over</small>🏆</div></div>
    <div class="podium">${pod.map(([p, n, c]) => `<div class="pcol ${c}"><div class="pav">${n === 1 ? '<span class="crown">👑</span>' : ''}${av(p.id, n === 1 ? 'xl' : 'lg')}</div>
      <div class="pname">${esc(p.name)}</div><div class="pblock"><b>${n}</b><span>${p.score} pts</span></div></div>`).join('')}</div>
    ${v.titles.length ? `<div class="card titles"><h2>Awards</h2>${v.titles.map((t, i) => `<div class="award" style="--i:${i}"><span class="ae">${t.emoji}</span><div><b>${esc(t.title)}</b><span class="tag">${esc(t.detail)}</span></div><span class="who">${av(t.id, 'sm')}${esc(nameOf(t.id))}</span></div>`).join('')}</div>` : ''}
    ${v.shame.length ? `<div class="card shame"><h2>Hall of Shame 🏛️</h2>${v.shame.map((x, i) => `<div class="shamerow" style="--i:${i}">${av(x.id, 'sm')}<div><b>${x.n} of ${x.crew}</b> think <b>${esc(nameOf(x.id))}</b> is most likely to ${esc(x.q)}.</div></div>`).join('')}</div>` : ''}
    ${scoreboard(v)}
    <button class="go" data-a="shareCard">Share results 📸</button>
    ${isHost ? `<button class="alt" data-a="again">Play again with this group</button>` : `<p class="tag center">The host can start a new game.</p>`}`;
}

// ======================================================================
// Photo: crop to a square and shrink so it's tiny to send
// ======================================================================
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
  try { myPhoto = await loadPhoto(e.target.files[0]); localStorage.setItem('photo', myPhoto); Sound.unlock(); Sound.play('pop'); }
  catch { toast("Couldn't read that photo. Try another one."); }
  render();
});

// ======================================================================
// Input
// ======================================================================
app.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'code') app.querySelector('[data-a=join]')?.click();
  if (e.target.id === 'name') app.querySelector('[data-a=join],[data-a=host]')?.click();
  if (e.target.id === 'cImp') app.querySelector('[data-a=addCustom]')?.click();
});

app.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  Sound.unlock();
  const a = b.dataset.a;
  const nameEl = document.getElementById('name');
  if (nameEl) { myName = nameEl.value.trim().slice(0, 16); localStorage.setItem('name', myName); }
  if ((a === 'host' || a === 'join') && !myName) { nameEl.focus(); nameEl.placeholder = 'Enter your name first'; nameEl.classList.add('shake'); setTimeout(() => nameEl.classList.remove('shake'), 500); return; }
  if (a !== 'react' && a !== 'mute') Sound.play('tap');
  const st = view && view.settings;
  switch (a) {
    case 'host': startHosting(false); break;
    case 'resume': resumeHosting(); break;
    case 'discard': localStorage.removeItem(SAVE_KEY); render(); break;
    case 'join': {
      const codeEl = document.getElementById('code');
      if (codeEl) roomToJoin = codeEl.value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(roomToJoin)) { if (codeEl) { codeEl.focus(); codeEl.classList.add('shake'); setTimeout(() => codeEl.classList.remove('shake'), 500); } return; }
      joinRoom(roomToJoin); break;
    }
    case 'rejoin': joinRoom(link.code); break;
    case 'home':
      if (net) net.close(); net = null; role = null; view = null; errorMsg = ''; roomToJoin = ''; link.joined = false;
      history.replaceState(null, '', location.pathname + (LOCAL ? '?local=1' : '')); render(); break;
    case 'mute': Sound.toggle(); render(); break;
    case 'react': Sound.play('react'); act({ t: 'react', e: b.dataset.e }); b.animate([{ transform: 'scale(1.4)' }, { transform: 'scale(1)' }], 250); break;
    case 'set': { const raw = b.dataset.v; act({ t: 'settings', s: { [b.dataset.k]: isNaN(+raw) ? raw : +raw } }); break; }
    case 'pack': {
      const packs = st.packs.includes(b.dataset.k) ? st.packs.filter(k => k !== b.dataset.k) : [...st.packs, b.dataset.k];
      act({ t: 'settings', s: { packs } }); break;
    }
    case 'addCustom': {
      const r = document.getElementById('cReal'), i = document.getElementById('cImp');
      if (!r.value.trim() || !i.value.trim()) { (r.value.trim() ? i : r).focus(); return; }
      act({ t: 'addCustom', real: r.value, imp: i.value });
      document.getElementById('cReal').value = ''; document.getElementById('cImp').value = '';
      break;
    }
    case 'delCustom': act({ t: 'removeCustom', i: +b.dataset.i }); break;
    case 'kick': if (confirm(`Remove ${nameOf(b.dataset.id)} from the room?`)) act({ t: 'kick', target: b.dataset.id }); break;
    case 'start': act({ t: 'start' }); break;
    case 'answer': justPicked = b.dataset.id; act({ t: 'answer', target: b.dataset.id }); break;
    case 'vote': justPicked = b.dataset.id; act({ t: 'vote', target: b.dataset.id }); break;
    case 'doneExplain': act({ t: 'doneExplain' }); break;
    case 'guess': act({ t: 'guess', i: +b.dataset.i }); break;
    case 'skip': act({ t: 'skip' }); break;
    case 'ready': act({ t: 'ready' }); break;
    case 'next': act({ t: 'next' }); break;
    case 'again': act({ t: 'again' }); break;
    case 'share': {
      const url = joinUrl(view.code);
      try {
        if (navigator.share) await navigator.share({ title: "Who's Most Likely To", text: `Join my game! Room ${view.code}`, url });
        else { await navigator.clipboard.writeText(url); toast('Invite link copied'); }
      } catch { /* share sheet dismissed */ }
      break;
    }
    case 'shareCard': {
      b.disabled = true; b.textContent = 'Making your card…';
      try {
        const blob = await makeShareCard(view, photos, location.origin + location.pathname);
        const file = new File([blob], 'whos-most-likely-to.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: "Who's Most Likely To" });
        else { const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = file.name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
      } catch { /* share dismissed */ }
      b.disabled = false; b.textContent = 'Share results 📸';
      break;
    }
  }
});

render();
