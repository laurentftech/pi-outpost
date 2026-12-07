## 1. Fix

- [x] 1.1 Confirm against a real omp 19.4.8 over RPC: `get_tree` and `get_entries` answer, `get_commands` is unknown, and a prompt ends with `agent_end`, `prompt_result`, then `session_settled` — no `agent_settled`.
- [x] 1.2 End a running turn on `session_settled` in the settled dialect, and nothing when no turn runs (spec: ATreeServingOmpEndsItsTurnWhenTheSessionSettles).
- [x] 1.3 Test it against the fake RPC child, failing without the fix.

## 2. Running app

- [x] 2.1 Drive pi-outpost against a real omp 19.4.8 through the web socket: a prompt that runs `bash`, and the turn ends.
