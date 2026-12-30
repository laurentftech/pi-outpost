# Proposal

## Why

On Windows, the agent's confined shell is PowerShell or busybox: Git Bash could not start in MXC's container
(microsoft/mxc#1061). Git for Windows fixed its MSYS2 runtime in December 2026 (2.98 release candidates). Measured
on 2026-12-29 with the snapshot of 17 December, MXC SDK 1.3.0 and Windows 11 build 26100.9711:

| Confined | Git 2.45.1 | Snapshot 2.98 |
|---|---|---|
| Starts | 0/20 | 600/600 |
| Scripts with pipes, subshells, `$(…)`, background jobs | fails | 200/200 |
| Native `git.exe` running a `#!/bin/sh` hook | not measured | 100/100 |

Reads and writes outside the project and hosts outside `allowedHosts` stayed refused. pi-outpost itself is now what
keeps Git Bash from being usable:

- it removes `usr\bin` from the confined search path, so `cat`, `tr` and `sleep` are not found;
- `Git\bin\bash.exe`, the path a user would write, fails: only the shell's own folder is made readable;
- `/tmp` does not exist in the container: a warning on every command, and every write to `/tmp` fails;
- its messages and documentation say Git Bash cannot start.

A real bash matters because models write bash best, and because permission extensions that only know the `bash` tool
do not cover `powershell`.

## What Changes

- `sandbox.bashShell` may name Git Bash (`…\Git\bin\bash.exe` or `…\Git\usr\bin\bash.exe`) under MXC on Windows. The
  agent then keeps its `bash` tool. The existing confinement check at startup still decides whether it runs.
- The runtime's capability is read from the runtime itself, not from its version number: unfixed Git 2.56.1 and the
  fixed snapshot both say `3.6.12`.
- With Git Bash as the shell, its own `usr\bin` comes first on the search path and its installation is readable. With
  any other shell, MSYS2 folders stay off the search path, as today.
- `/tmp` exists and is private to each command; the runtime's warning about it is not shown.
- An older Git Bash is refused with the reason and the remedy: install Git for Windows 2.98 or later.
- The agent is told that `mkdir -p` needs a relative path in this shell only where the startup check sees it fail: Windows
  without the November 2026 update refuses to enter a read-only folder (an MXC defect, since fixed by Microsoft).
- The notes on MSYS2 failures and the documentation say what is true for each runtime.

Not changed: PowerShell stays the default on Windows, and the confined terminal still does not offer Git Bash.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sandbox-runner-bash`: Git Bash as the confined shell under MXC on Windows; when MSYS2 folders leave the search
  path; what the notes on MSYS2 failures say.
- `terminal`: the reason a confined terminal opens a native shell, which is no longer that Git Bash cannot start.

## Impact

- Code: `server/src/terminalSandbox.ts` (MSYS2 detection, environment, policy, notes), `server/src/confinedBash.ts`
  (launch, messages), `server/src/confinementStatus.ts` (refusal reason), `server/src/sandbox.ts` (agent guidance,
  startup line).
- Tests: unit tests, a real-MXC suite, and `scripts/mxc-windows/test.ps1`, whose list of files is fixed.
- Documentation: `docs/sandboxing.md`, `docs/configuration.md`, `docs/investigations/windows-sandboxing.md`.
- No new dependency and no new configuration key.
- Git for Windows 2.98.0 was not released on 2026-12-29. The code does not depend on that release; the version the
  messages and documentation name does.
