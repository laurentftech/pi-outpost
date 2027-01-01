## Why

An agent at work makes many small calls — reads, searches, commands — and each has its own card. The answer is lost
between them. Hiding every tool card, the only remedy today, also hides that work was done, and its results.

## What Changes

- Consecutive finished steps are folded into one row: how many, how long they took, which tools, how many failed. A click unfolds it.
- A call that shows a result by itself — an edit, a picture, a figure, an extension's page — keeps its own card, as does a running call.
- "Steps and reasoning unfolded", with the other choices of what the conversation shows, keeps today's display.

- The server passes on two times Pi already records: when a request started, when a tool ended.

The conversation, its export and the sub-agent view are unchanged.

## Impact

- `ui/src/util/stepGroups.ts`, `ui/src/components/StepsRow.tsx`, `ui/src/App.tsx`, `ui/src/conversationFilters.ts`, `ui/src/useConversationJump.ts`
- `shared/src/protocol.ts`: optional `startedAt` and `endedAt` on a tool item and on `tool_end`; `server/src/convert.ts`, `server/src/index.ts`
- No configuration change
