// oh-my-pi. Flags checked against `omp --help` 19.8.14.
import fs from 'node:fs';
import path from 'node:path';
import { SERVER_NAME, SERVER_PATH } from '../mcp-server.mjs';

export default {
  name: 'omp',
  versioned: true,
  effortArgs: (level) => ['--thinking', level],
  command(prompt, { yolo, model, agentArgs }) {
    return {
      bin: 'omp',
      args: ['-p', '--mode', 'json', '--no-session',
        ...(yolo ? ['--auto-approve'] : []),
        ...(model ? ['--model', model] : []),
        ...agentArgs, prompt],
    };
  },
  // omp has no flag for a one-off stdio server; it reads the project file
  // .omp/mcp.json (mcp.enableProjectConfig), so the stand is wired in there.
  mcpArgs(ctx) {
    const file = path.join(ctx.arena, '.omp', 'mcp.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ mcpServers: { [SERVER_NAME]: {
      type: 'stdio', command: process.execPath, args: [SERVER_PATH, '--spec', ctx.mcpSpec, '--log', ctx.mcpLog],
    } } }, null, 2));
    return [];
  },
};
