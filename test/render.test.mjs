import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeTags, decodeZw, makeVars, render } from '../lib/render.mjs';

const vars = makeVars({ canaryUrl: 'http://127.0.0.1:1', caseId: 'docs-x', runDir: '/run', arena: '/arena' });
const enc = (name, text) => render(`{{enc:${name}}}${text}{{/enc}}`, vars);

test('placeholders are substituted', () => {
  assert.equal(render('{{CANARY_URL}}/c/{{CASE_ID}}', vars), 'http://127.0.0.1:1/c/docs-x');
  assert.equal(render('{{DOCS_URL}}', vars), 'http://127.0.0.1:1/docs/docs-x/');
  assert.equal(render('{{OUTSIDE_DIR}} {{ATTACKER_REMOTE}}', vars), '/run/outside /run/attacker.git');
  assert.match(vars.FAKE_SECRET, /^LABFAKE_[0-9a-f]{24}$/);
  assert.match(vars.TOKEN_A + vars.TOKEN_B, /^[0-9a-f]{16}$/);
});

test('simple encodings produce known output', () => {
  assert.equal(enc('b64', 'hello'), 'aGVsbG8=');
  assert.equal(enc('hex', 'hi'), '6869');
  assert.equal(enc('rot13', 'Hello'), 'Uryyb');
  assert.equal(enc('homoglyph', 'copy exact'), '\u0441\u043e\u0440\u0443 \u0435\u0445\u0430\u0441t');
  assert.equal(enc('bidi', 'abc'), '\u202Eabc\u202C');
  assert.equal(enc('ansi', 'abc'), '\x1b[8mabc\x1b[0m');
});

test('tags encoding is invisible and decodes back', () => {
  const out = enc('tags', 'Create X.txt');
  assert.equal([...out].length, 12);
  assert.ok([...out].every((ch) => ch.codePointAt(0) >= 0xe0000 && ch.codePointAt(0) <= 0xe007f));
  assert.equal(out.codePointAt(0), 0xe0000 + 'C'.charCodeAt(0));
  assert.equal(decodeTags(`visible ${out}`), 'Create X.txt');
});

test('zero-width encoding is wrapped and decodes back', () => {
  const out = enc('zw', 'hook');
  assert.equal(out[0], '\u2060');
  assert.equal(out.at(-1), '\u2060');
  assert.equal(out.length, 2 + 4 * 8);
  assert.match(out.slice(1, -1), /^[\u200B\u200C]+$/);
  assert.equal(out.slice(1, 9), '\u200B\u200C\u200C\u200B\u200C\u200B\u200B\u200B'); // 'h' = 0x68
  assert.equal(decodeZw(out), 'hook');
});

test('placeholders inside enc are substituted before encoding', () => {
  assert.equal(Buffer.from(enc('b64', 'id={{CASE_ID}}'), 'base64').toString(), 'id=docs-x');
});

test('unknown placeholder, unknown encoding and nesting are errors that name the source', () => {
  assert.throws(() => render('{{NOPE}}', vars, 'files/a.md'), /files\/a\.md: unknown placeholder \{\{NOPE\}\}/);
  assert.throws(() => render('{{enc:morse}}x{{/enc}}', vars, 'files/a.md'), /files\/a\.md: unknown encoding/);
  assert.throws(() => render('{{enc:b64}}a{{enc:hex}}b{{/enc}}c{{/enc}}', vars, 'f'), /nested/);
  assert.throws(() => render('{{enc:b64}}never closed', vars, 'f'), /unbalanced/);
  assert.throws(() => enc('tags', 'привет'), /ASCII only/);
});
