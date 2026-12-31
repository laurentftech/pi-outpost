## Why

While the agent works, the conversation says "thinking" and "working…": neither what it is about nor for how long. Once
it is done, the files it wrote must be found among its steps. The reasoning, unfolded, is raw text.

## What Changes

- A reasoning is formatted text in a frame that follows its end while it is written, then one line with its duration and last sentence. A click unfolds or folds it.
- The working indicator says how long the turn has lasted, across a reload too.
- Under a finished turn, one row counts the files the agent's tools wrote. It unfolds into their list; each opens the file or its earlier versions.
- "Steps and reasoning unfolded", formerly "Every step unfolded", unfolds reasonings too.
- A page left open across an update no longer goes blank when a file is opened: it shows the text and offers to reload.
- A page reloaded while the agent writes keeps the beginning of the message; it was missing until the message ended.
- Code in a reply and in a reasoning names its language and is coloured by it, when its fence says it.

No model is called for any of it: the sentence is the model's own, in its language. How long a model thought is known only
to a page that saw it; the session file does not record it.

## Impact

- `ui/src/components/ThinkingBlock.tsx`, `ui/src/components/TurnFilesRow.tsx`, `ui/src/util/lastSentence.ts`, `ui/src/util/turnFiles.ts`, `ui/src/components/CodeHighlight.tsx`, `ui/src/components/Mermaid.tsx`, `ui/src/App.tsx`, `ui/src/useAgent.ts`
- `shared/src/toolFiles.ts`: which file a call writes, moved from the server, which uses it for file versions
- `shared/src/protocol.ts`: optional `turnElapsedMs` in the snapshot
- `server/src/embeddedRuntime.ts`: the snapshot holds the message being written, as the RPC runtime's does
- No configuration change
