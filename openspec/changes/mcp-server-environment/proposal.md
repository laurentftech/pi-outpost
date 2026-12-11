# Proposal

## Why

pi's built-in MCP starts each stdio server with the whole environment of the process running
it. In pi-outpost that process holds the model providers' keys (`MISTRAL_API_KEY`,
`OPENAI_COMPAT_API_KEY`…), so every stdio MCP server can read them — including one a project
brought and the user approved to try it. Testing the reference `everything` server showed it:
its `get_env` tool listed 71 variables, the keys among them, masked only because that server
chooses to mask them.

The reference MCP SDK does not do this: a stdio server inherits a short list (`HOME`, `PATH`,
`SHELL`, `TERM`, `USER`… and their Windows equivalents) and what its entry names.

## What Changes

- The built-in MCP starts a stdio server with what a program needs (the reference SDK's list,
  locale, temporary directories), what a corporate network needs (proxies, their certificates),
  and the variables its entry names in `env` — `"GITHUB_TOKEN": "$GITHUB_TOKEN"` passes one on
  deliberately. Nothing else of the server process's environment.
- HTTP servers are unchanged: they run in no process of ours.
- pi-mcp-adapter starts its servers itself, with the whole environment unless an entry says
  `"inheritEnv": false`; pi-outpost cannot change that, and the documentation says so.

## Impact

- A global server that relied on a variable it inherited silently (a token in the shell's
  environment) no longer gets it, and has to name it in `env`. Changelog and docs say how.
- `server/src/mcpServerEnvironment.ts`, `server/src/index.ts` (the transport given to
  `createMcpExtension`).
