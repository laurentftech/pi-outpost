# Proposal for pi: keep MCP content annotations

Draft for an issue on earendil-works/pi, "Contribution Proposal" template. Not posted.
pi's rules: issues from contributors not yet approved are auto-closed until a maintainer
reviews them, they must fit on one screen, and they must be in your own voice (or say
clearly that an AI wrote them). A PR is possible only after a maintainer answers `lgtm`.
Rewrite it in your own words before posting.

## What do you want to change?

Keep the `annotations` (`audience`, `priority`) of an MCP tool result's content blocks, in
the tool result's `details`, aligned with `content`:

```ts
details: { server, tool, annotations?: (ContentAnnotations | undefined)[] }
```

Present only when a block had annotations. Nothing changes for the model.

## Why?

The MCP spec lets a server say who a block is for: `audience: ["user"]` for something to show
the user, `["assistant"]` for something only the model needs, and a `priority`. The built-in MCP
drops them when it converts the result (`toLlmContent` keeps only text and image data), so a
client cannot show what was meant for the user or fold what was not. The reference `everything`
server's `get_annotated_message` shows it: a success message for the user at priority 0.7, a
debug line for the assistant only at 0.3, an image for the user at 0.5 — all arrive the same.

The raw result is already in `structuredContent` on `tool_execution_end`, but it is not stored in
the session, so it is gone after a reload. `details` is stored, and is the channel the model never
sees.

## How?

In `convertMcpResult` (`packages/coding-agent/src/extensions/mcp/tools.ts`):

- `toMcpModelContent` turns each MCP block into exactly one block, so `result.content[i].annotations`
  belongs to `converted[i]` (the structured-content fallback and the appended error text get none).
- When `limitMcpContent` truncates, text is merged into one block and images follow: the merged
  text gets no annotations, each image keeps its own.
- Add `annotations` to `McpToolDetails` when any entry is set.

Test with a result holding annotated text and image, with and without truncation. I can implement it.

---

*Drafted with an AI assistant (Claude); facts checked against pi 1.9.1 and main at ab975f6.*
