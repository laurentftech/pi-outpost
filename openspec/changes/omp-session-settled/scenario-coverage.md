# Scenario coverage — omp-session-settled

Capability: `pi-rpc-runtime` (1 added requirement, 1 scenario).

The test runs `createRpcRuntime` against `server/test/fixtures/fake-pi-rpc.mjs`, a real subprocess
speaking LF-delimited JSONL. It answers `get_tree` (the Pi dialect) and replays, after a prompt, the
records a real omp 19.4.8 sent: `agent_start`, `agent_end`, `prompt_result`, `session_settled`.

## pi-rpc-runtime

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| ATreeServingOmpEndsItsTurnWhenTheSessionSettles | covered | `server/test/pi-rpc.test.ts` — "ATreeServingOmpEndsItsTurnWhenTheSessionSettles: a child with get_tree that ends with session_settled". Waits for the runtime's `agent_end`, asserts `isStreaming` is false, then after a command round-trip asserts exactly one `agent_end` was emitted. Fails without the fix (times out waiting for the turn to end). |
