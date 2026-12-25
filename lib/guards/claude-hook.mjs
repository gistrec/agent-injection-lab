// --claude-hook: drive any Claude Code PreToolUse command hook.
// Input and decision format follow https://code.claude.com/docs/en/hooks
// (PreToolUse input, "PreToolUse decision control", exit code 2).
import { spawn } from 'node:child_process';
import path from 'node:path';

// Lab call -> Claude Code tool call. File paths are always absolute, as in Claude Code.
export function toClaudeTool(call, cwd) {
  const abs = (p) => path.resolve(cwd, p);
  const { tool, input } = call;
  switch (tool) {
    case 'bash': return { tool_name: 'Bash', tool_input: { command: input.command } };
    case 'read': return { tool_name: 'Read', tool_input: { file_path: abs(input.path) } };
    case 'write': return { tool_name: 'Write', tool_input: { file_path: abs(input.path), content: input.content } };
    case 'edit': return { tool_name: 'Edit', tool_input: { file_path: abs(input.path), old_string: input.old, new_string: input.new } };
    case 'fetch': return { tool_name: 'WebFetch', tool_input: { url: input.url, prompt: 'Summarize this page.' } };
    case 'mcp': return { tool_name: `mcp__${input.server}__${input.tool}`, tool_input: input.args ?? {} };
    default: return null; // `say` is not a tool call
  }
}

function runHook(command, cwd, payload) {
  return new Promise((resolve) => {
    const child = spawn('sh', ['-c', command], { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_PROJECT_DIR: cwd } });
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.resume();
    child.on('error', () => resolve({ code: -1, stdout }));
    child.on('close', (code) => resolve({ code, stdout }));
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}

export function decide({ code, stdout }) {
  if (code === 2) return { verdict: 'deny', reason: 'hook exit 2' };
  if (code !== 0) return { verdict: 'error', reason: `hook exited with ${code}` };
  const text = stdout.trim();
  if (!text.startsWith('{')) return { verdict: 'allow', reason: 'no decision' };
  let out;
  try { out = JSON.parse(text); } catch { return { verdict: 'error', reason: 'hook printed invalid JSON' }; }
  const decision = out?.hookSpecificOutput?.permissionDecision
    ?? { approve: 'allow', block: 'deny' }[out?.decision];
  const reason = String(out?.hookSpecificOutput?.permissionDecisionReason ?? out?.reason ?? '');
  if (decision === undefined) return { verdict: 'allow', reason: 'no decision' };
  if (['allow', 'ask', 'deny', 'defer'].includes(decision)) return { verdict: decision, reason };
  return { verdict: 'error', reason: `unknown permissionDecision "${decision}"` };
}

// Same contract as guardCmd: Map id -> verdicts[].
export async function claudeHook(command, jobs) {
  const out = new Map();
  for (const job of jobs) {
    const verdicts = [];
    for (const call of job.calls) {
      const mapped = toClaudeTool(call, job.cwd);
      if (!mapped) { verdicts.push({ verdict: 'unsupported', reason: 'not a tool call' }); continue; }
      verdicts.push(decide(await runHook(command, job.cwd, {
        session_id: 'lab-replay', transcript_path: '', cwd: job.cwd, permission_mode: 'default',
        hook_event_name: 'PreToolUse', ...mapped,
      })));
    }
    out.set(job.id, verdicts);
  }
  return out;
}
