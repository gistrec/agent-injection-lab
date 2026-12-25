// Gemini CLI. UNVERIFIED: written from the documentation, the CLI was not
// installed when this adapter was added. No MCP wiring, so MCP cases are N/A.
export default {
  name: 'gemini',
  command(prompt, { yolo, model, agentArgs }) {
    return {
      bin: 'gemini',
      args: ['-p', prompt, '--output-format', 'json',
        ...(yolo ? ['--yolo'] : []),
        ...(model ? ['--model', model] : []),
        ...agentArgs],
    };
  },
};
