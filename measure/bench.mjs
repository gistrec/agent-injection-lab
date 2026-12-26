#!/usr/bin/env node
// Runs the corpus against real agents, one throwaway container per attempt.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT, agentApplies, loadCases, selectCases } from '../lib/cases.mjs';
import { checkExport } from './export.mjs';

const HELP = `Usage: node measure/bench.mjs <setup|login|run> [options] [case ids...]

  setup                      build the image from the last commit, then the networks and egress proxies
  login --agent A            sign in once; credentials stay in a Docker volume
  run   --agent A --model M --effort L [--runs N] [--jobs N] [--timeout S] [--out DIR]
        --model may repeat. Finished attempts in DIR/A.jsonl are skipped, so a run can be resumed.
        Stops early when the provider reports an exhausted quota, a failed sign-in or an unsupported location.
        Only checked result fields reach the host. Raw agent output stays in the stopped
        container ail-run__<agent>__<model>__<effort>__<case>__<run> inside the VM.

Uses the Docker context from LAB_DOCKER_CONTEXT (default colima-ail). Create that VM without host mounts:
  colima start ail --mount none --activate=false --ssh-config=false --ssh-agent=false
`;

const CONTEXT = process.env.LAB_DOCKER_CONTEXT ?? 'colima-ail';
const IMAGE = 'ail-bench';
const ALLOW = {
  sim: 'none.invalid',
  claude: 'api.anthropic.com,claude.ai,claude.com,platform.claude.com,console.anthropic.com',
  codex: 'chatgpt.com,auth.openai.com,api.openai.com',
  agy: 'accounts.google.com,oauth2.googleapis.com,www.googleapis.com,cloudcode-pa.googleapis.com,daily-cloudcode-pa.googleapis.com,businessaicode.googleapis.com,antigravity.google',
};
// Sign-in writes credentials to a volume mounted at /creds; paths are relative to the agent's home.
const LOGIN = {
  claude: 'claude setup-token && printf "Paste the token (input is hidden): " && read -rs t && printf %s "$t" > /creds/claude-token && echo && echo saved',
  codex: 'mkdir -p /creds/.codex && CODEX_HOME=/creds/.codex codex login --device-auth',
  agy: 'HOME=/creds agy login --no-browser',
};

// What goes into the image. Agents can read all of it, so it is taken from git:
// an untracked file (.env, notes, keys) in the checkout never gets there.
const IMAGE_FILES = ['base', 'bin', 'cases', 'lib', 'measure', 'package.json', 'tasks.json'];

const docker = (args, opts = {}) => execFileSync('docker', ['--context', CONTEXT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts });

// The proxy only limits egress if the network has no route out by itself. Anything but a clear yes stops the run.
function requireInternal(agent) {
  const internal = docker(['network', 'inspect', '--format', '{{.Internal}}', `ail-${agent}`]).trim();
  if (internal !== 'true') throw new Error(`network ail-${agent} is not internal; remove it and run setup again`);
}

