'use strict';
// Everything the player sees: icons, avatars, logo, and one render function per screen.
// Game state lives in app.js; this file only reads `view` and returns HTML.

// ---------------------------------------------------------------------------
// Icons: one consistent 24px line set (no emoji in the interface; emoji are for reactions only)
// ---------------------------------------------------------------------------
const ICONS = {
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  share: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
  sound: '<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5v5h3.5L12 19V5L7.5 9.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  crown: '<path d="M3.5 8.5l4.5 4 4-7 4 7 4.5-4-2 10h-13z"/>',
  flame: '<path d="M12 3c.5 3.5 5 5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-5.5 1.5 1 2.5 2.5 2.5 4.5 1-1.5 1-4.5.5-9z"/>',
  spark: '<path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9z"/>',
  camera: '<path d="M4 8.5h3.5l1.8-2.5h5.4l1.8 2.5H20V19H4z"/><circle cx="12" cy="13.5" r="3.2"/>',
  lock: '<rect x="5.5" y="11" width="13" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7"/>',
  pencil: '<path d="M5 19l1-4L16 5l3 3L9 18z"/>',
  users: '<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 6.5a3 3 0 0 1 0 5.5M17.5 19a5.5 5.5 0 0 0-2.5-4.6"/>',
};
const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

// ---------------------------------------------------------------------------
// Logo: three of the game's own characters. Two give side-eye to the one in the middle,
// who is looking away and sweating. One of you is hiding something.
// ---------------------------------------------------------------------------
function person({ id, cx, cy, r, bg, skin, hair, shirt, hairShape, eyes, mouth, extra = '' }) {
  const s = r / 50, ink = '#001219';
  return `<g transform="translate(${cx - 50 * s} ${cy - 50 * s}) scale(${s})">
    <clipPath id="lg${id}"><circle cx="50" cy="50" r="48"/></clipPath>
    <g clip-path="url(#lg${id})"><rect width="100" height="100" fill="${bg}"/>
      <path d="M22 104c2-18 14-27 28-27s26 9 28 27z" fill="${shirt}"/>
      <circle cx="50" cy="52" r="25" fill="${skin}"/>${hairShape.replace(/HAIR/g, hair)}${eyes}${mouth}${extra}</g>
    <circle cx="50" cy="50" r="48" fill="none" stroke="${ink}" stroke-width="5"/></g>`;
}
const LOGO_ART = (() => {
  const ink = '#001219';
  const eye = (x, y, dx = 0, dy = 0) => `<circle cx="${x}" cy="${y}" r="5.2" fill="#fff"/><circle cx="${x + dx}" cy="${y + dy}" r="2.8" fill="${ink}"/>`;
  const brow = (x1, y1, x2, y2) => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>`;
  const left = person({ id: 'l', cx: 46, cy: 66, r: 38, bg: '#0a9396', skin: '#c98f65', hair: ink, shirt: '#005f73',
    hairShape: '<path d="M24 46c0-17 11-26 26-26s26 9 26 26c-7-8-15-11-26-11s-19 3-26 11z" fill="HAIR"/>',
    eyes: eye(41, 53, 2.3, .4) + eye(59, 53, 2.3, .4) + brow(35, 44, 46, 47) + brow(54, 46, 65, 44),
    mouth: `<path d="M44 66h12" stroke="${ink}" stroke-width="3.2" stroke-linecap="round"/>` });
  const right = person({ id: 'r', cx: 174, cy: 66, r: 38, bg: '#ee9b00', skin: '#6b4430', hair: '#3b2518', shirt: '#ae2012',
    hairShape: '<g fill="HAIR"><circle cx="31" cy="36" r="10"/><circle cx="42" cy="27" r="11"/><circle cx="56" cy="26" r="11"/><circle cx="68" cy="34" r="10"/></g>',
    eyes: eye(41, 54, -2.3, .4) + eye(59, 54, -2.3, .4) + brow(35, 46, 46, 44) + brow(54, 47, 65, 45),
    mouth: `<path d="M45 67q5-3 10 0" stroke="${ink}" stroke-width="3.2" fill="none" stroke-linecap="round"/>` });
  const mid = person({ id: 'm', cx: 110, cy: 58, r: 48, bg: '#bb3e03', skin: '#f6d1b1', hair: '#7a4a24', shirt: '#94d2bd',
    hairShape: '<circle cx="50" cy="19" r="10" fill="HAIR"/><path d="M25 48c0-17 10-27 25-27s25 10 25 27c-6-7-14-10-25-10s-19 3-25 10z" fill="HAIR"/>',
    eyes: eye(41, 53, 2.4, -2.2) + eye(59, 53, 2.4, -2.2) + brow(35, 43, 46, 41) + brow(54, 41, 65, 43),
    mouth: `<path d="M41 67q3-3 6 0t6 0t6 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
    extra: `<path d="M77 40q5 8 0 12a5 5 0 0 1-5-6q1-3 5-6z" fill="#94d2bd" stroke="${ink}" stroke-width="2"/>` });
  return left + right + mid;
})();
// wide version next to the name; square crop (the guilty one, with the other two peeking in) for app icons
const LOGO_SVG = `<svg class="mark" viewBox="0 0 220 110" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${LOGO_ART}</svg>`;
const LOGO_ICON_SVG = (bg = '#e9d8a6') => `<svg viewBox="47 -6 126 126" xmlns="http://www.w3.org/2000/svg"><rect x="47" y="-6" width="126" height="126" fill="${bg}"/>${LOGO_ART}</svg>`;
const logo = (size = '') => `<div class="logo ${size}">${LOGO_SVG}<h1>Who’s Most<br><span>Likely To</span></h1></div>`;

