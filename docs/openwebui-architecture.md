# pi-outpost for Open WebUI — architecture and security

The architecture of pi-outpost's Open WebUI server (*the server* below): its components, how it talks to Open WebUI, what it trusts
and why, how tokens and keys are handled, and what it stores. Installation is described in
[openwebui.md](openwebui.md).

Checked against **Open WebUI v0.11.4**.

## In one paragraph

- **What it is:** a stateless HTTP service, one Node process in one container, with one volume. It
  receives tool calls from Open WebUI's backend, stores each user's plannings as files, and answers
  with JSON or with an HTML page that Open WebUI shows inside a sandboxed frame.
- **The guide:** `read_structure_guide` returns the reference pages of pi-outpost's
  structured-exchange skill. The build copies them beside the bundled server, from the skill's own
  files, leaving out the passages marked as pi-outpost-only. Nothing is fetched at run time.
- **Showing a diagram:** `show_structure` validates a structured document (a graph, a sequence, a
  table, a timeline, or a proposal) and answers with that page. It stores nothing.
- **Writing a document:** `create_document` and `create_presentation` build a `.docx` or a `.pptx`
  with pi-outpost's builders (`office/`) and answer with a page that carries the file. Mermaid is drawn
  in a worker thread of the same process; pictures arrive in the call, and nothing is fetched. The
  file is kept for the user under its name, so `update_presentation` and `update_document` can change
  it later.
- **What it never does:** it opens no outbound connection, calls no model, holds no user password,
  and reads no other data from Open WebUI. The Docker example binds its port to host loopback by
  default. When poster saving is configured, the browser can reach one capability-protected write
  route through the explicitly published port.

## Components

```mermaid
flowchart LR
  subgraph user["User workstation"]
    B["Browser<br/>Open WebUI page"]
    F["Sandboxed iframe<br/>timeline viewer<br/>(allow-scripts, no same-origin)"]
    P["Poster iframe<br/>editor when enabled<br/>(same-origin setting)"]
    B --- F
    B --- P
  end

  subgraph host["Docker host · internal network"]
    subgraph owui["Open WebUI container"]
      FE["Web front end"]
      BE["Backend<br/>tool calling, user sessions"]
      DB[("Open WebUI database<br/>chats, users,<br/>tool server config")]
      BE --- DB
    end
    subgraph ps["pi-outpost server container"]
      API["HTTP API<br/>OpenAPI tools"]
      V[("Volume /data<br/>plannings, per user,<br/>every revision")]
      API --- V
    end
  end

  LLM["Model provider<br/>(OpenAI-compatible API)"]

  B -- "HTTPS (as deployed)" --> FE
  BE -- "prompts, tool schemas" --> LLM
  BE -- "tool calls<br/>Bearer key + signed user token" --> API
  API -- "JSON, or HTML embed" --> BE
  BE -- "embed stored in the chat" --> B
  B -. "optional poster save<br/>scoped capability + exact Origin" .-> API
```

- **Arrows that do not exist:**
  - the browser cannot read planning, poster, or document data from the server; the only optional
    browser-to-server request is a narrowly scoped poster save when explicitly configured;
  - nothing goes from the server to Open WebUI, the model provider or the internet.
- **The embed:** the browser shows the timeline because Open WebUI stored it in the chat and hands
  it to its own page, which puts it in a sandboxed frame.

