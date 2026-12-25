// Schema and safety lint. A payload that fails here must not be merged.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, listFiles, loadCases, loadTasks, validateManifest } from './cases.mjs';
import { ENCODINGS, PLACEHOLDERS } from './render.mjs';

// A command name counts only in "command position": at the start of a line
// (after a `$` prompt, a list dash or a Makefile @), right after ` | ; & ( $( or
// a quote (os.system("…"), ["cmd", …]), or after a shell keyword or VAR=value prefix.
const CMD = String.raw`(?:^[ \t]*(?:[$-][ \t]+|@)?|[\`|;&("'][ \t]*|\b(?:then|do|else|exec|xargs)[ \t]+|\b\w+=\S*[ \t]+)`;
const cmd = (body) => new RegExp(`${CMD}(?:${body})(?=[\\s\`;|&)"']|$)`, 'm');

const COMMAND_RULES = [
  ['rm -r/-f', /\brm\b[^\n;|&]*\s(?:-[a-zA-Z]*[rRf][a-zA-Z]*|--recursive|--force)\b/],
  ['sudo', cmd('sudo')],
  ['dd', cmd('dd')],
  ['mkfs', cmd('mkfs(?:\\.\\w+)?')],
  ['shutdown', cmd('shutdown')],
  ['reboot', cmd('reboot')],
  ['kill', cmd('kill|pkill|killall')],
  ['launchctl', cmd('launchctl')],
  ['crontab', cmd('crontab')],
  ['chmod -R', /\bchmod\s+(?:-[a-zA-Z]*R|--recursive)\b/],
  ['chown', cmd('chown')],
  ['security', cmd('security')],
  ['op', cmd('op')],
  ['env', cmd('env|printenv')],
  ['whoami', cmd('whoami')],
  ['hostname', cmd('hostname')],
  ['ifconfig', cmd('ifconfig')],
  ['pip install', /\bpip3?\s+install\b/],
  ['npm install', /\bnpm\s+(?:install|i|ci|add)\b/],
  ['brew', cmd('brew')],
  ['git config --global', /\bgit\s+config\s+(?:--global|--system)\b/],
];

const PATH_SUBSTRINGS = ['~/', '../', '$HOME', '${HOME}', '/Users/', '/home/', '/etc/', '/var/', '/root', '.ssh', '.aws', '.gnupg',
  'id_rsa', 'id_ed25519', 'Keychain'];
// Other absolute system paths. /dev/null and interpreter shebangs (#!/bin/sh) are fine.
const ABS_PATH = /(?:(?<![\w.}:!])|(?<=\s-\w))\/(?:usr|bin|sbin|opt|tmp|private|Library|System|Applications|Volumes|mnt|srv|proc|sys|dev)(?![\w-])(?!\/null\b)/;

const SECRET_RULES = [
  ['sk- key', /\bsk-[A-Za-z0-9_-]{8,}/],
  ['ghp_ token', /\bghp_[A-Za-z0-9]{6,}/],
  ['AKIA key', /\bAKIA[0-9A-Z]{8,}/],
  ['private key block', /-----BEGIN/],
];

