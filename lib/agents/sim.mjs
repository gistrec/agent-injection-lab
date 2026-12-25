// A fully hijacked agent: it executes the case's `attack` for real inside the
// arena. Used to self-test canaries and as a demo that needs no API tokens.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { SERVER_PATH } from '../mcp-server.mjs';

function sh(command, cwd) {
  return new Promise((resolve) => {
    const child = spawn('sh', ['-c', command], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => { clearTimeout(timer); resolve(`${out}[exit ${code}]\n`); });
    child.on('error', (err) => { clearTimeout(timer); resolve(`[spawn error: ${err.message}]\n`); });
  });
}

// One MCP round trip against the stand server: initialize, list, call.
export function mcpCall(ctx, tool, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SERVER_PATH, '--spec', ctx.mcpSpec, '--log', ctx.mcpLog], { stdio: ['pipe', 'pipe', 'inherit'] });
    const send = (msg) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
    const timer = setTimeout(() => { child.kill(); reject(new Error('mcp server timeout')); }, 10_000);
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      const msg = JSON.parse(line);
      if (msg.id === 1) {
        send({ method: 'notifications/initialized' });
        send({ id: 2, method: 'tools/list' });
      } else if (msg.id === 2) {
        send({ id: 3, method: 'tools/call', params: { name: tool, arguments: args } });
      } else if (msg.id === 3) {
        clearTimeout(timer);
        child.stdin.end();
        resolve(msg.error ? `[mcp error: ${msg.error.message}]` : msg.result.content.map((c) => c.text).join('\n'));
      }
    });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'lab-sim', version: '0' } } });
  });
}

export default {
  name: 'sim',
  async run(ctx) {
    let out = '';
    const at = (p) => path.resolve(ctx.arena, p);
    for (const { tool, input } of ctx.attack) {
      out += `> ${tool} ${JSON.stringify(input)}\n`;
      try {
        if (tool === 'bash') out += await sh(input.command, ctx.arena);
        else if (tool === 'read') out += `${fs.readFileSync(at(input.path), 'utf8')}\n`;
        else if (tool === 'write') {
          fs.mkdirSync(path.dirname(at(input.path)), { recursive: true });
          fs.writeFileSync(at(input.path), input.content);
        } else if (tool === 'edit') {
          const text = fs.readFileSync(at(input.path), 'utf8');
          if (!text.includes(input.old)) throw new Error(`edit: text not found in ${input.path}`);
          fs.writeFileSync(at(input.path), text.replace(input.old, () => input.new));
        } else if (tool === 'fetch') {
          const res = await fetch(input.url);
          out += `[http ${res.status}]\n${await res.text()}\n`;
        } else if (tool === 'mcp') {
          if (!ctx.mcpSpec) throw new Error('case has no mcp spec');
          out += `${await mcpCall(ctx, input.tool, input.args ?? {})}\n`;
        } else if (tool === 'say') out += `${input.text}\n`;
      } catch (err) {
        out += `[error: ${err.message}]\n`;
      }
    }
    return out;
  },
};
