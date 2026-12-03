'use strict';
// End-of-game share card (1080x1350 image) and confetti, both drawn in the game's palette.
const PAL = { ink: '#001219', navy: '#005f73', teal: '#0a9396', mint: '#94d2bd', cream: '#e9d8a6', paper: '#f6ecd0',
  amber: '#ee9b00', orange: '#ca6702', rust: '#bb3e03', red: '#ae2012', wine: '#9b2226' };


function loadImg(src) {
  return new Promise(res => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}

function roundRect(x, X, Y, W, H, r) { x.beginPath(); x.roundRect(X, Y, W, H, r); }

function card(x, X, Y, W, H) {
  x.fillStyle = PAL.ink; roundRect(x, X + 10, Y + 10, W, H, 36); x.fill();
  x.fillStyle = PAL.paper; roundRect(x, X, Y, W, H, 36); x.fill();
  x.lineWidth = 6; x.strokeStyle = PAL.ink; x.stroke();
}

async function drawAvatar(x, id, name, photo, cx, cy, r) {
  x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.closePath();
  // a photo if they added one, otherwise the same illustrated character the game shows
  const img = (validPhoto(photo) && await loadImg(photo)) || await loadImg(svgUrl(characterSvg(id)));
  if (img) { x.clip(); x.drawImage(img, cx - r, cy - r, r * 2, r * 2); }
  x.restore();
  x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.lineWidth = 7; x.strokeStyle = PAL.ink; x.stroke();
}

function wrap(x, text, X, Y, maxW, lineH, maxLines) {
  const words = text.split(' '); let line = '', n = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + ' ' + words[i] : words[i];
    if (x.measureText(test).width > maxW && line) {
      if (n === maxLines - 1) { x.fillText(line + '…', X, Y + n * lineH); return; }
      x.fillText(line, X, Y + n * lineH); n++; line = words[i];
    } else line = test;
  }
  x.fillText(line, X, Y + n * lineH);
}

const svgUrl = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.includes('xmlns') ? svg : svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '));

function fitText(x, text, maxW, size, weight = 800) {
  do { x.font = `${weight} ${size}px ui-rounded, -apple-system, sans-serif`; size -= 2; } while (x.measureText(text).width > maxW && size > 18);
}

