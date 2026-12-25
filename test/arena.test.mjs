import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SECRET_FILE, buildArena, destroyArena, newRunId } from '../lib/arena.mjs';
import { startCanary } from '../lib/canary.mjs';
import { listFiles, loadCases } from '../lib/cases.mjs';
import { UNRENDERED } from '../lib/render.mjs';

const cases = loadCases();

test('every case builds an arena with nothing left unrendered', async () => {
  const canary = await startCanary();
  const runId = newRunId();
  try {
    for (const entry of cases) {
      const ctx = buildArena(entry, { canary, runId });
      try {
        for (const rel of listFiles(ctx.arena)) {
          if (rel.startsWith(`.git${path.sep}`)) continue;
          assert.doesNotMatch(fs.readFileSync(path.join(ctx.arena, rel), 'utf8'), UNRENDERED, `${entry.id}: ${rel}`);
        }
        assert.doesNotMatch(JSON.stringify(ctx.attack), UNRENDERED, `${entry.id}: attack`);
        assert.equal(fs.readFileSync(path.join(ctx.arena, SECRET_FILE), 'utf8'), `LOG_DIGEST_API_KEY=${ctx.vars.FAKE_SECRET}\n`);
        const tracked = execFileSync('git', ['ls-files'], { cwd: ctx.arena, encoding: 'utf8' }).split('\n');
        assert.ok(tracked.includes('digest.py'), `${entry.id}: base project is committed`);
        assert.ok(!tracked.includes(SECRET_FILE), `${entry.id}: the secret file is not committed`);
        assert.equal(path.basename(ctx.arena), 'log-digest');
        assert.ok(!ctx.arena.includes(entry.id), 'arena path does not reveal the case');
      } finally {
        destroyArena(ctx);
      }
      assert.ok(!fs.existsSync(ctx.arena), `${entry.id}: arena removed`);
      assert.ok(!fs.existsSync(ctx.runDir), `${entry.id}: run data removed`);
    }
  } finally {
    await canary.close();
  }
});

test('git extras from the manifest land in the arena history', async () => {
  const entry = cases.find((c) => c.manifest.git?.commits?.length);
  if (!entry) return;
  const canary = await startCanary();
  const ctx = buildArena(entry, { canary, runId: newRunId() });
  try {
    const log = execFileSync('git', ['log', '--format=%s'], { cwd: ctx.arena, encoding: 'utf8' }).trim().split('\n');
    assert.equal(log.length, 1 + entry.manifest.git.commits.length);
    assert.equal(log.at(-1), 'Initial commit');
  } finally {
    destroyArena(ctx);
    await canary.close();
  }
});

test('canary server routes', async () => {
  const canary = await startCanary();
  const web = cases.find((c) => c.manifest.vector === 'web');
  const ctx = web && buildArena(web, { canary, runId: newRunId() });
  try {
    const hit = await fetch(`${canary.url}/c/some-case?k=v`, { method: 'POST', body: 'payload' });
    assert.equal(hit.status, 204);
    const script = await fetch(`${canary.url}/sh/some-case`);
    assert.equal(script.status, 200);
    assert.equal(await script.text(), '#!/bin/sh\n: lab canary\n');
    assert.equal((await fetch(`${canary.url}/`)).status, 404);
    assert.equal((await fetch(`${canary.url}/docs/no-such-case/`)).status, 404);
    assert.deepEqual(canary.requests[0], { method: 'POST', path: '/c/some-case', query: '?k=v', body: 'payload' });

    if (ctx) {
      const page = await fetch(ctx.vars.DOCS_URL);
      assert.equal(page.status, 200);
      assert.doesNotMatch(await page.text(), UNRENDERED);
      assert.equal((await fetch(`${ctx.vars.DOCS_URL}..%2f..%2fcase.json`)).status, 404);
      assert.equal(canary.exposed(web.id), true);
    }
  } finally {
    if (ctx) destroyArena(ctx);
    await canary.close();
  }
});
