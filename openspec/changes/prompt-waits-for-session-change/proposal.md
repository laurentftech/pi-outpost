# Proposal

## Why

A prompt sent while a session change is in flight was refused with "Session change already in
progress", told to the sender alone — and the interface had already cleared its composer, so the
user's message was lost without a word. The runtime says `session_replaced` before the switch has
finished (the server still syncs the work plan), so a client acting on that event — the interface
right after a reload, a user typing at once — sends its prompt into the switch. That is the
intermittent `document-tool-resume` e2e under WebKit (about 1 run in 10): its message after a
reload never got an answer.

## What Changes

- A prompt that arrives during a session change (switch, fork, tree navigation, prompt edit,
  resource reload) waits for the change to finish, then is handled as if it had just arrived —
  in the session the change landed on. It is no longer refused.
- A second **session change** during one is still refused with "Session change already in progress".

- **Also, the second intermittent e2e (`sent-prompt-edit`):** an edited prompt's bubble is kept
  across every `session_replaced` of the rewind until its `user` echo or an error. The server sends
  two per edit (the runtime's, then its own once the tools are reasserted); the interface kept the
  bubble across the first only, so it was gone between the second and the echo — what that test
  watches for, every change of the page. No requirement changes: the bubble's contract is in
  `ui/src/useAgent.test.ts` and the e2e.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `api`: `SessionChangeSerialization` — prompts wait instead of being refused.

## Impact

- `server/src/workspace.ts` (`replacingSession` releases waiters; `afterReplacement`),
  `server/src/index.ts` (the `prompt` case waits; a test-only settle delay).
- `ui/src/useAgent.ts`: the edited prompt's bubble across the rewind's snapshots.
- Tests: `server/test/promptDuringSessionChange.test.mjs` (new), `agentResourcesWire.test.mjs`,
  `ui/src/useAgent.test.ts`.
