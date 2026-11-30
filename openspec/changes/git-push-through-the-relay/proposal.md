# Proposal

## Why

Issue #616: in the agent's shell on Windows (MXC's process container), `git push`, `pull` and `fetch`
to an authenticated HTTPS remote fail with exit 128 and an opaque MSYS2 error:

```
sh.exe: *** fatal error - NtCreateDirectoryObject(\BaseNamedObjects\msys-2.0S5-…): 0xC0000022
fatal: could not read Username for 'https://bitbucket.…:8447': No such file or directory
```

Git itself is native and runs; what it starts to find credentials does not. Every credential helper
is "executed by the shell" (gitcredentials(7), *Custom helpers*, git 2.43), and Git for Windows'
shell is MSYS2's `sh.exe`, whose runtime cannot create its object directory in the container
(microsoft/mxc#1061) — the same reason MSYS2 programs are left out of the confined `PATH`. Granting
folders changes nothing: the refusal is the object manager's. And the Windows Credential Manager
behind `git-credential-wincred` is out of the container's reach as well.

Handing the secret to the sandbox (`GIT_ASKPASS` answered by a shim) would make it readable by the
agent. The registry relay already solves this for package registries: the credential stays in the
server, which adds it to each request it forwards.

## What Changes

- The registry relay (`registryRelay.ts`) gains git remotes: `registerGit` names a remote's origin,
  and the relay forwards git's smart HTTP — `GET …/info/refs?service=…`, `POST …/git-upload-pack`,
  `POST …/git-receive-pack` — to it with the credential added, request and answer streamed as they
  are. Anything else is refused. A refusal of the credential upstream (401) is answered 403 with a
  sentence, never 401, so git starts no credential helper.
- A push asks the user first: `info/refs?service=git-receive-pack` puts the question to the grant
  broker, as a connection to an unlisted host is asked about; refused, unanswered or with no one to
  ask, the push is answered 403 and nothing reaches the remote. Fetch and pull are not asked about.
- The confined shell (MXC's process container on Windows, where the relay runs) is given, for each
  HTTPS host whose credential the user saved in pi-outpost (`<agentDir>/git-credentials`, the
  Settings › Accounts › Git hosts panel), `url.<relay>.insteadOf=<host>/` through `GIT_CONFIG_*`, and on the
  loopback route `http.<relay>.proxy` empty so the user's proxy does not swallow it.
- A command whose output carries MSYS2's object-directory failure ends with a note: git's
  credential helper (or another MSYS2 program git started) cannot run in the sandbox; a remote whose
  credential is saved in pi-outpost goes through the relay; otherwise push from outside.

## Capabilities

### Modified Capabilities

- `sandbox-runner-bash`: `GitRemotesAreRelayed`, `APushWaitsForTheUser`,
  `AnMsysRuntimeFailureIsExplained` added.

## Impact

- `server/src/registryRelay.ts`, `server/src/gitHostCredentials.ts`, `server/src/terminalSandbox.ts`
  (environment), `server/src/confinedBash.ts` (launch, note), `server/src/sandbox.ts` (wiring).
- Tests: the relay against a real `git http-backend`, real `git` pushing and fetching through it.
- `docs/sandboxing.md`: the `git push has no credentials` line.
