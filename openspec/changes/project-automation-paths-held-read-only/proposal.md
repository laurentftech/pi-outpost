# Proposal

## Why

A confined command may write anywhere in the writable zone, and some files there are run later
by another program, outside the sandbox, as the user: `.vscode/tasks.json` (a task run on folder
open), `.vscode/settings.json` (terminal profiles, interpreter paths), `.idea/` run
configurations, `.devcontainer/` (`postCreateCommand`), `.claude/settings.json` (hooks),
`.mcp.json` (servers Claude Code starts), `.husky/` hooks, `.gitmodules` (submodule commands),
`.envrc` (direnv runs it on `cd`). pi-outpost holds only `.git` this way today. (`.pi` stays out:
the agent may write an extension there, which loads only once the user has allowed its exact
content — `approve-project-extensions` — and the file tools keep their own refusal of `.pi`.) Anthropic's sandbox-runtime blocks a similar list outright. Blocking outright would
also block legitimate plumbing the user asks the agent for (set up a VS Code task, a devcontainer,
a hook), so these paths are held the way `.git` is: read-only by default, writable when the user
says so.

## What Changes

- Inside the writable zone's root, the project's automation paths (the list above) are held
  read-only to every confined command, under every runner, as `.git` is: readable, not writable.
- Unlocked exactly as `.git` is: a write grant the user approves through `run_with_grant` (once,
  or for the session), whose dialog says the grant lets the command change what an editor or
  tool runs; or `sandbox.automationWritable: true` in the configuration file.
- The file tools refuse a write to a held path with a reason that names the way through (a
  grant), instead of writing it.
- A held path that does not exist yet is held too where the runner can hold an absent path; a
  runner that cannot is named by `sandbox doctor`.
- The confinement canary checks one held path, as it checks `.git`.
- The terminal and the file browser, the user's own hands, are not held.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sandbox-runner-bash`: a requirement that the project's automation paths are read-only to a
  confined command unless a grant or the configuration says otherwise.
- `file`: a requirement that the file tools refuse a write to a held automation path, naming the
  grant.

## Impact

- `server/src/terminalSandbox.ts` (`heldReadOnlyInside`, the held list), `server/src/sandboxGrants.ts`
  (a write grant on a held path is asked, with its own dialog text), `server/src/sandbox.ts`
  (file-tool refusal), `server/src/config.ts` (`sandbox.automationWritable`),
  `server/src/confinementStatus.ts` (canary), `server/src/sandboxDoctor.ts`.
- Every runner's policy builder already takes `readOnlyInside`; the list grows.
- `docs/sandboxing.md` (*Not write* row, grants), `docs/configuration.md` (the new key).
- Behaviour change for users: a command that wrote `.vscode/` or `.claude/` silently now asks.
