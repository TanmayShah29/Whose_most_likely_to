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
const app = document.getElementById('app');
const fxLayer = document.getElementById('fx');
const toastEl = document.getElementById('toast');

const rid = (n, abc = 'abcdefghijklmnopqrstuvwxyz0123456789') =>
  [...crypto.getRandomValues(new Uint8Array(n))].map(x => abc[x % abc.length]).join('');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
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
const DEFAULT_SETTINGS = { rounds: 5, imposters: 1, packs: ['personal', 'spicy', 'wanted', 'marvel', 'classic'], custom: [] };

function newGame(code) {
  return { v: 2, code, hostId: myId, phase: 'lobby', settings: structuredClone(DEFAULT_SETTINGS),
    players: [], photos: {}, round: 0, deck: [], deckSig: '', prompt: null, imposters: [], roundPlayers: [],
    answers: {}, votes: {}, result: null,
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
    stats: { imp: 0, lastImp: 0, escaped: 0, caught: 0, correctVotes: 0, accused: 0, picked: 0, streak: 0, impStreak: 0 } });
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
      if ((G.kicked || []).includes(pid)) { net.send(pid, { t: 'kicked' }); return; }
      if (p) p.connected = true;
      else { addPlayer(pid, msg.name); p = player(pid); }
      if (validPhoto(msg.photo)) G.photos[pid] = msg.photo;
      sendPhotos();
      break;
    case 'quit':
      if (p && !isHost) { removePlayer(pid); toastAll(`${p.name} left the game`); }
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
        if (!isHost) toastAll(`${p.name} added an inside joke`);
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
        (G.kicked = G.kicked || []).push(msg.target);
        removePlayer(msg.target);
      }
      break;
    case 'start':
      if (isHost && G.phase === 'lobby' && connectedPlayers().length >= MIN_PLAYERS && deckSize() > 0) startRound();
      break;
    case 'answer':
      if (G.phase === 'answer' && G.roundPlayers.includes(pid) && G.roundPlayers.includes(msg.target)) G.answers[pid] = msg.target;
      break;
    case 'startVote':
      if (G.phase === 'discuss' && isHost) toVote();
      break;
    case 'vote':
      if (G.phase === 'vote' && G.roundPlayers.includes(pid) && msg.target !== pid && G.roundPlayers.includes(msg.target)) {
        // tap to vote, tap again to take it back; with two imposters you get two votes (oldest drops off)
        const mine = votesOf(G.votes[pid]);
        const next = mine.includes(msg.target) ? mine.filter(t => t !== msg.target) : [...mine, msg.target].slice(-G.imposters.length);
        if (next.length) G.votes[pid] = next; else delete G.votes[pid];
      }
      break;
    case 'ready':
      if (G.phase === 'result' && (G.resultStep || 0) >= 1 && p) G.ready[pid] = true;
      break;
    case 'next':
      if (isHost && G.phase === 'result') advance();
      break;
    case 'resultNext':
      if (isHost && G.phase === 'result' && (G.resultStep || 0) < 1) G.resultStep = 1;
      break;
    case 'end':
      if (isHost && G.phase === 'result') { G.titles = computeTitles(); G.phase = 'gameover'; }
      break;
    case 'skip':
      if (!isHost) return;
      if (G.phase === 'answer') toDiscuss();
      else if (G.phase === 'discuss') toVote();
      else if (G.phase === 'vote') resolveVote();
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
  const wasImposter = G.imposters.includes(pid);
  G.roundPlayers = G.roundPlayers.filter(x => x !== pid);
  const midRound = ['answer', 'discuss', 'vote', 'tally'].includes(G.phase);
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
  if ([3, 5, 8, 10, 15, 20, 25].includes(s.rounds)) st.rounds = s.rounds;
  if ([1, 2].includes(s.imposters)) st.imposters = s.imposters;
  if (Array.isArray(s.packs)) st.packs = [...new Set(s.packs.filter(isPackKey))].slice(0, 10);
}

function deckSize() {
  return G.settings.packs.reduce((n, k) => n + (PACKS[k] ? PACKS[k].pairs.length : 0), 0) + G.settings.custom.length;
}

