# Tasks

## 1. Server

- [x] 1.1 `mcpServerEnvironment()` (allow list, regardless of case) and `confinedMcpTransport` around pi's `createDefaultTransport`.
- [x] 1.2 Pass it to `createMcpExtension` as `createTransport`.
- [x] 1.3 Wire test with a real stdio server writing what it received: AKeyOfTheServerProcessIsNotPassedOn, AKeyTheEntryNamesIsPassedOn, WhatAProgramNeedsIsPassedOn.

## 2. Running app

- [x] 2.1 Built CLI, real configuration: the `everything` server's `get_env` no longer lists the provider keys.

## 3. Docs

- [x] 3.1 MCP docs: what a stdio server inherits, `$VAR` to pass one on, `"inheritEnv": false` for pi-mcp-adapter (`docs/sandboxing.md`). The release changelog must say a server relying on an inherited token now names it in `env` (noted in the PR).
