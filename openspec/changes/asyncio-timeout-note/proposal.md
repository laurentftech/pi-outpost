# Proposal

## Why

Under MXC on Windows with `sandbox.allowedHosts` (even empty) or `sandbox.hostLoopback: false`, Python's
asyncio hangs as it starts, printing nothing, until the command's limit. `docs/sandboxing.md` and the
startup line say so, but the agent reads neither. In #628 uv, then the network, were blamed for such runs.

It is Windows' bug. Microsoft says the case without a proxy is fixed by KB5132057 (microsoft/mxc#1261,
not tested here) and plans the fix for the proxy case in late January 2027 (#1731). Two workarounds were
measured on 2026-12-01 and rejected (#630): `AF_UNIX` sockets are refused in the container, and using
the server's proxy without MXC's lets a command reach other commands' proxies, and so their grants.

## What Changes

- In that configuration, the output of a command that may run Python and reaches its limit says that
  asyncio may be why, what closes the loopback, and how to check in five seconds.
- A real-MXC test watches the proxy case, and fails once Windows is fixed.

The check matters because the fix reaches machines at different times: the server cannot tell from its
configuration which side a machine is on. Probing it when the server starts would need a Python the
server may not find, and cost every start for a message few commands need.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sandbox-runner-bash`: what such a command's output says. `ACommandGivenNoTimeoutStillEnds`, in the
  unarchived `confined-work-without-friction`, said that output never names the sandbox; it now makes
  an exception for this note.

## Impact

`server/src/confinedBash.ts`, `docs/sandboxing.md`. No configuration, protocol or policy change.
