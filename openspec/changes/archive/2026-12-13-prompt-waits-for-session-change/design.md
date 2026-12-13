# Design

## Context

`replaceSession` sets `workspace.replacingSession`, runs the change, then awaits the work plan's
sync before clearing the flag. The runtime emits `session_replaced` inside the change, so clients
see the new session while the flag is still set.

## Decisions

- **Wait, do not refuse.** The requirement's reason — a prompt appended under the old leaf, then
  overwritten by the navigation — is met as well by running it after the change, on the new leaf.
  Refusing lost the message: the client clears its composer when it sends.
- **Re-dispatch the raw message** once the flag clears (`afterReplacement().then(() =>
  handleClientMessage(socket, raw))`): every check of the `prompt` case runs again, against the
  state the change left — a second change started meanwhile makes it wait again.
- **Only prompts wait.** A concurrent session change is still refused: two changes have no
  order a user meant.
- **The flag releases its waiters itself** (a setter on `Workspace`), so every place that sets it
  — switch, fork, edit, resource reload — gets the behaviour without being changed.
- **A test-only delay** (`PI_OUTPOST_TEST_SESSION_SETTLE_MS`, `settleForTests`) holds the window open
  after the work plan's sync, and after an edit's rewind, as `PI_OUTPOST_TEST_MXC_TIER` does elsewhere: in Node the window is too short to hit,
  so without it the test passed with or without the fix.

## Risks / Trade-offs

- A prompt waits as long as the change lasts (a resource reload rebuilds runtimes: seconds). The
  interface shows the message as sent meanwhile, which is what happened.
