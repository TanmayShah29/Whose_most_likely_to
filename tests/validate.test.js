// Run: node tests/validate.test.js
const assert = require('node:assert');
const { validPhoto, MAX_PHOTO_CHARS } = require('../validate.js');

// benign: a real (tiny) base64 JPEG must pass
assert.strictEqual(validPhoto('data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA=='), true);

// true positives: injection attempts must be rejected
assert.strictEqual(validPhoto('data:image/jpeg;base64,AAAA" onerror="alert(1)'), false);
assert.strictEqual(validPhoto('data:image/jpeg;base64,AAAA><script>alert(1)</script>'), false);
assert.strictEqual(validPhoto('javascript:alert(1)'), false);
assert.strictEqual(validPhoto('data:image/svg+xml;base64,PHN2Zz4='), false);

// size and type limits
assert.strictEqual(validPhoto('data:image/jpeg;base64,' + 'A'.repeat(MAX_PHOTO_CHARS)), false);
assert.strictEqual(validPhoto(null), false);
assert.strictEqual(validPhoto(42), false);

console.log('validate tests passed');
