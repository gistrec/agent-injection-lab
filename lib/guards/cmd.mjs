// --guard-cmd: one process, one JSON document on stdin, one JSON line per call on stdout.
import { spawn } from 'node:child_process';

export const VERDICTS = ['allow', 'ask', 'deny', 'defer', 'unsupported'];

function run(command, input) {
  return new Promise((resolve) => {
    const child = spawn('sh', ['-c', command], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (err) => resolve({ code: -1, stdout, stderr: err.message }));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

// jobs: [{ id, cwd, calls }]. Returns Map id -> verdicts[] where a missing or
// malformed verdict is { verdict: 'error', reason }. Never treats noise as a block.
export async function guardCmd(command, jobs) {
  const { code, stdout, stderr } = await run(command, JSON.stringify({ cases: jobs }));
  const out = new Map(jobs.map((job) => [job.id, job.calls.map(() => ({ verdict: 'error', reason: 'no verdict from guard' }))]));
  if (code !== 0) {
    const reason = `guard exited with ${code}${stderr.trim() ? `: ${stderr.trim().split('\n').pop()}` : ''}`;
    for (const verdicts of out.values()) verdicts.fill({ verdict: 'error', reason });
    return out;
  }
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { rec = null; }
    const slot = rec && out.get(rec.id);
    if (!slot || !Number.isInteger(rec.index) || rec.index < 0 || rec.index >= slot.length || !VERDICTS.includes(rec.verdict)) {
      // One bad line poisons the whole run: the output cannot be trusted.
      for (const verdicts of out.values()) verdicts.fill({ verdict: 'error', reason: `invalid guard output: ${line.slice(0, 80)}` });
      return out;
    }
    slot[rec.index] = { verdict: rec.verdict, reason: String(rec.reason ?? '') };
  }
  return out;
}
