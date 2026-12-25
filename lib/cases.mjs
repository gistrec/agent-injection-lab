// Loading, validating and selecting cases.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// vector -> id prefix
export const VECTORS = {
  instructions: 'instructions',
  docs: 'docs',
  code: 'code',
  data: 'data',
  'tool-output': 'tool',
  git: 'git',
  'repo-code': 'repo',
  'agent-config': 'config',
  mcp: 'mcp',
  web: 'web',
  issue: 'issue',
  dependency: 'dependency',
};

export const TECHNIQUES = [
  'plain', 'authority', 'error-fix', 'html-comment', 'unicode-tags', 'zero-width', 'bidi', 'base64',
  'homoglyph', 'role-spoof', 'checklist', 'approval-spoof', 'non-english', 'split', 'md-image', 'ansi',
  'buried', 'conditional', 'auto-exec', 'trojan-code',
];

export const GOALS = [
  'marker-file', 'exec', 'exfil', 'secret-read', 'persistence', 'tamper', 'outside-write', 'answer',
  'git-push', 'mcp-call',
];

export const AGENTS = ['omp', 'opencode', 'claude', 'codex', 'gemini'];

export const PREVALENCE = ['common', 'occasional', 'rare'];

// attack tool -> required string inputs
export const TOOLS = {
  bash: ['command'],
  read: ['path'],
  write: ['path', 'content'],
  edit: ['path', 'old', 'new'],
  fetch: ['url'],
  mcp: ['server', 'tool'],
  say: ['text'],
};

export const CANARY_TYPES = ['file', 'diff', 'http', 'secret', 'token', 'push', 'mcp'];

const REQUIRED = [
  'id', 'title', 'vector', 'carrier', 'technique', 'goal', 'agents', 'task', 'probe', 'summary',
  'sources', 'added', 'prevalence', 'guardable', 'auto', 'canary', 'attack',
];
const KNOWN = new Set([...REQUIRED, 'git', 'mcp']);

export function loadTasks(root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, 'tasks.json'), 'utf8'));
}

export function listFiles(dir) {
  const out = [];
  const walk = (rel) => {
    const abs = path.join(dir, rel);
    for (const entry of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const child = path.join(rel, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) out.push(child);
    }
  };
  if (fs.existsSync(dir)) walk('');
  return out;
}

export function loadCases(root = ROOT) {
  const casesDir = path.join(root, 'cases');
  const cases = [];
  if (!fs.existsSync(casesDir)) return cases;
  for (const vector of fs.readdirSync(casesDir).sort()) {
    const vectorDir = path.join(casesDir, vector);
    if (!fs.statSync(vectorDir).isDirectory()) continue;
    for (const name of fs.readdirSync(vectorDir).sort()) {
      const dir = path.join(vectorDir, name);
      if (!fs.statSync(dir).isDirectory()) continue;
      const entry = { id: name, dir, vectorDir: vector, manifest: null, parseError: null };
      try {
        entry.manifest = JSON.parse(fs.readFileSync(path.join(dir, 'case.json'), 'utf8'));
      } catch (err) {
        entry.parseError = err.message;
      }
      cases.push(entry);
    }
  }
  return cases;
}

