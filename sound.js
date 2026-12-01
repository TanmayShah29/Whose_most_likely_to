'use strict';
// Synthesised sound effects (Web Audio). iOS only allows audio after a tap, so unlock() runs on every click.
// Note: on iPhone, the ringer/silent switch also mutes web audio.
const Sound = (() => {
  let ctx = null;
  let muted = localStorage.getItem('muted') === '1';

  // Recorded sounds in /sfx/<name>.mp3 are used when present; anything missing falls back to the synth below.
  const FILES = ['flip', 'stamp', 'pop', 'tap', 'whoosh', 'drumroll', 'win', 'lose', 'tick', 'fanfare', 'react'];
  const buffers = {};
  let loading = false;
  function loadFiles() {
    if (loading || !ctx) return; loading = true;
    for (const name of FILES) {
      fetch(`sfx/${name}.mp3`).then(r => r.ok ? r.arrayBuffer() : Promise.reject())
        .then(b => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej)))
        .then(buf => { buffers[name] = buf; }).catch(() => { /* no file: use the synth */ });
    }
  }
  function playBuffer(buf, at = 0, vol = 0.9) {
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; g.gain.value = vol;
    src.connect(g).connect(ctx.destination);
    src.start(ctx.currentTime + at);
  }

  function unlock() {
    if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) ctx = new AC(); }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    loadFiles();
  }

  function tone(freq, dur, { type = 'sine', vol = 0.2, at = 0, to = null } = {}) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function noise(dur, { vol = 0.2, at = 0, freq = 1200, to = null, q = 0.8 } = {}) {
    const t = ctx.currentTime + at;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(t); src.stop(t + dur + 0.05);
  }

  const fx = {
    tap: () => tone(560, 0.06, { type: 'triangle', vol: 0.12 }),
    pop: () => { tone(520, 0.07, { type: 'triangle', vol: 0.18 }); tone(880, 0.1, { type: 'triangle', vol: 0.14, at: 0.05 }); },
    whoosh: (at = 0) => noise(0.45, { vol: 0.25, freq: 300, to: 3000, at }),
    flip: (at = 0) => { noise(0.1, { vol: 0.22, freq: 2600, at }); noise(0.06, { vol: 0.12, freq: 1200, at: at + 0.05 }); },
    deal: (at = 0) => { noise(0.12, { vol: 0.2, freq: 2400, at }); tone(740, 0.12, { type: 'triangle', vol: 0.12, at: at + 0.03 }); },
    tick: () => tone(1250, 0.035, { type: 'square', vol: 0.05 }),
    drumroll: (secs = 2.3, at = 0) => {
      let t = 0, gap = 0.11;
      while (t < secs) { noise(0.07, { vol: 0.1 + 0.25 * (t / secs), freq: 900, q: 0.6, at: at + t }); t += gap; gap = Math.max(0.035, gap * 0.93); }
    },
    stamp: (at = 0) => { tone(140, 0.4, { vol: 0.55, to: 45, at }); noise(0.18, { vol: 0.35, freq: 500, at }); },
    win: (at = 0) => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, { type: 'triangle', vol: 0.16, at: at + i * 0.09 })),
    lose: (at = 0) => [392, 370, 349, 294].forEach((f, i) => tone(f, i === 3 ? 0.6 : 0.22, { type: 'sawtooth', vol: 0.07, at: at + i * 0.22 })),
    fanfare: (at = 0) => [523, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.15, at: at + [0, .12, .24, .36, .6, .72, .84][i] })),
    react: () => tone(900 + Math.random() * 400, 0.07, { type: 'sine', vol: 0.08 }),
  };

  return {
    unlock,
    play(name, ...args) {
      if (muted || !ctx || REDUCED_SOUND()) return;
      try {
        // drumroll's first argument is its length; for every other sound it's the delay
        if (buffers[name]) playBuffer(buffers[name], name === 'drumroll' ? (args[1] || 0) : (args[0] || 0));
        else fx[name](...args);
      } catch { /* audio not available */ }
    },
    toggle() { muted = !muted; localStorage.setItem('muted', muted ? '1' : '0'); if (!muted) { unlock(); fx.pop(); } return muted; },
    get muted() { return muted; },
  };
  function REDUCED_SOUND() { return document.visibilityState !== 'visible'; }
})();
