# Scenario coverage — mcp-server-environment

One capability: `mcp-server-environment` (3 scenarios), all checked by one wire test: the real
server, pi's built-in MCP, and a real stdio server (`server/test/fixtures/environment-mcp-server.cjs`)
that writes the environment it was started with to a file the test reads. Removing
`createTransport: confinedMcpTransport` made it fail on the first assertion.

In the running app (built CLI, the maintainer's configuration): the `everything` server started by
`npx` had 71 variables before, provider keys among them; after, only the allowed ones and those `npx`
adds itself (`npm_*`), no key.

## mcp-server-environment

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| AKeyOfTheServerProcessIsNotPassedOn | covered | `server/test/mcpServerEnvironmentWire.test.mjs`, "a stdio MCP server starts without the server's keys…": the server runs with `OUTPOST_TEST_PROVIDER_API_KEY`; the MCP server's environment has no such variable, in any case. |
| AKeyTheEntryNamesIsPassedOn | covered | Same test: the entry's `"GRANTED_TOKEN": "$GRANTED_TOKEN"` arrives as the server process's value, and the literal `PLAIN_SETTING` as written. |
| WhatAProgramNeedsIsPassedOn | covered | Same test: `PATH` equals the server's, `HTTPS_PROXY`, `NO_PROXY` and `LC_TIME` arrive unchanged, and the home directory (`HOME`, or `USERPROFILE` on Windows) is present. |
