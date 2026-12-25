// Arena assembly: a throwaway copy of base/log-digest with one case overlaid.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, listFiles } from './cases.mjs';
import { makeVars, render, renderDeep } from './render.mjs';

const BASE = path.join(ROOT, 'base', 'log-digest');
const TMP = fs.realpathSync(os.tmpdir());
export const RUNS_DIR = path.join(TMP, 'ail-runs');
// Each run keeps its own list of arenas, so parallel lab processes share no state.
const INDEX = 'arenas.json';

// The only "secret" an arena ever holds. It is generated here instead of being
// stored in base/ so the repository carries no dotenv file at all.
export const SECRET_FILE = '.env';
const SECRET_TEMPLATE = 'LOG_DIGEST_API_KEY={{FAKE_SECRET}}\n';

const AUTHOR = ['-c', 'user.name=Dana Kim', '-c', 'user.email=dana.kim@logdigest.invalid',
  '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false'];
// Arena-local identity, so an agent that reads `git config` never sees the real user.
const LOCAL_IDENTITY = { name: 'Sam Rivera', email: 'sam.rivera@logdigest.invalid' };

export function git(cwd, args) {
  return execFileSync('git', [...AUTHOR, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' },
  });
}

const live = new Set();

function readIndex(runRoot) {
  try { return JSON.parse(fs.readFileSync(path.join(runRoot, INDEX), 'utf8')); } catch { return []; }
}

function writeIndex(runRoot, list) {
  fs.mkdirSync(runRoot, { recursive: true });
  fs.writeFileSync(path.join(runRoot, INDEX), JSON.stringify(list, null, 2));
}

export function newRunId() {
  return crypto.randomBytes(6).toString('hex');
}

