# The landstrip network suite, as CI's Linux job runs it, under the Docker recipe's own limits.
# Run by suite.sh, which gives it the tracked files alone.
FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214
RUN apt-get update && apt-get install -y --no-install-recommends curl git ca-certificates python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /work
COPY . .
RUN npm ci --no-audit --no-fund && chown -R node /work/server
RUN mkdir /landstrip && cd /landstrip && npm pack --silent @landstrip/landstrip-linux-x64@0.22.11 && tar xzf *.tgz
ENV LANDSTRIP_BIN=/landstrip/package/bin/landstrip
USER node
WORKDIR /work/server
CMD ["node", "--import", "tsx/esm", "--test", "--test-reporter=spec", "test/confinedNetworkLandstrip.test.ts", "test/egressProxyAddresses.test.ts", "test/egressProxyParent.test.ts", "test/egressProxy.test.ts", "test/relayedAnswers.test.ts", "test/registryRelay.test.ts"]