// Questions this phone has already hosted, across games, so the group doesn't see repeats.
// Keyed by the question text (stable even when packs are edited). Capped so storage stays small.
const SEEN_KEY = 'wmlt-seen-questions';
function seenSet() { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set(); } }
function markSeen(q) {
  const s = [...seenSet().add(q)].slice(-4000);
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(s)); } catch { /* storage full: repeats are possible */ }
}

function drawPair() {
  const pool = [];
  for (const k of G.settings.packs) if (PACKS[k]) pool.push(...PACKS[k].pairs);
  pool.push(...G.settings.custom);
  const seen = seenSet();
  let fresh = pool.filter(p => !seen.has(p[0]));
  if (!fresh.length) {
    // every question in these packs has been played: start these packs over
    const reset = new Set(pool.map(p => p[0]));
    try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].filter(q => !reset.has(q)))); } catch { /* ignore */ }
    fresh = pool;
  }
  const pair = fresh[Math.floor(Math.random() * fresh.length)];
  markSeen(pair[0]);
  return pair;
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
  // Each imposter gets their own odd question, so two imposters can't spot each other by matching answers.
  G.prompt.imps = { [G.imposters[0]]: G.prompt.imp };
  if (G.imposters[1]) {
    const other = shuffle(allQuestions().filter(q => q !== pair[0] && q !== pair[1]))[0] || G.prompt.imp;
    G.prompt.imps[G.imposters[1]] = fill(other);
  }
  G.answers = {}; G.votes = {}; G.result = null; G.highlight = null; G.ready = {};
  G.phase = 'answer';
}

// After everyone picks: one open discussion with all picks on screen, then the host starts the vote.
function toDiscuss() {
  for (const t of Object.values(G.answers)) if (player(t)) player(t).stats.picked++;
  if (!Object.keys(G.answers).length) return toVote();
  G.phase = 'discuss';
}

// Votes are stored as a list per player; games saved by older versions stored a single id.
function votesOf(x) { return Array.isArray(x) ? x : x ? [x] : []; }
function impQuestion(id) { return (G.prompt.imps && G.prompt.imps[id]) || G.prompt.imp; }

function toVote() {
  G.votes = {};
  G.phase = 'vote';
}

function resolveVote() {
  const pairs = [];   // one [voter, target] per vote
  for (const [voter, list] of Object.entries(G.votes)) for (const t of votesOf(list)) pairs.push([voter, t]);
  const tally = {};
  for (const [, t] of pairs) tally[t] = (tally[t] || 0) + 1;
  // As many players are voted out as there are imposters. A tie at the cut-off means those tied stay in.
  const need = G.imposters.length;
  const ranked = Object.entries(tally).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const cut = ranked[need - 1] ? ranked[need - 1][1] : 0;
  const tiedPast = ranked[need] && ranked[need][1] === cut;
  const outIds = ranked.slice(0, need).filter(([, n]) => !tiedPast || n > cut).map(([id]) => id);
  const caughtIds = outIds.filter(id => G.imposters.includes(id));
  const gains = {};
  const gain = (id, n) => { if (player(id)) { player(id).score += n; gains[id] = (gains[id] || 0) + n; } };
  for (const [voter, target] of pairs) {
    if (!G.imposters.includes(voter) && G.imposters.includes(target)) { gain(voter, 1); player(voter) && player(voter).stats.correctVotes++; }
  }
  for (const [id, n] of Object.entries(tally)) if (!G.imposters.includes(id) && player(id)) player(id).stats.accused += n;
  G.result = { tally, outIds, caughtIds, outId: outIds[0] || null, caughtId: caughtIds[0] || null, gains };
  // Votes flip in one at a time, then the verdict follows on its own.
  G.voteOrder = shuffle(pairs);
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
    finishRound();
    broadcast();
  }, Math.max(0, G.tallyEnds - now()));
}