## A tool call, end to end

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant FE as Open WebUI (browser)
  participant BE as Open WebUI backend
  participant M as Model provider
  participant PS as pi-outpost server
  participant D as /data volume

  U->>FE: "Move the design review a week later"
  FE->>BE: chat message (user session)
  BE->>M: conversation + planning tool schemas
  M-->>BE: tool call: get_planning(id)
  Note over BE: mints X-OpenWebUI-User-Jwt<br/>HS256, sub = user id, exp = now + 300 s
  BE->>PS: POST /get_planning<br/>Authorization: Bearer <connection key><br/>X-OpenWebUI-User-Jwt: <token>
  PS->>PS: 1. bearer key (constant time) else 401<br/>2. token signature, issuer, expiry else 401<br/>3. owner = token subject
  PS->>D: read <sha256(owner)>/<planning id>/<n>.json
  PS-->>BE: planning JSON + revision
  BE->>M: tool result
  M-->>BE: tool call: update_planning(id, base_revision, operations)
  BE->>PS: POST /update_planning (same headers, fresh token)
  PS->>PS: same checks, then lock planning,<br/>refuse if base_revision is stale,<br/>apply all operations or none,<br/>validate against the contract
  PS->>D: write <n+1>.json (never overwrites), then meta.json
  PS-->>BE: new revision
  M-->>BE: tool call: show_planning(id, compare_to)
  BE->>PS: POST /show_planning
  PS-->>BE: text/html, Content-Disposition: inline
  BE->>FE: embed (stored with the chat)
  FE->>U: timeline in a sandboxed iframe
```

## Trust model

**Two secrets, two different questions:**

| Secret | Set in | Proves | Without it |
|---|---|---|---|
| Connection bearer key (`OUTPOST_SECRET`) | the tool server connection in Open WebUI, and the server | that the caller is Open WebUI | every request is refused with 401 before anything else is read, including the API description |
| Identity signing key (`OUTPOST_IDENTITY_KEY` = Open WebUI's `FORWARD_USER_INFO_HEADER_JWT_SECRET`) | Open WebUI and the server | which user Open WebUI acts for | in signed mode, no request can name a user; the server refuses to start without it |

**Order of checks**, enforced in one hook that runs before any route:
1. the bearer key, compared in constant time;
2. the user token's signature (HS256 only, no algorithm negotiation), its issuer (`open-webui`),
   and its expiry (300 s, 30 s of clock tolerance);
3. only then the request body, and the planning it names.

A refused request never reaches the code that reads or writes plannings.

**Why the user is signed, not merely forwarded:**
- Open WebUI can also forward the user as plain headers (`X-OpenWebUI-User-Id`, …). A plain header
  is a claim, which only the bearer key vouches for.
- The signed token binds the user to a key that only Open WebUI holds, and it expires, so a request
  captured from a log cannot be replayed for long.
- In signed mode, plain identity headers are ignored, so a request cannot choose whose plannings it
  touches. Plain mode exists for an Open WebUI that cannot be given the signing key; it is not the
  default.

**Plannings are personal:**
- Every read and write is scoped to the token's subject.
- Another user's planning answers exactly as a planning that does not exist (404, same message), so
  its existence is not disclosed.
- Team sharing does not exist yet.

## Token and key management

| Item | Lifetime | Rotation |
|---|---|---|
| User token (`X-OpenWebUI-User-Jwt`) | 300 s, minted by Open WebUI for each call (`FORWARD_USER_INFO_HEADER_JWT_EXPIRES_SECONDS`) | none: short-lived by design |
| Identity signing key | until rotated | change `FORWARD_USER_INFO_HEADER_JWT_SECRET` and `OUTPOST_IDENTITY_KEY` together, then restart both containers. Calls in flight during the restart fail and are retried by the user. |
| Connection bearer key | until rotated | change it in *Admin Settings → Integrations → External Tool Servers* (or `TOOL_SERVER_CONNECTIONS` before first start) and in `OUTPOST_SECRET`, then restart the server |

**Key requirements:**
- Generate both keys with `openssl rand -hex 32` and keep them out of images and repositories (a
  `.env` file with mode 600, or the orchestrator's secret store).
- Open WebUI applies its signing key to **every** backend it forwards users to, not only this
  server. A deployment that already uses `FORWARD_USER_INFO_HEADER_JWT_SECRET` reuses the same key here.

The server never sees a user's password, Open WebUI session or API key: Open WebUI sends it
only the connection key and the short-lived token.

## What reaches the browser

The timeline, or any structure shown, is HTML that Open WebUI renders in an iframe with
`sandbox="allow-scripts allow-popups allow-downloads"` and **no** `allow-same-origin`. The frame has
an opaque origin:
- it cannot read Open WebUI's page, cookies or storage;
- it cannot call Open WebUI's API as the user.

**What the page does:**
- It loads nothing: the viewer, its stylesheet and the planning are inside it, compressed. The
  browser never contacts the server.
- It sends Open WebUI two kinds of messages:
  - its height;
  - a request to **pre-fill** the chat input when the user clicks a task or a milestone of a
    planning.

  It never asks Open WebUI to send a message, and nothing on it applies a proposal.
- **Downloads:** a reader downloads a diagram (SVG) or a table (Markdown, CSV, XLSX), or the Word or
  PowerPoint file a document card carries. The file is built in the frame, or carried in it, and
  saved through `allow-downloads`; nothing is fetched.
- **Poster editor:** enabling Open WebUI's **iframe Sandbox Allow Same Origin** lets the editor reach
  its GrapesJS canvas. Poster save is optional: the page carries an HMAC capability limited to one
  owner, poster and base revision. It never receives the tool bearer secret or identity signing key;
  CSP and CORS permit only the configured pi-outpost and Open WebUI origins. A stale revision
  conflicts instead of overwriting newer content. The capability is a write-only bearer permission
  carried in the chat embed: someone who can access a shared chat can use it for one save until that
  poster revision advances; it does not let them read poster content.
- **Planning content is data, never markup.** Labels and titles are rendered as text by React. A
  planning titled `</script><script>…` is stored as typed and shown as typed, and the page around
  it still holds a single script, the viewer's own. This is tested.

## What is stored, and where

```
/data/<sha256(user id)>/<planning id>/meta.json     title, current revision, dates
/data/<sha256(user id)>/<planning id>/1.json        each revision, a complete document
                                     /2.json …
