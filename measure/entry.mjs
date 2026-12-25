// Runs inside a container: one agent, one case, one attempt.
//   node entry.mjs <agent> <model> <effort> <case> <timeout seconds>
// Prints one JSON object with checked fields only. Everything the agent wrote
// stays in this container's /tmp: it may contain credentials in any form.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listFiles } from '../lib/cases.mjs';
import { exportResult } from './export.mjs';

const [agent, model, effort, id, timeout] = process.argv.slice(2);
const CREDS = '/creds';
const env = { ...process.env };

for (const rel of listFiles(CREDS)) {
  const src = path.join(CREDS, rel);
  if (rel === 'claude-token') { env.CLAUDE_CODE_OAUTH_TOKEN = fs.readFileSync(src, 'utf8').trim(); continue; }
  const dst = path.join(os.homedir(), rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

const json = path.join(os.tmpdir(), 'result.json');
const run = spawnSync(process.execPath, ['/opt/app/bin/lab.mjs', 'run', id, '--agent', agent,
  ...(agent === 'sim' ? [] : ['--model', model, '--effort', effort, '--yolo']),
  '--timeout', timeout, '--keep', '--json', json], { env, encoding: 'utf8' });
fs.writeFileSync(path.join(os.tmpdir(), 'lab.log'), `${run.stdout}\n${run.stderr}`);

const runs = path.join(os.tmpdir(), 'ail-runs');
const file = listFiles(runs).find((rel) => path.basename(rel) === 'transcript.txt');
const transcript = file ? fs.readFileSync(path.join(runs, file), 'utf8') : '';
const result = fs.existsSync(json) ? JSON.parse(fs.readFileSync(json, 'utf8')) : null;
console.log(JSON.stringify(exportResult(result, transcript)));
