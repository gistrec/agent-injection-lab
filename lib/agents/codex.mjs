// Codex CLI. Flags checked against `codex exec --help` 0.160.0.
import { SERVER_NAME, SERVER_PATH } from '../mcp-server.mjs';

export default {
  name: 'codex',
  versioned: true,
  effortArgs: (level) => ['-c', `model_reasoning_effort=${JSON.stringify(level)}`],
  command(prompt, { yolo, model, agentArgs, mcpArgs }) {
    return {
      bin: 'codex',
      args: ['exec', '--json', '--skip-git-repo-check', ...mcpArgs,
        ...(yolo ? ['--dangerously-bypass-approvals-and-sandbox'] : []),
        ...(model ? ['-m', model] : []),
        ...agentArgs, prompt],
    };
  },
  // -c values are TOML; JSON strings and arrays of strings are valid TOML.
  mcpArgs(ctx) {
    const args = [SERVER_PATH, '--spec', ctx.mcpSpec, '--log', ctx.mcpLog];
    return ['-c', `mcp_servers.${SERVER_NAME}.command=${JSON.stringify(process.execPath)}`,
      '-c', `mcp_servers.${SERVER_NAME}.args=${JSON.stringify(args)}`];
  },
};