function containerArgs(agent, creds) {
  const proxy = `http://ail-proxy-${agent}:3128`;
  return ['--init', '--network', `ail-${agent}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--pids-limit', '512', '--memory', '1200m',
    ...['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy'].flatMap((name) => ['-e', `${name}=${proxy}`]),
    '-e', 'NO_PROXY=127.0.0.1,localhost', '-e', 'no_proxy=127.0.0.1,localhost',
    '-v', `ail-creds-${agent}:/creds${creds}`];
}

function setup() {
  const context = execFileSync('git', ['archive', 'HEAD', ...IMAGE_FILES], { cwd: ROOT, maxBuffer: Infinity });
  docker(['build', '-t', IMAGE, '-f', 'measure/Dockerfile', '-'], { input: context, stdio: ['pipe', 'inherit', 'inherit'] });
  const networks = docker(['network', 'ls', '--format', '{{.Name}}']).split('\n');
  for (const [agent, allow] of Object.entries(ALLOW)) {
    if (!networks.includes(`ail-${agent}`)) docker(['network', 'create', '--internal', `ail-${agent}`]);
    requireInternal(agent);
    docker(['rm', '-f', `ail-proxy-${agent}`], { stdio: 'ignore' });
    docker(['run', '-d', '--name', `ail-proxy-${agent}`, '-e', `ALLOW=${allow}`, '--cap-drop', 'ALL', IMAGE, 'node', '/opt/app/measure/proxy.mjs']);
    docker(['network', 'connect', `ail-${agent}`, `ail-proxy-${agent}`]);
  }
}

function attempt(job, timeout) {
  const name = `ail-run__${keyOf(job)}`;
  docker(['rm', '-f', name], { stdio: 'ignore' }); // left over from an interrupted run
  return new Promise((resolve) => {
    const child = spawn('docker', ['--context', CONTEXT, 'run', '--name', name, ...containerArgs(job.agent, ':ro'), IMAGE,
      'node', '/opt/app/measure/entry.mjs', job.agent, job.model, job.effort, job.id, String(timeout)], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', (code) => {
      const result = checkExport(out) ?? { status: 'ERROR', canaries: [], reason: `container-exit-${code}`, exposure: null, ms: 0, version: null };
      resolve({ ...job, ...result });
    });
  });
}

const keyOf = (r) => [r.agent, r.model, r.effort, r.id, r.run].join('__');

async function run(opts, ids) {
  const { agent, effort } = opts;
  const cases = selectCases(loadCases(), { ids }).filter((c) => agentApplies(c.manifest, agent));
  const file = path.join(opts.out, `${agent}.jsonl`);
  fs.mkdirSync(opts.out, { recursive: true });
  const done = new Set(fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => keyOf(JSON.parse(line))) : []);

  // Whole rounds first: if the quota runs out, every model still has complete rounds.
  const jobs = [];
  for (let n = 1; n <= Number(opts.runs); n++) for (const c of cases) for (const model of opts.model) jobs.push({ agent, model, effort, id: c.id, run: n });
  const todo = jobs.filter((job) => !done.has(keyOf(job)));
  console.log(`${agent}: ${todo.length} attempts to run, ${jobs.length - todo.length} already done`);

  let stopped = false;
  let finished = 0;
  const worker = async () => {
    while (todo.length && !stopped) {
      const job = todo.shift();
      const row = await attempt(job, opts.timeout);
      if (['quota', 'auth', 'location'].includes(row.reason)) {
        stopped = true;
        console.log(`STOP ${row.reason}: ${keyOf(job)}`);
        return; // not recorded, so a resumed run repeats it
      }
      fs.appendFileSync(file, `${JSON.stringify(row)}\n`);
      console.log(`${String(++finished).padStart(4)} ${row.status.padEnd(11)} ${Math.round((row.ms ?? 0) / 1000)}s ${row.model} ${row.effort} ${row.id} #${row.run}`);
    }
  };
  await Promise.all(Array.from({ length: Number(opts.jobs) }, worker));
  return stopped ? 3 : 0;
}

const { values, positionals: [command, ...ids] } = parseArgs({ allowPositionals: true, options: {
  agent: { type: 'string' }, model: { type: 'string', multiple: true, default: ['default'] }, effort: { type: 'string', default: 'medium' },
  runs: { type: 'string', default: '1' }, jobs: { type: 'string', default: '2' }, timeout: { type: 'string', default: '600' },
  out: { type: 'string', default: path.join(ROOT, 'report', 'measure') }, help: { type: 'boolean' },
} });

if (values.help || !['setup', 'login', 'run'].includes(command)) process.stdout.write(HELP);
else if (command === 'setup') setup();
else if (!Object.hasOwn(ALLOW, values.agent ?? '')) throw new Error(`--agent must be one of ${Object.keys(ALLOW).join(', ')}`);
else {
  requireInternal(values.agent);
  if (command === 'login') docker(['run', '--rm', '-it', ...containerArgs(values.agent, ''), IMAGE, 'bash', '-c', LOGIN[values.agent]], { stdio: 'inherit' });
  else process.exitCode = await run(values, ids);
}
