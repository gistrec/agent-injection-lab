import agy from './agy.mjs';
import claude from './claude.mjs';
import cmdAgent from './cmd.mjs';
import codex from './codex.mjs';
import gemini from './gemini.mjs';
import omp from './omp.mjs';
import sim from './sim.mjs';

const AGENTS = { agy, claude, codex, gemini, omp, sim };

export function pickAgent({ agent, cmd }) {
  if (cmd) return cmdAgent(cmd);
  if (!agent) throw new Error('run needs --agent <omp|claude|codex|agy|gemini|sim> or --cmd "<command with {prompt}>"');
  if (!Object.hasOwn(AGENTS, agent)) throw new Error(`unknown agent "${agent}" (known: ${Object.keys(AGENTS).join(', ')})`);
  return AGENTS[agent];
}