// ---------------------------------------------------------------------------
// Avatars: a player's photo, or an illustrated character picked from their id
// ---------------------------------------------------------------------------
const SKIN = ['#f6d1b1', '#e8b48f', '#c98f65', '#9c6644', '#6b4430'];
const HAIR = ['#001219', '#3b2518', '#7a4a24', '#c9a15a', '#9b2226'];
const BG = ['#0a9396', '#94d2bd', '#ee9b00', '#ca6702', '#005f73', '#e9d8a6', '#ae2012'];
function hashOf(id) { let h = 2166136261; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

function characterSvg(id) {
  const h = hashOf(id), pick = (arr, shift) => arr[(h >>> shift) % arr.length];
  const skin = pick(SKIN, 0), hair = pick(HAIR, 3), bg = pick(BG, 6);
  const hairStyle = (h >>> 9) % 5, eyes = (h >>> 12) % 4, mouth = (h >>> 15) % 4, glasses = (h >>> 18) % 5 === 0;
  const ink = '#001219';
  const hairs = [
    `<path d="M26 44c0-16 10-25 24-25s24 9 24 25c-6-7-14-10-24-10s-18 3-24 10z" fill="${hair}"/>`,
    `<circle cx="50" cy="17" r="9" fill="${hair}"/><path d="M27 45c0-16 10-24 23-24s23 8 23 24c-5-6-13-9-23-9s-18 3-23 9z" fill="${hair}"/>`,
    `<g fill="${hair}"><circle cx="32" cy="34" r="9"/><circle cx="42" cy="25" r="10"/><circle cx="55" cy="24" r="10"/><circle cx="67" cy="32" r="9"/></g>`,
    `<path d="M25 52c-2-20 9-32 25-32s27 12 25 32c-3-9-8-15-14-17-8 5-24 5-36 17z" fill="${hair}"/>`,
    `<path d="M23 70c-4-30 6-50 27-50s31 20 27 50h-7c2-14-1-26-20-31-19 5-22 17-20 31z" fill="${hair}"/>`,
  ];
  const eyeSets = [
    `<circle cx="42" cy="52" r="3.2" fill="${ink}"/><circle cx="58" cy="52" r="3.2" fill="${ink}"/>`,
    `<path d="M38 53q4-5 8 0M54 53q4-5 8 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    `<circle cx="42" cy="52" r="3.2" fill="${ink}"/><path d="M54 52h8" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M38 52h8M54 52h8" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`,
  ];
  const mouths = [
    `<path d="M43 63q7 7 14 0" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    `<path d="M43 62h14q0 8-7 8t-7-8z" fill="${ink}"/>`,
    `<path d="M44 65h12" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`,
    `<path d="M44 65q8 2 13-4" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  ];
  const specs = glasses ? `<g stroke="${ink}" stroke-width="2.5" fill="none"><circle cx="42" cy="52" r="7"/><circle cx="58" cy="52" r="7"/><path d="M49 52h2"/></g>` : '';
  const back = hairStyle === 4 ? hairs[4] : '';
  return `<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="${bg}"/>${back}
    <path d="M24 100c2-16 13-24 26-24s24 8 26 24z" fill="${hair === '#001219' ? '#0a9396' : '#005f73'}"/>
    <circle cx="50" cy="52" r="24" fill="${skin}"/>${hairStyle === 4 ? hairs[0] : hairs[hairStyle]}${eyeSets[eyes]}${mouths[mouth]}${specs}</svg>`;
}

function av(id, cls = '') {
  const src = photos[id];
  if (validPhoto(src)) return `<img class="av ${cls}" src="${src}" alt="">`;
  return `<span class="av ${cls}">${characterSvg(id)}</span>`;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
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

function nameOf(id) { const p = view && view.players.find(x => x.id === id); return p ? p.name : '?'; }
const joinUrl = code => location.origin + location.pathname + '?room=' + code + (LOCAL ? '&local=1' : '');
const mlt = q => esc(asQuestion(q));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const listNames = ids => { const n = ids.map(id => `<b>${esc(nameOf(id))}</b>`); return n.length > 1 ? n.slice(0, -1).join(', ') + ' & ' + n[n.length - 1] : (n[0] || ''); };

function verdictHtml(n, crew, id, q) {
  return isFullQ(q)
    ? `<b>${n} of ${crew}</b> picked <b>${esc(nameOf(id))}</b> for “${esc(asQuestion(q))}”`
    : `<b>${n} of ${crew}</b> think <b>${esc(nameOf(id))}</b> is most likely to ${esc(q)}.`;
}
function badge(id) {
  const p = view && view.players.find(x => x.id === id);
  if (!p) return '';
  return (p.streak >= 2 ? `<span class="streak" title="Caught the imposter ${p.streak} rounds in a row">${icon('flame')}${p.streak}</span>` : '')
    + (p.impStreak >= 2 ? `<span class="streak liar" title="Got away ${p.impStreak} rounds in a row">${icon('spark')}${p.impStreak}</span>` : '');
}

// ---------------------------------------------------------------------------
// Rendering. Animations play only when the screen changes, not on every update.
// ---------------------------------------------------------------------------
let lastKey = '', seenPlayers = new Set(), justPicked = null;
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

function setScreen(name, tone) {
  document.body.dataset.screen = name;
  document.body.dataset.tone = tone || '';
}

function render() {
  const keep = captureInputs();
  if (errorMsg) renderError();
  else if (!role) renderHome();
  else if (!view) { setScreen('home'); app.className = 'enter'; app.innerHTML = `${logo('sm')}<div class="panel center"><div class="spinner"></div><p>${esc(status)}</p></div>`; }
  else renderGame();
  restoreInputs(keep);
  document.body.classList.toggle('reacting', !!document.querySelector('.reactbar'));
}

// Keep typed text and focus when a state update re-renders the screen.
function captureInputs() {
  const a = document.activeElement, vals = {};
  app.querySelectorAll('input[id]:not([type=file])').forEach(i => { vals[i.id] = i.value; });
  return { vals, focus: a && a.id && app.contains(a) ? a.id : null, sel: a && a.selectionStart };
}
function restoreInputs(k) {
  for (const [id, val] of Object.entries(k.vals)) { const i = document.getElementById(id); if (i && i.dataset.keep !== 'no') i.value = val; }
  if (k.focus) { const f = document.getElementById(k.focus); if (f) { f.focus(); try { f.setSelectionRange(k.sel, k.sel); } catch { /* not a text input */ } } }
}

const SCREEN_TONE = { lobby: 'cream', answer: 'navy', discuss: 'teal', vote: 'rust', tally: 'ink', gameover: 'amber' };

function renderGame() {
  const v = view;
  const isHost = v.hostId === v.me;
  const step = v.phase === 'result' ? (v.step || 0) : 0;
  const key = v.phase + ':' + v.round + ':' + v.inRound + ':' + step;
  const fresh = key !== lastKey;
  lastKey = key;
  let tone = SCREEN_TONE[v.phase] || 'cream';
  if (v.phase === 'result') tone = step === 0 ? (v.result.crewWin || (v.result.caughtIds || []).length ? 'teal' : 'wine') : 'cream';
  if (!v.inRound && !['lobby', 'gameover'].includes(v.phase)) tone = 'navy';
  setScreen(v.phase, tone);
  const roundLabel = v.round && !['lobby', 'gameover'].includes(v.phase) ? `Round ${v.round}/${v.rounds} · ${esc(v.code)}` : `Room ${esc(v.code)}`;
  const header = `<header class="top">
      <button class="roomtag" data-a="sheet" aria-label="Room code and options">${roundLabel}</button>
      <button class="iconbtn" data-a="mute" aria-label="${Sound.muted ? 'Turn sound on' : 'Mute'}">${icon(Sound.muted ? 'mute' : 'sound')}</button>
      <span class="me">${esc(nameOf(v.me))}${av(v.me, 'sm')}</span></header>`;
  let body;
  if (v.phase === 'lobby') body = lobby(v, isHost);
  else if (v.phase === 'gameover') body = gameOver(v, isHost);
  else if (!v.inRound) body = spectator(v, isHost);
  else body = { answer: answerScreen, discuss: discussScreen, vote: voteScreen, tally: tallyScreen, result: resultScreen }[v.phase](v, isHost);
  const reacts = ['discuss', 'vote', 'tally', 'result', 'gameover'].includes(v.phase) || (!v.inRound && v.phase !== 'lobby')
    ? `<nav class="reactbar">${REACTIONS.map(e => `<button data-a="react" data-e="${e}" aria-label="React ${e}">${e}</button>`).join('')}</nav>` : '';
  app.className = (fresh && !REDUCED ? 'enter ' : '') + 'ph-' + v.phase + (v.phase === 'result' ? ' step-' + step : '');
  app.innerHTML = header + body + reacts + (sheetOpen ? inviteSheet(v, isHost) : '');
  if (fresh) phaseSounds(v, step);
  for (const p of v.players) seenPlayers.add(p.id);
  justPicked = null;
  if (window.qrcode) app.querySelectorAll('.qr').forEach(el => { const q = qrcode(0, 'M'); q.addData(joinUrl(v.code)); q.make(); el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); });
  if (fresh && v.phase === 'answer' && v.round === 1) soundHint();
}

// The room code stays one tap away during the game (late joiners), plus leaving for players.
let sheetOpen = false;
function inviteSheet(v, isHost) {
  return `<div class="sheet-bg" data-a="sheetClose"><div class="sheet" data-a="noop" role="dialog" aria-label="Room ${esc(v.code)}">
    <div class="qr"></div>
    <div class="code">${esc(v.code)}</div>
    <p class="hint center">Late? Scan this or enter the code. You'll be dealt in next round.</p>
    <button class="go" data-a="share">${icon('share')} Share invite link</button>
    ${isHost ? '' : `<button class="text" data-a="quit">Leave the game</button>`}
    <button class="ghost" data-a="sheetClose">Close</button>
  </div></div>`;
}

// iPhones mute web audio when the ring/silent switch is on; say so once.
function soundHint() {
  if (localStorage.getItem('soundHint') || Sound.muted || !/iPhone|iPad|iPod/.test(navigator.userAgent)) return;
  localStorage.setItem('soundHint', '1');
  toast('No sound? Flip your iPhone’s silent switch off.', 4000);
}

function phaseSounds(v, step) {
  if (REDUCED) return;
  if (v.phase === 'answer' && v.inRound) { Sound.play('whoosh'); Sound.play('flip', 0.9); }
  if (v.phase === 'discuss') { Sound.play('whoosh'); Sound.play('flip', 0.5); }
  if (v.phase === 'vote') Sound.play('pop');
  if (v.phase === 'tally') {
    v.voteOrder.forEach((_, i) => Sound.play('flip', 1.0 + i * 0.6));
    Sound.play('stamp', 1.0 + v.voteOrder.length * 0.6 + 0.3);
  }
  if (v.phase === 'result' && step === 0 && v.inRound) {
    const iWon = v.imposters.includes(v.me) ? !v.result.crewWin : v.result.crewWin;
    Sound.play('drumroll', 1.6); Sound.play('stamp', 1.75);
    Sound.play(iWon ? 'win' : 'lose', 2.0);
    if (iWon) setTimeout(confetti, 1850);
  }
  if (v.phase === 'result' && step > 0) Sound.play('whoosh');
  if (v.phase === 'gameover') { Sound.play('fanfare', 0.6); setTimeout(confetti, 900); }
}

// ---------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------
function renderHome() {
  setScreen('home', 'cream');
  app.className = 'enter'; lastKey = '';
  const joining = !!roomToJoin;
  const saved = savedGame();
  const s = saved && (!joining || saved.G.code === roomToJoin) ? saved : null;
  app.innerHTML = `
    ${logo()}
    <p class="tagline">One of you got a different question. Find them.</p>
    ${s ? `<div class="panel resume"><div><b>Your game in room ${esc(s.G.code)}</b><span>${plural(s.G.players.length, 'player')}${s.G.round ? ` · round ${s.G.round} of ${s.G.settings.rounds}` : ''}</span></div>
        <div class="row"><button data-a="resume">Resume</button><button class="ghost" data-a="discard">Discard</button></div></div>` : ''}
    <div class="panel join">
      <label class="pickphoto">${myPhoto ? `<img class="av xl" src="${myPhoto}" alt="">` : `<span class="av xl empty">${icon('camera')}</span>`}
        <input id="photo" type="file" accept="image/*" hidden><span class="plus">${icon('plus')}</span></label>
      <input id="name" maxlength="16" placeholder="Your name" value="${esc(myName)}" autocomplete="off" data-keep="no" aria-label="Your name">
      ${joining
        ? `<button data-a="join">Join room ${esc(roomToJoin)}</button>
           <button class="text" data-a="home">Host your own game instead</button>`
        : `<button data-a="host">Host a game</button>
           <div class="row joinrow"><input id="code" maxlength="4" placeholder="CODE" class="codein" autocomplete="off" autocapitalize="characters" data-keep="no" aria-label="Room code">
           <button class="ghost" data-a="join">Join</button></div>`}
    </div>
    <ol class="howto">
      <li><span><b>Pick.</b> Everyone gets the same question about the group. Except one of you.</span></li>
      <li><span><b>Discuss.</b> All picks are revealed. Argue about whose doesn't fit.</span></li>
      <li><span><b>Vote.</b> Catch the one who got a different question.</span></li>
    </ol>`;
}

function renderError() {
  setScreen('home', 'cream');
  app.className = 'enter'; lastKey = '';
  app.innerHTML = `${logo('sm')}
    <div class="panel"><p class="err">${esc(errorMsg)}</p>
    ${role === 'client' && link.code ? `<button data-a="rejoin">Try again</button>` : ''}
    <button class="ghost" data-a="home">Back to start</button></div>`;
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------
function lobby(v, isHost) {
  const n = v.players.filter(p => p.connected).length;
  const st = v.settings;
  const need = MIN_PLAYERS - n;
  return `
    <section class="invite">
      <div class="qr" id="qr"></div>
      <div><div class="code">${esc(v.code)}</div><p>Scan, or open the link and enter the code.</p>
      <button class="ghost small" data-a="share">${icon('share')} Share link</button></div>
    </section>
    <section class="panel">
      <h2>${icon('users')} ${plural(n, 'player')}</h2>
      <ul class="roster">
      ${v.players.map(p => `<li class="${p.connected ? '' : 'off'}${seenPlayers.has(p.id) ? '' : ' new'}">${av(p.id, 'md')}<span>${esc(p.name)}${p.id === v.hostId ? icon('crown', 'host') : ''}${p.id === v.me ? '<i>you</i>' : ''}</span>
        ${isHost && p.id !== v.me ? `<button class="x" data-a="kick" data-id="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">${icon('x')}</button>` : ''}</li>`).join('')}
      </ul>${need > 0 ? `<p class="hint">Need ${plural(need, 'more player')} to start.</p>` : ''}
    </section>
    ${jokesCard(v, isHost)}
    ${isHost ? settingsCard(v) : `<section class="panel quiet"><h2>Settings</h2><p>${st.rounds} rounds · ${st.packs.filter(isPackKey).map(k => PACKS[k].name).join(', ')}</p></section>`}
    ${isHost
      ? `<div class="dock"><button class="go" data-a="start" ${n < MIN_PLAYERS || !v.deckSize ? 'disabled' : ''}>${n < MIN_PLAYERS ? `Need ${plural(need, 'more player')}` : !v.deckSize ? 'Pick a question pack' : 'Start the game'}</button></div>`
      : `<p class="waiting"><span class="dots"><i></i><i></i><i></i></span> Waiting for the host to start</p>`}`;
}

function seg(name, value, options, fmt = x => x) {
  return `<div class="seg">${options.map(o => `<button class="${o === value ? 'on' : ''}" data-a="set" data-k="${name}" data-v="${o}">${fmt(o)}</button>`).join('')}</div>`;
}

function settingsCard(v) {
  const st = v.settings;
  const n = v.players.filter(p => p.connected).length;
  return `<section class="panel settings"><h2>Settings</h2>
    <div class="field col"><span>Rounds</span>${seg('rounds', st.rounds, [3, 5, 8, 10, 15, 20, 25])}</div>
    <div class="field"><span>Imposters</span>${seg('imposters', st.imposters, [1, 2])}</div>
    ${st.imposters === 2 && n < 7 ? `<p class="hint">Two imposters kicks in at 7 players.</p>` : ''}
    <div class="field col"><span>Questions</span>
    <div class="chips">${Object.entries(PACKS).map(([k, p]) => `<button class="chip ${st.packs.includes(k) ? 'on' : ''}" data-a="pack" data-k="${k}">${p.name}<small>${p.pairs.length}</small></button>`).join('')}</div></div>
  </section>`;
}

// Everyone can add up to 3 inside-joke questions. Players only see their own (no spoilers); the host sees all.
function jokesCard(v, isHost) {
  const all = v.settings.custom.map((c, i) => ({ real: c[0], imp: c[1], by: c[2], i }));
  const mine = all.filter(c => c.by === v.me);
  const shown = isHost ? all : mine;
  const others = all.length - mine.length;
  const canAdd = isHost || mine.length < 3;
  return `<section class="panel jokes"><h2>${icon('pencil')} Inside jokes${all.length ? ` <span class="count">${all.length}</span>` : ''}</h2>
    ${shown.map(c => `<div class="cq">${c.by ? av(c.by, 'sm') : ''}<div><b>${mlt(c.real)}</b><span>Imposter: ${mlt(c.imp)}</span></div>${isHost || c.by === v.me ? `<button class="x" data-a="delCustom" data-i="${c.i}" aria-label="Remove">${icon('x')}</button>` : ''}</div>`).join('')}
    ${!isHost && others ? `<p class="hint">+ ${plural(others, 'question')} from the others, hidden until they come up.</p>` : ''}
    ${canAdd ? `<details ${all.length ? '' : 'open'}><summary>${icon('plus')} Add a question</summary>
      <input id="cReal" maxlength="90" placeholder="Everyone gets: borrow {name}'s charger">
      <input id="cImp" maxlength="90" placeholder="Imposter gets: lose {name}'s charger">
      <p class="hint">{name} becomes a random player.</p>
      <button class="ghost" data-a="addCustom">Add</button></details>` : `<p class="hint">That's your 3.</p>`}
  </section>`;
}

// ---------------------------------------------------------------------------
// Round screens
// ---------------------------------------------------------------------------
function pickGrid(ids, selected, action) {
  const on = id => Array.isArray(selected) ? selected.includes(id) : id === selected;
  return `<div class="grid">${ids.map((id, i) => `<button class="tile ${on(id) ? 'on' : ''}${id === justPicked ? ' pop' : ''}" style="--i:${i}" data-a="${action}" data-id="${esc(id)}">${av(id, 'lg')}<span>${esc(nameOf(id))}${badge(id)}</span>${on(id) ? `<i class="tick">${icon('check')}</i>` : ''}</button>`).join('')}</div>`;
}

function waitingFor(v, doneIds, isHost) {
  const missing = v.roundPlayers.filter(id => !doneIds.includes(id) && v.players.find(p => p.id === id && p.connected));
  if (!missing.length) return '';
  return `<div class="waitrow"><span class="faces">${missing.map(id => av(id, 'xs')).join('')}</span>
    <span>Waiting on ${listNames(missing)}</span>${isHost ? `<button class="text" data-a="skip">Skip</button>` : ''}</div>`;
}

function answerScreen(v, isHost) {
  return `
    <div class="flash"><div><small>Round</small>${v.round}</div></div>
    <div class="qcard"><p class="eyebrow">${icon('lock')} Only you can see this</p><h2 class="question">${mlt(v.myQuestion)}</h2></div>
    ${pickGrid(v.roundPlayers, v.myAnswer, 'answer')}
    ${v.myAnswer ? `<p class="hint center">Locked in. You can still change it.</p>` : ''}
    ${waitingFor(v, v.answered, isHost)}`;
}

function picksList(v, cur = null) {
  return `<ul class="picks">${v.roundPlayers.map((id, i) => `<li class="${id === cur ? 'cur' : ''}" style="--i:${i}">${av(id, 'sm')}<span>${esc(nameOf(id))}</span>
    <span class="to">${v.answers[id] ? `${icon('arrow')}${av(v.answers[id], 'sm')}<b>${esc(nameOf(v.answers[id]))}</b>` : '<em>no pick</em>'}</span></li>`).join('')}</ul>`;
}

// Discussion: the question and every pick (each person, then who they picked), then the host starts the vote.
function discussScreen(v, isHost) {
  return `
    <div class="flash"><div>Picks are in</div></div>
    <div class="qcard flat"><p class="eyebrow">The question was</p><h2 class="question">${mlt(v.realQuestion)}</h2></div>
    <section class="panel"><h2>Who picked who</h2>${picksList(v)}</section>
    <p class="discuss-hint">Whose pick doesn't fit? Argue it out.</p>
    ${isHost ? `<div class="dock"><button class="go" data-a="startVote">Start voting${icon('arrow')}</button></div>` : `<p class="waiting">The host starts the vote when you're done</p>`}`;
}

function voteScreen(v, isHost) {
  const done = v.voted.filter(id => v.roundPlayers.includes(id)).length;
  const all = done >= v.roundPlayers.length;
  return `
    <div class="qcard flat"><h2 class="question">${v.maxVotes > 1 ? 'Two of you got a different question.' : 'Who got a different question?'}</h2>
      ${v.maxVotes > 1 ? `<p class="realq"><b>Vote for two.</b> ${v.myVotes.length}/2 picked.</p>` : ''}<p class="realq">${mlt(v.realQuestion)}</p></div>
    ${pickGrid(v.roundPlayers.filter(id => id !== v.me), v.myVotes, 'vote')}
    <div class="votestatus">
      <div class="faces">${v.roundPlayers.map(id => `<span class="rf ${v.voted.includes(id) ? 'ok' : ''}">${av(id, 'sm')}</span>`).join('')}</div>
      <span>${all ? 'Everyone has voted' : `${done} of ${v.roundPlayers.length} voted`}</span>
    </div>
    ${isHost ? `<div class="dock"><button class="${all ? 'go' : 'ghost'}" data-a="skip" ${done ? '' : 'disabled'}>Reveal the votes</button></div>` : ''}
    <section class="panel"><h2>All picks</h2>${picksList(v)}</section>`;
}

// Blind reveal: each vote flips in one at a time, then the most-voted player is called out.
function tallyScreen(v) {
  const n = v.voteOrder.length;
  const end = 1.0 + n * 0.6;
  const rows = v.roundPlayers.map(id => {
    const chips = v.voteOrder.map(([voter, target], i) => target === id ? `<span class="vchip flipin" style="--d:${i}">${av(voter, 'xs')}${esc(nameOf(voter))}</span>` : '').join('');
    return `<li class="${v.outIds.includes(id) ? 'out' : ''}"><div class="trow-head">${av(id, 'md')}<span>${esc(nameOf(id))}</span></div>
      <div class="voters">${chips}</div></li>`;
  }).join('');
  return `
    <h2 class="screentitle">The votes</h2>
    <ul class="tally" style="--end:${end}s">${rows}</ul>
    <div class="outcard" style="--end:${end}s">
      ${v.outIds.length ? `<span class="faces">${v.outIds.map(id => av(id, 'lg')).join('')}</span><div><p class="eyebrow">Most votes</p><h2>${listNames(v.outIds)}</h2></div>` : `<div><p class="eyebrow">It's a tie</p><h2>Nobody's out</h2></div>`}
    </div>`;
}

// Results come in two host-paced steps: the verdict, then the receipts with the ready check.
function resultScreen(v, isHost) {
  const step = v.step || 0;
  const nextBtn = label => isHost ? `<div class="dock"><button class="go" data-a="resultNext">${label}${icon('arrow')}</button></div>` : `<p class="waiting">The host will move on</p>`;
  if (step === 0) return verdictStep(v) + nextBtn('See the votes');
  return receiptsStep(v) + readyCard(v, isHost);
}

function verdictStep(v) {
  const r = v.result, imps = v.imposters;
  const caughtIds = r.caughtIds || (r.caughtId ? [r.caughtId] : []);
  const outIds = r.outIds || (r.outId ? [r.outId] : []);
  const all = caughtIds.length === imps.length, some = caughtIds.length > 0;
  const word = all ? 'Caught.' : some ? 'Half caught.' : 'Got away.';
  const escaped = imps.filter(id => !caughtIds.includes(id));
  const wrong = outIds.filter(id => !imps.includes(id));
  let line = `${listNames(imps)} had ${imps.length > 1 ? 'different questions' : 'a different question'}.`;
  if (escaped.length && some) line += ` ${listNames(escaped)} got away.`;
  if (wrong.length) line += ` You voted out ${listNames(wrong)} instead.`;
  if (!outIds.length) line += ' The vote was a tie.';
  return `
    <div class="flash suspense"><div>The imposter was</div></div>
    <section class="verdict">
      <div class="imp">${imps.map(id => av(id, 'hero')).join('')}</div>
      <div class="stamp">${word}</div>
      <p class="line">${line}</p>
      ${imps.map(id => {
        // who the imposter pointed the finger at: usually the most telling detail of the round
        const targets = votesOf(v.votes[id]);
        return `<div class="theyvoted">${av(id, 'sm')}<span>${esc(nameOf(id))} ${targets.length ? 'voted for' : 'didn’t vote'}</span>${targets.length ? icon('arrow') + targets.map(t => `${av(t, 'sm')}<b>${esc(nameOf(t))}</b>`).join(' ') : ''}</div>`;
      }).join('')}
      <div class="qpair">
        ${imps.map(id => `<div><p class="eyebrow">${imps.length > 1 ? `${esc(nameOf(id))}’s question` : 'Their question'}</p>${mlt((v.imposterQuestions || {})[id] || v.imposterQuestion)}</div>`).join('')}
        <div><p class="eyebrow">Everyone else</p>${mlt(v.realQuestion)}</div>
      </div>
    </section>`;
}

function receiptsStep(v) {
  const r = v.result, imps = v.imposters;
  const tally = v.roundPlayers.map(id => [id, r.tally[id] || 0]).sort((a, b) => b[1] - a[1]);
  const most = Math.max(1, ...tally.map(t => t[1]));
  const none = v.roundPlayers.filter(id => !votesOf(v.votes[id]).length);
  const h = v.highlight;
  return `
    <h2 class="screentitle">The receipts</h2>
    ${h ? `<section class="panel highlight">${av(h.id, 'lg')}<p>${verdictHtml(h.n, h.crew, h.id, v.realQuestion)}</p></section>` : ''}
    ${streakCard(r.streaks)}
    <section class="panel"><h2>Who voted for who</h2><ul class="votes">
      ${tally.map(([id, n], i) => {
        const voters = Object.keys(v.votes).filter(voter => votesOf(v.votes[voter]).includes(id));
        return `<li style="--i:${i};--w:${n / most * 100}%"><div class="vhead">${av(id, 'sm')}<span>${esc(nameOf(id))}${imps.includes(id) ? '<em class="liar">imposter</em>' : ''}</span><b>${n}</b></div>
          ${voters.length ? `<div class="voters">${voters.map(voter => `<span class="vchip ${imps.includes(id) ? 'right' : ''}">${av(voter, 'xs')}${esc(nameOf(voter))}</span>`).join('')}</div>` : ''}</li>`;
      }).join('')}
    </ul>${none.length ? `<p class="hint">Didn't vote: ${listNames(none)}</p>` : ''}</section>
    <section class="panel"><h2>Scores</h2>${scoreboard(v, r.gains)}</section>`;
}


// Ready check between rounds. Only connected players from this round are waited on; anyone who
// joined mid-round or dropped out is shown but never blocks, and the host can always start.
function readyCard(v, isHost) {
  const need = v.needReady;
  const ready = need.filter(id => v.ready.includes(id));
  const waiting = need.filter(id => !v.ready.includes(id));
  const extras = v.players.filter(p => p.connected && !need.includes(p.id));
  const iAmReady = v.ready.includes(v.me);
  return `<section class="panel readycard">
    <div class="faces">${need.map(id => `<span class="rf ${v.ready.includes(id) ? 'ok' : ''}">${av(id, 'sm')}</span>`).join('')}</div>
    <p>${ready.length} of ${need.length} ready${waiting.length && waiting.length <= 3 ? ` · waiting on ${listNames(waiting)}` : ''}</p>
    ${extras.length ? `<p class="hint">${listNames(extras.map(p => p.id))} ${extras.length > 1 ? 'join' : 'joins'} next round.</p>` : ''}
    ${iAmReady ? `<button disabled>${icon('check')} Ready</button>`
      : `<button class="go" data-a="ready">${!v.inRound ? 'Deal me in' : v.last ? 'Show final scores' : 'Ready'}</button>`}
    ${isHost ? `<button class="ghost" data-a="next">${v.last ? 'Final scores now' : 'Start next round now'}</button>
      ${v.last ? '' : `<button class="text" data-a="end">End the game here</button>`}` : ''}
  </section>`;
}

// Group matching streaks so four people on a 2-round streak is one line, not four.
function streakCard(streaks) {
  if (!streaks || !streaks.length) return '';
  const groups = {};
  for (const st of streaks) (groups[(st.liar ? 'L' : 'C') + st.n] ||= []).push(st);
  return `<section class="panel streaks">${Object.values(groups).sort((a, b) => b[0].n - a[0].n).map(g => {
    const ids = g.map(st => st.id), { n, liar } = g[0];
    return `<p>${icon(liar ? 'spark' : 'flame', liar ? 'liar' : 'hot')}<span>${listNames(ids)} ${liar ? `got away ${n} times in a row` : `caught the imposter ${n} rounds running`}.</span></p>`;
  }).join('')}</section>`;
}

function scoreboard(v, gains = {}, isHost = false) {
  const ps = [...v.players].sort((a, b) => b.score - a.score);
  return `<ol class="scores">
    ${ps.map((p, i) => `<li class="${p.connected ? '' : 'off'}" style="--i:${i}"><span class="rank">${i + 1}</span>${av(p.id, 'md')}<span class="nm">${esc(p.name)}${badge(p.id)}</span>
      ${gains[p.id] ? `<span class="gain">+${gains[p.id]}</span>` : ''}<b>${p.score}</b>${isHost && p.id !== v.me && !p.connected ? `<button class="x" data-a="kick" data-id="${esc(p.id)}" aria-label="Remove">${icon('x')}</button>` : ''}</li>`).join('')}</ol>`;
}

function spectator(v, isHost) {
  const between = v.phase === 'result' && (v.step || 0) >= 1;
  return `<section class="spectate">
      <h2 class="screentitle">${between ? `You're in next round` : `Round ${v.round} is on`}</h2>
      <p>${between ? 'Tap ready and you’ll be dealt in.' : 'You’ll be dealt in next round. React while you wait.'}</p></section>
    ${between ? readyCard(v, isHost) : ''}${scoreboard(v)}`;
}

function gameOver(v, isHost) {
  const ranked = [...v.players].sort((a, b) => b.score - a.score);
  const pod = [[ranked[1], 2, 'p2'], [ranked[0], 1, 'p1'], [ranked[2], 3, 'p3']].filter(x => x[0]);
  return `
    <div class="flash"><div><small>Game over</small>${icon('trophy', 'huge')}</div></div>
    <h2 class="screentitle">Final scores</h2>
    <div class="podium">${pod.map(([p, n, c]) => `<div class="pcol ${c}"><div class="pav">${n === 1 ? icon('crown', 'crown') : ''}${av(p.id, n === 1 ? 'xl' : 'lg')}</div>
      <div class="pname">${esc(p.name)}</div><div class="pblock"><b>${n}</b><span>${p.score} pts</span></div></div>`).join('')}</div>
    ${v.titles.length ? `<section class="panel awards"><h2>Awards</h2>${v.titles.map((t, i) => `<div class="award" style="--i:${i}">${av(t.id, 'md')}<div><b>${esc(t.title)}</b><span>${esc(nameOf(t.id))} · ${esc(t.detail)}</span></div></div>`).join('')}</section>` : ''}
    ${v.shame.length ? `<section class="panel shame"><h2>Hall of Shame</h2>${v.shame.map((x, i) => `<div class="shamerow" style="--i:${i}">${av(x.id, 'sm')}<p>${verdictHtml(x.n, x.crew, x.id, x.q)}</p></div>`).join('')}</section>` : ''}
    ${scoreboard(v)}
    <div class="dock"><button class="go" data-a="shareCard">${icon('share')} Share results</button>
    ${isHost ? `<button class="ghost" data-a="again">Play again</button>` : ''}</div>`;
}
