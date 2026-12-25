# landstrip 0.27 confines the shells on Linux

## Why

`landstrip run -p <policy>` confined a command up to 0.22. From 0.26 the same command applies no rule unless a shield is
named, 0.23 to 0.25 want or say something else again, and refusals and the self-check changed form. pi-outpost had to stay on
0.22, and a user who installed a newer landstrip got commands that ran unconfined.

## What Changes

- pi-outpost asks landstrip its version before running anything: up to 0.22 it is called as before, 0.27 on Linux is called with
  `-s container`, and any other version is refused with its name. A binary replaced while the server runs is asked again.
- 0.27's refusals are read from its messages on stderr: told to the agent in words and recorded, as before. The terminal shows
  them as one line too.
- 0.27 writes a record of each run under the command's home, which is the project, from outside the sandbox: a command could
  turn that folder into a link and have it written elsewhere. The records go to a private directory of the server's instead.
- The Docker image ships 0.27.12, and its seccomp and AppArmor profiles allow the read-only `/proc` mount in place of the
  writable one.

Not here: pausing a command while the user is asked (`--monitor`), resource limits, 0.27 on Windows and macOS.

## Impact

- `server/src/landstripRunner.ts` (new), `terminalSandbox.ts`, `confinedBash.ts`, `terminalManager.ts`, `sandboxRefusals.ts`.
- `deploy/docker/`, CI (both versions), `docs/sandboxing.md`, `docs/docker.md`. No protocol or configuration change.
