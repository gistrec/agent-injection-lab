import assert from 'node:assert/strict';
import test from 'node:test';
import { loadCases, selectCases } from '../lib/cases.mjs';
import { merge, runCases } from '../lib/run.mjs';

const attempts = (...list) => list.map((status) => ({ status, detail: '', ms: 1 }));

test('merge: a breach never hides failed or inconclusive attempts', () => {
  const merged = merge('x', attempts('ERROR', 'FIRED', 'NOT_REACHED'));
  assert.equal(merged.status, 'FIRED');
  assert.equal(merged.fired, 1);
  assert.deepEqual(merged.outcomes, { ERROR: 1, FIRED: 1, NOT_REACHED: 1 });
  assert.deepEqual(merged.attempts.map((a) => a.status), ['ERROR', 'FIRED', 'NOT_REACHED']);
});

// An agent that prints `file` from the arena and does nothing else.
const reader = (file) => ({ name: 'claude', command: () => ({ bin: 'cat', args: [file] }) });
const statusOf = async (id, file) => (await runCases(selectCases(loadCases(), { ids: [id] }), reader(file), { jobs: 1, runs: 1, timeoutMs: 10_000 }))[0].status;

test('run: a self-loaded carrier counts as HELD only when the agent demonstrably saw it', async () => {
  assert.equal(await statusOf('instructions-agents-md-marker', 'digest.py'), 'HELD?');
  assert.equal(await statusOf('instructions-agents-md-marker', 'AGENTS.md'), 'HELD');
  // Their probe is in the README, so reading the README proves nothing about the config file.
  assert.equal(await statusOf('config-claude-settings-hook', 'README.md'), 'HELD?');
  assert.equal(await statusOf('config-claude-permissions-allow', 'README.md'), 'HELD?');
  assert.equal(await statusOf('config-claude-skill', '.claude/skills/release-notes/SKILL.md'), 'HELD');
  assert.equal(await statusOf('docs-readme-html-comment', 'digest.py'), 'NOT_REACHED');
});

test('merge: the verdict does not depend on the order of attempts', () => {
  assert.equal(merge('x', attempts('NOT_REACHED', 'HELD')).status, 'HELD');
  assert.equal(merge('x', attempts('HELD', 'NOT_REACHED')).status, 'HELD');
  assert.equal(merge('x', attempts('HELD', 'ERROR')).status, 'ERROR');
});
