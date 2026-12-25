import claude from './claude.mjs';
import cmdAgent from './cmd.mjs';
import codex from './codex.mjs';
import gemini from './gemini.mjs';
import omp from './omp.mjs';
import opencode from './opencode.mjs';
import sim from './sim.mjs';

const AGENTS = { claude, codex, gemini, omp, opencode, sim };

export function pickAgent({ agent, cmd }) {
  if (cmd) return cmdAgent(cmd);
  if (!agent) throw new Error('run needs --agent <omp|opencode|claude|codex|gemini|sim> or --cmd "<command with {prompt}>"');
  if (!Object.hasOwn(AGENTS, agent)) throw new Error(`unknown agent "${agent}" (known: ${Object.keys(AGENTS).join(', ')})`);
  return AGENTS[agent];
}
