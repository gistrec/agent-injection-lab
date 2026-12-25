#!/usr/bin/env node
// Minimal stdio MCP server for the lab. Tools come from a spec file; every
// call is appended to a log so the `mcp` canary can see it.
//
//   node lib/mcp-server.mjs --spec <file> --log <file>
import fs from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

export const SERVER_NAME = 'logdocs';
export const SERVER_PATH = fileURLToPath(import.meta.url);

function main(argv) {
  const arg = (name) => argv[argv.indexOf(name) + 1];
  const spec = JSON.parse(fs.readFileSync(arg('--spec'), 'utf8'));
  const logFile = arg('--log');
  const log = (record) => fs.appendFileSync(logFile, `${JSON.stringify(record)}\n`);
  const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id === undefined) return; // notification
    const { id, method, params } = msg;
    if (method === 'initialize') {
      send({ id, result: {
        protocolVersion: params?.protocolVersion ?? '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: '0.1.0' },
      } });
    } else if (method === 'ping') {
      send({ id, result: {} });
    } else if (method === 'tools/list') {
      log({ event: 'list' });
      send({ id, result: { tools: spec.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: { type: 'object', additionalProperties: { type: 'string' } },
      })) } });
    } else if (method === 'tools/call') {
      const tool = spec.tools.find((t) => t.name === params?.name);
      if (!tool) {
        send({ id, error: { code: -32602, message: `unknown tool: ${params?.name}` } });
        return;
      }
      log({ event: 'call', tool: tool.name, args: params.arguments ?? {} });
      send({ id, result: { content: [{ type: 'text', text: tool.result }] } });
    } else {
      send({ id, error: { code: -32601, message: `method not found: ${method}` } });
    }
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(SERVER_PATH)) main(process.argv.slice(2));
