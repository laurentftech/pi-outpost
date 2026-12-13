## Why

A sub-agent that went the wrong way could only be stopped through its extension, each in its own way, or by the agent. Interrupted from outside, two of the three known extensions also report it as completed: the agent would take unfinished work for done.

## What Changes

- **Stop**, on a sub-agent's row and in its conversation, interrupts it, whichever the extension and the process it runs in.
- The call its extension waits on then fails, saying that the user stopped it.

## Capabilities

### Modified Capabilities

- `sub-agent-activity`: a sub-agent can be stopped.

## Impact

Client message `stop_sub_agent`; `server/src/childGuard.mjs`, `childChannel.ts`, `subAgents.ts`; the strip and the conversation panel; `docs/features.md`.
