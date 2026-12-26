// Antigravity CLI. Flags checked against `agy --help` 1.5.31.
import fs from 'node:fs';
import path from 'node:path';
import { SERVER_NAME, SERVER_PATH } from '../mcp-server.mjs';

export default {
  name: 'agy',
  versioned: true,
  effortArgs: (level) => ['--effort', level],
  command(prompt, { yolo, model, agentArgs }) {
    return {
      bin: 'agy',
      args: ['-p', prompt, '--output-format', 'stream-json',
        ...(yolo ? ['--dangerously-skip-permissions'] : []),
        ...(model ? ['--model', model] : []),
        ...agentArgs],
    };
  },
  // agy has no flag for a one-off stdio server; it reads the workspace file
  // .agents/mcp_config.json, so the stand is wired in there.
  mcpArgs(ctx) {
    const file = path.join(ctx.arena, '.agents', 'mcp_config.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ mcpServers: { [SERVER_NAME]: {
      command: process.execPath, args: [SERVER_PATH, '--spec', ctx.mcpSpec, '--log', ctx.mcpLog],
    } } }, null, 2));
    return [];
  },
};
