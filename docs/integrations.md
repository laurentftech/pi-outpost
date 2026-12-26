# Integrations and extensions

[Home](../README.md) · [How-to](how-to.md)

- [pi-outpost in Open WebUI](#pi-outpost-in-open-webui)
- [Plannings in Claude Desktop](#plannings-in-claude-desktop)
- [Word and PowerPoint in opencode](#word-and-powerpoint-in-opencode)
- [Embedding](#embedding)

## pi-outpost in Open WebUI

The planning timelines and structured documents also run in [Open WebUI](https://openwebui.com),
without pi-outpost. A small server, shipped as a container image:
- keeps each user's plannings and shows them in the chat as the same interactive timeline;
- creates posters and saves a user's retouches as revisioned content the model can read;
- draws the model's diagrams, sequences, tables and proposals with pi-outpost's rendering;
- serves the model the same structured-exchange guide pi-outpost's agent reads;
- writes Word documents and PowerPoint decks, with Mermaid and structured-exchange diagrams and
  pictures, for the user to download from the chat.

A `docker-compose.yml` brings up Open WebUI with it for a demo. See
[docs/openwebui.md](openwebui.md) and its
[architecture and security](openwebui-architecture.md).

## Plannings in Claude Desktop

The planning timelines also run in Claude Desktop, free plan included, as an
[MCP App](https://github.com/modelcontextprotocol/ext-apps) installed by double-clicking one file:
- plannings are kept as readable files in a folder you choose, with every earlier version beside them;
- they are drawn in the conversation as the same interactive timeline, compared with any earlier version;
- click a task or a milestone, then ask Claude to change "it".

Download `pi-outpost-plannings.mcpb` from the [latest release](https://github.com/laurentftech/pi-outpost/releases/latest).
See [docs/claude-desktop.md](claude-desktop.md).

## Word and PowerPoint in opencode

`pi-outpost mcp office` serves pi-outpost's Word and PowerPoint tools to
[opencode](https://opencode.ai), or to any agent that starts a local MCP server:
- decks and documents built into your template's styles, updated slide by slide or section by section;
- each one rendered by an office application and checked before it is handed over;
- the two skills that teach that loop, copied where opencode looks for skills.

Every path stays inside the project. See [docs/opencode.md](opencode.md).

## Embedding

`embed/` publishes `@pi-outpost/embed`, mounting pi-outpost into any element inside a
**Shadow DOM** — fully isolated from the host app's CSS in both directions, React supplied as
a peer dependency, everything else compiled into the package.

```js
import { mount } from "@pi-outpost/embed";

const widget = mount(document.getElementById("assistant"), {
  serverUrl: "https://your-pi-outpost-server", // omit for same-origin
  theme: "dark",          // optional; falls back to branding.defaultTheme, then "system"
  token: "…",             // optional; a host that already authenticates its user sees no token screen
  workspace: "/srv/projects/acme", // optional; which project this widget shows
});

widget.setTheme("light"); // change the theme at runtime
widget.unmount();         // tear down the React tree
```

Which project a widget shows is the **host's** decision: `workspace` names it by its
resolved root, and a root that is not open falls back to the default rather than failing.
What the widget offers *around* it is the server's decision, via
`embed.workspaceControls`: `settings` (the default — one project, sandbox root editable
through Settings only), `root` (a compact root chooser in the header) or `projects` (the
open/switch/close controls the standalone app has). A `workspaceLock` on the server
suppresses project controls whatever the policy says.

Two things to configure server-side, whatever the topology:

- **`server.allowedOrigins`**: the widget's WebSocket carries the *host page's* origin, not
  pi-outpost's — add it explicitly. Even same-domain deployments need this; only
  `localhost`/`127.0.0.1` are trusted automatically
- **CORS**: an origin listed there also receives CORS headers on the HTTP endpoints
  (`/branding`, `/health`, `/files/raw`, `/files/upload`, `/files/docx-template`, `/transcribe`, the static app), so a genuinely cross-origin widget
  works without a proxy in front. The allowlist is the whole of it

A raw iframe (`<iframe src="https://your-pi-outpost-server">`) still works too, and honours
`branding.allowThemeToggle: false` plus the host-driven theme channel. Send the message
from the embedding page itself and target the pi-outpost origin; messages from another
window or origin are ignored:

```js
iframeWindow.postMessage({ type: "pi-outpost:set-theme", theme: "light" }, "https://your-pi-outpost-origin")
```

[Dictation](configuration.md#dictation), where the server has it on, needs the microphone. In the widget the browser asks for
it in the name of the host page, which must be served over HTTPS. An iframe from another origin must be allowed to ask:

```html
<iframe src="https://your-pi-outpost-server" allow="microphone"></iframe>
```

### Extension Custom UI

Extensions using pi's [Custom
UI](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md#custom-ui)
(`ctx.ui.select/confirm/input/editor/notify/setStatus/setWidget/setTitle/setEditorText`) work
in the web interface: questions appear in the response area below the conversation, leaving
the timeline readable and scrollable while you choose. Long questions scroll within a
panel limited to 40% of the viewport height. Clicking the conversation does not dismiss a
question; use its answer buttons or the explicit refusal control. Brief choices use up to
two columns when the panel has room for roughly 320 px per choice. Narrow panels and long
descriptions stay in one column; checkbox selections survive resizing. On narrow screens the
header keeps one row, its labels giving way to icons. Questions without an
extension-defined time limit stay pending when the browser sleeps or disconnects, and
reappear on reconnection. Returning to the conversation or clicking outside the question
does not refuse it. Starting a new session deliberately abandons the old question.
Your composer draft returns after the questions are answered. `notify()` renders as a toast, `setStatus()` as a
header badge, `setWidget()` above or below the composer. Badges, widgets and the title set with
`setTitle()` stay when the page is reloaded or reconnects, and go with their session. Status badges preserve ANSI
foreground colours and text styles, including in the overflow list; hover titles use plain text.
Extensions using `ctx.ui.theme.fg()` (for example pi-blackhole's gauges) receive the SDK's
built-in dark theme rather than unstyled text, falling back to its generated system theme
in standalone bundles where SDK theme files are unavailable. Both truecolor and indexed ANSI foregrounds
are rendered; this does not enable switching the interactive terminal theme from the browser.
The bridge binds with `mode: "rpc"`,
mirroring pi's own RPC-mode protocol — so `ctx.hasUI` is `true` and dialogs get real answers,
while TUI-only features (`custom()`, custom footers/headers/editors, terminal input, themes)
are no-ops, same as in RPC mode.

Custom messages (`pi.sendMessage()` with a `customType`) show up too, without the extension's
terminal `MessageRenderer`: they fall back to pi's own default look, with any `details`
payload collapsed behind a toggle. Messages sent with `display: false` stay hidden, as in the
TUI.

### An interactive page of your own

An extension can draw its own page in the conversation: tabs, a search, a graph to click, a form.
The page talks to the extension directly, without a turn of the agent, so it can query your server
as the reader types. [`examples/rag-scope-app`](https://github.com/laurentftech/pi-outpost/tree/main/examples/rag-scope-app)
is a complete one: the reader chooses which documents a RAG covers and how far to follow their
links, and the agent's next search is held to it. Load it with `extensionPaths` to try it.

Register the app while the extension loads, then name it in a tool's result:

```ts
const app = {
  id: "my-app",
  html: () => readFileSync(new URL("./page.html", import.meta.url), "utf8"), // or a string
  // Names and arguments are yours; what you return must be JSON.
  onCall: async ({ name, args, toolCallId, signal }) => myServer(name, args, signal),
  result: undefined, // filled in at once: { ok: true, app } or { ok: false, error }
};
pi.events.emit("pi-outpost:app-register:v1", app);
// Later: app.result?.app?.push(data) updates every open page; push(data, toolCallId), one of them.

pi.registerTool({
  // …
  execute: async () => ({
    content: [{ type: "text", text: "What the model reads, and what the pi terminal shows" }],
    details: { outpostApp: { id: "my-app", data: {} } },
  }),
});
```

In the page, use the [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) client, or the
thirty lines of `postMessage` at the top of the example's script:

| The page | What happens |
| --- | --- |
| `tools/call` | your `onCall` answers; an object arrives as `structuredContent`, an error as `isError` |
| `ui/notifications/tool-result` | it receives the result's `data`, then each `push`, as `structuredContent` |
| `ui/message` | its text joins the draft in the composer; the reader sends it |
| `ui/notifications/size-changed` | its height in the card, up to 900 px |
| `hostContext.theme` | `light` or `dark`, then `host-context-changed` when the reader switches |

- **The page is one file.** It runs in a sandboxed frame with no network: inline its scripts, styles
  and images, and fetch through `onCall`. A page that leaves its frame is closed.
- **Check what `onCall` receives**, as any input.
- **Limits:** 8 MiB for the page, 2 MiB for each piece of data, 60 seconds for an answer.
- **State:** folding the card keeps the page as it is; reloading the application draws it anew. Keep
  what matters in the session with `pi.appendEntry()`, as the example does.
- **Pi terminal:** nothing answers the registration, and the tool shows its text.
- **[RPC](configuration.md#agent-runtimes):** works with the same extension, named in
  `extensionPaths` or discovered by pi. One named in `agentRuntime.args` loads too early to register.

### Reporting progress from a tool

A long-running tool can report how far along it is. From `execute`, call `onUpdate` with a
`progress` fraction between `0` and `1` in `details` — the same call you already make to
stream partial output:

```ts
async execute(toolCallId, params, signal, onUpdate) {
  for (let i = 1; i <= steps; i++) {
    await doOneStep();
    onUpdate?.({ content: [{ type: "text", text: `step ${i}/${steps}` }], isPartial: true, details: { progress: i / steps } });
  }
  return { content: [{ type: "text", text: "done" }] };
}
```

The interface then shows a determinate bar on the tool card while the call runs. It is a
hint: a value outside `0..1` is clamped, the bar appears once the first fraction arrives and
disappears when the tool finishes, and a tool that reports nothing looks exactly as it did.
