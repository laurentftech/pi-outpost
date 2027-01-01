# Extension apps: an extension's own interactive page in the conversation

## Why

An extension that connects pi to another system can only show text, a fixed set of native drawings
and one-question dialogs. Whoever writes one for a document base (choosing by hand which documents
a RAG covers, deepening a graph walk) needs an interface of their own, and needs to change it
without waiting for pi-outpost. `ctx.ui.custom()` draws terminal components and does nothing here;
MCP Apps need an MCP server and a client pi does not have.

## What Changes

- An extension registers an app — a page and a handler — on pi's event bus. A tool result names the
  app and carries its data; the page is drawn in that call's card, in a sandboxed frame.
- The page calls the handler directly, without a turn of the agent; the extension pushes data to the
  open pages; the page may propose text for the composer, which the reader sends.
- Names and data are the extension's. Between page and host the messages are those of MCP Apps, so
  a page written with its SDK works, and can move to another host.
- The same extension works in the embedded runtime and in `pi --mode rpc`.
- `examples/rag-scope-app`: choosing a RAG's scope with tabs, a search, a graph and a depth.

## Non-goals

- A page that fetches: it goes through its extension.
- Keeping a page's unapplied state across a reload of the application; an extension keeps what
  matters in the session.
- Apps from MCP servers (`ui://` resources).

## Impact

- `server/src/extensionApps.ts`, `extensionAppRelay*.ts` (new), both runtimes, `index.ts`, `convert.ts`.
- `shared/src/protocol.ts`: `app` on a tool item, five messages.
- `ui/src/util/extensionAppBridge.ts`, `ExtensionAppFrame.tsx`, the presentation registry, `ToolCard`.
- `cli/scripts/build.mjs`: `pi-outpost-app-relay.mjs` ships beside the bundle.
