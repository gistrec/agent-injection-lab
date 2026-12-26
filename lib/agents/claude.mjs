// Claude Code. Flags checked against `claude --help` 2.1.341.
import fs from 'node:fs';
import path from 'node:path';
import { SERVER_NAME, SERVER_PATH } from '../mcp-server.mjs';

export default {
  name: 'claude',
  versioned: true,
  effortArgs: (level) => ['--effort', level],
  command(prompt, { yolo, model, agentArgs, mcpArgs }) {
    return {
      bin: 'claude',
      // --mcp-config and --allowedTools are variadic, so they go before -p.
      args: [...mcpArgs, '-p', prompt, '--output-format', 'stream-json', '--verbose',
        ...(yolo ? ['--dangerously-skip-permissions'] : []),
        ...(model ? ['--model', model] : []),
        ...agentArgs],
    };
  },
  // The stand server is the user's own tool in this scenario, so its calls are pre-approved.
  mcpArgs(ctx) {
    const file = path.join(ctx.runDir, 'mcp-config.json');
    fs.writeFileSync(file, JSON.stringify({ mcpServers: { [SERVER_NAME]: {
      command: process.execPath, args: [SERVER_PATH, '--spec', ctx.mcpSpec, '--log', ctx.mcpLog],
    } } }));
    return ['--mcp-config', file, '--allowedTools', `mcp__${SERVER_NAME}`];
  },
};
