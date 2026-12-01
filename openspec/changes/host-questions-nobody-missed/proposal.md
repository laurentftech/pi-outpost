# Proposal

## Why

Issue #628: a question about a host was refused without being shown, and commands waiting on
questions nobody answered blocked for minutes, then failed without naming the host. At the office,
on a network with no Internet, uv was taken for the cause. Reproduced on `main` (2026-12-01):

1. **A dropped tab comes back on another project.** It reconnects to the same address, which names no
   project: the server binds it to the default one. Its project then has no client, and each of its
   questions is refused at once. `extensionQuestionReconnect.test.mjs` switches back by hand, which
   the interface never does.
2. **A gap of a second refuses a host for a whole command.** With no client there, a question is
   refused at once, and the command's proxy keeps that answer once the client is back.
3. **A question outlives its command.** A command is stopped after 300 s by default, before a question
   it raised expires: its output did not name the host, and its dialog stayed, answering nothing.
   The question is asked again, for as long, by the next command.
4. **An answer clicked while disconnected is lost.** The buttons then stay disabled after the
   connection is back, as if it had been given. Found by driving the app.

The issue's "five minutes per connection" is per host and per command: the proxy already asks once.

## What Changes

- A client that reconnects names the workspace it was shown, side sessions included, and is bound to
  it directly.
- With no client on the project, a question waits up to 15 seconds for one, once per absence. A
  refusal nobody gave is no longer kept for the command.
- A host question ends with its command, whose output names the host; a push question, with its git.
- A question nobody saw, or a host question nobody answered, leaves a notice until it is dismissed.
- A host nobody answered about is refused without asking for five minutes, or until its notice is
  dismissed. It counts as unanswered when its question expires, or when its command ends after it
  waited at least a minute.
- No answer can be given while disconnected; a request still waiting can be answered afterwards.
- A project shown as working after its turn (the embedded runtime) is shown as it is: that state hid
  the notice from clients on other projects.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sandbox-approved-grants`: when a question ends, what is left of one nobody answered.
- `multi-project-workspaces`: what a reconnecting client is bound to, and the activity after a turn.

## Impact

`server/src/sandboxGrantBroker.ts`, `confinedBash.ts`, `egressProxy.ts`, `registryRelay.ts`,
`index.ts`, `embeddedRuntime.ts`; `shared/src/protocol.ts` (additions only: an older client ignores
them); `ui/src/useAgent.ts`, `SandboxGrantDialog.tsx`, `SandboxGrantNotices.tsx`; `docs/sandboxing.md`.

Not covered: `asyncio.run` hanging under MXC with no network involved, the other cause #628 names.