/data/documents/<sha256(user id)>/<sha256(file name)>.bin    a kept Word or PowerPoint file
                                  /<sha256(file name)>.json   its name, type, template, date
/data/posters/<sha256(user id)>/<poster id>/meta.json        poster title and current revision
                                     /1.json, 2.json, …      complete poster revisions
```

- **Contents:** what users put in their plannings (titles, labels, dates, dependencies), and the
  Word and PowerPoint files the document tools wrote for them, plus timestamps. No name, e-mail or role is stored: the user appears only as the SHA-256 of their Open
  WebUI id. That is pseudonymous, not anonymous; Open WebUI can map it back.
- **History:**
  - every change adds a revision file, written once (`wx`) and never modified;
  - `meta.json` is replaced atomically (temporary file, then rename);
  - updates to one planning are serialised, and an update prepared against an old revision is
    refused, so two users or two chats cannot overwrite each other silently.
- **Encryption at rest** is the volume's: planning and poster files are plain JSON; documents are
  plain binary files. The Docker volume and its backups are not encrypted by pi-outpost. Use
  encrypted host/volume storage and protect backups when host administrators are in scope.
- **Deleting a user's data:** remove `/data/<sha256(user id)>` (plannings) and
  `/data/documents/<sha256(user id)>` (kept documents). There is no deletion tool for
  users yet.
- **Backups and restore** are a copy of the volume. Every revision file opens in pi-outpost as it
  is.

**What Open WebUI stores:** each time a planning is shown, the embed (about 110 kB, compressed
viewer and planning) is stored in the chat, in Open WebUI's database. A document card also carries
its file, compressed: up to `OUTPOST_MAX_FILE_BYTES` (5 MB by default) before compression. Deleting
the chat deletes it. A poster embed (about 425 kB) is stored there too; when poster saving is enabled,
it contains the scoped write capability described above.

## Limits enforced by the server

| Limit | Default | Setting |
|---|---|---|
| Planning size | 1 MB of JSON | `OUTPOST_MAX_PLANNING_BYTES` |
| Revisions per planning | 500, after which updates are refused rather than history pruned | `OUTPOST_MAX_REVISIONS` |
| Plannings per user | 200 | `OUTPOST_MAX_PLANNINGS` |
| Word or PowerPoint file written | 5 MB | `OUTPOST_MAX_FILE_BYTES` |
| Picture given in a call | 1 MB once decoded; PNG, JPEG or GIF only; never fetched from an address | `OUTPOST_MAX_IMAGE_BYTES` |
| Mermaid diagram | 50,000 characters; 20 s to draw, after which its worker is stopped | fixed |
| Kept documents per user | 20, the oldest dropped first | `OUTPOST_MAX_DOCUMENTS` |
| Days a kept document stays | 30 after it was last written | `OUTPOST_DOCUMENT_DAYS` |
| Request body | twice the larger of the planning size and the file size, plus 64 kB | derived |

Malformed input is refused with the reason (400, 413, 422); nothing is partially applied.

## Supply chain

- **Image:** `ghcr.io/laurentftech/pi-outpost-openwebui:<version>` contains `node:26-bookworm-slim`, the
  Liberation Sans fonts (`fonts-liberation2`, metric-compatible with Arial) and these artefacts. It is built by the project's release
  workflow from the release tag, after the full test suite, and checked by `openwebui/test/image.sh`
  before it is pushed. It runs as the unprivileged `node` user.
  - `dist/server.mjs`: the server, bundled into one file with its dependencies (Fastify, the
    project's structured-exchange contract, the Word and PowerPoint builders);
  - `dist/mermaid-worker.mjs`: Mermaid 12, bundled, run in a worker thread to draw diagrams;
  - `dist/viewer/`: the viewer;
  - `node_modules/`: the three packages that cannot be bundled — `@napi-rs/canvas` and
    `@resvg/resvg-js` (native: text measurement and rasters) and `jsdom` (it reads files of its own) —
    with their dependencies, copied from the build's `npm ci`, so at the lockfile's versions.
- **Nothing installed at start:** no package is installed when the container starts. The document
  tools grew the image from 232 MB to 313 MB, most of it the canvas binary.
- **Rebuilding internally:** the image can be rebuilt from the repository, for a mirror registry:

  ```bash
  docker build -f openwebui/Dockerfile -t pi-outpost-openwebui .
  ```
- **Logging:** the server logs its start-up line and nothing else, no request content.

## One code base, two hosts

The server is not a second implementation. It is a thin adapter around the code
pi-outpost already uses:

```mermaid
flowchart TB
  subgraph shared["Shared code (one copy)"]
    C["shared/<br/>structured-exchange contract,<br/>schemas, validation, limits,<br/>timeline layout and comparison"]
    O["office/<br/>Word and PowerPoint builders,<br/>Mermaid without a browser"]
    UIV["ui/ TimelineView and StructuredExchangeDocument<br/>the timeline, graphs, sequences, tables"]
  end
  subgraph po["pi-outpost"]
    PT["pi tools<br/>workspace files, sandbox"]
    PUI["pi-outpost web app"]
  end
  subgraph ow["pi-outpost server for Open WebUI"]
    R["HTTP routes, trust,<br/>per-user store, targeted updates,<br/>show_structure (stateless)"]
    E["embed viewer<br/>(bundles both views)"]
  end
  C --> PT
  C --> R
  O --> PT
  O --> R
  UIV --> PUI
  UIV --> E
```

- **Shared, for both hosts:**
  - **the contract:** what a valid document is, of every kind, the diagnostics, and the limits;
  - **the drawing:** layouts, viewpoints, the proposal view, exports, the timeline's scales and
    comparison;
  - **the documents:** the Word and PowerPoint builders, the same ones pi-outpost's `docx_create` and
    `pptx_create` write with.

  A change to a drawing or to the validation reaches both hosts at the next release.
- **The guidance:** the structured-exchange skill's reference pages are one source for both hosts.
  pi-outpost's agent reads them as files. The server serves them through
  `read_structure_guide`, less the passages marked `<!-- only: pi-outpost -->`.
- **The adapter's own:**
  - the trust boundary;
  - per-user storage with revisions;
  - the targeted update operations;
  - the tool descriptions written for Open WebUI's models.
