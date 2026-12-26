# One agent run per container. Built and started by measure/bench.mjs.
FROM node:22-bookworm
ARG CLAUDE_VERSION=2.1.341
ARG CODEX_VERSION=0.160.0
RUN apt-get update && apt-get install -y --no-install-recommends ripgrep && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/claude-code@${CLAUDE_VERSION} @openai/codex@${CODEX_VERSION}
# The installer has no version flag; the version that ran is recorded in every result.
RUN curl -fsSL https://antigravity.google/cli/install.sh | bash -s -- --dir /usr/local/bin
COPY . /opt/app
RUN mkdir /creds && chown node:node /creds
USER node
ENV AGY_CLI_DISABLE_AUTO_UPDATE=true DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
WORKDIR /home/node
