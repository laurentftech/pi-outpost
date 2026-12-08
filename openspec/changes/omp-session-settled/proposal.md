## Why

A current oh-my-pi (omp 19.4.8) answers `get_tree`, so the RPC runtime takes it for Pi and waits for
Pi's `agent_settled` to end a turn. omp never sends that event: it names the same moment
`session_settled` (omp `docs/rpc.md`, "Yield vs settled"). Every turn therefore stayed running in the
interface — the composer locked, "working" forever — even though the agent had answered. Seen driving
pi-outpost against omp 19.4.8 on Windows, with and without confinement.

The runtime's own comment still described omp as having no `get_tree`, which was true of older omp and
is why the `agent_end`-terminal branch exists.

## What Changes

- In the dialect that waits for a settled event, `session_settled` ends a running turn as
  `agent_settled` does. It closes nothing when no turn is running.
- Pi never sends `session_settled`, so Pi's behaviour is unchanged; an older omp without `get_tree`
  keeps ending on `agent_end`.

## Impact

- `server/src/rpcRuntime.ts`, `server/test/pi-rpc.test.ts`.
- Documentation: none. `docs/configuration.md` names omp only as an example executable and says
  nothing about how a turn ends; the fix makes the documented `rpc` runtime work with a current omp.
