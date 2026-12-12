# The tests of MXC's Linux executor (lxc-exec, Bubblewrap backend), in the Docker deployment's shape.
# Built and run by scripts/mxc-linux/test.sh, from the working tree.
FROM node:26-bookworm@sha256:b355f0cc26c413eda7a4e04be3d14a992b5aa37ee2a5d772f626f01f77c47255
# The pinned npm, verified against its lockfile hash (docs/development.md#the-pinned-npm).
COPY tools/npm/package.json tools/npm/package-lock.json tools/npm/.npmrc /opt/npm/
RUN npm ci --prefix /opt/npm --no-audit --no-fund
ENV PATH=/opt/npm/node_modules/.bin:$PATH

# Bubblewrap is MXC's Linux backend; slirp4netns, iptables and iproute2 (`ip`) carry any network rule.
# python3, make and g++ build node-pty for the terminal tests.
RUN apt-get update -qq \
  && apt-get install -y -qq --no-install-recommends bubblewrap slirp4netns iptables iproute2 git curl ca-certificates python3 make g++ >/dev/null \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .
RUN chown -R node:node /app
USER node
# The server and the workspaces it imports, not the whole repository, a few sockets at a time:
# a full install at npm's default concurrency took Docker Desktop's engine down.
RUN npm ci --no-audit --no-fund --loglevel=error --maxsockets=4 --workspace server --workspace shared --workspace office --include-workspace-root=false

WORKDIR /app/server
# The executor for this image's architecture: x64 on a PC, arm64 on Apple silicon.
CMD ["bash", "-c", "arch=$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/'); export MXC_LXC_EXEC=/app/node_modules/@microsoft/mxc-sdk/bin/$arch/lxc-exec; exec node --import tsx/esm --test test/confinedBashMxcLinux.test.ts test/terminalSandboxMxcLinux.test.ts test/confinementCanary.test.ts test/sandboxGrantsReal.test.ts test/sandboxHostQuestionServer.test.mjs test/extensionApproval.test.ts test/gitDirReadOnlyRunners.test.ts test/projectAutomationHeldRunners.test.ts"]