function finishRound() {
  const r = G.result;
  const gain = (id, n) => { if (player(id)) { player(id).score += n; r.gains[id] = (r.gains[id] || 0) + n; } };
  for (const id of G.imposters) {
    const p = player(id); if (!p) continue;
    if ((r.caughtIds || [r.caughtId]).includes(id)) p.stats.caught++;
    else { p.stats.escaped++; gain(id, 3); }
  }
  r.crewWin = (r.caughtIds || []).length === G.imposters.length;
  r.streaks = [];
  for (const id of G.roundPlayers) {
    const p = player(id); if (!p) continue;
    if (G.imposters.includes(id)) p.stats.impStreak = (r.caughtIds || []).includes(id) ? 0 : (p.stats.impStreak || 0) + 1;
    else p.stats.streak = votesOf(G.votes[id]).some(t => G.imposters.includes(t)) ? (p.stats.streak || 0) + 1 : 0;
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
  G.resultStep = 0;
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
    ['Master Liar', '😈', p => p.stats.escaped, p => `escaped ${p.stats.escaped}× as the imposter`],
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
    result: null, highlight: null, ready: {}, titles: null, shame: [] });
}

function checkProgress() {
  const active = activeRoundPlayers();
  if (G.phase === 'answer' && active.length && active.every(id => id in G.answers)) toDiscuss();
  if (G.phase === 'result') {
    // Only connected players who played this round need to be ready. People who joined mid-round
    // or dropped out can't hold the game up; the host can also start at any time.
    const need = activeRoundPlayers();
    if ((G.resultStep || 0) >= 1 && connectedPlayers().length >= MIN_PLAYERS && need.length && need.every(id => G.ready[id])) advance();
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
    if (inRound) v.myQuestion = G.imposters.includes(pid) ? impQuestion(pid) : G.prompt.real;
    v.answered = Object.keys(G.answers);
    v.myAnswer = G.answers[pid] || null;
  }
  if (['discuss', 'vote', 'tally', 'result'].includes(ph)) { v.realQuestion = G.prompt.real; v.answers = G.answers; }
  if (ph === 'tally') { v.votes = G.votes; v.voteOrder = G.voteOrder; v.outIds = G.result.outIds || []; }
  if (ph === 'vote') { v.voted = Object.keys(G.votes); v.myVotes = votesOf(G.votes[pid]); v.maxVotes = G.imposters.length; }

  if (ph === 'result') {
    v.result = G.result; v.imposters = G.imposters; v.imposterQuestion = G.prompt.imp; v.imposterQuestions = Object.fromEntries(G.imposters.map(id => [id, impQuestion(id)])); v.votes = G.votes;
    v.highlight = G.highlight; v.ready = Object.keys(G.ready); v.last = lastRound();
    v.needReady = activeRoundPlayers();
    v.step = G.resultStep || 0;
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
  if (G.phase === 'explain') G.phase = 'discuss';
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
  if (msg.t === 'state') { clearTimeout(link.joinTimer); link.joined = true; errorMsg = ''; receive(msg.s); }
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
  if (!['react', 'mute', 'noop'].includes(a)) Sound.play('tap');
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
    case 'startVote': act({ t: 'startVote' }); break;
    case 'skip': act({ t: 'skip' }); break;
    case 'ready': act({ t: 'ready' }); break;
    case 'next': act({ t: 'next' }); break;
    case 'sheet': sheetOpen = true; render(); break;
    case 'sheetClose': sheetOpen = false; render(); break;
    case 'noop': break;
    case 'quit':
      if (!confirm('Leave this game? Your points will be lost.')) break;
      act({ t: 'quit' });
      localStorage.removeItem('wmlt-seat-' + link.code);
      setTimeout(() => { sheetOpen = false; if (net) net.close(); net = null; role = null; view = null; link.joined = false; roomToJoin = '';
        history.replaceState(null, '', location.pathname + (LOCAL ? '?local=1' : '')); render(); }, 150);
      break;
    case 'resultNext': act({ t: 'resultNext' }); break;
    case 'end': if (confirm('End the game now and show the final results?')) act({ t: 'end' }); break;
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
      const label = b.innerHTML; b.disabled = true; b.textContent = 'Making your card…';
      try {
        const blob = await makeShareCard(view, photos, location.origin + location.pathname);
        const file = new File([blob], 'whos-most-likely-to.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: "Who's Most Likely To" });
        else { const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = file.name; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
      } catch { /* share dismissed */ }
      b.disabled = false; b.innerHTML = label;
      break;
    }
  }
});

render();
