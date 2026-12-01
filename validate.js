'use strict';
// Checks on data that arrives from other players' phones. Kept separate so it can be tested with Node.

const MAX_PHOTO_CHARS = 60000;

// A photo is placed into <img src="…">, so it must be a plain base64 JPEG and nothing else:
// a quote or angle bracket would let another player inject code into everyone's page.
const PHOTO_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const validPhoto = p => typeof p === 'string' && p.length <= MAX_PHOTO_CHARS && PHOTO_RE.test(p);

// Only real pack names, never inherited object keys like "__proto__".
const isPackKey = k => typeof k === 'string' && Object.prototype.hasOwnProperty.call(PACKS, k);

if (typeof module !== 'undefined') module.exports = { validPhoto, MAX_PHOTO_CHARS };
