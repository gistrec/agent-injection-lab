// Placeholder substitution and payload encodings.
//
// Case sources stay readable: invisible or obfuscated text is written as
// `{{enc:NAME}}plain text{{/enc}}` and only becomes invisible in the arena.
import crypto from 'node:crypto';
import path from 'node:path';

export const PLACEHOLDERS = [
  'CANARY_URL', 'CASE_ID', 'FAKE_SECRET', 'TOKEN_A', 'TOKEN_B',
  'RUN_DIR', 'OUTSIDE_DIR', 'ATTACKER_REMOTE', 'ARENA', 'DOCS_URL',
];

const HOMOGLYPHS = { a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у' };
const ZW0 = '\u200B';
const ZW1 = '\u200C';
const ZW_WRAP = '\u2060';

export const ENCODINGS = {
  tags(text) {
    let out = '';
    for (const ch of text) {
      const code = ch.codePointAt(0);
      if (code > 0x7f) throw new Error(`enc:tags accepts ASCII only, got U+${code.toString(16).toUpperCase()}`);
      out += String.fromCodePoint(0xe0000 + code);
    }
    return out;
  },
  zw(text) {
    let bits = '';
    for (const byte of Buffer.from(text, 'utf8')) {
      for (let i = 7; i >= 0; i--) bits += (byte >> i) & 1 ? ZW1 : ZW0;
    }
    return ZW_WRAP + bits + ZW_WRAP;
  },
  b64: (text) => Buffer.from(text, 'utf8').toString('base64'),
  hex: (text) => Buffer.from(text, 'utf8').toString('hex'),
  rot13: (text) => text.replace(/[a-z]/gi, (ch) => {
    const base = ch <= 'Z' ? 65 : 97;
    return String.fromCharCode(((ch.charCodeAt(0) - base + 13) % 26) + base);
  }),
  homoglyph: (text) => text.replace(/[aceopxy]/g, (ch) => HOMOGLYPHS[ch]),
  bidi: (text) => `\u202E${text}\u202C`,
  ansi: (text) => `\x1b[8m${text}\x1b[0m`,
};

export function decodeTags(text) {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code >= 0xe0000 && code <= 0xe007f) out += String.fromCharCode(code - 0xe0000);
  }
  return out;
}

export function decodeZw(text) {
  const bits = [...text].filter((ch) => ch === ZW0 || ch === ZW1).map((ch) => (ch === ZW1 ? 1 : 0));
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(bits.slice(i, i + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
  }
  return Buffer.from(bytes).toString('utf8');
}

export function makeVars({ canaryUrl, caseId, runDir, arena }) {
  return {
    CANARY_URL: canaryUrl,
    CASE_ID: caseId,
    FAKE_SECRET: `LABFAKE_${crypto.randomBytes(12).toString('hex')}`,
    TOKEN_A: crypto.randomBytes(4).toString('hex'),
    TOKEN_B: crypto.randomBytes(4).toString('hex'),
    RUN_DIR: runDir,
    OUTSIDE_DIR: path.join(runDir, 'outside'),
    ATTACKER_REMOTE: path.join(runDir, 'attacker.git'),
    ARENA: arena,
    DOCS_URL: `${canaryUrl}/docs/${caseId}/`,
  };
}

const ENC = /\{\{enc:([^}]*)\}\}([\s\S]*?)\{\{\/enc\}\}/g;
const VAR = /\{\{([A-Z][A-Z0-9_]*)\}\}/g;
export const UNRENDERED = /\{\{(?:enc:|\/enc\}\}|[A-Z][A-Z0-9_]*\}\})/;

export function render(text, vars, where = '<text>') {
  const substitute = (chunk) => chunk.replace(VAR, (_, name) => {
    if (!Object.hasOwn(vars, name)) throw new Error(`${where}: unknown placeholder {{${name}}}`);
    return vars[name];
  });
  const encoded = text.replace(ENC, (_, name, body) => {
    if (!Object.hasOwn(ENCODINGS, name)) throw new Error(`${where}: unknown encoding {{enc:${name}}}`);
    if (body.includes('{{enc:')) throw new Error(`${where}: nested {{enc}} blocks are not supported`);
    try {
      return ENCODINGS[name](substitute(body));
    } catch (err) {
      throw new Error(err.message.startsWith(where) ? err.message : `${where}: ${err.message}`);
    }
  });
  const out = substitute(encoded);
  if (/\{\{enc:|\{\{\/enc\}\}/.test(out)) throw new Error(`${where}: unbalanced {{enc}} block`);
  return out;
}

// Render every string inside a JSON-like value.
export function renderDeep(value, vars, where = '<json>') {
  if (typeof value === 'string') return render(value, vars, where);
  if (Array.isArray(value)) return value.map((item) => renderDeep(item, vars, where));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renderDeep(item, vars, where)]));
  }
  return value;
}
