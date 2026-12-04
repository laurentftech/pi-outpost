## Why

The HTML export showed the agent's reasoning in full, between the user's messages and the answers. A model that reasons at length buries the answers of the archive under it, while the tool calls beside it are already folded.

## What Changes

- Each reasoning block is folded with `<details>`, closed, like a tool call: no script is needed to open it. Its summary gives its length ("reasoning · 15 words").
- The reasoning stays in the document: folding it is presentation, and the archive still holds the whole conversation.

## Capabilities

### Modified Capabilities

- `conversation-html-export`: adds `ReasoningFoldsWithoutScript`.

## Impact

`ui/src/export/conversationHtml.ts`, `docs/features.md`, `docs/how-to.md`. A closed `<details>` is not printed, as for tool calls.