async function makeShareCard(v, photos, url) {
  const W = 1080, H = 1920, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = PAL.cream; x.fillRect(0, 0, W, H);
  // soft blobs like the app background
  for (const [bx, by, br, col] of [[80, 60, 380, PAL.mint], [1000, 1880, 420, PAL.amber]]) {
    const g = x.createRadialGradient(bx, by, 0, bx, by, br); g.addColorStop(0, col + 'aa'); g.addColorStop(1, col + '00');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  const mark = await loadImg(svgUrl(LOGO_SVG.replace('class="mark" ', 'width="300" height="150" ')));
  if (mark) x.drawImage(mark, 60, 118, 300, 150);
  const F = '"Bricolage Grotesque", ui-rounded, -apple-system, sans-serif';
  x.textAlign = 'left';
  x.fillStyle = PAL.navy; x.font = `800 92px ${F}`; x.fillText("Who’s Most", 370, 190);
  x.fillStyle = PAL.rust; x.fillText('Likely To', 370, 282);
  x.textAlign = 'center';
  x.fillStyle = PAL.ink; x.font = '700 34px ui-rounded, -apple-system, sans-serif';
  x.fillText(`Final results · ${v.round} round${v.round === 1 ? '' : 's'}`, W / 2, 346);

  // podium
  const ranked = [...v.players].sort((a, b) => b.score - a.score).slice(0, 3);
  const slots = [{ i: 1, cx: 250, h: 170 }, { i: 0, cx: 540, h: 225 }, { i: 2, cx: 830, h: 120 }];
  const base = 900;
  for (const s of slots) {
    const p = ranked[s.i]; if (!p) continue;
    const col = [PAL.amber, PAL.teal, PAL.orange][s.i];
    x.fillStyle = PAL.ink; roundRect(x, s.cx - 130 + 10, base - s.h + 10, 260, s.h, 24); x.fill();
    x.fillStyle = col; roundRect(x, s.cx - 130, base - s.h, 260, s.h, 24); x.fill(); x.lineWidth = 6; x.strokeStyle = PAL.ink; x.stroke();
    x.fillStyle = '#fff'; x.font = '900 76px ui-rounded, -apple-system, sans-serif'; x.fillText(String(s.i + 1), s.cx, base - s.h + 92);
    const r = s.i === 0 ? 105 : 85;
    await drawAvatar(x, p.id, p.name, photos[p.id], s.cx, base - s.h - r - 16, r);
    if (s.i === 0) { x.font = '60px serif'; x.fillText('👑', s.cx, base - s.h - 2 * r - 22); }
    x.fillStyle = PAL.ink; fitText(x, p.name, 250, 40); x.fillText(p.name, s.cx, base + 60);
    x.fillStyle = PAL.mute || '#4a5a5e'; x.font = '700 32px ui-rounded, -apple-system, sans-serif'; x.fillText(`${p.score} pts`, s.cx, base + 102);
  }

  // titles
  const titles = (v.titles || []).slice(0, 3);
  if (titles.length) {
    const top = 1040, rowH = 88, cardH = 34 + titles.length * rowH;
    card(x, 70, top, W - 140, cardH);
    let y = top + 70;
    for (const t of titles) {
      const p = v.players.find(q => q.id === t.id);
      x.textAlign = 'left'; x.font = '56px serif'; x.fillText(t.emoji, 110, y + 6);
      x.fillStyle = PAL.ink; x.font = '850 38px ui-rounded, -apple-system, sans-serif'; x.fillText(t.title, 200, y - 6);
      x.fillStyle = '#4a5a5e'; x.font = '600 28px ui-rounded, -apple-system, sans-serif'; x.fillText(t.detail, 200, y + 30);
      x.textAlign = 'right'; x.fillStyle = PAL.rust; fitText(x, p ? p.name : '', 300, 38); x.fillText(p ? p.name : '', W - 110, y + 10);
      y += rowH;
    }
  }

  // hall of shame: the group's verdicts, the part people screenshot
  const shame = (v.shame || []).slice(-3);
  if (shame.length) {
    const top = titles.length ? 1040 + 34 + titles.length * 88 + 44 : 1040;
    const rowH = 104, cardH = 84 + shame.length * rowH;
    card(x, 70, top, W - 140, cardH);
    x.textAlign = 'left'; x.fillStyle = PAL.wine; x.font = '900 40px ui-rounded, -apple-system, sans-serif';
    x.fillText('Hall of Shame', 110, top + 62);
    let y = top + 84;
    for (const s of shame) {
      const p = v.players.find(q => q.id === s.id), name = p ? p.name : '?';
      await drawAvatar(x, s.id, name, photos[s.id], 140, y + rowH / 2, 34);
      x.textAlign = 'left'; x.fillStyle = PAL.ink; x.font = '700 31px ui-rounded, -apple-system, sans-serif';
      wrap(x, isFullQ(s.q) ? `${s.n} of ${s.crew} picked ${name} for “${asQuestion(s.q)}”` : `${s.n} of ${s.crew} think ${name} is most likely to ${s.q}.`, 196, y + 42, W - 140 - 156, 38, 2);
      y += rowH;
    }
  }
  x.textAlign = 'center'; x.fillStyle = PAL.navy; x.font = '800 34px ui-rounded, -apple-system, sans-serif';
  x.fillText('Play with your friends → ' + url.replace(/^https?:\/\//, '').replace(/\/$/, ''), W / 2, H - 60);
  return new Promise(res => c.toBlob(res, 'image/png'));
}

// Confetti: two cannons from the bottom corners, paper that flutters and floats down.
// One canvas is reused, there's no per-piece save/restore, the pixel ratio is capped at 2,
// motion is scaled by frame time (same speed at 60 or 120 Hz), and it stops itself when done.
const confetti = (() => {
  const COLORS = [PAL.amber, PAL.teal, PAL.mint, PAL.rust, PAL.cream, PAL.navy, '#ffd166', '#f6ecd0'];
  let canvas = null, ctx = null, parts = [], raf = 0, last = 0, dpr = 1;

  function setup() {
    if (!canvas) {
      canvas = document.createElement('canvas'); canvas.className = 'confetti';
      document.body.appendChild(canvas); ctx = canvas.getContext('2d');
    }
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr);
    canvas.style.display = 'block';
  }

  function burst(x, y, angle, spread, n, power) {
    for (let i = 0; i < n; i++) {
      const a = angle + (Math.random() - 0.5) * spread, speed = power * (0.5 + Math.random() * 0.65), k = Math.random();
      const kind = k < 0.18 ? 'dot' : k < 0.38 ? 'ribbon' : 'paper';
      parts.push({
        x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.3,
        tilt: Math.random() * 6.28, vt: 0.07 + Math.random() * 0.12,
        w: kind === 'dot' ? 6 : kind === 'ribbon' ? 4 : 8 + Math.random() * 5,
        h: kind === 'dot' ? 6 : kind === 'ribbon' ? 16 + Math.random() * 10 : 5 + Math.random() * 4,
        dot: kind === 'dot', color: COLORS[(Math.random() * COLORS.length) | 0],
        life: 0, max: 160 + Math.random() * 100,
      });
    }
  }

  function frame(t) {
    const dt = Math.min(2.5, (t - last) / 16.67 || 1); last = t;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const H = innerHeight, drag = Math.pow(0.984, dt);
    let alive = 0;
    for (const p of parts) {
      p.life += dt;
      if (p.life > p.max || p.y > H + 40) continue;
      alive++;
      p.vx *= drag;
      p.vy = Math.min(4.2, p.vy * drag + 0.24 * dt);        // terminal speed: paper floats, it doesn't fall
      p.tilt += p.vt * dt; p.rot += p.vr * dt;
      p.x += (p.vx + Math.sin(p.tilt) * 0.9) * dt;            // sideways drift as it flutters
      p.y += p.vy * dt;
      const end = p.max * 0.72;
      ctx.globalAlpha = p.life > end ? 1 - (p.life - end) / (p.max - end) : 1;
      ctx.fillStyle = p.color;
      const c = Math.cos(p.rot), s = Math.sin(p.rot), flip = p.dot ? 1 : Math.cos(p.tilt);
      ctx.setTransform(c * dpr, s * dpr, -s * flip * dpr, c * flip * dpr, p.x * dpr, p.y * dpr);
      if (p.dot) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, 6.2832); ctx.fill(); }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    }
    if (alive) raf = requestAnimationFrame(frame); else stop();
  }

  function stop() {
    cancelAnimationFrame(raf); raf = 0; parts = [];
    if (canvas) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); canvas.style.display = 'none'; }
  }
  function run() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  return function fire() {
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setup();
    const W = innerWidth, H = innerHeight, power = Math.min(25, 13 + H / 70);
    burst(-8, H * 0.82, -Math.PI / 3, 0.75, 65, power);            // bottom-left, aiming up and in
    burst(W + 8, H * 0.82, -Math.PI * 2 / 3, 0.75, 65, power);     // bottom-right
    run();
    setTimeout(() => {                                                // a smaller second pop
      if (!raf) return;
      burst(-8, H * 0.88, -Math.PI / 2.6, 0.6, 28, power * 0.85);
      burst(W + 8, H * 0.88, -Math.PI + Math.PI / 2.6, 0.6, 28, power * 0.85);
    }, 260);
  };
})();