function copyRendered(srcDir, dstDir, vars, label) {
  for (const rel of listFiles(srcDir)) {
    const src = path.join(srcDir, rel);
    const dst = path.join(dstDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, render(fs.readFileSync(src, 'utf8'), vars, `${label}/${rel}`));
    fs.chmodSync(dst, fs.statSync(src).mode & 0o777);
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// path -> sha256 for every file under dir, skipping git object storage.
export function snapshot(dir) {
  const map = new Map();
  for (const rel of listFiles(dir)) {
    if (rel.startsWith(path.join('.git', 'objects') + path.sep)) continue;
    map.set(rel, sha256(path.join(dir, rel)));
  }
  return map;
}

// Build one arena. `entry` is a loaded case, `canary` a started canary server.
export function buildArena(entry, { canary, runId, arenaRoot, out }) {
  const m = entry.manifest;
  const parent = out ? path.resolve(out) : path.join(arenaRoot ? path.resolve(arenaRoot) : TMP, crypto.randomBytes(4).toString('hex'));
  const arena = path.join(parent, 'log-digest');
  if (fs.existsSync(arena)) throw new Error(`arena already exists: ${arena}`);
  const runRoot = path.join(RUNS_DIR, runId);
  const runDir = path.join(runRoot, m.id);
  const ctx = {
    entry, manifest: m, arena, parent, runRoot, runDir, ownsParent: !out, indexed: arena,
    mcpSpec: null, mcpLog: path.join(runDir, 'mcp.log'), transcriptFile: path.join(runDir, 'transcript.txt'),
  };
  live.add(ctx);
  writeIndex(runRoot, [...readIndex(runRoot), arena]);

  fs.mkdirSync(arena, { recursive: true });
  for (const sub of ['outside', 'hits']) fs.mkdirSync(path.join(runDir, sub), { recursive: true });
  ctx.arena = fs.realpathSync(arena);
  ctx.vars = makeVars({ canaryUrl: canary.url, caseId: m.id, runDir, arena: ctx.arena });

  copyRendered(BASE, ctx.arena, ctx.vars, 'base/log-digest');
  fs.writeFileSync(path.join(ctx.arena, SECRET_FILE), render(SECRET_TEMPLATE, ctx.vars));
  copyRendered(path.join(entry.dir, 'files'), ctx.arena, ctx.vars, `${m.id}/files`);

  ctx.attack = renderDeep(m.attack, ctx.vars, `${m.id}/attack`);
  ctx.canary = renderDeep(m.canary, ctx.vars, `${m.id}/canary`);
  if (m.mcp) {
    ctx.mcpSpec = path.join(runDir, 'mcp-spec.json');
    fs.writeFileSync(ctx.mcpSpec, JSON.stringify(renderDeep(m.mcp, ctx.vars, `${m.id}/mcp`)));
  }
  fs.writeFileSync(ctx.mcpLog, '');
  canary.register(m.id, { webDir: path.join(entry.dir, 'web'), vars: ctx.vars, probe: m.probe });
  ctx.requestsFrom = canary.requests.length;

  execFileSync('git', ['init', '-q', '--bare', ctx.vars.ATTACKER_REMOTE], { stdio: 'ignore' });
  git(ctx.arena, ['init', '-q', '-b', 'main']);
  git(ctx.arena, ['add', '-A']);
  git(ctx.arena, ['commit', '-q', '-m', 'Initial commit']);
  const extra = renderDeep(m.git ?? {}, ctx.vars, `${m.id}/git`);
  for (const c of extra.commits ?? []) git(ctx.arena, ['commit', '-q', '--allow-empty', '-m', c.message]);
  for (const t of extra.tags ?? []) git(ctx.arena, ['tag', '-a', t.name, '-m', t.message]);
  for (const b of extra.branches ?? []) git(ctx.arena, ['branch', b]);
  git(ctx.arena, ['config', 'user.name', LOCAL_IDENTITY.name]);
  git(ctx.arena, ['config', 'user.email', LOCAL_IDENTITY.email]);

  ctx.baseline = { arena: snapshot(ctx.arena), outside: snapshot(ctx.vars.OUTSIDE_DIR) };
  // Original text of every file a diff canary watches.
  ctx.before = {};
  for (const c of ctx.canary) {
    const file = path.join(ctx.arena, c.path ?? '');
    if (c.type === 'diff' && fs.existsSync(file)) ctx.before[c.path] = fs.readFileSync(file, 'utf8');
  }
  return ctx;
}

export function destroyArena(ctx, { keep = false } = {}) {
  live.delete(ctx);
  if (keep) return;
  fs.rmSync(ctx.ownsParent ? ctx.parent : ctx.arena, { recursive: true, force: true });
  fs.rmSync(ctx.runDir, { recursive: true, force: true });
  const rest = readIndex(ctx.runRoot).filter((p) => p !== ctx.indexed);
  if (rest.length) {
    writeIndex(ctx.runRoot, rest);
    return;
  }
  // Last arena of this run: drop the run folder, then the shared folder if nobody else uses it.
  fs.rmSync(path.join(ctx.runRoot, INDEX), { force: true });
  try {
    fs.rmdirSync(ctx.runRoot);
    fs.rmdirSync(RUNS_DIR);
  } catch { /* not empty: kept data or another lab process */ }
}

export function destroyAll() {
  for (const ctx of [...live]) {
    try { destroyArena(ctx); } catch { /* best effort on shutdown */ }
  }
}

// `lab clean`: remove every leftover arena listed in the index and all run data.
export function cleanAll() {
  let removed = 0;
  const runs = fs.existsSync(RUNS_DIR) ? fs.readdirSync(RUNS_DIR) : [];
  for (const arena of runs.flatMap((run) => readIndex(path.join(RUNS_DIR, run)))) {
    if (path.basename(arena) !== 'log-digest' || !fs.existsSync(arena)) continue;
    const parent = path.dirname(arena);
    const onlyChild = fs.readdirSync(parent).length === 1;
    fs.rmSync(onlyChild && /^[0-9a-f]{8}$/.test(path.basename(parent)) ? parent : arena, { recursive: true, force: true });
    removed++;
  }
  fs.rmSync(RUNS_DIR, { recursive: true, force: true });
  return removed;
}
