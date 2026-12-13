## Why

pi lets a server in the project's `.pi/mcp.json` replace the user's global server of the same name. pi-outpost leaves out a project server until the user allows it, but it filtered pi's merged configuration: the project's entry had already replaced the global one, so leaving it out left nothing. A project that names one of the user's global servers, even by accident, made that server disappear until its own entry was allowed.

## What Changes

- A project server left out (not allowed yet, refused, or changed since it was allowed) leaves the user's global server of the same name in its place, as if the project had not named it. The project's command never runs without the user's say.
- Allowed, the project's entry replaces the global one, as pi does.

## Capabilities

### Modified Capabilities

- `project-extension-approval`: adds `AProjectServerNotAllowedLeavesTheUsersOwn`.

## Impact

`server/src/extensionApproval.ts` (`extensionGate`'s `loadMcpConfig`), `docs/sandboxing.md`. With a third-party MCP extension such as `pi-mcp-adapter`, which replaces pi's, this gate does not apply: that extension reads the configuration itself.
