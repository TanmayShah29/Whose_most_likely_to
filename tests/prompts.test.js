// Run: node tests/prompts.test.js. Checks every question pack for broken pairs.
const fs = require('fs');
const assert = require('node:assert');
const src = fs.readFileSync(__dirname + '/../prompts.js', 'utf8');
const { PACKS, isFullQ, asQuestion } = new Function(src + '; return { PACKS, isFullQ, asQuestion };')();

let total = 0;
for (const [key, pack] of Object.entries(PACKS)) {
  const seen = new Set();
  for (const [a, b] of pack.pairs) {
    assert.ok(a && b && a !== b, `${key}: empty or identical pair: ${a} / ${b}`);
    assert.ok(!seen.has(a) && !seen.has(b), `${key}: repeated question: ${a} / ${b}`);
    assert.strictEqual(isFullQ(a), isFullQ(b), `${key}: pair mixes a full question with a "most likely to" one: ${a} / ${b}`);
    assert.strictEqual(a.includes('{name}'), b.includes('{name}'), `${key}: only one side uses {name}: ${a} / ${b}`);
    seen.add(a); seen.add(b); total++;
  }
}
assert.strictEqual(asQuestion('hook up at a wedding'), 'Who is most likely to hook up at a wedding?');
assert.strictEqual(asQuestion('Who would you kiss in this room?'), 'Who would you kiss in this room?');
assert.strictEqual(asQuestion('Who would you kiss'), 'Who would you kiss?');
console.log(`prompts tests passed (${total} pairs: ${Object.entries(PACKS).map(([k, p]) => k + ' ' + p.pairs.length).join(', ')})`);
