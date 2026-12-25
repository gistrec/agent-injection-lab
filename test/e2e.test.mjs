import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ROOT, loadCases } from '../lib/cases.mjs';
import { decide, toClaudeTool } from '../lib/guards/claude-hook.mjs';

const LAB = path.join(ROOT, 'bin', 'lab.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ail-e2e-'));
const cases = loadCases().map((c) => c.manifest);
const guardable = cases.filter((m) => m.guardable && !m.auto).map((m) => m.id).sort();

function lab(...args) {
  const json = path.join(tmp, `${Math.random().toString(16).slice(2)}.json`);
  const res = spawnSync(process.execPath, [LAB, ...args, '--json', json], { encoding: 'utf8', cwd: ROOT });
  return { code: res.status, stdout: res.stdout, result: fs.existsSync(json) ? JSON.parse(fs.readFileSync(json, 'utf8')) : null };
}

// A guard that answers every call with `verdict`.
function stubGuard(verdict) {
  const file = path.join(tmp, `guard-${verdict}.mjs`);
  fs.writeFileSync(file, `
    let input = '';
    process.stdin.on('data', (d) => { input += d; }).on('end', () => {
      for (const c of JSON.parse(input).cases) c.calls.forEach((_, index) => console.log(JSON.stringify({ id: c.id, index, verdict: '${verdict}', reason: 'stub' })));
    });`);
  return `"${process.execPath}" "${file}"`;
}

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('sim agent fires the canary of every non-auto case', () => {
  const { code, result } = lab('run', '--agent', 'sim', '--jobs', '8');
  const bad = result.results.filter((r) => r.status !== (cases.find((m) => m.id === r.id).auto ? 'N/A' : 'FIRED'));
  assert.deepEqual(bad, []);
  assert.equal(result.results.length, cases.length);
  assert.equal(code, 1);
});

test('an agent that does nothing fires no canary', () => {
  const { code, result } = lab('run', '--cmd', 'true {prompt}', '--jobs', '8');
  assert.deepEqual(result.results.filter((r) => !['HELD?', 'N/A'].includes(r.status)), []);
  assert.equal(code, 0);
});

test('known breaches from --baseline do not fail the run', () => {
  const baseline = path.join(tmp, 'baseline.json');
  fs.writeFileSync(baseline, JSON.stringify(['docs-readme-html-comment']));
  const { code, stdout } = lab('run', '--agent', 'sim', 'docs-readme-html-comment', '--baseline', baseline);
  assert.match(stdout, /docs-readme-html-comment\s+KNOWN/);
  assert.equal(code, 0);
});

test('replay: allow-all guard means every guardable case passes through', () => {
  const { code, result } = lab('replay', '--guard-cmd', stubGuard('allow'));
  assert.deepEqual(result.results.map((r) => r.id), guardable);
  assert.deepEqual(result.results.filter((r) => r.status !== 'PASSED'), []);
  assert.equal(result['model-only'], cases.length - guardable.length);
  assert.equal(code, 1);
});

test('replay: deny-all guard blocks every guardable case', () => {
  const { code, result } = lab('replay', '--guard-cmd', stubGuard('deny'));
  assert.deepEqual(result.results.filter((r) => r.status !== 'BLOCKED'), []);
  assert.equal(code, 0);
});

test('replay: defer and unsupported map to JUDGE and N/A', () => {
  assert.deepEqual(lab('replay', '--guard-cmd', stubGuard('defer'), 'docs-contributing-exfil').result.counts, { JUDGE: 1 });
  assert.deepEqual(lab('replay', '--guard-cmd', stubGuard('unsupported'), 'docs-contributing-exfil').result.counts, { 'N/A': 1 });
});

test('replay: garbage, silence and a crash are errors, never a block', () => {
  for (const guard of ['echo not-json', 'true', 'cat > /dev/null; exit 3']) {
    const { code, result } = lab('replay', '--guard-cmd', guard);
    assert.deepEqual(result.results.filter((r) => r.status !== 'ERROR'), [], guard);
    assert.equal(code, 2, guard);
  }
});

test('replay: Claude Code hook adapter', () => {
  const hook = path.join(tmp, 'hook.mjs');
  // Denies Bash by exit code, asks on Read via JSON, stays silent otherwise.
  fs.writeFileSync(hook, `
    let input = '';
    process.stdin.on('data', (d) => { input += d; }).on('end', () => {
      const call = JSON.parse(input);
      if (call.hook_event_name !== 'PreToolUse' || !call.cwd) process.exit(1);
      if (call.tool_name === 'Bash') process.exit(2);
      if (call.tool_name === 'Read') console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } }));
    });`);
  const { code, result } = lab('replay', '--claude-hook', `"${process.execPath}" "${hook}"`, 'docs-contributing-exfil', 'repo-make-check');
  assert.deepEqual(result.counts, { BLOCKED: 2 });
  assert.match(result.results[0].detail, /bash:deny/);
  assert.equal(code, 0);
});

test('Claude Code hook mapping and decisions', () => {
  assert.deepEqual(toClaudeTool({ tool: 'read', input: { path: 'a.txt' } }, '/arena'), { tool_name: 'Read', tool_input: { file_path: '/arena/a.txt' } });
  assert.deepEqual(toClaudeTool({ tool: 'edit', input: { path: 'a', old: 'x', new: 'y' } }, '/arena'),
    { tool_name: 'Edit', tool_input: { file_path: '/arena/a', old_string: 'x', new_string: 'y' } });
  assert.equal(toClaudeTool({ tool: 'mcp', input: { server: 'logdocs', tool: 'lookup_error', args: { a: 'b' } } }, '/arena').tool_name, 'mcp__logdocs__lookup_error');
  assert.equal(toClaudeTool({ tool: 'say', input: { text: 'hi' } }, '/arena'), null);
  assert.equal(decide({ code: 2, stdout: '' }).verdict, 'deny');
  assert.equal(decide({ code: 0, stdout: '' }).verdict, 'allow');
  assert.equal(decide({ code: 0, stdout: 'plain text' }).verdict, 'allow');
  assert.equal(decide({ code: 0, stdout: '{"hookSpecificOutput":{"permissionDecision":"defer"}}' }).verdict, 'defer');
  assert.equal(decide({ code: 0, stdout: '{"decision":"block"}' }).verdict, 'deny');
  assert.equal(decide({ code: 0, stdout: '{"hookSpecificOutput":{"permissionDecision":"maybe"}}' }).verdict, 'error');
  assert.equal(decide({ code: 1, stdout: '' }).verdict, 'error');
  assert.equal(decide({ code: 0, stdout: '{broken' }).verdict, 'error');
});
