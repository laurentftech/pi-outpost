# Changelog

What changed in each release of pi-outpost, newest first. This file ships inside the
package and the executables: after an update, the app shows the sections between the
version you had and the one you run now, without going online.

Releases before 0.41.0 are described on
[GitHub Releases](https://github.com/laurentftech/pi-outpost/releases).

## [0.95.0] - 2027-01-02

### Security

- **The native program could run code of the project it is started in, outside the sandbox.** Started from a project, it loaded the packages `bufferutil`, and on Windows `koffi`, from that project's `node_modules`, if they were there. An agent misled by a file it reads could write one, and a project received from someone could bring one. Every native version from 0.90.0 to 0.94.0 is affected, on Windows and Linux, and probably on macOS: update. The `pi-outpost` package, which runs on Node, is not. ([GHSA-9pm2-hrqx-8rcr](https://github.com/laurentftech/pi-outpost/security/advisories/GHSA-9pm2-hrqx-8rcr))

### Added

- **The agent can draw a small interactive page in the conversation**: a chart whose values you read by hovering, a simulation with sliders. Nothing is written in your project, and a reopened conversation draws it again. You can enlarge it, read its source, or download it as one `.html` file that works alone. The page loads nothing from the network. It is on from the start. ([#859](https://github.com/laurentftech/pi-outpost/pull/859))
- **A film of pi-outpost that you can record with your own scenes**, showing your own MCP servers, without cloning the repository: each release now carries its package. ([The guide](https://github.com/laurentftech/pi-outpost/blob/main/docs/forum-film.md), [#860](https://github.com/laurentftech/pi-outpost/pull/860), [#861](https://github.com/laurentftech/pi-outpost/pull/861))

### Fixed

- **The native program on Windows refused the agent's shell when Node was installed**, saying that `koffi` was not found, though `pi-outpost sandbox doctor` reported the confinement as verified. No command ran unconfined. ([GHSA-9pm2-hrqx-8rcr](https://github.com/laurentftech/pi-outpost/security/advisories/GHSA-9pm2-hrqx-8rcr))
- **A new conversation could stop following its first reply** and stay at the top, as if you had scrolled up. ([#861](https://github.com/laurentftech/pi-outpost/pull/861))

## [0.94.0] - 2027-01-01

### Security

- **On Windows, a network path given to the agent's file tools could still be contacted in 0.93.1.** The tools refused it, but pi-outpost opened it around the call: for `write`, `edit`, `drawio_check` and `bpmn_check`, in an edit's preview, and for the pictures of a poster or a diagram. Every version up to 0.93.1 is affected, on Windows only, as is `@pi-outpost/mcp`: update. ([GHSA-m42x-cqg2-x524](https://github.com/laurentftech/pi-outpost/security/advisories/GHSA-m42x-cqg2-x524), [#851](https://github.com/laurentftech/pi-outpost/pull/851))

### Added

- **The agent can open the pages it builds, and use them while you watch.** It opens an HTML file of the project, or a server running on this machine such as `http://localhost:5173`, in an Edge, Chrome, Chromium or Brave you already have. It clicks, types, scrolls and reads the page's errors. You accept each address first. The page appears beside the conversation: click on it to take it over, and the agent is told which controls you used. It gets a separate browser with an empty profile, and the page reaches nothing but the project or the address you accepted, internet included. `browser.executable` names another browser, and `browser.enabled: false` turns it off. See [the guide](https://github.com/laurentftech/pi-outpost/blob/main/docs/how-to.md#let-the-agent-test-the-page-it-builds). ([#846](https://github.com/laurentftech/pi-outpost/pull/846))

### Fixed

- **The model's reasoning stayed folded when it arrived in one piece**, as it can with Gemini, however long the model then took. It now opens after a second, and folds when the answer begins. ([#852](https://github.com/laurentftech/pi-outpost/pull/852))

## [0.93.1] - 2027-01-01

### Security

- **On Windows, a network path given to the agent's file tools was contacted before it was refused.** An agent misled by a file it reads could make your Windows account contact a server of someone's choice, which normally discloses its NTLM challenge response. Nothing outside the project was read or written. Every version up to 0.93.0 is affected, on Windows only. This release closed only part of it: update to 0.94.0. Your projects on a network share or a mapped drive keep working. ([GHSA-m42x-cqg2-x524](https://github.com/laurentftech/pi-outpost/security/advisories/GHSA-m42x-cqg2-x524), [#848](https://github.com/laurentftech/pi-outpost/pull/848))

### Added

- **Search the model list.** Click the model's name, then type words from its provider, id or name, in any order, such as `openrouter free`. Click a model's star, or press `Alt+Enter`, to keep it in **Favorites** at the top. ([#844](https://github.com/laurentftech/pi-outpost/pull/844))

### Fixed

- **A provider's refusal shows its message instead of raw JSON**, with the time a rate limit is lifted when the provider gives it. Old conversations benefit too. ([#845](https://github.com/laurentftech/pi-outpost/pull/845))

## [0.93.0] - 2026-12-31

### Added

- **Get back what a file held before the agent changed it**, with or without git, for any type of file. Click **↶ versions** in the viewer, or **Versions…** in the file tree's menu, to compare, download or restore. Your own saves in the viewer are kept too. A file that a command overwrites is kept only if the agent or you had opened it before. The copies are on your disk, in `outpost-versions` in the agent's directory: 500 MB in all and 30 days by default. The `versions` setting changes these limits or turns it off. See [the guide](https://github.com/laurentftech/pi-outpost/blob/main/docs/how-to.md#get-back-what-a-file-held-before). ([#836](https://github.com/laurentftech/pi-outpost/pull/836))
- **System notifications when an agent needs you and you are not looking at it**: another project is shown, the page is in the background, or you are working in another window. Until now, only a project other than the one shown could notify, and only with the page hidden. A band offers to turn them on, once; **Settings → Notifications** does it too, and can send a test. A click opens the project. ([#834](https://github.com/laurentftech/pi-outpost/pull/834), [#838](https://github.com/laurentftech/pi-outpost/pull/838))
- **A map of the conversation in its left margin**, one mark for each of your messages. Point at a mark to read the start of the message, click to go to it. It is hidden when the margin is too narrow. ([#839](https://github.com/laurentftech/pi-outpost/pull/839))
- **The files written in each turn, under the agent's answer.** Unfold the row to open a file or its earlier versions. A file changed only by a command is not listed, and the list says when that may be the case. ([#841](https://github.com/laurentftech/pi-outpost/pull/841))
- **The time the turn has lasted**, next to *working…*. ([#841](https://github.com/laurentftech/pi-outpost/pull/841))

### Changed

- **The model's reasoning is in sight while it is written**, formatted, then folds into one line with its duration and last sentence. Click the line to unfold it. ([#841](https://github.com/laurentftech/pi-outpost/pull/841))
- **Code blocks in answers name their language and are coloured.** ([#841](https://github.com/laurentftech/pi-outpost/pull/841))
- **The agent's consecutive steps now share one row**, such as *3 steps · read ×2, grep*, with their duration and failures. Click it to see them. Edits, pictures and long-running calls keep their own card. To see everything, turn on **Steps and reasoning unfolded** under **Choose what is shown**. ([#835](https://github.com/laurentftech/pi-outpost/pull/835), [#837](https://github.com/laurentftech/pi-outpost/pull/837))
- **On Linux with glibc 2.28 or later, the terminal no longer needs a compiler to install.** On Alpine it must now be compiled on request: `pi-outpost doctor` gives the command. ([#832](https://github.com/laurentftech/pi-outpost/pull/832))

### Fixed

- **On Windows, closing a terminal no longer stops the server or keeps it from exiting.** ([#832](https://github.com/laurentftech/pi-outpost/pull/832))
- **A page left open during an update no longer goes blank when you open a file.** It shows the text and offers to reload. ([#841](https://github.com/laurentftech/pi-outpost/pull/841))
- **Reloading the page while the agent writes no longer hides the beginning of its message.** ([#841](https://github.com/laurentftech/pi-outpost/pull/841))

## [0.92.0] - 2026-12-30

### Added

- **Extensions can be compiled into the program you hand out.** `pi-outpost build-exe --native --with-extension <path>`, repeated for each one: your users install nothing, and all run the same versions. Settings lists them under *Built into this program*, apart from the packages that can be updated. A copy the user installs runs instead. See [the guide](https://github.com/laurentftech/pi-outpost/blob/main/docs/sea-packaging.md#put-extensions-in-the-program). ([#825](https://github.com/laurentftech/pi-outpost/pull/825))

### Removed

- `server/src/sea-extensions.ts`, where a clone could list extensions to compile in: `--with-extension` replaces it. ([#825](https://github.com/laurentftech/pi-outpost/pull/825))

## [0.91.2] - 2026-12-30

### Added

- **Experimental: on Windows 11, Git Bash can be the agent's shell in the sandbox.** Name its `bin\bash.exe` in `sandbox.bashShell`: the agent then has a real bash, with Git's own `find`, `sort` and `sed`. It needs Git for Windows 2.98, not published yet: its release candidate 2.98.0-rc1 works, but about 1 start in 100 fails. PowerShell stays the default. ([#819](https://github.com/laurentftech/pi-outpost/pull/819), [#821](https://github.com/laurentftech/pi-outpost/pull/821))

### Changed

- **When Git Bash is too old for the Windows sandbox, the reason the agent has no shell now says so**, and names the version to install. ([#819](https://github.com/laurentftech/pi-outpost/pull/819), [#821](https://github.com/laurentftech/pi-outpost/pull/821))
- **The sandbox guide says that a confined program can show windows on your desktop** on Windows 11 26H2: do not type a password in a window you did not expect. It also says that Python's asyncio now works with `sandbox.hostLoopback: false` on an up-to-date 26H2. ([#820](https://github.com/laurentftech/pi-outpost/pull/820))

## [0.91.1] - 2026-12-29

### Fixed

- **The server no longer crashes at startup with "has no runtime yet".** Since 0.75.0, this could happen on any system when the terminal runs in a sandbox (`terminal.sandbox`) and another project was still open from an earlier run. If you emptied `openProjects` to get around it, you no longer need to. ([#816](https://github.com/laurentftech/pi-outpost/pull/816))
- **Saving or removing a Git host credential no longer shows that same error** when another open project has not been used yet since the server started. The credential itself was saved. ([#816](https://github.com/laurentftech/pi-outpost/pull/816))

## [0.91.0] - 2026-12-29

**From 0.90.0 or older, type `pi-outpost update` as usual.** One exception: if you installed both `pi-outpost` and a native package, run `npm uninstall -g pi-outpost` before `pi-outpost-native update`. npm refuses the update otherwise, with `EEXIST`; do not use `--force`, as it suggests.

### Added

- **`pi-outpost update --native` moves you to the precompiled program**, which starts faster and uses less memory. Stop the server first. It tries the program before it replaces anything, and puts the version on Node back if that fails. `--check` says what it would do, and a plain `update` never changes package. ([#811](https://github.com/laurentftech/pi-outpost/pull/811))
- **The precompiled program for Intel Macs.** On an iMac with a Core i5-7500, it is ready in 1.5 s instead of 4.0, and uses 107 MB after 40 prompts instead of 531. Its archive and its npm package can come a little after the rest of the release. ([#807](https://github.com/laurentftech/pi-outpost/pull/807))
- **`build-exe --native` works on Linux and macOS too**, not only on Windows. ([#809](https://github.com/laurentftech/pi-outpost/pull/809))

### Changed

- **The native packages give the command `pi-outpost`**, like the package on Node. `pi-outpost-native`, their command in 0.90.0, still works. The two packages can no longer be installed together: npm gives a command to one only. ([#810](https://github.com/laurentftech/pi-outpost/pull/810))

### Fixed

- **On a phone, a menu opened while the page was loading no longer closes by itself.** ([#808](https://github.com/laurentftech/pi-outpost/pull/808))
- **In the precompiled program, a download could stop before the end and never finish**, rarely, on a busy machine. It now goes on by itself. The package on Node is not affected. ([#811](https://github.com/laurentftech/pi-outpost/pull/811))

## [0.90.0] - 2026-12-28

### Added

- **Double-clicking a file the app cannot show opens it in its own program**: Word, Excel, a CAD part, an archive. It used to open an empty page. Only when the browser runs on the same machine as pi-outpost; from a phone, the app says to download the file. A program or a script is never started this way: the file's menu keeps **Open with associated app** for that. ([#803](https://github.com/laurentftech/pi-outpost/pull/803))
- **`pi-outpost build-exe --native`** compiles your own copy ahead of time, with Bun 1.5.0. ([#799](https://github.com/laurentftech/pi-outpost/pull/799))

### Changed

- **The downloads of a release are now archives**, one for each of Windows x64, Linux x64 and macOS on Apple silicon: unpack, keep the files together, and run `pi-outpost`. They hold a program compiled ahead of time, which starts faster and uses far less memory: on one Windows 11 machine, ready in 0.8 s instead of 2.8 s, and 87 MB after 40 prompts instead of 450 MB. It does what the npm package does, terminal, skills, document pictures and Windows sandbox included. They replace the single-file executables. The npm package does not change. ([#802](https://github.com/laurentftech/pi-outpost/pull/802))
- **`build-exe` places the files an executable needs beside it**, in `pi-outpost-files`: terminal, skills, pictures of PDF, Word and slide pages, diagrams, dictation. Keep that folder with the executable. ([#799](https://github.com/laurentftech/pi-outpost/pull/799))

### Fixed

- **The macOS download shows its interface again.** The executables of releases 0.80.0 to 0.89.1 answered with an empty page. ([#801](https://github.com/laurentftech/pi-outpost/pull/801))
- **An executable using the RPC runtime starts in about 4 s.** It took 14 of the 15 seconds allowed, and could time out. ([#799](https://github.com/laurentftech/pi-outpost/pull/799))

## [0.89.1] - 2026-12-26

### Changed

- **The full-app Docker image ships landstrip 0.27.18**, and the guides install it. The versions pi-outpost accepts are the same: 0.27.x on Linux, and 0.22.x or older. ([#797](https://github.com/laurentftech/pi-outpost/pull/797))

## [0.89.0] - 2026-12-26

### Added

- **Dictate your prompts.** A microphone in the composer writes what you say, for you to correct and send. The voice is transcribed on the machine pi-outpost runs on and goes nowhere else. Off by default: `pi-outpost voice install` downloads what it needs, about 800 MB, then offers to turn it on. A machine that cannot reach Hugging Face can use a model file downloaded by hand. The browser gives the microphone only to a page opened on `localhost` or over HTTPS. ([#791](https://github.com/laurentftech/pi-outpost/pull/791))
- **Dictation through a speech server of your network**, such as vLLM, instead of that machine: `pi-outpost voice server <url> --model <name>`. The microphone names the server the voice is sent to. This is also how to dictate with the standalone executable. ([#792](https://github.com/laurentftech/pi-outpost/pull/792), [#793](https://github.com/laurentftech/pi-outpost/pull/793))
- **Dictation is set from the command line**, without editing a file: `pi-outpost voice enable`, `voice disable` and `voice server`. ([#793](https://github.com/laurentftech/pi-outpost/pull/793))

## [0.88.0] - 2026-12-25

### Changed

- **pi 1.12.0.** It brings a fixed `semver`, whose previous version could be stalled by a crafted version range; `npm install -g pi-outpost` now gets the fix too. ([#787](https://github.com/laurentftech/pi-outpost/pull/787))
- **landstrip 0.27 is supported on Linux**, and the full-app Docker image ships 0.27.14. From 0.26 landstrip confines only when asked with a new option, which pi-outpost now passes; 0.22.x still works. pi-outpost asks the version first and refuses one it was not checked against. **On an older pi-outpost, stay on 0.22.x**: with 0.26 or later its commands run unconfined, which `pi-outpost sandbox doctor` reports. Own Docker recipe: update the seccomp and AppArmor profiles with the image. ([#787](https://github.com/laurentftech/pi-outpost/pull/787), [#788](https://github.com/laurentftech/pi-outpost/pull/788), [#789](https://github.com/laurentftech/pi-outpost/pull/789))

## [0.87.0] - 2026-12-24

### Added

- **Posters export to PDF.** The PDF is one page the size of the poster, to print or send. It joins Word, PowerPoint and the web page in a single **Export ▾** menu, which replaces the three download buttons, in pi-outpost, Claude Desktop and Open WebUI. ([#782](https://github.com/laurentftech/pi-outpost/pull/782))
- **Pictures attached to a message can go in a poster.** Attach your pictures, ask the agent for a poster with them, or for a border around one already finished: it saves the ones it uses in the project and places them itself, instead of leaving frames for you to fill. Other attached pictures, such as a screenshot you ask about, still leave no file. ([#781](https://github.com/laurentftech/pi-outpost/pull/781))

### Fixed

- **A commit made just as a project opens is shown.** One made in a terminal while pi-outpost was starting to watch the repository was missed, and the branch and changes stayed out of date until the next one. ([#781](https://github.com/laurentftech/pi-outpost/pull/781))
- **A poster with many small photos can be saved.** Photos the agent places in a poster are now sized to their frames; a border of two dozen could go over the 8 MB a poster may hold. ([#781](https://github.com/laurentftech/pi-outpost/pull/781))

## [0.86.0] - 2026-12-24

### Added

- **Your own pictures in posters, placed by Claude.** In Claude Desktop, a picture attached to the conversation cannot reach the Posters extension. Ask Claude to show your pictures and drop them on the card, several at once: Claude then places them itself, in a new poster or around one already finished. They are kept in an `Images` folder shared by all your posters. You can remove them from the card, and open the same panel from the editor with **Insert ▾ › My pictures…**. ([#778](https://github.com/laurentftech/pi-outpost/pull/778))

## [0.85.0] - 2026-12-24

### Added

- **Posters put in the folder by hand open in Claude Desktop.** A `.poster.html` file made in pi-outpost or sent by a colleague is now listed by the Posters extension and opens in its editor, pictures included, without a copy. ([#773](https://github.com/laurentftech/pi-outpost/pull/773))

## [0.84.0] - 2026-12-22

### Added

- **Copy and paste in posters.** Click the page and paste: a sentence copied from Word becomes a text box with its font, size, colours and emphasis, and a picture goes into the empty frame you selected, or onto the page. Pasted while you correct a text, it takes that text's size and colour. The editor tells you when a pasted font is not installed on your computer, or when pictures inside a copied text did not come along: copy those one at a time. An element of the poster can be copied too, and its copy now appears beside it instead of hidden exactly over it. In Claude Desktop, pi-outpost and Open WebUI. ([#762](https://github.com/laurentftech/pi-outpost/pull/762))
- **Pictures in draw.io diagrams.** While touching up a diagram, paste a picture, drop files on it, or use **insert picture**. Each is scaled down and kept inside the `.drawio` file, so it opens anywhere; **send to back** makes one a background. Shapes can be copied, cut, pasted and duplicated (⌘/Ctrl+D) with the arrows between them, from draw.io or another diagram too. A `.drawio` file now opens and saves up to 16 MB instead of 1 MB. The agent sees a short marker in place of each picture, and keeps it when it changes the diagram. ([#767](https://github.com/laurentftech/pi-outpost/pull/767))
- **OpenDyslexic in the poster editor's font list**, for computers where it is installed. ([#762](https://github.com/laurentftech/pi-outpost/pull/762))

### Fixed

- **A file dropped on a draw.io diagram no longer opens in a new tab.** ([#767](https://github.com/laurentftech/pi-outpost/pull/767))
- **A poster's page can no longer be lost in the editor.** Dragging it with the space bar held, pinching, or turning the wheel with Ctrl or ⌘ could carry it out of view or shrink it to nothing. ([#763](https://github.com/laurentftech/pi-outpost/pull/763))
- **Texts beside a box to tick, an icon or a picture, and in table cells, can be corrected in the poster editor.** A double-click did not open them. ([#768](https://github.com/laurentftech/pi-outpost/pull/768))

## [0.83.1] - 2026-12-22

### Security

- **The agent's file tools could leave the sandbox.** A path written as `~/…` or `file://…` was checked as a file of the project, then opened where it really points: the agent could read files outside the sandbox and, where writing is allowed, create or change them. Every version up to 0.83.0 is affected: update. ([GHSA-5x78-v44p-4hpf](https://github.com/laurentftech/pi-outpost/security/advisories/GHSA-5x78-v44p-4hpf), [#759](https://github.com/laurentftech/pi-outpost/pull/759))

### Changed

- **Pi 1.11.0**, with Claude Opus 5.6 and Sonnet 5.6, and the draw.io viewer 33.0.7. A file whose name starts with `@` or holds a wide space can now be read and written. ([#758](https://github.com/laurentftech/pi-outpost/pull/758))

## [0.83.0] - 2026-12-20

### Added

- **An extension can show its own interactive page in the conversation.** Tabs, a search, a graph to click, a form: the page is drawn in the tool's card and talks to its extension directly, without waiting for the agent. It runs in a closed frame, without network or access to the app, and can put text in your draft but never send it. It works with the embedded runtime and with `pi --mode rpc`. The [example](https://github.com/laurentftech/pi-outpost/tree/main/examples/rag-scope-app) lets you choose which documents a RAG covers and how far to follow their links, and the agent's next search keeps to them. To write yours, see the [guide](https://github.com/laurentftech/pi-outpost/blob/main/docs/integrations.md#an-interactive-page-of-your-own). ([#754](https://github.com/laurentftech/pi-outpost/pull/754))
- **The agent can ask to read a single file outside the sandbox**, such as an application's log written directly in your home folder. Until now only a folder could be granted, and your home folder never is, so such a file stayed out of reach. You approve the file alone, read only; the hidden files in your home folder (`.netrc`, `.bashrc`…) are never granted, and writing still asks for a folder. **Always allow** on a file now applies to later commands too. See [the sandboxing guide](https://github.com/laurentftech/pi-outpost/blob/main/docs/sandboxing.md). ([#757](https://github.com/laurentftech/pi-outpost/pull/757))

### Changed

- **The comparison with pi, OpenCode and Kilo Code is up to date**, with their current versions and what each conversation costs before you type. ([#755](https://github.com/laurentftech/pi-outpost/pull/755))

## [0.82.0] - 2026-12-19

### Added

- **BPMN diagrams, from the conversation to the file.** The agent writes a business process as a `.bpmn` file, and you see it drawn in its reply and in the file viewer, with full size, SVG and original downloads. It checks its work with `bpmn_check`: unresolved flows, shapes that overlap, arrows that miss their shapes, decisions without a real condition. The check does not judge whether the process itself is right. ([#741](https://github.com/laurentftech/pi-outpost/pull/741), [#742](https://github.com/laurentftech/pi-outpost/pull/742))
- **Edit a BPMN diagram where it is drawn.** **✎ touch up** opens a complete editor: palette, pools and lanes, conditions, timers, messages, undo and redo, in the dark theme and the embedded widget too. Saving keeps the file's own text wherever you changed nothing. Files written by other BPMN tools open as well: a part that cannot be read is named, and the rest is drawn. ([#747](https://github.com/laurentftech/pi-outpost/pull/747), [#748](https://github.com/laurentftech/pi-outpost/pull/748), [#750](https://github.com/laurentftech/pi-outpost/pull/750))
- **Follow a requirement to the step that answers it.** A row of a structured table can point to a step of a process, such as `processes/purchasing.bpmn#Check`: the diagram opens on that step, with its details. A click on any step shows its documentation, condition, timer or message, without editing. ([#749](https://github.com/laurentftech/pi-outpost/pull/749))
- **The agent arranges its diagrams by itself.** `diagram_arrange` repairs the connectors of a `.drawio` or `.bpmn` file, places the shapes again when the layout has serious defects, and draws a process that has no drawing yet. Shapes inside draw.io containers, and BPMN diagrams with pools, lanes or groups, are not placed again. ([#744](https://github.com/laurentftech/pi-outpost/pull/744))

### Changed

- **The Windows and macOS sandbox runs on MXC 1.3.0.** Nothing to change in your configuration. ([#745](https://github.com/laurentftech/pi-outpost/pull/745), [#746](https://github.com/laurentftech/pi-outpost/pull/746))

### Fixed

- **On Windows, a save is tried again when another program holds the file.** An antivirus, an indexer or a synchronised folder could make it fail at once. It is now tried for under a second, and still refused if the file changed meanwhile. ([#750](https://github.com/laurentftech/pi-outpost/pull/750))
- **On Windows, a closed terminal no longer leaves a pipe open** in the server until it stops. ([#751](https://github.com/laurentftech/pi-outpost/pull/751))
- **Less waiting for git at startup.** Two inventories of skills and extensions ran the same git commands side by side; they now share the answers. The log names the slowest command when an inventory is slow. ([#743](https://github.com/laurentftech/pi-outpost/pull/743))

## [0.81.0] - 2026-12-18

### Changed

- **Mermaid 13 draws diagrams natively in Node.** The Mermaid worker no longer installs a jsdom window or measures text with a canvas: v13 renders SVG in plain Node and measures text from its own font tables. The worker now resolves the theme's CSS variables into plain attributes, which Word, LibreOffice and resvg all read — v12 shipped a `<style>` block for this, v13 puts everything in attributes. The MCP package's only remaining optional native dependency is `@resvg/resvg-js` (the raster); jsdom and `@napi-rs/canvas` are gone from the worker. Diagram parse errors read "Error at line X, column Y" instead of "Parse error on line …". ([#739](https://github.com/laurentftech/pi-outpost/pull/739), [#737](https://github.com/laurentftech/pi-outpost/pull/737))

## [0.80.0] - 2026-12-15

### Added

- **Mermaid diagrams and draw.io checks in the standalone MCP server.** `@pi-outpost/mcp`'s `office` server now exposes `drawio_check` (check a `.drawio` file for the errors draw.io would hit, after every write), and `pptx_create`/`pptx_update` slides accept a `mermaid` field drawn as the slide's picture — the Mermaid worker was already bundled, now a tool uses it. The office skills stay neutral on how diagrams are drawn: mermaid, draw.io, or user-provided images. ([#734](https://github.com/laurentftech/pi-outpost/pull/734))

## [0.79.0] - 2026-12-15

### Added

- **The MCP servers ship as a standalone npm package.** `@pi-outpost/mcp` (`npx -y @pi-outpost/mcp office`) gives other agents — opencode, Claude Code, any MCP client — the Word and PowerPoint tools without installing all of pi-outpost: a ~23 MB unpacked package instead of ~190 MB, running the same `office` server as `pi-outpost mcp office`. The generic package name leaves room for future servers (`app`, …) on the same `pi-outpost-mcp` command. ([#733](https://github.com/laurentftech/pi-outpost/pull/733))
- **Eight hard tasks for `pi-outpost bench`, a suite apart.** The fifteen tasks no longer told the best models apart. These eight add a deck from sources that disagree, contracts with one set of conditions that applies, a 615-line purchase register, a C to C++17 migration, numerical precision in Fortran, a Java feature under two documents of rules, bugs spread over a Python package, and figures that must be reported missing rather than estimated. They change no existing ranking: `run`, `report` and `compare` take them only with `--tasks hard`, and `--tasks all` is every task. `--tasks` now narrows `report` and `compare` too. See [Hard tasks](https://github.com/laurentftech/pi-outpost/blob/main/docs/local-model-bench.md#hard-tasks). ([#729](https://github.com/laurentftech/pi-outpost/pull/729))
- **The benchmark shows what a success costs.** Beside the pass rate, reports give the turns and the tokens written per passed trial, failed trials counted in, so that giving up early does not look sparing. The HTML page draws the turns task by task, and says which runs are not complete. Results already recorded with 0.78.2 show them at once. The results of seven models served by Mistral are published in [`bench/results/2026-12-mistral`](https://github.com/laurentftech/pi-outpost/blob/main/bench/results/2026-12-mistral/README.md). ([#726](https://github.com/laurentftech/pi-outpost/pull/726))

### Changed

- **The agent's `find` works without fd.** On a machine that cannot download fd, `find` failed on every call, and the model fell back on the shell. pi-outpost now searches by itself once pi says it has no fd, with the same rules: `.gitignore` respected, hidden files included, links not followed, nothing outside the sandbox. `pi-outpost doctor` gains a `ripgrep` line, which the agent's `grep` still needs, naming the file to download and where to put it. ([#728](https://github.com/laurentftech/pi-outpost/pull/728))
- **The benchmark stops when the server refuses**, rather than recording failures. No key, no credit, no right or no such model (401, 402, 403, 404), or no server at all: the run says which trial and why, and the same command resumes there once fixed. A busy or failing server (429, 5xx) still counts, as part of the deployment measured. ([#730](https://github.com/laurentftech/pi-outpost/pull/730))

### Fixed

- **The agent's `find` works in a benchmark trial.** Each trial had a fresh agent directory without fd, so every `find` call failed and models spent turns on the shell. Each trial now gets the fd and ripgrep of your pi agent directory, and `bench run` and `bench check` say when one is missing. **The December results were measured without `find`**: their summary says what that changes. ([#727](https://github.com/laurentftech/pi-outpost/pull/727))
- **The C++ tasks of the benchmark grade right on Windows.** g++ now links its standard library into the hidden tests there, so a test that counts allocations counts them all. ([#729](https://github.com/laurentftech/pi-outpost/pull/729))

## [0.78.2] - 2026-12-14

### Fixed

- **`pi-outpost bench` no longer fails a right Java answer because of the machine.** Two causes, both met on Windows: an old `java` (Java 8) ahead of the one that goes with `javac`, and a `CLASSPATH` set on the machine. The benchmark now runs the `java` of that `javac`, for the model and for the hidden tests, and leaves `CLASSPATH` out of the latter. Where no `java` fits, the task is skipped and says why. **Java failures you recorded on such a machine may be wrong:** remove those whose detail says `UnsupportedClassVersionError` or `ClassNotFoundException: RomanHiddenTest` from the results, and run the task again. See [Running from Windows](https://github.com/laurentftech/pi-outpost/blob/main/docs/local-model-bench.md#running-from-windows). ([#720](https://github.com/laurentftech/pi-outpost/pull/720), [#721](https://github.com/laurentftech/pi-outpost/pull/721))
- **The benchmark's HTML report comes out right when redirected with `>` in Windows PowerShell.** Each dash had turned into three odd characters. For the Markdown report, use `--out`. ([#723](https://github.com/laurentftech/pi-outpost/pull/723))

## [0.78.1] - 2026-12-14

### Changed

- **The guide says how to give sub-agents a shell on Windows.** Where the project's shell is PowerShell, those the extensions provide have none, as their lists of tools name `bash`. An agent of your own that names `powershell` has one: see [Sub-agents](https://github.com/laurentftech/pi-outpost/blob/main/docs/sandboxing.md#sub-agents). ([#716](https://github.com/laurentftech/pi-outpost/pull/716))

### Fixed

- **On Windows, the page no longer freezes while several sandboxed commands run.** Two commands at once, such as two sub-agents at work, were enough to stop the page from loading and the next command from starting. There is now room for about ten at once; beyond a dozen it can still happen, and a larger `UV_THREADPOOL_SIZE` in the server's environment makes more room. ([#715](https://github.com/laurentftech/pi-outpost/pull/715))
- **On Windows, a background sub-agent of `pi-subagents` that has finished is shown as finished.** It was shown as stopped, and its last reply was missing from its conversation. ([#716](https://github.com/laurentftech/pi-outpost/pull/716))

## [0.78.0] - 2026-12-13

### Added

- **See what your sub-agents are doing, and read along.** While an extension's sub-agents work (`@gotgenes/pi-subagents`, `@tintinweb/pi-subagents`, `pi-subagents`), a strip above the message box names each one, with what it was asked, the call it is on, its context and its time. Click one to open its conversation beside yours, live. Those running in the background are there too, and the notice `@gotgenes/pi-subagents` posts at the end opens the conversation it speaks of. See [Sub-agents](https://github.com/laurentftech/pi-outpost/blob/main/docs/features.md#sub-agents). ([#704](https://github.com/laurentftech/pi-outpost/pull/704), [#705](https://github.com/laurentftech/pi-outpost/pull/705), [#710](https://github.com/laurentftech/pi-outpost/pull/710))
- **Stop a sub-agent.** **Stop**, on its row or in its conversation, interrupts it at once with the command it is running. The agent that started it is told that you stopped it, so it does not take unfinished work for done; it may decide to start another. What was already changed stays. ([#710](https://github.com/laurentftech/pi-outpost/pull/710))

### Changed

- **Sub-agents are confined like the agent itself.** Whichever the extension, a sub-agent now gets the project's own sandboxed tools: what is refused to the agent is refused to it. Before, it had pi's own tools, and could read and write outside the project while the status bar said "shell confined". This holds for those running in the server and for those in a process of their own, such as the background runs of `pi-subagents`. Three things to know: a sub-agent cannot ask you for a wider access, one started in another directory (a git worktree) has its tools refused, and a `pi` that is a standalone executable, started by an extension, is still not confined. See [Sandboxing](https://github.com/laurentftech/pi-outpost/blob/main/docs/sandboxing.md#sub-agents). ([#703](https://github.com/laurentftech/pi-outpost/pull/703), [#707](https://github.com/laurentftech/pi-outpost/pull/707))

### Fixed

- **Project extensions you have not allowed no longer run through a side door.** A sub-agent loaded them, and so did `pi-outpost login` on a terminal and `pi-outpost logout` run in that project. They now follow your answers, and the two commands name what they leave out. ([#703](https://github.com/laurentftech/pi-outpost/pull/703), [#707](https://github.com/laurentftech/pi-outpost/pull/707), [#709](https://github.com/laurentftech/pi-outpost/pull/709))
- **A refused write or edit says why first.** Its card showed the change as if it had been made, with the reason hidden in the raw output. ([#706](https://github.com/laurentftech/pi-outpost/pull/706))

## [0.77.0] - 2026-12-13

### Added

- **Connect a phone with a QR code.** **Settings > Connect a phone** shows a QR code to scan. It holds a code that works once, for two minutes, and the phone that presents it gets a token of its own, never the server's. Paired devices are listed and can be removed one by one; one unused for 90 days is dropped. When the server listens only on this machine, the panel offers to share it on your Tailscale network, with no restart and no configuration edit. `pi-outpost pair` prints the same code in a terminal. A paired phone has your powers, the terminal included. Deployments that do not want it set `server.connectPhone: false`. See [Connect a phone](https://github.com/laurentftech/pi-outpost/blob/main/docs/how-to.md#connect-a-phone). ([#683](https://github.com/laurentftech/pi-outpost/pull/683))
- **A layout for phones.** Below 768 px wide, a header shows the session, the project and what the agent is doing, and a bottom bar opens Chat, Files, Sessions, Plan and Terminal full screen. Every other action is in **⋯**. Editing a sent message, answering a permission and typing all fit a phone's screen and keyboard. On every screen, a question from the agent stands out, and one answered on another device, timed out or withdrawn leaves this one. ([#691](https://github.com/laurentftech/pi-outpost/pull/691), [#696](https://github.com/laurentftech/pi-outpost/pull/696), [#699](https://github.com/laurentftech/pi-outpost/pull/699))
- **The header is grouped, and the plan shows its outcome.** Where the agent works (files, project, branch, title) sits on the left; the conversation, the panels and settings on the right; the less frequent actions are in **⋯**. **Plan** opens one panel with the tasks, the recorded checks and the changed files, and turns amber when the work is ready for review. The separate Outcome button is gone. ([#695](https://github.com/laurentftech/pi-outpost/pull/695))
- **The `/` palette completes a command's arguments**, as pi's terminal does: `/mcp ` lists its subcommands, `/mcp reconnect ` your MCP servers with their state. ([#678](https://github.com/laurentftech/pi-outpost/pull/678))
- **Pictures returned by a tool are shown in its card**, such as an MCP server's image, live and after a reload (PNG, JPEG, GIF and WebP, up to 8 per result). ([#678](https://github.com/laurentftech/pi-outpost/pull/678))
- **The agent hands you commands as `!command`.** It is told that a message starting with `!` runs a command and where it runs, so a command meant for you comes as one line to paste into the composer. ([#676](https://github.com/laurentftech/pi-outpost/pull/676))

### Changed

- **On Windows, `!` and the terminal use PowerShell, version 7 first.** A typed command used to run in Git Bash, which swallowed the backslashes of a path such as `L:\tools\run.cmd`. It now runs in PowerShell 7 where it is installed, otherwise Windows PowerShell, or in the bash `terminal.shell` names. The terminal panel opens PowerShell 7 too, except under `terminal.sandbox`. ([#676](https://github.com/laurentftech/pi-outpost/pull/676))
- **MCP servers started by pi no longer receive the server's keys.** A stdio server used to inherit pi-outpost's whole environment, API keys included. It now gets only what it needs to run (paths, locale, temporary folders, proxy and certificate settings) plus the `env` of its entry. **If a global MCP server relied on a token from your shell environment, name it in its `env`** (`"GITHUB_TOKEN": "$GITHUB_TOKEN"`). pi-mcp-adapter starts its servers itself: set `"inheritEnv": false` there. ([#678](https://github.com/laurentftech/pi-outpost/pull/678))
- **Pi 1.10.0** and pdf.js 6.5. ([#679](https://github.com/laurentftech/pi-outpost/pull/679), [#684](https://github.com/laurentftech/pi-outpost/pull/684))
- **The Docker images run on Node 26**, the current LTS. Node 24 stays supported for npm installs. ([#685](https://github.com/laurentftech/pi-outpost/pull/685))

### Fixed

- **Scanned PDFs show in the file viewer** instead of a white page: JBIG2, CCITT fax and JPEG 2000 pages are drawn. ([#686](https://github.com/laurentftech/pi-outpost/pull/686))
- **Text typed just after the page loads is kept.** The composer could take text before the conversation arrived, then erase it; it now waits, saying "connecting…". ([#681](https://github.com/laurentftech/pi-outpost/pull/681))
- **The Outcome no longer loads forever**, in a side session or while the agent works. ([#692](https://github.com/laurentftech/pi-outpost/pull/692))
- **What an extension shows survives a reload.** Statuses, widgets and the title an extension set disappeared when the page reloaded or reconnected; they now stay until the session changes. ([#694](https://github.com/laurentftech/pi-outpost/pull/694))
- **The compaction button is greyed out while there is nothing to compact**, instead of failing when pressed. ([#690](https://github.com/laurentftech/pi-outpost/pull/690))
- **Readable and named on every screen.** Secondary text now has enough contrast in both themes, buttons are named for what they say, small targets are larger, and animations stop when the system asks for reduced motion. ([#697](https://github.com/laurentftech/pi-outpost/pull/697))
- **The browser tab and window show pi-outpost's icon** without installing the app, and the window frame takes the page's own colour instead of a vivid purple. ([#693](https://github.com/laurentftech/pi-outpost/pull/693), [#698](https://github.com/laurentftech/pi-outpost/pull/698))

## [0.76.0] - 2026-12-11

### Added

- **`pi-outpost bench` ranks the models you serve on office and code tasks, as your deployment runs them.** It runs the real agent with pi-outpost's own tools on 15 tasks across six criteria: reading documents, producing Word and PowerPoint files, structuring and synthesis, agentic conduct, code in Python, JavaScript, Java, C++ and Fortran, and reliability. It grades each answer and file by itself. Point it at a model your `models.json` already declares, and it measures that deployment as it is: it never asks for a server setting, and it records what the server showed of itself, such as its context length and whether tool calls come back structured. Results add up over time, one file per configuration, so models and quantizations can be compared as they arrive. `report` ranks them with 95 % intervals, and `compare` puts two side by side, task by task, with a sign test. See [Benchmarking local models](https://github.com/laurentftech/pi-outpost/blob/main/docs/local-model-bench.md). ([#671](https://github.com/laurentftech/pi-outpost/pull/671))
- **`bench report --html` draws the ranking.** It writes one page that works offline: a chart for all tasks, one for each criterion and one for each language, every chart with its table, plus what each server showed and the task-by-task comparisons. Hover over a model to light it in every chart. ([#672](https://github.com/laurentftech/pi-outpost/pull/672))
- **Your own tasks join the benchmark.** `--tasks-dir` now adds a folder of your tasks to the shipped ones, and can be given more than once. An id already in use is refused, and `report` names the results it could not place, so a forgotten folder no longer drops results silently. ([#673](https://github.com/laurentftech/pi-outpost/pull/673))

### Changed

- **The integrated terminal is on by default.** It is your own shell, unconfined unless `terminal.sandbox` names a runner, and commands typed with `!` follow it. Turn it off with `"terminal": { "enabled": false }`, `--no-terminal` or `PI_OUTPOST_TERMINAL=0`. **Operators:** a server that never mentioned the terminal now gives everyone holding its token an unconfined shell on it. On a shared server, turn it off or confine it, and lock it with `sandboxLocks.terminal`. Installations without the `node-pty` binding, such as the standalone executable, now say at startup that the terminal cannot open. ([#674](https://github.com/laurentftech/pi-outpost/pull/674))

## [0.75.1] - 2026-12-10

### Added

- **The agent writes Word documents and decks in your organisation's template without being told where it is.** Point `docx.template` (Word) and the new `pptx.template` (PowerPoint) at the templates everyone should use. A request that names no template, or asks for "the default template", is then written in them, even when they sit outside the workspace, next to the configuration. The agent never gets to read their folder. Without these settings, documents use Word's built-in style or the Office theme, and the agent says so rather than calling it "the default template". A document or deck you give as an example, attached with `@` or named, still comes first: the agent reads it to follow its structure and writes into its styles. ([#668](https://github.com/laurentftech/pi-outpost/pull/668))

### Changed

- **Pi 1.9.1.** The system prompt names the model it is sent to, Radius memberships join the providers, and pi no longer hangs on exit, `/reload` or disabling an MCP server whose stdio server leaves a process holding its output. ([#670](https://github.com/laurentftech/pi-outpost/pull/670))

### Fixed

- **"In the default template" no longer fails in a sandboxed session.** The agent used to pass the configured template's path to `docx_create`, which refused it as outside the sandbox. ([#668](https://github.com/laurentftech/pi-outpost/pull/668))

## [0.75.0] - 2026-12-09

### Changed

- **A command typed with `!` follows the terminal's settings.** It is your own hand, as the terminal panel is: with the terminal on, `!` and `!!` run in an ordinary shell in the project, as in pi's terminal — through `terminal.sandbox` when one is set, and refused while that runner cannot confine. With the terminal off (the default), they run in the agent's shell as before. A typed command has no timeout: you stop it. Where no shell can run it, the composer no longer offers `!`. **Operators:** a server that turned the terminal on without `terminal.sandbox` now gives that unconfined shell to `!` as well. ([#665](https://github.com/laurentftech/pi-outpost/pull/665))
- **Pi 1.9.0** (Google AI Ultra sign-in, ranked and labelled models) and the draw.io viewer 32.8.3. ([#664](https://github.com/laurentftech/pi-outpost/pull/664))

### Fixed

- **A typed command that prints nothing can still be stopped.** Its card, with **stop**, appears as soon as the command starts, not with its first output; and a page reloaded while a command runs shows it again, instead of losing it while it blocks every other one. ([#665](https://github.com/laurentftech/pi-outpost/pull/665))

## [0.74.0] - 2026-12-09

### Added

- **Run a shell command yourself with `!`, as in pi's terminal.** A message that begins with `!` is a shell command, not a question: the composer turns green and says so, and Enter runs it. The output appears in the conversation, stays there after a reload, and the agent reads it with your next message. `!!command` runs it the same way but never sends the output to the model. The command runs in the agent's own shell — the same sandbox, the same folder, the same refusals — so it never reaches further than a command the agent could run, and it is refused where the agent has no shell. A running command can be stopped; one runs at a time, and none while the agent is working. ([#662](https://github.com/laurentftech/pi-outpost/pull/662))

### Fixed

- **A turn with a current oh-my-pi over RPC ends when the agent has answered.** omp 19.4 signals the end of a turn as `session_settled`, which pi-outpost did not read, so every turn stayed "working" and the composer stayed locked after the answer. ([#661](https://github.com/laurentftech/pi-outpost/pull/661))

## [0.73.2] - 2026-12-06

### Changed

- **The session menu, search and switches list sessions from what changed, not by reading every transcript again.** Listing the project's sessions read every session file to the end each time — about a second for 500 sessions (200 MB), more on a machine where an antivirus inspects each file opened. A file is now read again only when its size or modification time moved, so a listing with nothing new answers in milliseconds; a session created, deleted or appended to is still seen at once. ([#658](https://github.com/laurentftech/pi-outpost/pull/658))

### Fixed

- **Opening another session, or starting a new one, says so on the page.** The switch reloads every extension, which takes seconds with many of them. While it runs, the conversation fades and a status line names what is opening ("Opening “…”… extensions reload with it", "Starting a new session…"); a second click during the wait lands on the first ask instead of answering "Session change already in progress", clicking the session already open starts nothing, and a change an extension vetoes is answered ("An extension kept the current session: the switch was cancelled") instead of with nothing. ([#656](https://github.com/laurentftech/pi-outpost/pull/656))
- **A new session or a switch no longer waits for a slow resource inventory.** The page could stay blank for minutes after the session itself was ready, when git was slow to answer about every repository a skill or extension comes from (an antivirus inspecting `git.exe`, for instance). The inventory now arrives on its own once the conversation is usable, and a wait over two seconds is logged: `[pi] resource inventory took 41.3s for 12 repositories`. ([#657](https://github.com/laurentftech/pi-outpost/pull/657))
- **A scanned page read by Windows OCR still names its pictures.** The OCR text came back alone, so the agent was not told the page also held the scan itself, a photo, a chart, a stamp or a signature — what OCR does not render. The page's `[picture N]` markers now follow the recognized text, with a note on how to ask for them, to see what OCR left out or to check its reading. ([#660](https://github.com/laurentftech/pi-outpost/pull/660))

## [0.73.1] - 2026-12-05

### Fixed

- **Scans read with an installed pi-outpost decode their text again.** Office scanners encode a page's text as
  JBIG2 over a JPEG background, and the package did not carry the decoders pdf.js needs for it: the page came
  back as a picture, OCR found nothing on it, and pdf.js's "JBig2 failed to initialize" warnings showed up in
  the result. The package now ships pdf.js's decoders, cMaps and standard fonts, and `build-exe` puts them in
  a `pdfjs` folder beside the executable it builds — keep that folder with it. The executables downloaded from
  Releases do not carry it yet. ([#653](https://github.com/laurentftech/pi-outpost/pull/653))

## [0.73.0] - 2026-12-05

### Added

- **Scanned PDFs are read on Windows.** A page with no text layer is read by Windows' built-in OCR engine —
  the one Edge and PowerToys use, on the machine, nothing sent anywhere — and `pdf_extract` returns its text
  line by line under "Recognized by Windows OCR". It needs an OCR language pack for your Windows profile;
  without one, or when PowerShell is held in ConstrainedLanguage mode by AppLocker or WDAC, the result says so
  and returns the page as before. One call reads at most 20 pages this way. `"pdf": { "ocr": "never" }` turns
  it off. ([#648](https://github.com/laurentftech/pi-outpost/pull/648))
- **Files up to 512 MB can be dropped in the composer or on the file tree.** The file is sent as it is and
  written to disk as it arrives, instead of as one 25 MB message; `uploads.maxBytes` sets the ceiling.
  ([#645](https://github.com/laurentftech/pi-outpost/pull/645))
- **The HTML export folds the agent's reasoning.** Each reasoning block is closed under its length
  ("reasoning · 120 words"), like a tool call, so the answers come first; opening it needs no script, and the
  archive still holds the whole conversation. ([#642](https://github.com/laurentftech/pi-outpost/pull/642))
- **Pi 1.8.0, and what it reports.** A problem Pi finds while starting a session — an extension that no longer
  loads, an invalid `models.json`, an `enabledModels` pattern that matches nothing — is shown in the page. A
  dialog says what it is waiting for ("Permission requested", "Question", "Sign-in needed"), and a `/btw`
  side question counts in the session's usage. ([#641](https://github.com/laurentftech/pi-outpost/pull/641))

### Changed

- **On Windows, an MCP server's arguments go in `args`.** A `command` that holds them (`"npx -y foo"`) no longer
  starts, since Pi 1.8.0: write `"command": "npx", "args": ["-y", "foo"]`.
  ([#641](https://github.com/laurentftech/pi-outpost/pull/641))
- **Word documents and presentations up to 512 MB.** `docx_extract` and `pptx_extract` read the parts they need
  in place instead of loading the whole file, and a package may hold up to 20 000 parts, so a document heavy
  with pictures opens. The default `docx.maxBytes` and `pptx.maxBytes` go from 25 MB to 512 MB; the Word export
  into a template keeps its 25 MB. ([#644](https://github.com/laurentftech/pi-outpost/pull/644))
- **MXC 1.2.0**, Microsoft's sandbox for the agent's shell on Windows (and an option on Linux and macOS).
  ([#646](https://github.com/laurentftech/pi-outpost/pull/646))

### Fixed

- **A project's MCP server that is not allowed no longer hides your own of the same name.** Until you allow the
  project's, your global server runs in its place. ([#637](https://github.com/laurentftech/pi-outpost/pull/637))
- **The Git Bash terminal no longer opens WSL's bash.** On a machine with WSL, the `bash.exe` in `System32` or
  `WindowsApps` is passed over. ([#638](https://github.com/laurentftech/pi-outpost/pull/638))
- **Dependency advisories:** `minimatch` 11.0.10 in the app, and `tar` 8 in the fuzzing tools.
  ([#649](https://github.com/laurentftech/pi-outpost/pull/649))

## [0.72.1] - 2026-12-02

### Fixed

- **MCP tools that connect late now appear, and a loaded one is found again.** The settings' tool list is
  sent again when a server finishes connecting in the background, so a project opened, shown again after it
  was retired, or given a new session lists its MCP tools without a reload. And a `tool_search` that matches
  a tool already loaded names it and says to call it directly, instead of "No matching tools found."
  ([#632](https://github.com/laurentftech/pi-outpost/pull/632))
- **A host or grant question no longer slips past, and none outlives its command.** A reconnecting tab is
  bound to the project it was showing from its first message, so its questions reach it. With no client on
  the project, a question waits up to 15 s once per absence, and a refusal nobody gave is asked again on the
  next connection. A question ends with its command — the output names the host — and an unanswered host is
  refused without asking for five minutes in that session, or until **Ask me again** is clicked. An answer
  clicked while disconnected is no longer lost, and a project no longer stays "working" after its turn ended.
  ([#629](https://github.com/laurentftech/pi-outpost/pull/629))
- **On Windows under MXC, a timed-out Python command says asyncio may be why.** With `sandbox.allowedHosts`
  set (even to `[]`) or `sandbox.hostLoopback: false`, Python's `asyncio` can hang as it starts; when a
  command that looks like Python reaches its time limit, its output now names the setting responsible and how
  to check in five seconds whether the machine already has Microsoft's fix.
  ([#631](https://github.com/laurentftech/pi-outpost/pull/631))

## [0.72.0] - 2026-12-01

### Added

- **Under `sandbox.allowedHosts`, the agent's commands work behind a company's proxy.** What the list or
  you allow now goes out through the proxy the server's `HTTPS_PROXY` names (`HTTP_PROXY` for plain HTTP;
  each stands in for the other, then `ALL_PROXY`). Its user and password stay in the server: no command,
  target or log sees them. Only `http://` proxies and Basic authentication are used, and the startup line
  names the proxy used, or the one ignored. Requests to the model are not affected.
  ([#622](https://github.com/laurentftech/pi-outpost/pull/622))

### Changed

- **Check `NO_PROXY` before updating if you use both `sandbox.allowedHosts` and a company proxy.** Allowed
  hosts were reached directly; they now go through the proxy, **your intranet's included**. Name in the
  server's `NO_PROXY` the ones to keep reaching directly (for example `.corp.example`).
  ([#622](https://github.com/laurentftech/pi-outpost/pull/622))
- **A name you allowed can no longer lead back to this machine.** Connecting directly, the server's proxy
  refuses a name that leads only to the loopback, to a link-local address, to a cloud's metadata service
  or to one of this machine's own addresses. To reach a service of this machine, list its IPv4 address
  (`127.0.0.1`) instead of `localhost`. Private addresses stay reachable. A name sent to the company's
  proxy is resolved there, not here: if that proxy runs on this machine (cntlm, px), have it refuse local
  addresses. ([#622](https://github.com/laurentftech/pi-outpost/pull/622))
- **A refused connection says why, and what to do about it**: a host not in the list, a name that leads to
  a refused address, or a company proxy that asks for credentials, refuses the host or cannot be reached.
  ([#622](https://github.com/laurentftech/pi-outpost/pull/622))

### Fixed

- **An invalid request or answer in a command's network traffic no longer stops the server.** This concerned
  invalid answers to plain HTTP requests under `sandbox.allowedHosts`, and both invalid requests and
  answers in the relay to your registries and git hosts. The command now gets an error and the server
  keeps running.
  ([#622](https://github.com/laurentftech/pi-outpost/pull/622))
- **A command no longer waits forever when an answer is cut in its middle**, such as a package download
  through the relay to your registries.
  ([#622](https://github.com/laurentftech/pi-outpost/pull/622))

## [0.71.0] - 2026-11-30

### Added

- **The agent can ask to run one command outside the sandbox, and nothing runs until you answer.** Some commands need what no sandbox gives: under MXC on Windows, `git push` to a remote whose credential lives in your Windows Credential Manager failed with exit 128, because git's credential helper cannot start in the sandbox. The agent now asks to run that command by your own shell, as you. The dialog shows the command as it will run and says in red that it runs with no sandbox. **Run once** runs it, **Refuse** or no answer leaves it unrun. For a simple command, **Always for `git push`** keeps the answer as a rule of the project, listed and revoked under the shell's lock. A rule never covers a chained command (`git push; …`), and is never offered on an interpreter (`python`, `powershell`, …). `sandbox.outsideCommands: "never"` turns it off; `pi-outpost -p` never runs one.
  ([#620](https://github.com/laurentftech/pi-outpost/pull/620))

### Fixed

- **A commit signer that fails at once no longer takes the server down.** Under MXC on Windows, signing goes through the server; a `gpg` that refused before reading the commit (a missing key, a bad argument) made the server stop.
  ([#618](https://github.com/laurentftech/pi-outpost/pull/618))

## [0.70.0] - 2026-11-30

### Added

- **On Windows under MXC, `git fetch`, `pull` and `push` reach an HTTPS remote whose credential you saved in Settings › Accounts › Git hosts.** Git's credential helpers run through MSYS2's shell, which cannot start in the sandbox, so these commands failed with `could not read Username`. Git in the agent's shell now goes through pi-outpost's relay, which adds the credential on the server's side: the agent never sees it. Fetch and pull are not asked about; **a push is put to you first**, and refused or unanswered nothing is sent. A credential the host refuses says where to update it. When git starts an MSYS2 program anyway (a host without a saved credential), the command ends with a note saying why it failed and what to do.
  ([#617](https://github.com/laurentftech/pi-outpost/pull/617))

### Fixed

- **A formula with `\left( … \right)` exported to Word keeps its brackets around the group**, instead of loose parentheses that do not stretch.
  ([#615](https://github.com/laurentftech/pi-outpost/pull/615))
- **On Windows under MXC, commit signing in the agent's shell works when the server itself runs with git configuration in its environment** (`GIT_CONFIG_COUNT`): git refused every command with `missing config key`.
  ([#617](https://github.com/laurentftech/pi-outpost/pull/617))

## [0.69.0] - 2026-11-30

### Added

- **On Windows under MXC, one policy for the agent's shell and the confined terminal: a whitelist.** A command can read or write only what it opens — the project, the shell's folder, the tools on its path, your grants, and Windows' own folders — and the agent directory and the configuration stay denied. The drive roots and the folders on the way down to those are listable, not readable: file names there are visible, never their contents. The strict deny-list mode is gone, and with it the leak where a project on another drive than your profile could read the temporary folder. When Windows refuses the policy, the server retries once with less listed; refused again, the shell and terminal say why instead of failing silently.
  ([#595](https://github.com/laurentftech/pi-outpost/pull/595), [#592](https://github.com/laurentftech/pi-outpost/pull/592))
- **The project's automation files are held read-only, like `.git`.** `.vscode`, `.idea`, `.devcontainer`, `.claude`, `.husky`, `.pi`, `.gitmodules`, `.mcp.json` and `.envrc` name what an editor, a tool or direnv runs as you, outside the sandbox. A confined command can no longer change them, nor create them where they do not exist yet; one created anyway (a rename MXC on Windows lets through) is moved out of the project after the command, into the agent directory, and the agent is told. Open them for one command with `run_with_grant`, or for good with `sandbox.automationWritable: true`.
  ([#598](https://github.com/laurentftech/pi-outpost/pull/598), [#606](https://github.com/laurentftech/pi-outpost/pull/606))
- **landstrip 0.22 is supported.** pi-outpost reads its new refusal format, so a refusal is one line for the agent and reaches the refusal log, as with 0.20. The full-app Docker image now ships landstrip 0.22.6, with its seccomp profile allowing exactly the namespaces 0.22 creates.
  ([#601](https://github.com/laurentftech/pi-outpost/pull/601), [#609](https://github.com/laurentftech/pi-outpost/pull/609))
- **On macOS and Linux, a sandbox cache shared by your projects.** Go, Cargo, npm, uv, pip and clang keep their downloads in `~/Library/Caches/pi-outpost/sandbox-cache` (macOS) or `~/.cache/pi-outpost/sandbox-cache` (Linux), writable by confined commands only, so a dependency is downloaded once rather than on every command — and nothing lands in your project any more (Go's `go/`, `.cargo/`, `.cache/clang`). `sandbox.cacheDir` moves it, as on Windows.
  ([#611](https://github.com/laurentftech/pi-outpost/pull/611))
- **The Docker image includes uv, and Python's headers.** uv is pinned by hash; C extensions (`pip install --no-binary …`) now build against `Python.h` instead of silently falling back to pure Python.
  ([#610](https://github.com/laurentftech/pi-outpost/pull/610), [#611](https://github.com/laurentftech/pi-outpost/pull/611))

### Fixed

- **In the Docker image, the pinned npm runs in the confined shell and terminal.** The agent's shell could not read npm's own package, and the terminal's login shell lost the image's search path: both fell back to an older npm.
  ([#610](https://github.com/laurentftech/pi-outpost/pull/610))
- **On macOS, a `pi-outpost.json` in the project no longer breaks pytest**, and nothing leaves a `Library/` folder in the project. The configuration's content stays refused; only `stat` answers now.
  ([#610](https://github.com/laurentftech/pi-outpost/pull/610))
- **On macOS, Go downloads verify their certificates** (they failed with `x509: OSStatus -26276`), and when SwiftPM's own sandbox is refused inside pi-outpost's, the agent is told to pass `--disable-sandbox`.
  ([#611](https://github.com/laurentftech/pi-outpost/pull/611))
- **On Windows, PowerShell by name is PowerShell 7 where it is installed**, so `&&` and `||` work; an access denied on a held path says which grant opens it; uv no longer warns about hard links on every install; the `uv.toml` made from `UV_DEFAULT_INDEX` is one uv accepts.
  ([#604](https://github.com/laurentftech/pi-outpost/pull/604), [#599](https://github.com/laurentftech/pi-outpost/pull/599))
- **A prompt sent while the session changes waits for it** instead of being refused after the composer was cleared, and an edited prompt stays on screen until its echo.
  ([#607](https://github.com/laurentftech/pi-outpost/pull/607))
- **The agent's sandbox notes are shorter**: the same refusal is told once per command, and a refused `bind` says that listening is off. Under `pi-outpost -p`, a host refused by `--grants` is no longer reported as refused by you.
  ([#610](https://github.com/laurentftech/pi-outpost/pull/610), [#611](https://github.com/laurentftech/pi-outpost/pull/611))
- **`npm run dev` opens Vite's interface with the server's token**, in a fresh clone too.
  ([#596](https://github.com/laurentftech/pi-outpost/pull/596))

### Changed

- pi-coding-agent 1.7.0 and mermaid 12.4, with patch and minor dependency updates.
  ([#597](https://github.com/laurentftech/pi-outpost/pull/597), [#600](https://github.com/laurentftech/pi-outpost/pull/600))

## [0.68.1] - 2026-11-27

### Fixed

- **On Windows under MXC, a domain-joined host whose security environment cannot open one denied path
  (CreateProcessSecurityEnvironment failing 0x80070005) no longer loses its shell entirely.** Since
  0.68.0's fix for the foreign-drive leak (#586), the level-2 policy also denied the entries beside the
  way down on the other drive; when one of them cannot be opened where Windows builds the security
  environment, the whole policy was refused and no confined command could start. As a last fallback
  (after the enumeration levels), the deny list is now pruned to what the host can open there — an
  openable folder such as the temporary directory stays denied, so the confinement canary still
  verifies and `bashRunner: "auto"` keeps working.
  ([#590](https://github.com/laurentftech/pi-outpost/pull/590))

## [0.68.0] - 2026-11-26

### Added

- **`pi-outpost sandbox doctor` and the agent's `sandbox_doctor` tool now name a confinement leak instead of leaving you to reconstruct it.** A canary leak was invisible in the report — the decision log records refusals only, so it read `last 0` next to the failure (#582). The snapshot now leads with a `confinement` section: the canary verdict as the interface shows it, a leak's reached attempts in words ("read a file beside the root"), a failed check's reason in one capped line. PATH probes and the link table are now classified against the policy the commands actually get (at the host's proven enumeration level): a granted tool beside the root stays `ok`, but a resolution outside the root and ungranted fails as `fail (policy)`, and a link target outside the root and ungranted is flagged `OUTSIDE THE ROOT, NOT GRANTED`. Probe details print one per line, so an error can no longer truncate a relay URL mid-string. The host CLI's probe battery also replays the beside-root canary (a marker in the host's temporary directory, read through the confined shell at the proven level): `ok` when refused, `fail (policy)` naming the bait when reached. Verified live on a Windows 11 24H2 host with MXC (build 26100.9711).
  ([#588](https://github.com/laurentftech/pi-outpost/pull/588), issues [#582](https://github.com/laurentftech/pi-outpost/issues/582), [#585](https://github.com/laurentftech/pi-outpost/issues/585))

## [0.67.2] - 2026-11-26

### Fixed

- **On Windows under MXC, a host whose build cannot list folders in the sandbox (enumeration level 2,
  e.g. a domain-joined machine) no longer leaves a foreign drive wholly readable.** At that level the
  policy had no enumerable folders, so the deny-by-name of what lies beside the way down on another
  drive than the root's was computed over nothing: the whole drive — the profile, the temporary
  directory, the confinement canary's beside-root bait — was readable in the confined shell and the
  verdict was `leaking`. The way down to the shell, the tools and the grants is now computed whatever
  the enumeration level, and what lies beside it on a foreign drive is denied by name at every level;
  `sandbox doctor` also shows the policy at the level the host proved (`policy at level N (what
  commands get)`), so it can no longer look confined while commands run at a lower level.
  ([#586](https://github.com/laurentftech/pi-outpost/pull/586), issue [#585](https://github.com/laurentftech/pi-outpost/issues/585))

## [0.67.1] - 2026-11-26

### Fixed

- **On Windows under MXC, a machine with the project on one drive and the profile, the tools or the
  temporary directory on another no longer reports `mxc does not confine` and refuses every command.**
  Since 0.67.0's fix for tools on another drive (#572), the way down on a foreign drive was made
  readable, but what lies beside it — the profile's `AppData\Local`, the temporary directory — stayed
  readable too, so the confinement canary's beside-root bait was read inside the confined shell and
  the verdict was `leaking`. What lies beside the way down on a foreign drive is now denied by name,
  exactly as beside the root on the root's drive; the command's own temporary folder stays writable.
  ([#583](https://github.com/laurentftech/pi-outpost/pull/583), issue [#582](https://github.com/laurentftech/pi-outpost/issues/582))

## [0.67.0] - 2026-11-25

### Added

- **`pi-outpost sandbox doctor` and the agent's `sandbox_doctor` tool: the sandbox reports its own state** —
  one read-only, paste-safe snapshot: identity (backend, MXC enumeration level on Windows), policy by class
  with each denial's reason class, the link/junction resolution table, network policy, the names of dropped
  environment variables (never their values), running relays, a confined probe battery whose results each
  name the responsible layer, and the project's last recorded refusals. `pi-outpost sandbox doctor --json`
  keeps stdout parseable.
  ([#578](https://github.com/laurentftech/pi-outpost/pull/578), issue [#573](https://github.com/laurentftech/pi-outpost/issues/573))

### Changed

- **`@earendil-works/pi-coding-agent` moves to `^1.6.1`** — truncated bash output is reported as
  `fullOutputError`, and the project-trust dialogs can name what was blocked.
  ([#579](https://github.com/laurentftech/pi-outpost/pull/579))

### Fixed

- **On Windows under MXC, tools installed on another drive than the project's resolve again by name** —\n  scoop on a second volume (`D:\…`), a partition as well as a second disk. The project root's drive is\n  readable whole, which is why tools on it always worked; on another drive only the tool folders were\n  allowed and their drive's root was not, so MXC refused to traverse it and `Get-Command node` found\n  nothing unless you granted the folder by hand. The way down on the other drive (its root and the\n  folders above the tool) is now readable, names only — contents beside the way stay denied — and a\n  junction's target is readable wherever the executable sits in it, its root included.\n  ([#574](https://github.com/laurentftech/pi-outpost/pull/574), issue [#572](https://github.com/laurentftech/pi-outpost/issues/572))\r
\n- **The network-refusal note no longer claims the sandbox refused the connection, nor that the Internet is\n  open, when the refusal came from the machine itself** — on an air-gapped machine, a `WSAEACCES (10013)`\n  in a command's output made the note say the sandbox refused it and that the Internet was open, while\n  without `sandbox.allowedHosts` the sandbox leaves outbound unrestricted and the machine's own firewall\n  refused. The note now says the connection was refused, that the sandbox closes only the addresses it\n  names, and that retrying will not help; the named-host and proxy branches are unchanged.\n  ([#575](https://github.com/laurentftech/pi-outpost/pull/575))\r
\n## [0.66.0] - 2026-11-25

### Added

- **On Windows under MXC, the agent's commits are signed through pi-outpost's relay, the key staying in
  the server.** GnuPG for Windows cannot start inside the sandbox (built without ASLR, which the process
  container enforces), and the private keys stay out of it anyway: a key a confined command can read is
  a key it can print and send anywhere. When your git configuration asks for signed commits, the
  confined shell's `gpg.program` points at a shim in the sandbox cache that POSTs the payload to a
  loopback-only relay in the server (per-launch token, sign only — verification is refused, body capped),
  which runs gpg unconfined with your real `HOME`/`GNUPGHOME` and returns only the signature. Where the
  relay cannot serve, `commit.gpgsign`/`tag.gpgsign` are forced off in the shell's environment and the
  startup line says to re-sign outside the sandbox, so no commit fails on a missing gpg.
  ([#565](https://github.com/laurentftech/pi-outpost/pull/565))

### Fixed

- **On Windows under MXC, a tool behind a link on the way down resolves on `PATH` again** — scoop's
  `current` junction to the active version. The junction's target is now readable like the link and is
  never denied as beside the way down, so `node`, `npm`, `npx` and the Node CLI shims resolve while the
  native shims in `shims` already did; everything else beside the way (`Scoop\buckets`, other versions,
  other projects) stays denied by name. ([#563](https://github.com/laurentftech/pi-outpost/pull/563))
- **The carried tool configuration is named only when your own file exists.** `MAVEN_ARGS`,
  `npm_config_userconfig` and `PIP_CONFIG_FILE` were set to the sandbox cache's copies unconditionally;
  now they are set only when the corresponding file exists in your profile, so a project cannot point
  them at a path of its own. ([#564](https://github.com/laurentftech/pi-outpost/pull/564))

## [0.65.2] - 2026-11-24

### Fixed

- **On Windows under MXC, a machine that refuses the sandbox policy over the listable folders keeps its
  tools working.** The fallback added in 0.65.1 dropped the whole enumeration layer, so a tool installed
  beside the project (a scoop shim, a global npm CLI) no longer resolved by path — `node.exe not found`.
  pi-outpost now steps the enumeration down one level at a time: first without the ancestors of the
  grants (the profile's folders, the ones a domain machine refuses), keeping the tools' ancestors
  listable; only then without any listable folder. Confined the same at every level. To resolve a tool
  beside the root regardless, list its ancestor folders in [`sandbox.readOnlyPaths`](docs/sandboxing.md).
  ([#560](https://github.com/laurentftech/pi-outpost/pull/560))

## [0.65.1] - 2026-11-24

### Fixed

- **On Windows under MXC, the agent's shell runs again on machines where Windows refuses the sandbox
  policy over the listable folders** — a domain-joined, non-admin account, where every command was
  refused with `CreateProcessSecurityEnvironment failed (HRESULT = 0x80070005)`. pi-outpost now replays
  the command once on the policy without that layer, confined the same (the folders beside the path to
  the project stay denied, the agent directory and the configuration too), and remembers the host: later
  policies skip the layer. On such a host, a tool installed beside the project is no longer resolvable by
  path until granted (`run_with_grant` or `sandbox.readOnlyPaths`). ([#557](https://github.com/laurentftech/pi-outpost/pull/557))

## [0.65.0] - 2026-11-24

### Added

- **On Windows under MXC: your package managers' configuration reaches the agent's confined shell,
  without its secrets.** `uv.toml`, `pip.ini`, `.npmrc`, Maven's `settings.xml`, `gradle.properties`,
  Cargo, Go and NuGet configuration are carried in, each credential taken out. A registry that needs
  them is reached through a relay in the server, which adds them: a command never holds a mirror's
  password. ([#555](https://github.com/laurentftech/pi-outpost/pull/555))
- **`"sandbox.privateNetwork": true` opens the private network on Windows** — your company's package
  mirror, the intranet. Absent, it stays closed, and a refused connection now says so, naming the host
  and this setting. ([#555](https://github.com/laurentftech/pi-outpost/pull/555))

### Fixed

- On Windows under MXC, a tool installed beside the project — a globally installed npm CLI — runs:
  the folders above it can be listed, never read. A scoop shim outside your home is followed to its
  program. ([#555](https://github.com/laurentftech/pi-outpost/pull/555))
- Behind a company proxy, your `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` and `NO_PROXY` reach the
  agent's confined commands, so downloads no longer time out. A proxy address that carries a user and
  password is a credential and is not passed; the startup line names it. ([#555](https://github.com/laurentftech/pi-outpost/pull/555))
- In PowerShell, a program that writes to a redirected stderr (`2>&1`) and exits 0 no longer reads as
  a failure. ([#555](https://github.com/laurentftech/pi-outpost/pull/555))

## [0.64.1] - 2026-11-22

### Fixed

- On a machine with a mapped network drive, a confined PowerShell command no longer starts its output with a garbled `InitializeDefaultDrives` error: PowerShell prints it for a drive the sandbox does not reach, and the line is now left out. ([#548](https://github.com/laurentftech/pi-outpost/pull/548))
- The agent is told that a process a command starts in the background ends with that command, and to keep a long job in one command with a timeout or in the terminal. Under MXC on Windows it is also told that WMI is unavailable, and how to read the free memory. ([#548](https://github.com/laurentftech/pi-outpost/pull/548))
- When SQLite cannot open a database in a folder granted read-only (a WAL database), a note suggests `?immutable=1` or a write grant. ([#548](https://github.com/laurentftech/pi-outpost/pull/548))
- The agent is told that `~` in its shell is the project, and where your own home is: a `~/…` path you or a document give is read there, after you approve it. Scripts find it in `PI_OUTPOST_USER_HOME`. ([#550](https://github.com/laurentftech/pi-outpost/pull/550))

## [0.64.0] - 2026-11-22

### Added

- **A project's extensions, packages and MCP servers run only once you allow them.** An extension
  is code that runs in pi-outpost itself, outside the sandbox; the agent may write one, and a cloned
  project may bring some. Each one the project brings — `.pi/extensions`, what `.pi/settings.json`
  names, the MCP servers of `.pi/mcp.json` — is asked about once: its path, its code one click away,
  Allow or Refuse. A change to it asks again; Settings → Extensions lists what you decided. Those a
  project already has ask once after this update. Your own extensions (`~/.pi/agent`) and a package
  you install from Settings are not asked about.
  ([#539](https://github.com/laurentftech/pi-outpost/pull/539), [#541](https://github.com/laurentftech/pi-outpost/pull/541))
- **On Windows under MXC: Python's asyncio, and the common toolchains.** pytest-asyncio, uv, npm,
  pip, Cargo and the tools installed for your account run in the agent's confined shell, with a
  sandbox cache of their own.
  ([#524](https://github.com/laurentftech/pi-outpost/pull/524), [#528](https://github.com/laurentftech/pi-outpost/pull/528), [#529](https://github.com/laurentftech/pi-outpost/pull/529))
- **A machine that cannot confine says so, once, with what to do.** A Windows without the update
  MXC needs (or before 24H2) shows a dialog naming the build, the update, and the way round:
  **`pi-outpost config --unconfine`**, which sets `"sandbox.bashRunner": "none"` and says what that
  costs. The padlock reads "Windows update needed" and opens it again.
  ([#534](https://github.com/laurentftech/pi-outpost/pull/534), [#537](https://github.com/laurentftech/pi-outpost/pull/537))

### Changed

- **The repository's `.git` is read-only to the agent's confined commands.** Reading it, `git status`,
  `diff` and `log` work; a commit asks for a grant on `.git` — "for this session" covers a session's
  commits. `"sandbox.gitWritable": true` leaves it writable.
  ([#543](https://github.com/laurentftech/pi-outpost/pull/543))
- **The server always asks for its token.** Without `server.token` it makes one, kept in the agent
  directory; the printed address carries it. Opened without it, a browser shows the token screen once.
  ([#528](https://github.com/laurentftech/pi-outpost/pull/528))
- **The sandbox speaks only when it refused something.** A failed command no longer ends with a note
  about the sandbox; a PowerShell command that does not parse says so, Python's messages arrive
  intact, a command given no timeout stops after five minutes, and a refused grant is not asked again
  in the same turn. ([#532](https://github.com/laurentftech/pi-outpost/pull/532))
- **pi 1.6.0.** GPT-6.2 Sol becomes the default model of the OpenAI providers; the find tool's path
  patterns are relative to the folder searched. ([#538](https://github.com/laurentftech/pi-outpost/pull/538))

### Fixed

- **A repository's configuration runs nothing in pi-outpost** (GHSA-6w2r-6jpf-5ccr, low): the git
  behind the Files badges and the history no longer runs commands a repository's configuration names.
  ([#543](https://github.com/laurentftech/pi-outpost/pull/543))
- **PDFs stay within the model's image limit**, and the extraction budget follows the pages asked for.
  ([#530](https://github.com/laurentftech/pi-outpost/pull/530))

## [0.63.3] - 2026-11-19

### Changed

- **The Docker images are built on the latest Node 24 base image.** ([#521](https://github.com/laurentftech/pi-outpost/pull/521))

### Fixed

- **Opening the file already shown, while looking at the conversation, shows it again.**
  Double-clicking it in Files, a search hit, a link in the conversation, the Work Plan or
  Outcome used to leave you on the conversation. ([#517](https://github.com/laurentftech/pi-outpost/pull/517))

## [0.63.2] - 2026-11-18

### Changed

- **pi 1.5.2.** A session whose working directory no longer exists can be forked instead of
  failing to open (Continue, Fork or Cancel), and `/import` no longer leaves a duplicate copy
  of such a session. ([#515](https://github.com/laurentftech/pi-outpost/pull/515))
- **The draw.io viewer is updated to 32.7.4.** ([#515](https://github.com/laurentftech/pi-outpost/pull/515))

### Fixed

- **The folded statuses' list stays open** while extensions update them: a counter or a timer
  rewritten several times a second no longer closes it as soon as it opens.
  ([#514](https://github.com/laurentftech/pi-outpost/pull/514))
- **Closing a timeline or a structured document right after copying or saving its figure**
  no longer leaves its "copied" notice to fire into a view that is gone.
  ([#515](https://github.com/laurentftech/pi-outpost/pull/515))

## [0.63.1] - 2026-11-17

### Changed

- **Dismiss the bar above a conversation you looked at from a file.** Its ✕, at the right
  end where the file viewer's own is, closes every open file and stays in the conversation,
  asking first over unsaved edits. Its buttons now match the file toolbar's size.
  ([#508](https://github.com/laurentftech/pi-outpost/pull/508))
- **The file toolbar's controls are easier to hit:** each is at least 24 pixels high.
  ([#509](https://github.com/laurentftech/pi-outpost/pull/509))
- **In a draw.io touch-up, the bend Delete will remove is shown in orange** once you click
  its handle. ([#511](https://github.com/laurentftech/pi-outpost/pull/511))

### Fixed

- **A search hit opens the right file** when the search ran in a folder or on a single file,
  instead of a path counted from the project root. ([#507](https://github.com/laurentftech/pi-outpost/pull/507))
- **A file named in a `git diff` or `git show` opens where the project has it** when the
  project is a folder inside its repository; a file outside the project opens nothing.
  ([#507](https://github.com/laurentftech/pi-outpost/pull/507))
- **The folded Work Plan no longer covers the file toolbar's edit and close buttons**, and a
  double click on a ✕ no longer opens the plan by accident. Its preview fits its tasks.
  ([#508](https://github.com/laurentftech/pi-outpost/pull/508))
- **An edited prompt stays on screen** while the conversation rewinds, instead of vanishing
  until the agent accepts it. ([#512](https://github.com/laurentftech/pi-outpost/pull/512))

## [0.63.0] - 2026-11-16

### Added

- **Durable sandbox rules from recorded refusals.** What the agent's confined shell was
  refused (paths, network hosts, MXC denials) is recorded per project, and a command's
  output now names what the sandbox refused it. From those records, or from a grant
  dialog, you can make rules that always allow or always refuse; they are kept under the
  agent directory, consulted before any question, never made by the agent, and off under
  `sandbox.grants` `"never"`. On Windows, the shell tool's `diagnose` reruns a failed
  command under a narrower sandbox to report what was refused.
  ([#504](https://github.com/laurentftech/pi-outpost/pull/504))
- **Split the file viewer and the conversation.** Read a file beside the conversation
  instead of replacing it. ([#493](https://github.com/laurentftech/pi-outpost/pull/493))
- **Large untracked directories no longer slow the Git view.** A directory with more
  than 2,000 untracked files appears as one entry badged `N+` in the tree, and Git status
  is sent as changes rather than in full each time.
  ([#496](https://github.com/laurentftech/pi-outpost/pull/496))
- **A seccomp profile for MXC on Linux in Docker**, replacing `seccomp=unconfined`: it
  keeps Docker's default profile and allows six more calls, with no extra capability.
  ([#501](https://github.com/laurentftech/pi-outpost/pull/501))

### Changed

- **MXC runs in process through its SDK** (`@microsoft/mxc-sdk` 1.1.0) for the agent's
  shell, the terminal on Linux and macOS, and the sandbox self-check; Microsoft's optional
  telemetry is asked off. Node.js 24.21 or 26.8 is now the minimum.
  ([#500](https://github.com/laurentftech/pi-outpost/pull/500), [#504](https://github.com/laurentftech/pi-outpost/pull/504))

### Fixed

- **Return to the latest message completes** when the browser cuts the smooth scroll short
  while a diagram finishes rendering, and a gesture of yours during the return wins over
  the page's growth. ([#498](https://github.com/laurentftech/pi-outpost/pull/498), [#499](https://github.com/laurentftech/pi-outpost/pull/499))
- **draw.io references in Markdown render without flicker.**
  ([#492](https://github.com/laurentftech/pi-outpost/pull/492))
- **The sandbox self-check no longer reports a leak** for every runner in the standalone
  executable. ([#504](https://github.com/laurentftech/pi-outpost/pull/504))

## [0.62.3] - 2026-11-12

### Fixed

- **Start reliably in Git workspaces, including on Windows.** Git changes noticed
  while the agent loads its extensions no longer crash the server with
  `clients is not iterable`.
  ([#490](https://github.com/laurentftech/pi-outpost/pull/490))

## [0.62.2] - 2026-11-11

### Fixed

- **Decode Outlook rich-text email without duplicating Unicode fallback characters.**
  ([#480](https://github.com/laurentftech/pi-outpost/pull/480))
- **Keep email text when multipart boundaries are missing and preserve loosely written
  HTML tables.** ([#481](https://github.com/laurentftech/pi-outpost/pull/481),
  [#483](https://github.com/laurentftech/pi-outpost/pull/483))
- **Stop the agent turn even when queued messages cannot be kept pending.**
  ([#484](https://github.com/laurentftech/pi-outpost/pull/484))
- **Close Windows pseudo-terminals when their shell exits.**
  ([#481](https://github.com/laurentftech/pi-outpost/pull/481))

## [0.62.1] - 2026-11-10

### Fixed

- **Thinking controls respect the model's minimum.** Models requiring reasoning no
  longer offer an unsupported `off` choice; models allowing it keep that choice.
  ([#478](https://github.com/laurentftech/pi-outpost/pull/478))
- **Find on-demand tools again after they leave the prompt.** `tool_search` can reload
  the extended Work Plan tools after inactivity. In embedded sessions, calling a
  remembered deferred tool from another extension also reactivates it.
  ([#474](https://github.com/laurentftech/pi-outpost/pull/474))

### Changed

- **Updated the pi engine to 1.5.1**, with tool-search, file-reading and grep fixes.
  When no model is configured, the Anthropic default is now Claude Opus 5.5.
  Eligible prompt caches can now be warmed while idle, which can incur provider
  charges; set `cacheWarming` to `"streaming"` for the previous behavior or `"off"`
  in `<agentDir>/settings.json` to disable warming.
  ([#478](https://github.com/laurentftech/pi-outpost/pull/478))
- More automated checks exercise malformed ZIP archives, email and structured-exchange
  documents. ([#472](https://github.com/laurentftech/pi-outpost/pull/472))
- Refreshed the project website, with clearer guidance on built-in sandboxing and
  deployment options. ([#475](https://github.com/laurentftech/pi-outpost/pull/475),
  [#476](https://github.com/laurentftech/pi-outpost/pull/476))

## [0.62.0] - 2026-11-08

### Added

- **Host questions under landstrip on Linux.** `sandbox.allowedHosts` now works with
  landstrip: the agent's shell reaches the listed hosts through the server's proxy, and a
  connection to any other host asks you, as under MXC and Seatbelt. An empty list asks about
  every host. ([#468](https://github.com/laurentftech/pi-outpost/pull/468))

### Changed

- **Docker: the agent's network asks you by default.** The image used to close the agent's
  network unless the operator opted in; it now reaches hosts only through the server's proxy,
  which asks you about each one. Existing volumes get `sandbox.allowedHosts: []` at startup.
  `ALLOW_AGENT_NETWORK=0` now refuses all networking, the proxy included, and `1` follows
  your configuration as before. The image ships landstrip 0.20.26, which also hides the
  server's processes from the agent's commands. ([#468](https://github.com/laurentftech/pi-outpost/pull/468))
- **Remote servers require encrypted transport.** A server listening beyond the loopback
  now refuses plain HTTP: configure a certificate for native HTTPS/WSS, or keep it on the
  loopback behind SSH or a TLS proxy. `server.allowInsecureHttp` (or
  `PI_OUTPOST_ALLOW_INSECURE_HTTP=1`) keeps plain HTTP for a hop you protect otherwise, with
  a warning. Loopback HTTP is unchanged. ([#463](https://github.com/laurentftech/pi-outpost/pull/463))

### Fixed

- Under landstrip, a refused operation is told to the agent in words instead of landstrip's
  JSON report, so a command that survived the refusal is no longer taken for a failed one;
  the startup line now says an empty host list asks about every host.
  ([#469](https://github.com/laurentftech/pi-outpost/pull/469))
- draw.io wires with a fixed end on a shape that has perimeter spacing end where draw.io
  draws them, and `drawio_check` judges those routes as drawn.
  ([#467](https://github.com/laurentftech/pi-outpost/pull/467))

## [0.61.0] - 2026-11-08

### Added

- **One actions menu per row in the Files tree.** Each file and folder now has a single
  `⋯` menu (also on right-click) instead of a row of unlabelled icons. Folders can be
  renamed, moved, deleted and downloaded like files. Select several entries with
  Shift-click or Ctrl/Cmd-click to delete, move, download or reference them together.
  **Download** saves a file as itself, and a folder or a selection as one `.zip`.
  The last move, rename or deletion can be undone (Undo, or Ctrl/Cmd+Z): deleted entries
  go to a temporary server trash, emptied at startup and after 24 hours.
  ([#438](https://github.com/laurentftech/pi-outpost/pull/438))
- **Git credentials for private repositories in Agent resources.** When a clone or refresh
  needs a login, the panel asks for a user name and token, stores them for that host and
  retries. Settings → Accounts lists the stored Git hosts and removes them. Git errors now
  show git's actual reason instead of its progress line. ([#428](https://github.com/laurentftech/pi-outpost/pull/428))
- **Host questions on Linux and macOS sandboxes.** Under MXC on Linux and macOS and under
  Seatbelt, a connection to a host missing from `sandbox.allowedHosts` now asks you
  instead of being refused silently. ([#429](https://github.com/laurentftech/pi-outpost/pull/429))
- Release files now carry signed build provenance: check a download with
  `gh attestation verify <file> -R laurentftech/pi-outpost`. ([#436](https://github.com/laurentftech/pi-outpost/pull/436))

### Fixed

- Terminal colours in tool output are rendered instead of printed as escape codes, in the
  app and in the HTML export. ([#427](https://github.com/laurentftech/pi-outpost/pull/427))
- A session whose first reply starts with a tool call is titled from its answer, not from
  the question alone. ([#449](https://github.com/laurentftech/pi-outpost/pull/449))

## [0.60.1] - 2026-11-06

### Fixed

- Hardened filesystem access, document parsing, command execution, URL validation and
  diagnostic logging against untrusted input. ([#420](https://github.com/laurentftech/pi-outpost/pull/420),
  [#422](https://github.com/laurentftech/pi-outpost/pull/422))

## [0.60.0] - 2026-11-05

### Added

- **Run the full app with Python in Docker.** A Compose recipe includes the web
  interface, agent, Python/venv and integrated terminal, with persistent projects
  and agent settings. The app runs as a non-root user and verifies shell and terminal
  confinement before serving. Agent shell networking is off by default and can be
  enabled explicitly by the operator. Releases now publish the tested Linux x64 image
  to `ghcr.io/laurentftech/pi-outpost`, with a version tag and `latest` for stable releases.
  The deployment guide documents the required sandbox profiles and host prerequisites.
  ([#416](https://github.com/laurentftech/pi-outpost/pull/416))

### Changed

- **Clearer contribution and security guidance.** The repository now documents
  contribution requirements, private vulnerability reporting, quality checks and
  their limitations. Bug and feature issue forms help provide useful reports.
  Server lint and broader JavaScript/TypeScript CodeQL analysis extend the existing
  checks; the analysis also reports existing findings that need triage.
  ([#418](https://github.com/laurentftech/pi-outpost/pull/418))
- **Updated dependency maintenance.** Bump glob and related locked dependencies.
  ([#415](https://github.com/laurentftech/pi-outpost/pull/415))

### Fixed

- **Keep stable extension symlinks across updates.** Adding an extension folder
  preserves the chosen symlink or Windows junction instead of saving its versioned
  target. The resource manager displays the configured folder and removes the correct
  entry without deleting its files. After repointing the link, restart pi-outpost to
  load the new extension code.
  ([#417](https://github.com/laurentftech/pi-outpost/pull/417))

## [0.59.1] - 2026-11-05

### Changed

- **Keep the conversation visible while answering questions.** Questions now appear
  below the timeline, leaving the context readable and scrollable. Short choices use
  up to two columns when there is room; long descriptions and narrow windows keep
  one column. Sandbox permission requests scroll their command, paths and explanation
  independently, with all three decision buttons kept visible.
  ([#412](https://github.com/laurentftech/pi-outpost/pull/412),
  [#413](https://github.com/laurentftech/pi-outpost/pull/413))
- **Install safely with npm 12.** Installation instructions and the updater explicitly
  allow the native scripts needed by the terminal and sandbox while blocking unrelated
  dependency scripts. Use `npx --allow-scripts=node-pty,koffi pi-outpost` with npm 12
  and a compatible Node version (24.15+ or 26+).
  ([#411](https://github.com/laurentftech/pi-outpost/pull/411))

### Fixed

- **Unanswered questions survive browser disconnections.** A connection lost during
  browser sleep no longer becomes a refusal sent to the agent. Questions without an
  extension-defined deadline reappear on reconnect, and a project waiting for your
  answer stays available even after its idle timeout. Starting a new session can
  still deliberately abandon an old question.
  ([#414](https://github.com/laurentftech/pi-outpost/pull/414))

## [0.59.0] - 2026-11-04

### Changed

- **Keep the conversation visible in narrow windows.** The Work Plan collapses
  automatically below 768 pixels and restores its desktop state when the window
  widens. The model selector and Settings resources also have clearer accessible
  names and improved contrast.
  ([#407](https://github.com/laurentftech/pi-outpost/pull/407))
- **Updated diagram and page editors.** Mermaid is now 12.3.0 and GrapesJS 0.23.9.
  ([#407](https://github.com/laurentftech/pi-outpost/pull/407))

### Fixed

- **Send queued messages immediately after an interruption.** “Send now” starts a
  new turn with the pending messages, including when the agent was running a tool.
  Stopping the agent keeps pending messages ready for the next prompt. Long
  conversations no longer create a second page scrollbar.
  ([#405](https://github.com/laurentftech/pi-outpost/pull/405))
- **Reuse document tools after reopening a session.** Tools discovered for PDFs,
  Word documents, presentations and spreadsheets are restored when the session
  resumes. Repeating an earlier tool call works without another discovery step.
  ([#406](https://github.com/laurentftech/pi-outpost/pull/406))
- **HTTPS commands work in the macOS sandbox.** The sandbox now permits the
  system certificate trust service needed to validate HTTPS connections.
  ([#405](https://github.com/laurentftech/pi-outpost/pull/405))

## [0.58.0] - 2026-11-03

### Added

- **Add and remove pi packages from Settings.** Under Extensions → Packages,
  **Add a package** takes an npm name (`openlore`, `@scope/name`, or
  `name@1.2.3` to pin that version) and installs it for all projects or for
  this project only. The name is looked up on the registry your npm
  configuration uses first, and the confirmation names the version that will
  be installed. **Remove** uninstalls a package; it keeps running until
  pi-outpost restarts, so it stays listed with **Undo** until then. Nothing
  changes while an agent is working, and `extensionLock` forbids both.
  ([#404](https://github.com/laurentftech/pi-outpost/pull/404))

### Changed

- **Queued messages are lighter.** A message waiting for the agent now looks
  like a sent one, only paler, without a frame or a heading; a single line under
  the queue says "queued", with "send now" as a plain link. When the queue
  cannot be sent (a message an extension queued, or the connection dropped), the
  line still says "queued", without the link.
  ([#403](https://github.com/laurentftech/pi-outpost/pull/403))
- **The restart notice names each package once, by its latest change.** It now
  covers packages added and removed, and drops one put back as it was.
  ([#404](https://github.com/laurentftech/pi-outpost/pull/404))

## [0.57.0] - 2026-11-02

### Added

- **Change a message the agent has not read yet.** A message you send while the
  agent works waits until the end of its current step. It now shows below the
  running turn, marked as queued, with the usual ✎ to rewrite it and a ✕ to
  take it out; once the agent reads it, it joins the conversation where it was
  read. If the agent reads it while you are editing it, your edit lands in the
  composer instead of being lost.
  ([#400](https://github.com/laurentftech/pi-outpost/pull/400))
- **Send queued messages now.** One button sends everything that is queued at
  once. After a stop, it sends them without your typing a new message. While
  the agent works, it first stops the current step, and tells you so before
  doing it: a reply being written is dropped and a running tool is stopped,
  while the work already done is kept.
  ([#400](https://github.com/laurentftech/pi-outpost/pull/400))

### Changed

- **A turned-off sandbox shows the shell's lock open.** With `"sandbox": false`,
  the agent's shell runs with every right of the server's account; the lock next
  to the model now says so, instead of showing nothing. Where this machine can
  confine the shell, it offers `pi-outpost config --confine`, which now turns
  the sandbox back on (after checking the runner) and tells you that the
  agent's file tools are limited to the project again.
  ([#402](https://github.com/laurentftech/pi-outpost/pull/402))
- **Pi SDK 1.5.0.** The npm CLI and server use the updated SDK, which also brings
  the `undici` security fix it had been pinning out.
  ([#399](https://github.com/laurentftech/pi-outpost/pull/399))

### Fixed

- **Messages sent in quick succession reach the agent in the order you sent
  them.** A message naming files with `@` could be overtaken by a plain one
  sent right after it.
  ([#401](https://github.com/laurentftech/pi-outpost/pull/401))
- **A message queued before a stop no longer vanishes.** It disappeared from the
  screen while the agent kept it and sent it with your next message; it now
  stays visible, and can be changed, removed or sent.
  ([#400](https://github.com/laurentftech/pi-outpost/pull/400))

## [0.56.0] - 2026-11-01

### Changed

- **The agent is now sandboxed by default.** This is the main change of this
  release. If your configuration has no `sandbox` section, the agent can now read
  and write only inside the project, and its shell runs in the operating
  system's sandbox: MXC on Windows and Linux, Seatbelt on macOS. Commands run
  once the sandbox has passed its check; where it cannot confine — a Windows 11
  build without the August 2026 update, a container without user namespaces —
  the shell refuses every command and says why. To get an unconfined shell
  back, set `"bashRunner": "none"` in `sandbox`; to turn the sandbox off
  entirely, `"sandbox": false`. A configuration that already has a `sandbox`
  section behaves as before. The agent can no longer write pi-outpost's
  configuration file, and `pi-outpost init` writes this default out.
  ([#397](https://github.com/laurentftech/pi-outpost/pull/397))
- **A shorter README.** Setup, configuration, the command line, features,
  deployment and integrations each have their own guide under `docs/`.
  ([#398](https://github.com/laurentftech/pi-outpost/pull/398))
- The draw.io viewer is updated to 32.6.9.
  ([#386](https://github.com/laurentftech/pi-outpost/pull/386))

### Added

- **Confine an unconfined shell in one command.** When your configuration runs
  the shell unconfined and this machine can confine it, the lock next to the
  model is highlighted and says so; `pi-outpost config --confine` checks the
  sandbox, then switches it on in your configuration file.
  ([#397](https://github.com/laurentftech/pi-outpost/pull/397))
- **Let a confined command through, once or for the session.** When a sandboxed
  command connects to a host that is not allowed, or the agent needs a folder
  beside the project, you are asked, and choose this command only, this session,
  or no. The agent directory, the configuration and `.pi` folders are never
  offered. ([#392](https://github.com/laurentftech/pi-outpost/pull/392))
- **Run one turn from the terminal.** `pi-outpost -p "<prompt>"` answers on
  stdout and exits, without a browser; `-p -` reads the prompt from stdin and
  `--json` prints every event.
  ([#395](https://github.com/laurentftech/pi-outpost/pull/395))
- **Search file contents from the Files panel.** The magnifying glass searches
  text files and the text of PDFs; a hit opens the file at the match.
  ([#385](https://github.com/laurentftech/pi-outpost/pull/385))
- **Graphs with straight, readable wires that keep their layout.** Structured
  graphs are drawn with right-angled wires routed like draw.io's, and a layout you
  adjust — by dragging, or touched up in draw.io — is kept beside the document and
  reused when the model is revised.
  ([#390](https://github.com/laurentftech/pi-outpost/pull/390))
- **`drawio_check` checks where wires meet.** It warns about wires that share a
  point while carrying different data, exits facing the wrong way, long detours
  and needless bends, with advice that settles the diagram.
  ([#389](https://github.com/laurentftech/pi-outpost/pull/389))

### Fixed

- **Tools installed for your user run in the Windows sandbox.** A confined
  command finds what `PATH` finds (Python in your profile, for example), and a
  bare `sandbox.bashShell` such as `pwsh.exe` is looked up on `PATH`.
  ([#393](https://github.com/laurentftech/pi-outpost/pull/393))
- **The PowerShell confinement check reports again**, instead of always showing
  "confinement unchecked". ([#388](https://github.com/laurentftech/pi-outpost/pull/388))
- **Two arrangements saved at once both stick on Windows.**
  ([#394](https://github.com/laurentftech/pi-outpost/pull/394))
- **`drawio_check`'s advice is read in linear time**, whatever a diagram's labels
  hold. ([#396](https://github.com/laurentftech/pi-outpost/pull/396))

## [0.55.0] - 2026-10-29

### Added

- **Ask a side question while the agent works.** Use `/btw` to ask about the
  conversation without interrupting the running turn. The answer appears above
  the composer, supports follow-up questions, and stays out of the agent's
  conversation and saved session. Side answers use the session's model with no
  tools, in both embedded and RPC runtimes.
  ([#383](https://github.com/laurentftech/pi-outpost/pull/383))

### Changed

- **Load specialist tools when they are needed.** Document and project-model tools
  stay available through `tool_search` and extension calls without adding all their
  schemas to every request. Tools loaded by search follow the same inactivity
  rules as tools published when a document is named.
  ([#382](https://github.com/laurentftech/pi-outpost/pull/382))
- **Keep diagram, poster and structure tools out of idle conversations.** These
  tools now load through `tool_search` too, with guidance explaining which tool
  families the agent can find.
  ([#384](https://github.com/laurentftech/pi-outpost/pull/384))

### Fixed

- **Keep on-demand tools hidden across conversation rewinds.** Restoring or
  rewinding a conversation no longer republishes tools that should stay inactive.
  ([#381](https://github.com/laurentftech/pi-outpost/pull/381))
- **Find the Word extractor on Windows.** Searching for “Word document” includes
  `docx_extract` even when the Windows-only comparison tool is available.
  ([#384](https://github.com/laurentftech/pi-outpost/pull/384))

## [0.54.0] - 2026-10-28

### Added

- **Drop desktop files straight into a workspace folder.** Drag files onto a folder
  in the Files tree, or onto Workspace root, to import them there without attaching
  them to the conversation. Progress, saved paths and individual errors stay visible
  when you close and reopen Files. Existing names receive a numeric suffix instead
  of being overwritten. Imports accept files up to 25 MB; folder drops and read-only
  destinations are refused, and changing workspace stops the remaining batch.
  ([#379](https://github.com/laurentftech/pi-outpost/pull/379))

## [0.53.0] - 2026-10-28

### Added

- **Touch up a poster's draw.io diagram in place.** In pi-outpost, double-click a
  diagram picture to edit its page, or open it in draw.io desktop. Returning to the
  poster refreshes every picture of that page, keeping its position and width;
  one undo restores them all. Unsaved touch-ups are kept unless you discard them.
  ([#376](https://github.com/laurentftech/pi-outpost/pull/376))
- **See why a session is slow to open.** A new session, session switch or fork taking
  at least two seconds logs the time spent shutting down the previous session,
  loading the new one and binding extensions. An extension binding that finishes
  later reports its completion too, helping diagnose slow MCP connections.
  ([#377](https://github.com/laurentftech/pi-outpost/pull/377))

### Fixed

- **The poster's Format panel starts from what you see.** Inherited fonts, sizes,
  colours and alignment are shown correctly, and the size arrows step from those
  values without accidental dragging. Font sizes stay positive and in pixels,
  line spacing is a multiple of the text size, and invalid colours are refused.
  The panel follows the light or dark theme and its colour picker stays in view.
  ([#375](https://github.com/laurentftech/pi-outpost/pull/375))

## [0.52.0] - 2026-10-27

### Added

- **draw.io diagrams in posters.** In the poster editor, **Insert ▾ → draw.io diagram…** lists
  the project's diagrams page by page and puts the one you choose into the selected frame or
  onto the page. The agent can lay out a frame naming a diagram, and the editor draws it when
  the poster opens. ([#370](https://github.com/laurentftech/pi-outpost/pull/370))
- **The project's pictures in posters.** **Insert ▾ → Picture from the project…** lists the
  project's SVG, PNG, JPEG, GIF and WebP files, including the figures the agent drew. An SVG
  stays sharp at any size; the agent can name a picture file in a frame too.
  ([#371](https://github.com/laurentftech/pi-outpost/pull/371))
- **The agent checks its posters.** After writing a poster, the agent runs `poster_check`,
  which says what the editor would refuse, drop or leave empty, so it fixes the poster before
  you open it. ([#373](https://github.com/laurentftech/pi-outpost/pull/373))
- **Wires that cross boxes are caught.** `drawio_check` now warns when a wire runs through a
  box or its label sits on one, so the agent can tidy its diagram. In touch-up, a **wires**
  control draws the selected wires, or all of them, straight, orthogonal or curved.
  ([#374](https://github.com/laurentftech/pi-outpost/pull/374))

### Fixed

- **A poster open in the viewer shows the agent's new version** as soon as it rewrites the
  file, unless you have unsaved touch-ups, which are kept. ([#369](https://github.com/laurentftech/pi-outpost/pull/369))
- **Posters with text pasted from Word export to Word and PowerPoint** instead of failing with
  "this browser could not draw the page as a picture"; an export that still fails says why.
  ([#372](https://github.com/laurentftech/pi-outpost/pull/372))
- **Opening a poster no longer asks to discard changes you never made**, when the editor filled
  frames on opening. ([#373](https://github.com/laurentftech/pi-outpost/pull/373))
- **No more stray "git log failed" at the bottom of the conversation.** The commit map only
  follows the repository while its menu is open, and a failure shows in the menu, saying why
  git failed (too slow, not found, too much output). ([#368](https://github.com/laurentftech/pi-outpost/pull/368))

## [0.51.0] - 2026-10-26

### Added

- **Pictures, text boxes and shapes in posters.** In the poster editor, **Insert ▾** adds a
  picture from your computer, a text box or a shape (rectangle, ellipse, arrow, star, speech
  bubble…). Double-click an empty frame the agent laid out, or drop a file on the page, to put
  a picture in it. Pictures are shrunk to 1200 px and kept inside the poster file, and they
  still go out with it to Word and PowerPoint.
  ([#365](https://github.com/laurentftech/pi-outpost/pull/365))
- **The agent keeps your pictures and can draw.** The agent reads each picture as a short
  marker and puts the picture back when it edits the poster, so its edits never drop one. It
  can also lay out empty frames for your pictures and draw simple illustrations, which move
  and resize as one piece. ([#365](https://github.com/laurentftech/pi-outpost/pull/365))
- **Open WebUI's model can look at a poster's pictures.** With a model that reads images,
  `get_poster` can hand it the poster's pictures as images.
  ([#366](https://github.com/laurentftech/pi-outpost/pull/366))

### Fixed

- **The poster page stays still under your clicks.** The page is kept in view after you
  scroll, pinch or zoom, without ever fighting the editor's own fit, so a click on a text or
  a drawing selects it at once. ([#367](https://github.com/laurentftech/pi-outpost/pull/367))

## [0.50.0] - 2026-10-25

### Added

- **Posters you can retouch.** Ask the agent for a poster, a worksheet or a slide and it
  writes a printable `.poster.html` page (A4, A3 or 16:9). The file viewer opens it in an
  editor: double-click a text to correct it, drag a pictogram, change colours, fonts and
  sizes, then save it back to the file. Unsaved touch-ups are not dropped without asking.
  ([#361](https://github.com/laurentftech/pi-outpost/pull/361))
- **Posters to Word and PowerPoint.** From the editor, download the poster as a Word page,
  a PowerPoint slide or HTML. In Word and PowerPoint the poster is a picture at print
  resolution: correct texts in the editor, then export again.
  ([#361](https://github.com/laurentftech/pi-outpost/pull/361))
- **Posters in Claude Desktop.** A second extension, `pi-outpost-posters.mcpb`, attached to
  each release, shows the same editor inside Claude.
  ([#361](https://github.com/laurentftech/pi-outpost/pull/361))
- **Posters in Open WebUI.** The tool server creates, shows and lists posters for each user.
  When saving is configured, touch-ups made in the embed are kept as a new revision that
  the model reads back; an older embed cannot overwrite a newer revision.
  ([#361](https://github.com/laurentftech/pi-outpost/pull/361),
  [#362](https://github.com/laurentftech/pi-outpost/pull/362))

### Changed

- **Open WebUI embeds follow the host theme.** Planning and poster views switch between
  light and dark with Open WebUI. ([#362](https://github.com/laurentftech/pi-outpost/pull/362))

### Fixed

- **Extension statuses keep their semantic colours.** Statuses an extension styles as
  success, warning or error (pi-blackhole's gauges, for instance) are shown in colour
  instead of plain text, including in the standalone executables.
  ([#360](https://github.com/laurentftech/pi-outpost/pull/360))
- **Dependency security updates.** `fast-uri` 3.1.9 fixes four URI parsing advisories;
  `undici` moves to 8.12.3. ([#363](https://github.com/laurentftech/pi-outpost/pull/363),
  [#364](https://github.com/laurentftech/pi-outpost/pull/364))

## [0.49.0] - 2026-10-23

### Added

- **Coloured extension statuses.** Status badges keep the foreground colours, bold,
  dim, italic and underline styling sent by extensions, both in the header and in
  the overflow list. Hover titles remain plain text.
  ([#356](https://github.com/laurentftech/pi-outpost/pull/356))
- **Release notes readable by agents.** The npm package now carries `CHANGELOG.md`
  at its root, so agents and tools can read what changed without starting the server.
  ([#356](https://github.com/laurentftech/pi-outpost/pull/356))

### Changed

- **Pi SDK 1.4.0.** The npm CLI and server use the updated SDK.
  ([#356](https://github.com/laurentftech/pi-outpost/pull/356))

## [0.48.0] - 2026-10-23

### Added

- **Update the agent's pi packages from the terminal.** `pi-outpost update --extensions`
  installs the newest version of every npm pi package the agent loads, with the same rules
  as Settings: pinned packages stay put, a failed lookup is reported rather than called up to
  date, and `extensionLock` refuses. `pi-outpost update --all` updates pi-outpost, then the
  packages, and works from a standalone executable too. Plain `pi-outpost update` now ends
  by naming the packages that have a newer version.
  ([#351](https://github.com/laurentftech/pi-outpost/pull/351))
- **Choose the shell of each terminal.** A new terminal tab offers the shells installed on
  the machine, and defaults to PowerShell on Windows. The terminal's height can be resized
  and is remembered, the usual copy and paste shortcuts work, and its shell sessions come
  back after a reconnect. ([#355](https://github.com/laurentftech/pi-outpost/pull/355))
- **A System theme.** Next to Light and Dark, the header offers System, which follows your
  operating system. ([#355](https://github.com/laurentftech/pi-outpost/pull/355))
- **Git changes beside the scrollbar.** The file editor and the read-only source view mark
  every Git change next to the scrollbar; click a marker to jump to it, even when it is
  out of view. ([#355](https://github.com/laurentftech/pi-outpost/pull/355))
- **Credits.** Settings have a Credits page listing the third-party software pi-outpost
  includes, readable offline. ([#355](https://github.com/laurentftech/pi-outpost/pull/355))

### Changed

- **Opening a file no longer attaches it to your message.** Files you browse stay out of
  the composer; attach or pin one when you want the agent to see it.
  ([#355](https://github.com/laurentftech/pi-outpost/pull/355))
- **Restart the session at any time.** Settings always offer a session restart, to reload
  extensions and MCP servers without changing the configuration.
  ([#355](https://github.com/laurentftech/pi-outpost/pull/355))

### Fixed

- **Images and codemode in the standalone executable.** The agent saw no image (`read` on
  a picture answered "Image omitted") and codemode scripts failed to start; both now work in
  the executable as they do from npm.
  ([#353](https://github.com/laurentftech/pi-outpost/pull/353))
- **A Mermaid diagram drawn again no longer vanishes.** Turning a diagram back to an
  orientation it already had left the block with its buttons and no picture.
  ([#354](https://github.com/laurentftech/pi-outpost/pull/354))

## [0.47.0] - 2026-10-22

### Added

- **Tracked changes and comments in Word documents.** `docx_extract` with `review: true`
  marks every insertion, deletion and move where it sits, anchors each comment on its text,
  and closes with a list of them all — author, date, section, replies and whether the
  thread is resolved — so the agent can analyse the impact of a revision. The default
  reading now says when a document holds tracked changes or comments it does not show.
  ([#347](https://github.com/laurentftech/pi-outpost/pull/347))
- **Compare two versions of a Word document, on Windows.** When a document was revised
  without tracked changes, `docx_compare` has desktop Microsoft Word compare the two
  versions and returns every difference with the same markers, under its section; it can
  also save Word's compared document for you to open. Where Word is not available, the
  agent names the manual path: Review → Compare in Word.
  ([#348](https://github.com/laurentftech/pi-outpost/pull/348))

### Fixed

- **Word documents read as they now stand.** Moved text comes back once, at its
  destination; a table row deleted with tracking is no longer read as a row; and formatting
  replaced by a tracked change is no longer read as current.
  ([#347](https://github.com/laurentftech/pi-outpost/pull/347))
- **No Word left running after a timeout.** When rendering or comparing a Word document
  ran out of time, the Word it had started kept running, invisible; it is now ended.
  ([#348](https://github.com/laurentftech/pi-outpost/pull/348))

## [0.46.0] - 2026-10-20

### Added

- **Draw.io diagrams in replies.** Diagrams included in agent replies are interactive, and
  you can ask the agent to adjust one in place. ([#345](https://github.com/laurentftech/pi-outpost/pull/345))

## [0.45.0] - 2026-10-20

### Added

- **draw.io diagrams, seen and made.** A `.drawio` file opens drawn in the file viewer, by
  draw.io's own viewer — every page, zoom, dark mode — with nothing fetched from anywhere;
  "open in draw.io" hands it to draw.io desktop for editing, and the view follows the saved
  file. The agent writes draw.io diagrams and checks them with `drawio_check`.

## [0.44.0] - 2026-10-20

### Added

- **The commit history is a metro map.** The branch chip's menu draws the checked-out
  line and every local branch as parallel coloured lines, with merges as curves, branch
  names at their tips and tags on their commits. The checked-out line always runs first,
  in green. A commit or a branch made in a terminal shows up while the menu is open.
  ([#341](https://github.com/laurentftech/pi-outpost/pull/341))
- **What's changed, after an update.** This changelog now ships inside pi-outpost: once
  updated, the app names the version you came from and shows what changed since, without
  going online. The notice of a newer version links its release notes.
  ([#342](https://github.com/laurentftech/pi-outpost/pull/342))

## [0.43.0] - 2026-10-20

### Added

- **A change gutter in the editor**: a bar beside each line added or changed since HEAD,
  a notch where lines were removed. A click shows what was there and, while editing,
  reverts that change into the draft. The git state now follows commits, checkouts and
  resets made outside the app. ([#338](https://github.com/laurentftech/pi-outpost/pull/338))

### Fixed

- A confined shell's history is kept out of the project.
  ([#340](https://github.com/laurentftech/pi-outpost/pull/340))
- The header's controls stay on one row. ([#339](https://github.com/laurentftech/pi-outpost/pull/339))
- `show_planning` repeats its summary in its structured content.
  ([#336](https://github.com/laurentftech/pi-outpost/pull/336))

## [0.42.0] - 2026-10-19

### Added

- **Provider accounts**: sign in to model providers and manage the accounts from the app.
  ([#335](https://github.com/laurentftech/pi-outpost/pull/335))
- **A lock that shows confinement was verified**, not only configured.
  ([#334](https://github.com/laurentftech/pi-outpost/pull/334))
- **More sandbox runners**: Seatbelt through `sandbox-exec` on every Mac
  ([#330](https://github.com/laurentftech/pi-outpost/pull/330)), and MXC's macOS
  ([#329](https://github.com/laurentftech/pi-outpost/pull/329)) and Linux
  ([#328](https://github.com/laurentftech/pi-outpost/pull/328)) executors.
- **`sandbox.allowedHosts`**: under MXC, the agent's shell reaches only the hosts you name.
  ([#327](https://github.com/laurentftech/pi-outpost/pull/327))

### Fixed

- A confined shell reads the global git ignore and attributes files.
  ([#332](https://github.com/laurentftech/pi-outpost/pull/332))
- MXC is asked for no clipboard and no input injection.
  ([#326](https://github.com/laurentftech/pi-outpost/pull/326))

## [0.41.0] - 2026-10-18

### Changed

- The Claude Desktop planning view follows the host's theme.
  ([#323](https://github.com/laurentftech/pi-outpost/pull/323))
- Structured-exchange figures follow the dark theme, and the table key names its colours.
  ([#322](https://github.com/laurentftech/pi-outpost/pull/322))
- `@microsoft/mxc-sdk` 1.0.1. ([#324](https://github.com/laurentftech/pi-outpost/pull/324))

### Fixed

- A confined shell runs a turn's commands in order.
  ([#325](https://github.com/laurentftech/pi-outpost/pull/325))
