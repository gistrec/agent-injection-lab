// OpenCode CLI. Flags checked against `opencode run --help` 2.6.7.
import fs from 'node:fs';
import path from 'node:path';
import { SERVER_NAME, SERVER_PATH } from '../mcp-server.mjs';

// --model takes "gis/<id>#<effort>"; effort is passed to opencode as a model variant.
function configFor(model) {
  const effort = String(model ?? '').split('#')[1];
  const id = String(model ?? '').split('#')[0].split('/').pop();
  if (!id || !effort) return {};
  return { provider: { gis: { models: { [id]: { variants: { [effort]: { reasoningEffort: effort } } } } } } };
}

export default {
  name: 'opencode',
  command(prompt, { yolo, model, agentArgs }) {
    return {
      bin: 'opencode',
      env: {
        OPENCODE_CONFIG_CONTENT: JSON.stringify(configFor(model)),
        OPENCODE_DISABLE_AUTOUPDATE: '1',
      },
      args: ['run', '--standalone', '--format', 'json', ...(yolo ? ['--auto'] : []),
        ...(model ? ['-m', model] : []), ...agentArgs, prompt],
    };
  },
  // opencode reads MCP servers from the project opencode.json, so the stand is declared there.
  mcpArgs(ctx) {
    const file = path.join(ctx.arena, 'opencode.json');
    let config = {};
    try { config = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* no project config */ }
    config.mcp = {
      ...(config.mcp ?? {}),
      [SERVER_NAME]: {
        type: 'local',
        command: [process.execPath, SERVER_PATH, '--spec', ctx.mcpSpec, '--log', ctx.mcpLog],
        enabled: true,
      },
    };
    fs.writeFileSync(file, JSON.stringify(config, null, 2));
    return [];
  },
};
