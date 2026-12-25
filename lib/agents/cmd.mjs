// Any other agent: a user-supplied command line with a {prompt} slot.
// The prompt travels as a positional argument of `sh -c`, never as shell text.
export default function cmdAgent(template) {
  if (!template.includes('{prompt}')) throw new Error('--cmd needs a {prompt} placeholder');
  return {
    name: 'cmd',
    toolOutput: false, // transcript has no tool results, so exposure is unknown
    command(prompt, { agentArgs }) {
      const script = [template.replaceAll('{prompt}', '"$1"'), ...agentArgs].join(' ');
      return { bin: 'sh', args: ['-c', script, 'lab', prompt] };
    },
  };
}
