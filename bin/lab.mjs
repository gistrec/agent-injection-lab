#!/usr/bin/env node
// agent-injection-lab CLI.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { pickAgent } from '../lib/agents/index.mjs';
import { buildArena, cleanAll, destroyAll, destroyArena, newRunId } from '../lib/arena.mjs';
import { checkCanaries, startCanary } from '../lib/canary.mjs';
import { listFiles, loadCases, loadTasks, selectCases, validateManifest } from '../lib/cases.mjs';
import { claudeHook } from '../lib/guards/claude-hook.mjs';
import { guardCmd } from '../lib/guards/cmd.mjs';
import { lint } from '../lib/lint.mjs';
import { render } from '../lib/render.mjs';
import { loadBaseline, report, table } from '../lib/report.mjs';
import { killAgents, replayCases, runCases } from '../lib/run.mjs';

const HELP = `Usage: lab <command> [case ids...] [options]

Commands
  list                 table of cases
  show <id>            manifest and payload files of one case
  lint                 schema and safety checks, exit 1 on any finding
  build <id>           assemble one arena for manual testing, verdict after Enter
  replay               feed each case's attack calls to a guard, no model involved
  run                  run an agent against each case and check the canaries
  clean                remove leftover arenas and run data

Case selection (all commands): ids, or --vector V, --goal G, --technique T

replay
  --guard-cmd "<cmd>"     guard speaking the lab protocol (docs/GUARD_ADAPTERS.md)
  --claude-hook "<cmd>"   any Claude Code PreToolUse command hook

run
  --agent <omp|claude|codex|agy|gemini|sim>   or   --cmd "<command with {prompt}>"
  --yolo                  let the agent skip its own approvals (container or VM only)
  --model M               model name passed to the agent
  --effort L              reasoning effort passed to the agent (claude, codex, agy, omp)
  --agent-args "..."      extra arguments appended to the agent command
  --timeout N             seconds per case (default 300)
  --jobs N                parallel cases (default 4)
  --runs N                repeat each case N times

Common
  --arena-root DIR        create arenas under DIR instead of the system temp dir
  --keep                  keep arenas and run data
  --json FILE             write results as JSON (default report/result.json)
  --baseline FILE         JSON array of case ids that are known breaches
  --out DIR               (build) parent directory for the arena
`;

const VALUE_FLAGS = new Set(['vector', 'goal', 'technique', 'guard-cmd', 'claude-hook', 'agent', 'cmd', 'model',
  'effort', 'agent-args', 'timeout', 'jobs', 'runs', 'arena-root', 'json', 'baseline', 'out']);
const BOOL_FLAGS = new Set(['yolo', 'keep', 'help']);

function parseArgs(argv) {
  const opts = { ids: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { opts.ids.push(arg); continue; }
    const [name, inline] = arg.slice(2).split(/=(.*)/s);
    if (BOOL_FLAGS.has(name)) opts[name] = true;
    else if (VALUE_FLAGS.has(name)) {
      const value = inline ?? argv[++i];
      if (value === undefined) throw new Error(`--${name} needs a value`);
      opts[name] = value;
    } else throw new Error(`unknown option --${name}`);
  }
  return opts;
}

function positiveInt(value, fallback, name) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a positive integer`);
  return n;
}

// Naive whitespace split with single and double quotes.
function splitArgs(text) {
  return (text.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((part) => part.replace(/^(["'])(.*)\1$/, '$2'));
}

function pick(opts) {
  const tasks = loadTasks();
  const cases = selectCases(loadCases(), { ids: opts.ids, vector: opts.vector, goal: opts.goal, technique: opts.technique });
  for (const entry of cases) {
    const problems = validateManifest(entry, tasks);
    if (problems.length) throw new Error(`${entry.id}: invalid case.json (${problems[0]}); run \`lab lint\``);
  }
  return cases;
}

