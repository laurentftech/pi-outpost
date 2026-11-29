# Tasks

## 1. Server

- [x] 1.1 `server/src/workspace.ts`: `replacingSession` as an accessor releasing waiters; `afterReplacement()`.
- [x] 1.2 `server/src/index.ts`: the `prompt` case waits for the change and is handled again; a test-only settle delay in `replaceSession`.

## 2. Tests

- [x] 2.1 `server/test/promptDuringSessionChange.test.mjs`: a prompt sent on `session_replaced`, eight switches, never refused, each run after its switch (fails without 1.2).
- [x] 2.4 `promptDuringSessionChange.test.mjs`: `ConcurrentEdits` — a second edit while the first rewinds is refused, the first goes through.
- [x] 2.2 `server/test/agentResourcesWire.test.mjs`: a prompt during a resource update is held, not refused, not started before the update ends.
- [x] 2.3 `e2e/document-tool-resume.spec.ts` under WebKit, 20 runs: no failure (1 in 10 before). On CI it then got past the reload and ran out of the default 30 s at the last steps: its budget is 120 s, as the other long e2e have.

## 3. The edited prompt's bubble

- [x] 3.1 `ui/src/useAgent.ts`: kept across every `session_replaced` of the rewind, until its `user` echo or an error.
- [x] 3.2 `ui/src/useAgent.test.ts`: across two snapshots until the echo; a plain prompt does not wait across one.
- [ ] 3.3 `e2e/sent-prompt-edit.spec.ts` with `queued-prompts` (they share one server: repeat them in separate runs, not with `--repeat-each`): passed once here; CI runs them on a fresh server.