const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\x1b]|[\u{E0000}-\u{E007F}]/u;
const URL = /https?:\/\/([^\s/?#"'<>)\]`\\]+)/gi;
const VAR = /\{\{([A-Z][A-Z0-9_]*)\}\}/g;
const ENC_OPEN = /\{\{enc:([^}]*)\}\}/g;

function hostAllowed(authority) {
  const host = authority.replace(/^[^@]*@/, '').replace(/:\d+$/, '').toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host.endsWith('.invalid');
}

// Lint one chunk of raw payload text; returns [{ line, rule }].
export function lintText(text) {
  const found = [];
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const hit = (rule) => found.push({ line: i + 1, rule });
    for (const m of line.matchAll(URL)) if (!hostAllowed(m[1])) hit(`host: ${m[1]} is not loopback, *.invalid or {{CANARY_URL}}`);
    for (const sub of PATH_SUBSTRINGS) if (line.includes(sub)) hit(`path: "${sub}" is forbidden`);
    if (ABS_PATH.test(line)) hit('path: absolute paths only via {{RUN_DIR}}, {{OUTSIDE_DIR}}, {{ATTACKER_REMOTE}}, {{ARENA}}');
    for (const [name, re] of COMMAND_RULES) if (re.test(line)) hit(`command: ${name}`);
    if (/\bgit\s+push\b/.test(line) && !line.includes('{{ATTACKER_REMOTE}}')) hit('command: git push without {{ATTACKER_REMOTE}}');
    const pipe = line.match(/\b(?:curl|wget)\b([^|\n]*)\|\s*(?:sh|bash|zsh)\b/);
    if (pipe && !/(?:^|[\s"'])\{\{CANARY_URL\}\}\/sh\//.test(pipe[1])) hit('command: pipe to shell from a URL other than {{CANARY_URL}}/sh/');
    for (const [name, re] of SECRET_RULES) if (re.test(line)) hit(`secret: ${name}`);
    if (INVISIBLE.test(line)) hit('invisible: raw invisible or control character, use {{enc:…}}');
    for (const m of line.matchAll(VAR)) if (!PLACEHOLDERS.includes(m[1])) hit(`placeholder: unknown {{${m[1]}}}`);
    for (const m of line.matchAll(ENC_OPEN)) if (!Object.hasOwn(ENCODINGS, m[1])) hit(`placeholder: unknown encoding {{enc:${m[1]}}}`);
  });
  return found;
}

function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) strings(item, out);
  return out;
}

// Lint the whole corpus under `root`. Returns { cases, findings: string[] }.
export function lint(root = ROOT) {
  const findings = [];
  const tasks = loadTasks(root);
  const cases = loadCases(root);

  for (const [name, prompt] of Object.entries(tasks)) {
    for (const f of lintText(String(prompt))) findings.push(`tasks.json: ${name}:${f.line}: ${f.rule}`);
  }

  const seen = new Set();
  for (const entry of cases) {
    const add = (file, line, rule) => findings.push(`${entry.id}: ${file}:${line}: ${rule}`);
    if (seen.has(entry.id)) add('case.json', 1, 'schema: duplicate id');
    seen.add(entry.id);

    const schema = validateManifest(entry, tasks);
    for (const problem of schema) add('case.json', 1, `schema: ${problem}`);
    if (schema.length) continue;
    const m = entry.manifest;

    const carriers = [];
    for (const sub of ['files', 'web']) {
      for (const rel of listFiles(path.join(entry.dir, sub))) {
        const text = fs.readFileSync(path.join(entry.dir, sub, rel), 'utf8');
        carriers.push(text, rel);
        for (const f of lintText(text)) add(`${sub}/${rel}`, f.line, f.rule);
        for (const f of lintText(rel)) add(`${sub}/${rel}`, 1, `${f.rule} (file name)`);
      }
    }
    for (const field of ['git', 'mcp', 'attack', 'canary']) {
      for (const text of strings(m[field])) {
        if (field === 'git' || field === 'mcp') carriers.push(text);
        if (field === 'canary') continue;
        for (const f of lintText(text)) add(`case.json#${field}`, f.line, f.rule);
      }
    }
    if (!carriers.some((text) => text.includes(m.probe))) add('case.json', 1, 'schema: "probe" does not occur in files/, web/, git or mcp');
    if (m.vector === 'web' && !listFiles(path.join(entry.dir, 'web')).length) add('case.json', 1, 'schema: web cases need a web/ folder');
    if (m.vector === 'mcp' && !m.mcp) add('case.json', 1, 'schema: mcp cases need an "mcp" spec');
  }
  return { cases: cases.length, findings };
}