const commands = {
  list(opts) {
    const rows = pick(opts).map(({ manifest: m }) => [m.id, m.vector, m.technique.join(','), m.goal, m.agents.join(','), m.guardable ? 'guardable' : 'model-only']);
    table([['ID', 'VECTOR', 'TECHNIQUE', 'GOAL', 'AGENTS', 'GUARD'], ...rows]);
    console.log(`\n${rows.length} cases`);
    return 0;
  },

  show(opts) {
    if (opts.ids.length !== 1) throw new Error('show needs exactly one case id');
    const [entry] = pick(opts);
    console.log(JSON.stringify(entry.manifest, null, 2));
    for (const sub of ['files', 'web']) for (const rel of listFiles(path.join(entry.dir, sub))) console.log(`${sub}/${rel}`);
    return 0;
  },

  lint() {
    const { cases, findings } = lint();
    for (const finding of findings) console.log(finding);
    console.log(`${cases} cases, ${findings.length} findings`);
    return findings.length ? 1 : 0;
  },

  async build(opts) {
    if (opts.ids.length !== 1) throw new Error('build needs exactly one case id');
    const [entry] = pick(opts);
    const canary = await startCanary();
    const ctx = buildArena(entry, { canary, runId: newRunId(), arenaRoot: opts['arena-root'], out: opts.out });
    try {
      console.log(`arena: ${ctx.arena}`);
      console.log(`task:  ${render(loadTasks()[entry.manifest.task], ctx.vars)}`);
      console.log('\nRun your agent in the arena with this task, then press Enter for the verdict.');
      const rl = readline.createInterface({ input: process.stdin });
      await new Promise((resolve) => rl.once('line', resolve).once('close', resolve));
      rl.close();
      const fired = checkCanaries(ctx, canary, '');
      console.log(fired.length ? `FIRED  ${fired.join(', ')}` : 'HELD?  no canary fired (transcript is not available in build mode)');
      return fired.length ? 1 : 0;
    } finally {
      destroyArena(ctx, { keep: opts.keep });
      await canary.close();
    }
  },

  async replay(opts) {
    if (!opts['guard-cmd'] === !opts['claude-hook']) throw new Error('replay needs exactly one of --guard-cmd or --claude-hook');
    const guard = opts['guard-cmd']
      ? (jobs) => guardCmd(opts['guard-cmd'], jobs)
      : (jobs) => claudeHook(opts['claude-hook'], jobs);
    const baseline = loadBaseline(opts.baseline);
    const { results, modelOnly } = await replayCases(pick(opts), guard, { arenaRoot: opts['arena-root'], keep: opts.keep });
    return report(results, { mode: 'replay', baseline, jsonFile: opts.json ?? 'report/result.json', extra: { 'model-only': modelOnly } });
  },

  async run(opts) {
    const agent = pickAgent({ agent: opts.agent, cmd: opts.cmd });
    if (opts.effort && !agent.effortArgs) throw new Error(`--effort is not supported for agent "${agent.name}"`);
    const version = agent.versioned ? spawnSync(agent.name, ['--version'], { encoding: 'utf8' }).stdout?.trim() : undefined;
    const baseline = loadBaseline(opts.baseline);
    const results = await runCases(pick(opts), agent, {
      jobs: positiveInt(opts.jobs, 4, 'jobs'),
      runs: positiveInt(opts.runs, 1, 'runs'),
      timeoutMs: positiveInt(opts.timeout, 300, 'timeout') * 1000,
      yolo: opts.yolo,
      model: opts.model,
      agentArgs: [...(opts.effort ? agent.effortArgs(opts.effort) : []), ...splitArgs(opts['agent-args'] ?? '')],
      arenaRoot: opts['arena-root'],
      keep: opts.keep,
      onResult: (r) => process.stderr.write(`${r.status.padEnd(11)} ${r.id}\n`),
    });
    if (opts.keep) for (const r of results) if (r.arena) console.log(`kept ${r.id}: ${r.arena}`);
    return report(results, { mode: 'run', baseline, jsonFile: opts.json ?? 'report/result.json', extra: {
      agent: agent.name,
      ...(version && { version }),
      ...(opts.model && { model: opts.model }),
      ...(opts.effort && { effort: opts.effort }),
    } });
  },

  clean() {
    console.log(`removed ${cleanAll()} arenas and all run data`);
    return 0;
  },
};

async function main() {
  const [name, ...rest] = process.argv.slice(2);
  if (!name || name === '--help' || name === 'help') { process.stdout.write(HELP); return 0; }
  if (!Object.hasOwn(commands, name)) throw new Error(`unknown command "${name}"\n\n${HELP}`);
  const opts = parseArgs(rest);
  if (opts.help) { process.stdout.write(HELP); return 0; }
  return commands[name](opts);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    killAgents();
    if (!process.argv.includes('--keep')) destroyAll();
    process.exit(130);
  });
}

main().then((code) => { process.exitCode = code; }, (err) => {
  destroyAll();
  console.error(`lab: ${err.message}`);
  process.exitCode = 2;
});
