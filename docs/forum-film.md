# The forum film, and your own scenes

A film of about five minutes, without sound, 1920 × 1080, made to play in a loop on a stand: eight scenes, each opened by
a card. You can change the scenes, and add some that show **your own MCP servers**, on your own computer, without
touching those of the project.

Everything in it is real but the model's replies: the interface, the tools, the sandbox and the refusals. In a scene you
write in advance what the visitor asks, which tools the model calls and what it says. Your MCP server is really called,
and what it answers is what the film shows.

- [Prepare the computer](#prepare-the-computer)
- [Make your first scene](#make-your-first-scene)
- [Your MCP server](#your-mcp-server)
- [What a scene holds](#what-a-scene-holds)
- [Change the scenes and cards of the film](#change-the-scenes-and-cards-of-the-film)
- [Have pi-outpost write the scenes](#have-pi-outpost-write-the-scenes)
- [Options](#options)
- [When something fails](#when-something-fails)
- [From the repository](#from-the-repository)

The commands are for PowerShell; they are the same in bash, apart from `$env:`.

## Prepare the computer

The repository is not needed: a small package holds the film and its scenes, and films the pi-outpost installed on the
computer. To change the film itself, [work from the repository](#from-the-repository).

1. **Windows 11 with a working sandbox**: see [the builds that have it](https://github.com/laurentftech/pi-outpost/blob/main/docs/sandboxing.md#windows-11-mxc-and-powershell). macOS and Linux work too.
2. **Node.js 24** or later, and **Git**.
3. **ffmpeg**: `ffmpeg` and `ffprobe` have to start from a terminal, so their `bin` directory has to be on the `PATH`.
4. **pi-outpost**, its native package, **of the same version as the film's package**: the film looks for the interface's
   buttons by their words, which change from one version to another.

   ```powershell
   npm install -g @pi-outpost/native-windows-x64
   ```

5. **The film's package**, in a directory of its own. It is a file, `pi-outpost-forum-film-<version>.tgz`, attached to
   [each release](https://github.com/laurentftech/pi-outpost/releases) from 0.95.0 on. Download the one of your
   pi-outpost's version, copy it to this computer, and install it:

   ```powershell
   mkdir film
   cd film
   npm install C:\path\to\pi-outpost-forum-film-0.95.0.tgz
   ```

6. **A browser to film with**, one of:

   | What you have | What to do |
   |---------------|------------|
   | A Chromium already on the disk | Add `--browser C:\path\to\chrome.exe` to each command |
   | Access to Playwright's downloads | `npx playwright-core install chromium` |
   | Only Edge | Add `--browser msedge`. Your organisation's policies apply to it, and may forbid that a program drives it: prefer a Chromium |

Behind a company proxy, `npm install` follows npm's own settings (`npm config set proxy`, `https-proxy`, `cafile`).

Then, from that directory, ask what is missing. This films nothing, and ends with `Ready to film.`:

```powershell
npx pi-outpost-film --check
```

## Make your first scene

Your scenes live in a directory of yours, which no update touches. To take them to another computer, copy it.

1. Start from the example, a scene with a small MCP server beside it:

   ```powershell
   npx pi-outpost-film --init my-scenes
   ```

2. Check it. The server is started, its tools are named, and the calls of the scene are made:

   ```powershell
   npx pi-outpost-film --scenes my-scenes --only 75 --check
   ```

   ```text
   75-documents: Vos documents, grâce à un serveur MCP
     documents: 1 tools, in 0.3 s
       mcp__documents__search { question: string }
     mcp__documents__search {"question":"What flow shall the cooling loop keep after the loss of one pump?"}
         [Cooling guide, 4.2] A loop that cools traction batteries shall keep at least 60 % of its flow after the loss of one pump.

   Ready to film.
   ```

3. Film it, which takes a minute or two:

   ```powershell
   npx pi-outpost-film --scenes my-scenes --only 75 --out films
   ```

4. Put your server and your words in `my-scenes/75-documents.mjs`, one change at a time, with `--check` after each.
5. Film everything, your scene in its place among the others, by removing `--only`. One film at a time, with nothing
   heavy beside it: recording is in real time.

## Your MCP server

A scene names its servers in `mcpServers`, as `mcp.json` does in pi and in most other clients. Add `exposure: "direct"`,
which lets the model call the tools by their names.

```js
mcpServers: {
  // A program: `command` is the program alone, its arguments go in `args`.
  standards: {
    command: "uvx",
    args: ["our-standards-server", "--collection", "cooling"],
    env: { STANDARDS_TOKEN: "$STANDARDS_TOKEN" },
    exposure: "direct",
  },
  // A server on your network, over streamable HTTP.
  parts: {
    url: "https://mcp.corp.example/parts/mcp",
    headers: { Authorization: "Bearer $PARTS_TOKEN" },
    exposure: "direct",
  },
},
```

- **Secrets stay out of the scene.** Write `$NAME`, and set the variable in the terminal you film from
  (`$env:PARTS_TOKEN = "…"`).
- **A program gets only part of your environment**: the `PATH`, the user's directories, the proxy and certificates
  ([the list](https://github.com/laurentftech/pi-outpost/blob/main/docs/sandboxing.md#the-projects-extensions-allowed-one-by-one)). Name everything else it needs in `env`.
- **No sign-in page.** Each film starts from an empty pi directory: a server that wants OAuth cannot be used, unless it
  also takes a token in a header.
- **The old SSE transport is not supported**; many such servers also answer streamable HTTP, at `/mcp`.
- **A file beside the scene** is named with `path.join(import.meta.dirname, "my-server.mjs")`: the server does not start
  in your directory.
- **Behind a company proxy**, a `url` is reached directly unless `NODE_USE_ENV_PROXY=1` is set with `HTTPS_PROXY`. For a
  certificate authority of your own, set `NODE_EXTRA_CA_CERTS`.
- **A slow start**: the first question waits ten seconds at most for the server. Run `--check` just before filming, so
  that `npx` or `uvx` has already downloaded it.

`--check` makes the calls of the scene for real, as the film does: choose calls that only read, and **data you may show
in public**.

## What a scene holds

One file, whose name starts with a number: the number places it in the film. Files without a number, such as a server,
are left alone. Each text for the visitor is a pair, French then English.

```js
export default {
  project: "cooling",
  title: ["Vos pièces, à jour", "Your parts, up to date"],
  text: ["L'agent interroge votre catalogue.", "The agent asks your catalogue."],
  mcpServers: { parts: { url: "https://mcp.corp.example/parts/mcp", exposure: "direct" } },
  turns: [
    {
      when: /pump/,
      steps: [
        { tool: ["mcp__parts__find", { query: "pump 12 L/min" }] },
        { say: "The **PX-40** fits: 12 L/min, in stock." },
      ],
    },
  ],
  async play({ app, ask, say, settled, point, wait }) {
    await ask("Which pump of our catalogue fits the loop?");
    await settled(/PX-40/);
    await say("La réponse vient de votre catalogue", "The answer comes from your catalogue");
    await wait(3000);
    await point(app.getByText("parts/find").last());
    await wait(5000);
  },
};
```

| Field | What it is |
|-------|------------|
| `project` | The project open on screen: `"cooling"` or `"purchasing"` of `projects.mjs`, or your own: `{ name: "my-project", files: { "README.md": "# …" } }`. |
| `title`, `text` | The words of the card. |
| `turns` | What the model does. The first turn whose `when` matches the question is played: one step per reply, each a `tool` or a `say`. `say` may be a function of what the tool answered: `say: (result) => …`. |
| `play` | What the visitor does, and the captions. |
| `mcpServers`, `extensions` | Your tools; `extensions` are pi's, by absolute path. |
| `files`, `outside` | Files added to the project, or beside it, out of the sandbox's reach. |
| `prepare` | Done behind the card, before the scene. |
| `continues` | `true`: goes on from the scene before, in the same conversation. |

A tool is called `mcp__<server>__<tool>`, where a character other than a letter, a digit or `_` becomes `_`; on screen
it reads `<server>/<tool>`. `--check` gives the exact names.

What `play` receives:

| Gesture | What it does |
|---------|--------------|
| `ask(text)` | Types the question and sends it. |
| `settled(words)` | Waits for the end of the answer that says `words`: a string or a regular expression, without the `**` of bold text. |
| `say(french, english)` | Changes the caption. Keep it under about 60 characters: it holds on one line. |
| `wait(ms)` | Leaves time to read. |
| `point(target)` | Moves the pointer to an element and clicks. |
| `drag`, `sweep`, `slide` | Drags an element, hovers between two points, moves a slider. |
| `enlarge()`, `pageOf()`, `drawn(label)` | For a page or a diagram the agent drew: scenes 40, 50 and 30 use them. |
| `app`, `page` | The application and the whole stage, as [Playwright](https://playwright.dev/docs/locators) gives them. |

Wait for what has to appear (`settled`, `waitFor`), and use `wait` only for the reader.

## Change the scenes and cards of the film

The film's own files are in `node_modules/@pi-outpost/forum-film/forum`: copy from there, and never change them in place.

- **Replace a scene**: give yours the same file name, such as `my-scenes/60-schedule.mjs`.
- **Leave scenes out**: `--skip 20,80`. Scene 20 goes on from scene 10: leave out both, or only 20.
- **Change the opening and closing cards**: copy `cards.mjs` into `my-scenes`.
- **Start from a scene of the film**: copy it from `scenes`, and name the package in its imports: `"../shell.mjs"`
  becomes `"@pi-outpost/forum-film/forum/shell.mjs"`, and `"../../requirements-agent.mjs"` becomes
  `"@pi-outpost/forum-film/requirements-agent.mjs"`.

## Have pi-outpost write the scenes

pi-outpost can do this work itself. Open the `film` directory as a project. Configure your MCP servers for your own agent
too, in `~/.pi/agent/mcp.json`: it can then try the tools, and write the scene from what they really answer. For example:

> Read node_modules/@pi-outpost/forum-film/README.md. Add a scene to my-scenes that shows our `parts` MCP server finding a
> pump for the cooling loop. Call the tool first to see what it answers, and use only what it returned. Check that the file
> is valid with `node --check`, then give me the command to check the scene.

The agent's commands are confined: they cannot start the browser, nor create `C:\sam`. So **you** run the check and the
film. Type the command in the message box with `!` before it: it runs with your rights, and the agent sees what it
printed, so that "correct it" is enough when something is wrong.

```text
! npx pi-outpost-film --scenes my-scenes --only 76 --check
! npx pi-outpost-film --scenes my-scenes --only 76 --out films
```

This needs the terminal as it is by default: with `terminal.sandbox`, or the terminal off, `!` is confined too, and the
commands go in a PowerShell window of your own. The film opens a pi-outpost of its own, on another port: yours goes on.

## Options

| Option | What it does |
|--------|--------------|
| `--help` | Lists these options. |
| `--check` | Looks for what is missing, starts the scenes' MCP servers and makes their calls. Films nothing. |
| `--list` | Names the scenes. Films nothing. |
| `--init <directory>` | Copies the example there. |
| `--scenes <directory>` | Adds your scenes; one with the file name of an existing scene replaces it. |
| `--only 50,60`, `--skip 80` | Keeps or leaves out scenes, by the start of their file name. |
| `--out <directory>` | Where the film goes; the temporary directory by default. |
| `--language fr\|en` | The cards and captions, in French by default. What the application shows is in English in both. |
| `--theme light\|dark` | The application's theme, light by default. |
| `--browser <path\|name>` | A Chromium you have, by the path of its program, or an installed browser: `msedge`, `chrome`. |
| `--program <path>\|installed` | The pi-outpost to film, by the path of its program. The package films the installed one. |

## When something fails

Run the same command with `--check` first: it says what is missing, and shows what an MCP server wrote before it stopped.
When a scene stops while filming, `failure.png`, in the directory of `--out`, shows what was on screen.

| What you see | What to do |
|--------------|------------|
| `C:\sam exists` | The film's project is always there, a short path that reads well, and is removed at the end. An interrupted film leaves it: look at what it holds, then remove it. |
| `npx` refused, "running scripts is disabled" | Write `npx.cmd` instead of `npx`. |
| `this browser keeps sandboxed frames apart` | A policy applies to it, as may happen with Edge. Film with a Chromium: `--browser C:\path\to\chrome.exe`. |
| Waiting for "shell confined" | The sandbox does not work on this computer: open pi-outpost there, which says why. |
| `the MCP server "…" does not answer` | The lines after it are the server's own. Most often: arguments left in `command`, a variable missing from `env`, a proxy. |
| `no server has the tool …` | Take the name from the list that `--check` prints. |
| A wait for the words of `settled` | The model says something else: the text must be in a `say` of the turn. If the film shows "Ready.", no `when` matches the question. |
| The tool is not found while filming, though `--check` is right | The server takes more than ten seconds to start: run `--check` just before. |

## From the repository

With a clone, `npm ci` and `npm run build --workspace web`, the same film is recorded from the sources. Options follow the
script's name; call the script itself, since `npm run demo:forum -- …` loses them in PowerShell:

```powershell
npx tsx scripts/demo/forum/record.mts --check
```

Your scenes then go in `scripts/demo/forum/own/`, which git ignores (`--init scripts/demo/forum/own`). Scenes copied there
keep their imports as they are.

To make the package from your own sources, which also needs `npm ci` but no build:

```powershell
node scripts/demo/forum/pack.mjs C:\path\to\a\directory
```