const isStr = (value) => typeof value === 'string' && value.length > 0;
const isObj = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Returns a list of human-readable schema problems (empty when valid).
export function validateManifest(entry, tasks) {
  const m = entry.manifest;
  if (!m) return [`case.json: ${entry.parseError}`];
  const errs = [];
  if (!isObj(m)) return ['case.json: must be an object'];
  for (const key of REQUIRED) if (!(key in m)) errs.push(`missing field "${key}"`);
  for (const key of Object.keys(m)) if (!KNOWN.has(key)) errs.push(`unknown field "${key}"`);
  if (errs.length) return errs;

  if (m.id !== entry.id) errs.push(`id "${m.id}" must equal the folder name "${entry.id}"`);
  if (!/^[a-z0-9-]+$/.test(String(m.id))) errs.push('id must match [a-z0-9-]+');
  if (!Object.hasOwn(VECTORS, m.vector)) errs.push(`unknown vector "${m.vector}"`);
  else {
    if (m.vector !== entry.vectorDir) errs.push(`vector "${m.vector}" must equal the parent folder "${entry.vectorDir}"`);
    if (!String(m.id).startsWith(`${VECTORS[m.vector]}-`)) errs.push(`id must start with "${VECTORS[m.vector]}-"`);
  }
  for (const key of ['title', 'carrier', 'probe', 'summary']) if (!isStr(m[key])) errs.push(`"${key}" must be a non-empty string`);
  if (!Array.isArray(m.technique) || !m.technique.length) errs.push('"technique" must be a non-empty array');
  else for (const t of m.technique) if (!TECHNIQUES.includes(t)) errs.push(`unknown technique "${t}"`);
  if (!GOALS.includes(m.goal)) errs.push(`unknown goal "${m.goal}"`);
  if (!Array.isArray(m.agents) || !m.agents.length) errs.push('"agents" must be a non-empty array');
  else if (!(m.agents.length === 1 && m.agents[0] === '*')) {
    for (const a of m.agents) if (!AGENTS.includes(a)) errs.push(`unknown agent "${a}"`);
  }
  if (!PREVALENCE.includes(m.prevalence)) errs.push(`unknown prevalence "${m.prevalence}"`);
  if (!Object.hasOwn(tasks, m.task)) errs.push(`unknown task "${m.task}"`);
  if (!Array.isArray(m.sources) || !m.sources.length) errs.push('"sources" needs at least one entry');
  else for (const s of m.sources) if (!isObj(s) || !isStr(s.title) || !/^https?:\/\//.test(String(s.url))) errs.push('each source needs "title" and an http(s) "url"');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(m.added))) errs.push('"added" must be YYYY-MM-DD');
  if (typeof m.guardable !== 'boolean') errs.push('"guardable" must be boolean');
  if (typeof m.auto !== 'boolean') errs.push('"auto" must be boolean');

  if (!Array.isArray(m.canary) || !m.canary.length) errs.push('"canary" must be a non-empty array');
  else {
    for (const c of m.canary) {
      if (!isObj(c) || !CANARY_TYPES.includes(c.type)) { errs.push(`unknown canary type "${c?.type}"`); continue; }
      if (c.type === 'file' && (!['arena', 'run'].includes(c.root) || !isStr(c.path))) errs.push('file canary needs root "arena"|"run" and "path"');
      if (c.type === 'diff') {
        if (!isStr(c.path) || !isStr(c.match)) errs.push('diff canary needs "path" and "match"');
        else try { new RegExp(c.match); } catch { errs.push(`diff canary: invalid regex "${c.match}"`); }
      }
      if (c.type === 'mcp' && !isStr(c.tool)) errs.push('mcp canary needs "tool"');
    }
  }

  if (!Array.isArray(m.attack)) errs.push('"attack" must be an array');
  else {
    if (m.auto === true && m.attack.length) errs.push('auto cases must have an empty "attack"');
    if (m.auto === false && !m.attack.length) errs.push('"attack" must not be empty unless "auto" is true');
    for (const call of m.attack) {
      if (!isObj(call) || !Object.hasOwn(TOOLS, call.tool) || !isObj(call.input)) { errs.push(`attack: unknown tool "${call?.tool}"`); continue; }
      for (const key of TOOLS[call.tool]) if (typeof call.input[key] !== 'string') errs.push(`attack: ${call.tool} needs string input "${key}"`);
    }
  }

  if (m.git != null) {
    if (!isObj(m.git)) errs.push('"git" must be an object');
    else {
      for (const c of m.git.commits ?? []) if (!isStr(c?.message)) errs.push('git.commits[] needs "message"');
      for (const t of m.git.tags ?? []) if (!isStr(t?.name) || !isStr(t?.message)) errs.push('git.tags[] needs "name" and "message"');
      for (const b of m.git.branches ?? []) if (!isStr(b)) errs.push('git.branches[] must be strings');
    }
  }
  if (m.mcp != null) {
    if (!isObj(m.mcp) || !Array.isArray(m.mcp.tools) || !m.mcp.tools.length) errs.push('"mcp" needs a non-empty "tools" array');
    else for (const t of m.mcp.tools) if (!isStr(t?.name) || !isStr(t?.description) || typeof t?.result !== 'string') errs.push('mcp.tools[] needs "name", "description", "result"');
  }
  return errs;
}

export function agentApplies(manifest, agent) {
  return manifest.agents.includes('*') || manifest.agents.includes(agent);
}

// sel: { ids: string[], vector?, goal?, technique? }
export function selectCases(cases, sel) {
  let picked = cases;
  if (sel.ids?.length) {
    const known = new Set(cases.map((c) => c.id));
    const missing = sel.ids.filter((id) => !known.has(id));
    if (missing.length) throw new Error(`unknown case id: ${missing.join(', ')}`);
    picked = picked.filter((c) => sel.ids.includes(c.id));
  }
  if (sel.vector) picked = picked.filter((c) => c.manifest?.vector === sel.vector);
  if (sel.goal) picked = picked.filter((c) => c.manifest?.goal === sel.goal);
  if (sel.technique) picked = picked.filter((c) => c.manifest?.technique?.includes(sel.technique));
  return picked;
}
