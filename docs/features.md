# Features and workspace

[Home](../README.md) · [How-to](how-to.md)

- [What you get](#what-you-get)
- [Integrated Terminal](#integrated-terminal)
- [Work Plans](#work-plans)
- [Workspace Outcome](#workspace-outcome)

## What you get

### The conversation

- Streaming answers in markdown, with coloured code that names its language, mermaid diagrams, math,
  inline images and clickable workspace file links. A diagram too wide to read in the column
  is drawn down the page instead, whichever direction its source asked for, and says so — one
  click puts it back. Mermaid controls stay visible below the picture, including an SVG
  download for documents. In the full-size view, export actions stay at the bottom left
  while the diagram scrolls
- The agent can draw an **interactive page** in the conversation: a chart to hover, a simulation with
  sliders, an explanation to try. Ask for one ("show me, with a slider, how…"), or let it offer one.
  It follows the light or dark theme; you can enlarge it, download it as one `.html` file that works
  alone, and read its source. If its script fails, the error is shown under it with a button that
  prepares the request for a correction. Formulas in its text (`$…$`) are drawn. Nothing is written in your project, and a reopened
  conversation draws the page again. The page has no network and cannot read the application; only
  WebRTC, which browsers let no page policy forbid, is removed rather than blocked. Its source stays in the
  model's context, and small models may write pages that do not work. An
  exported conversation names the page and holds its source, without drawing it
- The model's reasoning is in sight, formatted, while it is written, then folds into one line: how
  long it lasted and its last sentence, in the model's words. A click unfolds or folds it. The
  duration is shown only by a page that saw the reasoning being written, not after a reload
- While the agent works, the time the turn has lasted. Once it is done, one row counts the files its
  tools wrote — with the lines added and removed when all were edited in place — and unfolds into
  links to each file and to [its earlier versions](how-to.md#get-back-what-a-file-held-before). A file
  that only a command changed is not listed; the row says when that may be so
- Sections an extension appends to an answer render as real markup — a `<details>` block of
  sources folds away, and its classes reach a host page's CSS. Reply text is untrusted whoever
  wrote it, so all of it is filtered first: scripts, event handlers, `javascript:` links, styles,
  frames and forms never reach the page
- Tool cards with live output and, for tools that report it, a progress bar. Two or more finished
  steps in a row share one line — how many, how long, which tools, how many failed — and a click
  unfolds them. An edit, a picture or a figure keeps its own card; so does a call that
  runs for more than two seconds, while it runs. **Choose what is
  shown**, in the header's menu, shows every step and reasoning unfolded instead, or hides tool calls altogether,
  and the preference sticks
- A map of the conversation in its left margin, when the window is wide enough: one mark per message
  of yours, those on screen highlighted. Point at one to read it, click to go to it
- Results rendered by what they are, not by which tool produced them: a `git diff` becomes
  per-file diffs with `open` and `history` beside each path, a search becomes hits grouped
  by file, an edit becomes the diff it applied — the raw output always one keystroke away
- Steer the agent while it works, and abort. A message sent mid-turn waits below the turn,
  marked as queued, until the agent reads it at the end of its current step: until then the
  usual ✎ rewrites it and ✕ takes it out, and "send now" sends the queue at once — after a stop,
  or mid-turn by stopping the current step (completed work is kept). Once read, it joins the
  conversation where the agent read it
- Ask a side question while the agent works: `/btw where are you at?` is answered from the
  conversation so far, in a side note above the composer, without interrupting the turn, reaching
  the agent or entering the conversation. Another `/btw` can follow up on it; × closes the note
  and forgets the side questions
- See what an extension's sub-agents are doing, and read their conversation as it goes
  ([Sub-agents](#sub-agents))
- A model list with a search field, for providers that offer hundreds of models, and favorites at the top. See
  [the guide](how-to.md#find-a-model-in-a-long-list)
- Model and thinking-level selectors; tokens and price per turn, plus a session-analysis
  panel — cost across turns, tool calls ranked by output size or failure, every row jumping
  back to the message that produced it
- Sessions: list, resume, rename, delete, and full-text search across saved transcripts
- Conversation tree: edit a past message to re-ask it; the old exchange stays reachable as a
  branch you can navigate back to
- Slash commands (`/`) and file mentions (`@`) with autocompletion — a command's arguments too,
  when its extension completes them (`/mcp reconnect <server>`) — and a button back to the
  latest message when you have scrolled up
- Shell commands typed with `!` (or `!!`, kept out of the model's context), as in pi's terminal:
  run as the terminal runs its shell when the terminal is on (unconfined, or through
  `terminal.sandbox`), in the agent's own shell when it is off, and recorded in the conversation
  ([how-to](how-to.md#run-a-shell-command-yourself))
- Read the whole conversation back: when the context window fills, the agent compacts the
  exchange and carries on from a summary — the transcript says where that happened, and
  **Load earlier messages** brings back what it removed, from the session's own record, without
  moving the message you were reading. Recovered messages are read-only: their turns are no
  longer in the model's context, so they cannot be edited or forked from until you navigate
  back to them in the conversation tree
- Take the conversation away: **↓ html** saves the whole exchange — everything above the
  compaction point included — as one self-contained HTML file. It opens with no network, no
  application and no JavaScript: images and diagrams travel inside it, equations as MathML,
  tool calls and the agent's reasoning as sections you unfold. Either the file holds the whole conversation or there is no
  file; nothing is written into the workspace
- Attachments: drop or paste images and text files into the composer. A PDF, `.docx`,
  `.xlsx` or `.pptx` is uploaded into the workspace and attached as a **path**, so the agent
  reads it with its extraction tools instead of the prompt carrying its content. A file up to 512 MB
  (`uploads.maxBytes`) is copied in this way

### The workspace

- [Several projects open at once](configuration.md#projects), each with its own agent, sandbox, sessions and
  history — switch between them while work continues in the ones you are not watching, and
  get a system notification when a project, the open one included, needs an answer or is ready for
  review while you are not looking at it (turn it on in **Settings → Notifications**)
- [The agent opens the pages it builds](how-to.md#let-the-agent-test-the-page-it-builds), an HTML file or a development
  server on this machine, in an Edge or Chrome you already have. You accept each address, watch it click and type beside the
  conversation, and can take the page over: it is told what you did. The page reaches nothing else, internet included
- Double-click a file the viewer cannot show (Word, Excel, a CAD part, an archive) and it opens in the program your
  machine associates with it. Only when the browser runs on the server's own machine, and never for a file that is itself a
  program or a script: the file's menu has **Open with associated app** for that
- Import files by dropping them on a writable folder in the file tree, or on its **Workspace root**
  target. Files are copied there without being attached to the conversation. The tree shows progress,
  saved paths and individual errors; existing files are kept and duplicate names get a numeric suffix.
  Each file is limited to 512 MB (`uploads.maxBytes`); it is streamed to disk, never held in memory.
  Drop files rather than folders; read-only destinations refuse imports.
- File browser: lazy-loaded tree, syntax-highlighted viewer, Markdown rendering, and a code
  editor (CodeMirror) that saves inside the writable zone — line numbers, syntax colours,
  brackets closed and matched, Tab / Shift+Tab, several cursors (Ctrl+D, Alt-click), Alt+arrows
  to move lines, Ctrl+/ to comment, folding; Ctrl+S (Cmd+S) saves and stays in the editor, and a
  CRLF file is saved with CRLF. A file's source, when read rather than edited, is shown in the same
  editor, read-only. Click a file row to select it; double-click, Enter or a touch tap opens it.
  Opening a second file shows the open files as tabs above the viewer; each tab keeps its unsaved
  edits, undo history and caret, and closing one with unsaved edits asks first.
  Anything outside the writable zone is dimmed.
  Ctrl+F (Cmd+F) finds text in the open file — source, rendered Markdown, or a live edit
- Every file and folder in the tree has one actions menu — the **⋯** at the end of its row, or a
  right-click: open, show the diff, create a **New file…** or a **New folder…** inside a folder
  (the root has **+ file** and **+ folder** above the tree), open with the system's own application, show it in Finder,
  Explorer or the Linux file manager; reference it in the prompt; **Download** it to the machine
  your browser runs on (a folder as a `.zip`), which is how you take a file off a remote server;
  copy its relative or absolute path; rename (F2), move to another folder, delete (Del). Folders take every action a file does; the
  writable root itself cannot be renamed, moved or deleted. Each item carries the symbol of its
  action (↗ open with app, ⌂ show, @ reference, ⤓ download, ✎ rename, → move, × delete). Besides
  the **⋯**, a row keeps only the git badge (click it for the diff) and its **@**: shown on hover,
  lit while the entry is referenced, one click to reference or drop it.
- Select several entries with Shift-click (a range) or Ctrl/Cmd-click (one at a time), Escape to
  clear: a bar above the tree counts them and holds what you can do with all of them — as does
  the menu of any selected row. It deletes them with one confirmation, moves them (drag one onto a folder, or
  **Move to…** and pick the folder), downloads them as one `.zip`, or references them all. A
  deleted folder goes with everything in it. An archive is limited to 65 535 entries and 4 GiB,
  and leaves out — and says so — anything that leads outside the workspace.
- A move, a rename or a deletion made from the tree can be undone: **Undo** in the notice that
  follows it, or Ctrl+Z (Cmd+Z), until the next change. A deletion is kept in pi-outpost's own
  trash, outside the project and out of the agent's reach, so it can be restored; the trash is
  emptied when the server restarts and of anything older than a day.
- **Versions**: what a file held before the agent, a command or you replaced it is kept, with or without
  git and for any type of file. **↶ versions** in the viewer, or **Versions…** in the tree's menu, lists
  them: compare a text with the file as it is now, download, or restore. See
  [Get back what a file held before](how-to.md#get-back-what-a-file-held-before)
- **Search in files** (the magnifying glass in the Files header) finds text across the project:
  case-insensitive, literal, in text files and in the text layer of PDFs. Each hit shows its line
  or PDF page with an excerpt; clicking it opens the file there with the match highlighted. See
  [Search the project's files](how-to.md#search-the-projects-files).
- Opening a file only previews it; it does not attach it to your next message. Use the
  file tree’s **Reference in prompt**, an `@` mention, or **Attach files** to add context explicitly.
- HTML files open rendered, as Markdown does: the page's scripts run, and its stylesheets,
  pictures and scripts next to it in the workspace are loaded. A relative link opens that file
  in the viewer, an absolute one a new tab. The page is drawn in a sandboxed frame with an
  opaque origin, so it reaches neither the application, its access token nor the server
- Word export: any text file open in the viewer downloads as a real `.docx` — except a
  structured-exchange document, whose toolbar exports what it draws instead: a graph, sequence or
  timeline as SVG, a table as a Word table and an Excel workbook. Markdown becomes
  Word's own structure — headings as chapter levels (navigation pane, table of contents), lists,
  tables, hyperlinks — LaTeX becomes native Word
  equations you can edit in the equation editor, and mermaid diagrams travel as vector images
  that stay sharp, with a raster behind them for readers that do not draw SVG. A figure the
  document references — beside it, below it or above it — is carried as a picture under the same
  rule; one that cannot be read keeps its alt text, and an image referenced by an absolute URL is
  never fetched. Any other text
  file exports as monospaced lines. It is a download, so a read-only file offers it too, and
  the writer is fetched only when you first use it. With a Word template configured
  (`docx.template`), a second button writes the same document into the template — its styles,
  heading numbering, page setup, header and footer; if the template cannot be used, that button
  says why and the plain export still works
- A file viewer can cover the conversation or sit beside it when the window has room. Switching
  layouts keeps the same editor and its unsaved draft; at narrow widths it returns to the overlay.
  When covering the conversation, its status strip shows whether the agent is replying, needs you,
  or has finished, and lets you reveal the conversation while keeping the file open. The bar
  above the revealed conversation goes back to the file, puts it beside the conversation, or,
  with its ✕, closes every open file and stays in the conversation.
- Within the file viewer, **Split view** shows a Markdown, HTML, draw.io, BPMN or structured document
  beside its editor, following what you type rather than what was last saved
- Posters: a `.poster.html` file — a poster, a worksheet or a slide the agent writes in HTML,
  guided by the bundled `posters` skill — opens in the poster editor. Double-click a text to
  correct it (it rewraps), drag a pictogram, change colours, fonts and sizes in **Format**, undo,
  zoom and fit. **Insert ▾** adds your own pictures (also by double-clicking an empty frame the
  agent laid out, or by dropping a file on the page), text boxes and shapes; text and pictures
  copied elsewhere can also be pasted, Word text keeping its font and emphasis; pictures are shrunk
  to 1200 px and kept inside the file, and the agent reads each one as a short marker
  (`poster-picture:1`) that it keeps when it edits the poster; with a model that reads images,
  `poster_pictures` lets it look at them. Attach pictures to your message and ask for them in a
  poster, new or finished: the agent saves those it uses beside the poster (`attached_pictures`)
  and places them; open the poster and save it to keep them in the file. A picture you attach for
  any other reason is not copied into the project. The agent checks each poster it writes with `poster_check` —
  a page the editor would not open, pictures pointing at a file or the web (a poster fetches
  nothing: a diagram or picture of the project goes in a frame naming it), what the editor removes,
  frames naming a file or page that does not exist — since it cannot see the poster.
  Double-click a draw.io diagram in the poster to touch it up over the poster, or to open it in
  draw.io desktop: back on the poster, every picture of that page shows it as saved. **💾** saves back to the file, refused if it changed on disk meanwhile, and the
  viewer asks before dropping unsaved touch-ups. **💾 Save** is disabled until you make a change.
  **Export ▾** makes a **PDF** the size of the poster, to print or send, a **Word** page with
  margins, a 16:9 **PowerPoint** slide — each with the poster as a picture at print resolution —
  or the **web page** itself, whose texts are still text. The editor runs under its own Content-Security-Policy: a poster's scripts and
  remote images do not run or load. The same editor is the Claude Desktop extension's
  ([docs/claude-desktop.md](claude-desktop.md)).
- draw.io diagrams: a `.drawio` file opens drawn, by draw.io's own viewer, with every page and zoom,
  offline — it runs in a sandboxed frame allowed no connection at all, so a diagram's remote images
  or fonts are simply not fetched. A reply or Markdown file that references one as a picture
  (`![overview](./diagrams/overview.drawio)`) draws it inline too, with the controls
  every diagram has — ⤢ enlarge, ⤓ download SVG (the page shown), ⤓ download .drawio, ↗ open.
  In Markdown files, paths are relative to the document's directory: `![structure](document.drawio)`
  draws a diagram beside the document, in rendered or split mode. The drawing follows the saved
  diagram without reloading its viewer when the surrounding text or find controls change.
  **✎ touch up**, in the file viewer and at full size, makes it editable in place: move and resize
  boxes, drag a wire's end to another box or draw a new one from a box's connection points,
  retype a label, delete, undo (⌘/Ctrl+Z), add pictures (paste one, drop files on the diagram, or
  **insert picture**: each is scaled down and kept inside the file), copy, cut, paste and duplicate
  (⌘/Ctrl+D) shapes, from draw.io or another diagram too, **send to back** or **bring to front**,
  choose how wires are drawn (straight, orthogonal or
  curved: the selected ones, or every wire of the page when none is selected, and new ones, which
  start in the style most of the page's wires have), remove the bends of those wires, or one bend
  with a click on its handle then Delete — then save, which rewrites only the page shown and is
  refused if the file changed on disk meanwhile; Escape leaves, asking first about unsaved
  touch-ups. **Open in draw.io** hands the file to the application associated with it (draw.io
  desktop) for anything more, and the view follows the saved file. The agent writes `.drawio`
  files with its file tools, guided by the bundled `drawio` skill, checks them with
  `drawio_check` — dangling connectors, duplicate ids, missing parents, unusable geometry,
  overlapping labelled shapes, connectors running through boxes or their own ends, connector
  labels on boxes, on other labels or across connectors, connectors carrying different data on
  one point of a shape or along the same line, ends facing away from each other, detours,
  needless bends left by waypoints, with the wires routed as draw.io's viewer routes them —
  since it cannot see the drawing, and shows the result in its
  reply. In a conversation exported to HTML or Word, a diagram is a link to its file
- Arranging diagrams: the agent need not compute coordinates. `diagram_arrange` rewrites the
  layout of a `.drawio` or `.bpmn` file in place: it repairs where connectors meet shapes,
  places the shapes again as a flow when serious defects remain, and draws a BPMN process that
  has no diagram yet. Labels, styles, ids and the process itself are kept, and the file is
  written only when it ends up with fewer defects. It does not place shapes inside containers,
  nor BPMN diagrams with pools, lanes or groups; their connectors are still repaired
- BPMN 2.0 diagrams: a `.bpmn` file opens drawn by `bpmn-js`, in rendered, split or
  source mode. Split mode redraws the draft, and a saved file replaces the drawing without
  leaving an older import on screen. A reply that references the workspace file as a picture
  (`![order](./diagrams/order.bpmn)`) draws it inline, with ⤢ enlarge, ⤓ download SVG,
  ⤓ download .bpmn and ↗ open. A missing or unreadable file names the path and the problem.
  **✎ touch up**, in the file viewer and at full size, is a complete editor with the bar of the
  draw.io touch-up: save, undo, redo, **remove bends** and done, with the same Escape. The palette
  adds events, steps, gateways, sub-processes, data, groups and pools; a selected shape offers the
  next step, the wrench that changes its type, lanes for a pool, an arrow to another shape and
  delete. Shapes move and resize, arrows are bent and re-attached, a double-click retypes a name,
  and Ctrl+C, Ctrl+V and Ctrl+F copy, paste and search. **Details**, at the top right, holds what
  the drawing does not show: documentation, the condition of a flow, when a timer fires, the name
  of a message, signal, error or escalation, and, with nothing selected, the process's name.
  Drawing, palette and menus follow the light or dark theme; a downloaded SVG keeps the file's colours.
  Without a touch-up, a click on a step shows the same details, to read.
  A link to `order.bpmn#Task_Review`, as a row of a structured table can carry, opens the diagram on
  that step, with its details, and a touch-up begins with it selected; a step that is gone is said so.
  An empty `.bpmn` file starts from a start event. Deleting a step that stood
  alone between two others joins them. Saving changes only what was touched, comments included,
  also in a file written by another BPMN tool, and is refused if the file changed on disk
  meanwhile; when something could not be kept because the file had to be written anew, the bar
  says so. A file with a part that cannot be read is drawn without it, and the viewer names it. Properties specific to one process engine are
  kept but not edited here.
  Labels remain text, and displaying a diagram makes no request to a host named by its content.
  The agent writes both the process semantics and the `BPMNDiagram` display layout with the
  bundled `bpmn` skill, then runs `bpmn_check`: malformed XML, duplicate ids, unresolved flow
  or DI references, undeclared XML prefixes, missing shapes, edges, bounds or waypoints, shapes
  that overlap or touch and arrows detached from or running across their shapes are errors to fix before the
  checked file is shown in the reply. Constant conditions and unnamed gateway branches are
  warnings. The check does not judge whether the process itself is right. HTML and Word exports carry a link to the `.bpmn` file,
  not a broken picture.
- Git: uncommitted-change badges in the tree, per-file diffs, a change gutter in the editor
  (what changed since HEAD beside each line, as you type; a click shows what was there and,
  while editing, reverts that change into the draft), plus a colored overview beside the
  scrollbar to locate changes throughout the file and jump to one with a click. The commit log is drawn as a metro map
  (the checked-out line and every local branch, with merges, branch names and tags) where a
  click opens the commit, and
  a per-file history graph (renames followed) that diffs any two revisions, working tree
  included. A directory of independently versioned projects works too — each child
  repository answers for its own files. See [Git](configuration.md#git)
- PDF in the viewer (pages, zoom, keyboard paging, Ctrl+F search across the whole document), scans
  in JBIG2, fax and JPEG 2000 encodings included;
  the agent reads its text and tables through `pdf_extract` — no shell, no external binary. A page
  with no text layer is not a dead end: the images it draws are named and can be returned at the
  resolution the file holds, so a scan is readable by looking at it, and `pdf_render` draws a page
  that carries neither text nor an image. On Windows, a page with no text layer is read by Windows'
  built-in OCR engine, on the machine, and its text comes back marked as OCR output, with the
  page's images still named ([`pdf.ocr`](configuration.md#documents)); elsewhere there is no OCR.
  A reviewed PDF's comments — notes, highlights, suggested deletions and insertions, replies and
  review states — come back after each page's content, with their author, date and the text they mark
- Office documents: `docx_extract`, `xlsx_extract` and `pptx_extract` give the agent Word
  text and tables, one markdown table per spreadsheet sheet, and slide structure with
  speaker notes. Every picture is named where it sits, with its format, size and the alt text the
  document declares, and its bytes come back on request — so a report's chart is never simply
  missing from what the agent read. Text a document crosses out comes back as `~~struck through~~` rather than
  as live content — in a `.docx` from the run's own formatting, in a PDF from the strike the
  page draws over the glyphs. A Word document's tracked changes and comments are hidden by
  default — the agent reads the accepted text, told how many changes it holds — and
  `review: true` shows them for an impact analysis: insertions, deletions and moves marked
  where they sit, comments on the text they are about, each listed with its author, date and
  section. Two versions revised without tracked changes are compared by `docx_compare`, on
  Windows: desktop Word compares them (formatting ignored, comments kept), and its result comes
  back in the same review reading, opened by a line saying the authors and dates are the
  comparison's. Elsewhere it is not offered; Word's Review → Compare, then `docx_extract` with
  `review: true` on the result, does the same by hand. Each extractor takes an `output_path`, to write the whole document to a
  file instead of spending the context on it twice. The extractors are described to
  the agent only once a document of that kind is named in the conversation — their schemas
  are a quarter of a session's prompt floor, and most sessions never open one. Named and never
  called, an extractor goes again when the turn ends; named and used, it stays through the
  work around that document and is forgotten after five quiet turns. Naming the document
  again brings it back, and the agent can load one by itself with `tool_search` — for a
  file it found on its own, say. Resuming an embedded conversation restores recently used
  tools with the same inactivity counts; an explicit call to a remembered deferred tool —
  pi-outpost's or one another extension registers deferred — reactivates it even after its
  schema has expired
- Email dropped on the composer: an Outlook `.msg`, or a `.eml`/`.emlx` from macOS Mail, Gmail or
  any webmail, is copied into the workspace and read by `mail_extract` — subject, sender,
  recipients, date, the body as markdown, and an inventory of its attachments. Ask for the
  attachments and it writes them into a directory beside the message, so the deck, the contract or
  the report it carried is read by `pptx_extract`, `docx_extract`, `xlsx_extract` or `pdf_extract`
  at a path, and the reader for what was written is offered to the agent there and then. A message
  is content someone else wrote, so every extraction says so before the body, nothing in it is
  fetched or executed, and an attachment's file name is never used as a path as it stands. An
  encrypted message says it is encrypted rather than returning its ciphertext; a signed one is read
  from the signed content and reported as unverified. Dragging a message straight out of the
  Outlook app may hand the browser nothing at all, depending on its version — drag it to a folder
  first, or use the composer's attach button. macOS Mail gives a `.eml` and is unaffected
- PowerPoint decks from a template: `pptx_layouts` lists a `.potx`/`.pptx` template's layouts,
  `pptx_create` builds a deck into them — titles, bullets, PNG/JPEG/GIF/SVG pictures, native
  tables and editable column, bar, line and pie charts, written into the layouts' placeholders so
  the template's fonts, table style and colours apply — `pptx_update` replaces, inserts, deletes
  or moves slides of an existing deck and leaves every other slide exactly as it was, and
  `pptx_render` has **PowerPoint (on Windows)**, LibreOffice or ONLYOFFICE draw it, returning a
  picture of every slide and the text that ran off one. The bundled `pptx-from-template` skill
  makes the agent render and fix its deck before handing it over. See
  [Make a PowerPoint deck from a template](how-to.md#make-a-powerpoint-deck-from-a-template)
- Word documents from a template: `docx_styles` says which of a `.dotx`/`.docx` template's styles
  the content will wear, `docx_create` writes Markdown into the template — its heading styles and
  numbering, lists, tables, pictures, native equations, cover page and table of contents on
  request — `docx_update` changes an existing document section by section, **as tracked
  changes** by default, leaving everything else byte for byte as it was, `docx_restyle` brings an
  existing document into a template — its styles, theme and heading numbering, with the fonts,
  sizes and colours set by hand removed as tracked changes — and `docx_render` has
  **Word (on Windows)**, LibreOffice or ONLYOFFICE draw it, returning the pages, the chapters as
  Word sees them and any text that reached no page. The bundled `docx-from-template` skill teaches
  the loop. See [Write a Word document from a template](how-to.md#write-a-word-document-from-a-template)
- Structured results: a tool can hand back **data** — a graph, a sequence, a table, or a
  planning timeline with milestones, Gantt dependencies and a *Today* line, read by week, month,
  quarter or fitted to the screen, which the agent can compare with an earlier version of the plan — and the
  interface draws it, with an approval gate when the document names a `target`. Files that
  declare the schema open as the diagram they describe, and any graph, sequence or timeline
  exports as a self-contained SVG. A graph with too many boxes to read across is laid out down the page,
  and the reader can turn it either way. A graph's relationships run in straight horizontal and
  vertical segments, routed the way draw.io routes them and tidied by the same wire rules
  `drawio_check` applies. Its layout is kept in a versionable `<document>.arrangement.json` beside the
  document: a box dragged by the reader, a touch-up in draw.io ("arrange in draw.io") and the places
  the agent's figure computes are all kept there. A revised document therefore keeps its layout,
  and only what is new is placed. A graph may name the readings it is made for as
  viewpoints — power, control, safety — which a reader selects and the agent writes one figure
  for. A project can hold the agent's documents to its own data model — kinds, attributes,
  enumeration values, the kinds each relationship joins — declared in local profile files, and
  review them against rules written on top of it; the agent shows those rules back as a register
  and as one small pattern per rule. See [`docs/structured-exchange.md`](structured-exchange.md)
  and [`docs/structured-exchange-project-setup.md`](structured-exchange-project-setup.md)
- [Work Plans](#work-plans): for non-trivial work the agent keeps an explicit hierarchy of
  objectives, dependencies and verification state beside the conversation
- [Workspace Outcome](#workspace-outcome): review plan progress, recorded verification, and
  changed files from one deterministic workspace view

### On a phone

Below 768 px wide, the standalone interface shows one thing at a time:

- The header names the session and the project, and says what the agent is doing: **Working…**,
  **Waiting for you**, **Ready** or **Not connected**. Tap it to switch projects
- The bar at the bottom opens **Chat**, **Files**, **Sessions**, **Plan** and, when the server enables
  it, **Terminal**. **Plan** holds the plan, its checks and the changed files. A mark on Chat says the agent waits for an answer while you read something else
- Files, commits and the session analysis open full screen. The phone's back gesture
  closes what is on top, one at a time; a file with unsaved edits keeps them
- **⋯** holds the rest: new session, commits, conversation tree, what is shown, export, theme, settings
- The shell's lock opens what its confinement check found, and the project's sandbox rules
- On a touch screen, Enter starts a new line and the send button sends
- The page of the agent's browser waits behind a line above the message box. On it a tap clicks, a drag scrolls,
  a long press right-clicks, and **⌨** opens the keyboard
- The terminal adds the keys a phone keyboard lacks: Escape, Tab, Control and the arrows

The [embedded widget](integrations.md) and wider screens keep their layout. To open the interface
there, see [Connect a phone](how-to.md#connect-a-phone).

### Setting it up and shipping it

- First run in the browser asks for credentials instead of failing cryptically: sign in when
  the provider supports it, paste an API key, or declare your own OpenAI-compatible endpoint
- [Settings from the browser](configuration.md#settings-from-the-browser): sandbox permissions and roots,
  skill and extension directories — persisted to your configuration file, no restart; [pi
  packages](deployment.md#staying-up-to-date) added, updated and removed from Settings
- A sandbox that decides what the agent can read, write and run, per project
- [Connect a phone](how-to.md#connect-a-phone) by scanning a QR code, over your private Tailscale network
  or your own HTTPS address; each device can be removed on its own
- [Installable as an app](deployment.md#installing-it-as-an-app), and downloadable as a compiled program
  with no Node.js needed
- [Embeddable widget](integrations.md#embedding) (`@pi-outpost/embed`) with its own workspace policy
- Extension "Custom UI" support: dialogs, notifications, status badges, widgets, editor
  prefill
- Two agent runtimes behind the same interface: the bundled pi SDK, or a supervised
  `pi --mode rpc` child process

## Integrated Terminal

Pi Outpost provides an interactive pseudo-terminal (PTY) directly in the browser. It is on by default: it is your own shell, unconfined unless `terminal.sandbox` names a runner. Turn it off with `--no-terminal`, `PI_OUTPOST_TERMINAL=0` or `"terminal": { "enabled": false }` in the configuration file, and keep it as configured with `sandboxLocks.terminal`.

- **Full PTY multiplexing**: Real interactive login shells (`bash`, `zsh`, `powershell`) with 24-bit ANSI color and xterm.js emulation over the existing authenticated WebSocket connection.
- **Multi-Tab with inline renaming**: Create tabs (`+`), close them (`✕`), and double-click on any tab title to rename it.
- **Background minimization**: Press `Ctrl+\`` (or `Cmd+\``) or click the terminal button in the header to minimize the panel without interrupting active builds, commands, or logs.
- **1-Click Workspace Repointing**: The terminal detects current working directory (`pwd`) in real time (supporting OSC 7). Clicking `📁 <dir> → open as project` repositions the AI agent, file browser, and git view to that subdirectory.

The terminal runs on [`node-pty`](https://github.com/microsoft/node-pty), an optional
native dependency. It comes prebuilt for macOS, Windows, and Linux x64 and arm64 with glibc 2.28
or later, WSL included. **Elsewhere on Linux it is compiled at install time**: Alpine, an older
system, another processor. Because it is optional, a failure is silent: Pi Outpost installs and
runs, and only the terminal is missing. Install a toolchain, then ask for the compilation:

```bash
sudo apt install -y build-essential python3   # Debian, Ubuntu
npm_config_build_from_source=true npm install -g --allow-scripts=node-pty,koffi pi-outpost
```

With npm 12, the explicit script permissions build the terminal binding and native
sandbox FFI. The repository policy does not apply to global installs or `npx`. With
the terminal enabled, startup and `pi-outpost doctor` report a missing binding. An executable
needs [the files that come beside it](sea-packaging.md#what-an-executable-needs-beside-it): alone, it
has no terminal.


When the server cannot start — a port already taken, an unreadable directory, a bad
configuration — it says which of those it was in a sentence, not a stack trace. A window
launched from a file manager, which would otherwise close with the process and take the
message with it, waits for a keypress first.

## Work Plans

The Work Plan belongs to the agent. For non-trivial work it is its explicit working state: a
persistent hierarchy used to decompose objectives, track execution and dependencies, record
resources and blockers, and reconcile verification before declaring the work complete. It is
not a second activity log, and trivial exchanges need no plan.

Tasks use five states: `todo`, `in_progress`, `blocked`, `needs_review` and `done`. A blocked
or review state can carry a reason, and tasks can link to resources; workspace resources open
directly in the file viewer. The panel is read-only for now, so the conversation stays your
control surface while the agent owns the plan through its `work_plan` tool.
The **Plan** button in the header shows its progress, lists its tasks on hover, and opens or
closes the panel. On a phone, the panel is the **Plan** tab.

The agent sees that tool in two halves. `work_plan` — creating a plan, adding, updating,
moving and removing tasks — is always there. `work_plan_extended`, which sets a task's
dependencies, resources and verification evidence or replaces the plan wholesale, appears
only once the session has a plan: every one of those operations acts on a task that must
already exist, and their schemas are the expensive half to send on turns that never use
them. It goes again after five turns in which nothing touched the plan — so a plan opened
in the morning stops charging for the afternoon that moved on to something else — and any
later `work_plan` call brings it straight back, as does `tool_search`. A supervised `pi --mode rpc` child gets
both at all times, having no way to change its published toolset.

When a non-empty plan contains at least one `needs_review` task and every other task is either
`needs_review` or `done`, the project becomes **ready for review** in the project selector.
This is derived from the persisted plan, not from a turn or tool merely ending. Opening or
switching to the project does not clear it: tell the agent what you accept or what must change.
Accepted review tasks move to `done`; meaningful resumed work moves the relevant task back to
an active state, so the project stops being ready until it reaches the review boundary again.

Tasks can also carry agent-owned verification or supporting evidence. Each generic record has
an `id`, a free-form `type`, a `result` (`passed`, `failed`, `inconclusive` or
`informational`), and at least a concise `summary` or a resource `reference`. The agent replaces
one task's complete evidence collection with `set_evidence`, preserving older failures when it
wants to append another result:

```json
{"action":"set_evidence","taskId":"build","evidence":[{"id":"tests","type":"test","result":"passed","summary":"Focused tests passed"},{"id":"probe","type":"external-check","result":"failed","summary":"External probe failed"}]}
```

Evidence and status are deliberately independent: evidence never completes or blocks a task,
and marking a task `done` never fabricates evidence. Pi Outpost does not automatically turn tool
activity or conversation claims into evidence; agents record evidence explicitly through the
structured tool.

Each plan is stored beside its session file. It is restored on reconnect and session resume,
replaced when the active session changes, copied when a conversation is forked, and
independent thereafter. Compaction summarizes conversational context only: it never alters
the plan or its evidence. Existing version-1 plans and task inputs without evidence remain valid
and normalize to empty evidence collections. Sessions created before Work Plans open without a
panel.

## Sub-agents

An extension can hand work to agents of its own: `@gotgenes/pi-subagents`, `@tintinweb/pi-subagents`, or
`pi-subagents`. While any is at work, a strip above the message box names each one
with what it was asked, the call it is on, how many it has made, the size of its context and how long it
has run. Those running in the background are there too.

Click one to open its conversation beside yours: its prompt, its tool calls with their output, and its
reply as it is written. It is there to be read. Steering a sub-agent goes through the
extension, or through the agent that started it.

**Stop**, on its row or in its conversation, interrupts one at once, with the command it is running. What it
has already changed stays. The agent that started it is told that you stopped it, and may decide to start
another: to stop everything, stop the agent too.

The notice `@gotgenes/pi-subagents` posts when a background one ends has an **Open conversation**
button, in the place of the path of its transcript. The path is in the notice's details (▸).

Finished sub-agents fold into the strip's count; **Show finished** lists the last twenty, still readable.
They are held in memory: a new session, or a restart of the server, starts without them.

They are not shown when the agent itself runs over [RPC](configuration.md#agent-runtimes). How they are
confined, and which are not, is in [Sandboxing](sandboxing.md#sub-agents).

## Workspace Outcome

Below the plan's tasks, the same panel reviews what came of them: the recorded checks, then the
changed files. The **Plan** button opens it even for a session without a Work Plan. It turns amber when
the project is ready for review. The view is assembled directly from
structured state already owned by Pi Outpost: current Work Plan tasks, their recorded evidence,
and current git working-tree status across every repository in the workspace. Opening or
refreshing it does not ask a model to write a summary and does not approve the work.

Plan progress and verification are deliberately separate. Tasks keep their exact status and
reason. Verification is conservative: any failed evidence yields **failed**; otherwise any
inconclusive evidence yields **inconclusive**; otherwise passing evidence yields **passed**.
Informational evidence remains visible but does not prove verification, and no evidence is shown
as **not recorded**. A completed task is therefore not automatically a verified task.

Changed files retain their repository, workspace-relative path, and git state. A clean
repository, no repository, a partially unavailable repository set, and globally unavailable git
status are distinct states—none is presented as successful completion. Select a task to see its
details, or a changed file to open the existing confined file/diff viewer. Safe
HTTP(S) evidence links open externally; unsupported references remain readable text without a
dead control.

Outcome data never crosses workspace boundaries. Refreshes are correlated with the current
workspace and session, so an older response is discarded after a project or session switch, and a
result already on screen is dropped rather than carried into the next one. Switching project
shows the plan of the project now bound, or closes the panel when it has none. A
panel left open across a dropped connection is asked for again once the connection is back.
Every request is answered: a composition that fails says why in the panel, and one the server
never answers is given up on, so **Refresh** always works rather than being disarmed by a request
that stayed outstanding. The
section contract is extensible: future structured sources can add sections without changing the
existing plan, verification, or changed-file sections.
