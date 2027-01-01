# Configuration reference

[Home](../README.md) · [How-to](how-to.md)

- [Model credentials](#model-credentials)
- [Projects](#projects)
- [Settings from the browser](#settings-from-the-browser)
- [Configuration file](#configuration-file)

## Model credentials

For built-in providers, credentials come from either **provider environment variables**
(`ANTHROPIC_API_KEY`, …) or an **`auth.json` in the agent directory** —
`<agentDir>/auth.json`, which is `~/.pi/agent/auth.json` unless your configuration names its
own `agentDir`. A custom OpenAI-compatible provider, including its key, is stored separately
in `<agentDir>/models.json`.

| | |
|---|---|
| **The interface** | With no usable model, pi-outpost shows a setup screen instead of a chat that could only fail. Pasting a key for a built-in provider writes `<agentDir>/auth.json`; declaring your own endpoint writes the provider and its key to `<agentDir>/models.json`. Either takes effect immediately — no restart |
| **`pi-outpost login` / `logout`** | `pi-outpost login --provider openai` runs the provider's account sign-in when available; otherwise it prompts for an API key without echoing it. `echo "$KEY" \| pi-outpost login --provider anthropic` stores a piped key. `pi-outpost logout --provider openai` removes only credentials stored by this server. Secrets have no command-line flag because argv is visible to other processes |
| **Settings → Accounts** | View each provider's authentication state and source, sign in, enter an API key, or remove this server's stored credential. `credentialsLock: true` makes the panel read-only |
| **Environment** | `export ANTHROPIC_API_KEY=…` before starting. Nothing is written to disk |

When signing in to OpenAI from a browser on another computer, the browser may fail to open
`localhost:1455` after authorization. Copy the **full address** from that browser page and paste
it into Pi Outpost's authorization code field to finish signing in. That address contains a
temporary sign-in code; paste it only into Pi Outpost.

### An OpenAI-compatible endpoint of your own

A corporate gateway, vLLM, SGLang, Ollama, LM Studio — anything speaking the OpenAI API.
Declare it from the setup screen (name, base URL, key, model id) and it is written to
`<agentDir>/models.json` in pi's own format, so it survives restarts and any pi process
sharing that directory sees it.

The two **compatibility** checkboxes on that form are not a detail to skip. Many
OpenAI-compatible servers reject the `developer` role and the `reasoning_effort` field that
pi sends to reasoning-capable models — and when they do, *every* turn fails, with an error
that never names the cause. Unchecking them makes pi send a plain `system` message and drop
`reasoning_effort`.

### Behind a TLS-inspecting proxy

A corporate proxy that re-signs certificates with an internal CA makes Node reject the
chain, which surfaces as a bare `fetch failed`. Trust the CA and everything verifies:

```bash
export NODE_EXTRA_CA_CERTS=/path/to/corp-ca.pem
```

pi-outpost detects that failure and names this variable rather than leaving you to guess.
There is deliberately **no configuration key that disables TLS verification**: it would
disable it for every outbound connection — including the one carrying your API key — and a
flag in a file gets copied between machines and outlives the reason it was added.

### Behind a company proxy

When `HTTP_PROXY` or `HTTPS_PROXY` is set on a machine, the precompiled program and the npm package do not treat it alike:

| | The server's requests, its extensions' included |
|---|---|
| The precompiled program, from a release or [compiled with Bun](sea-packaging.md#build-it-with-bun) | go through the proxy, **even to `localhost`** |
| The `pi-outpost` package, on Node | go direct, unless `NODE_USE_ENV_PROXY=1` is set too |

With the [RPC runtime](#agent-runtimes), the requests to the model are pi's, and pi follows these variables.

So with the program, name in `NO_PROXY` what must be reached directly: this machine, and your internal servers, such as a
model or an API that an extension calls.

```bash
export NO_PROXY=localhost,127.0.0.1,.corp.example
```

`corp.example`, `.corp.example` and `*.corp.example` all cover its subdomains. A range (`10.0.0.0/8`) covers the addresses
written as such in a URL, not the names that lead to them. `NO_PROXY=*` turns the proxy off.

The agent's commands follow [their own rules](sandboxing.md#behind-a-company-proxy).

## Projects

One server can hold several projects at once. Each has its own agent session, its own
sandbox, its own file tree and its own session history; the agent keeps working in the
projects you are not looking at.

- **Open one** from the project control in the header: browse the server's filesystem and
  pick a directory. It is usable straight away, and it is still there after a restart
- **Switch** without a reload. A turn running in the project you leave runs to completion,
  and its result is waiting when you come back. Unsent composer text is kept per project
- **See what is happening elsewhere**: every project reports whether it is stopped, starting,
  idle, working, waiting for you, or ready for review. Waiting means the agent needs an answer;
  ready for review means its authoritative Work Plan has no unfinished task and at least one
  task awaiting review. Both raise the selector's attention badge. When its
  conversation is not in front of you, a system notification names the project and the kind of attention without
  exposing its plan or workspace content, once turned on in **Settings → Notifications**. Nothing ever interrupts the project you are looking
  at, and merely selecting it does not acknowledge either state
- **Close one** to release its resources; the sessions on disk stay, so reopening the same
  directory finds them again. Closing is refused while its agent is running a turn, and the
  last remaining project cannot be closed
- Projects that nobody is using are retired after `workspaceIdleTimeoutMs` (30 minutes by
  default, `0` disables it) and rebuilt transparently on next use. A project running a turn,
  waiting for you, or ready for review is never retired
- **Switching shows a project's files at once.** Starting a project's agent is the slow part —
  seconds, more on Windows — so its file tree, files, git and terminal are there immediately,
  with "Starting the agent…" where the conversation will be. A message sent meanwhile is
  handled when the agent is up. Click several projects in a row and you land on the last
- **Start a side session** with the **+** on a project's row: a second agent on the same
  project, in a fresh conversation on the model the project is using, running at the same
  time as the first — for a quick question or fix while a long task works. It is listed under its project, named after its
  conversation, and closed like a project; its conversation stays in the project's history.
  Both agents work in the same directory with the same sandbox, and nothing keeps their edits
  apart. A conversation is open in one session at a time, Settings applied to a project wait
  for its other sessions' turns and then reach all of them, and side sessions are not reopened
  after a restart

A configuration where no project has ever been opened behaves exactly as a single-project
server: `cwd` alone. `"workspaceLock": true` pins the server to one project and removes the
open/switch/close controls — and side sessions — entirely.

The browser tab is titled with the project shown, and the side session when it is one
(`pi-outpost · fix typo — pi`), so several tabs on one server can be told apart.

## Settings from the browser

The gear menu changes what the agent may do, without editing a file or restarting the
server. Accepted changes are written to the configuration file that is loaded and applied to
a fresh agent session immediately.

**Restart session** is also available with no pending settings and without a sandbox.
It starts a fresh conversation and reloads extensions and MCP connections without changing
the configuration file; the previous conversation stays in the session history. A busy
session must finish first, and an extension can refuse the restart. This is separate from
**Restart pi-outpost**, which restarts the server.

**Credits**, at the bottom of Settings, shows the project website and open-source
acknowledgements. **Third-party notices** opens their full license texts locally.
Returning to Settings preserves pending edits.

| What | Notes |
|---|---|
| Sandbox root and writable root | Browse the server's directories and pick one — no need to know the host's paths by heart |
| Write and bash permissions | The same switches as `sandbox.allowWrite` / `sandbox.allowBash` |
| Agent resources | **Manage agent resources** opens one repository-first view for skills and extensions |
| Local folders | **Add local folder…** stores skill roots under `userSkillPaths` and extension roots under `userExtensionPaths` |
| Git repositories | **Add Git repository…** asks for the repository address and an editable local clone folder, then lists its skills grouped by folder, **all off**: turn skills on one by one or with **All on** / **All off**, then **Save**; later changes take effect with **Apply**. Extension roots are selected as before |
| Removing a repository | **Remove repository** unregisters it as a whole and, for a clone pi-outpost manages, deletes it from disk after a confirmation. Files you pointed it at elsewhere are kept |

Two lists, deliberately: what the **configuration file** declares (`skillPaths`,
`extensionPaths`) belongs to the deployment, and the interface can neither rewrite nor
remove it. What is added from Settings lives under its own key, and is the only thing the
interface offers to remove.

For a local extension folder, a symbolic link (or a Windows directory junction) stays in
`userExtensionPaths` as the absolute path you chose. Its target must be an existing directory,
but saving it does not replace the alias with today's versioned target. The resource manager
shows that configured folder alongside the loaded file. After updating the link, restart
pi-outpost to load the new extension code. Removing the entry unregisters it; the link and its
target files remain on disk.

A deployment can forbid any of it: `sandboxLocks` locks individual sandbox fields,
`extensionLock` forbids extension-path changes (skill paths stay editable — loading code is
not the same act as pointing the agent at more text to read). What is locked is refused by
the server, not merely hidden by the interface. The enrollment warning is a browser-side
acknowledgement, not an authorization boundary; deployments that must forbid extension
activation should set `extensionLock`. Update confirmation is revision-bound and enforced
again by the server.

If the file cannot be written, nothing is applied and the session in front of you is left
exactly as it was.

The suggested clone location is `<user config dir>/resource-repositories/<name>-<hash>`;
you may replace it with any local folder whose parent already exists. A preview recognizes
skills at the repository root, `skills/`, or `.agents/skills/`, and extensions under
`extensions/`, `.pi/extensions/`, or `.agents/extensions/`. Previewing reads metadata only:
it does not import extension code. Removing an activated resource path only updates the
configuration and reloads the agent — it never deletes the cloned repository.

Repositories are checked and updated conservatively. Only a clean branch strictly behind
its configured upstream can be fast-forwarded. Dirty, detached, ahead, diverged, and
upstream-less repositories explain why they are blocked; resolve local Git state in an
external terminal and check again. The updater never commits, stashes, discards, rebases,
pushes, switches branches, initializes submodules, or runs repository hooks. Updating a
repository containing extensions requires confirmation of the exact revisions, and
`extensionLock` blocks the whole mixed repository from updating. If Git advances but one
workspace cannot reload, the repository remains advanced and the dialog reports the
per-workspace reload failure. A repository of skills alone is reloaded for real; one that
supplies an **extension** is not — a running server cannot load an extension's new code, so
the update says its code runs after a restart, and the repository joins what
**Restart pi-outpost** in Settings runs.

Clone and fetch are non-interactive: the server never opens a terminal or askpass prompt.
A repository that needs a login is handled as described in
[Git credentials for Agent resources](#git-credentials-for-agent-resources). An RPC runtime may omit skill paths and does not currently inventory extensions;
those resources remain visible under **Provenance unavailable** and cannot be Git-managed
until the runtime reports filesystem provenance.

### Git credentials for Agent resources

When a clone or a check fails because an HTTPS host wants a login, **Agent resources** names
the host (`git.example.com:8447 requires authentication`) and asks for a user name and a
password or access token. **Save and retry** stores them on the server and runs the same clone
or check again; a credential the host refuses is said on the same prompt. Writing the address as
`https://user:token@host/team/repo.git` does the same: the credential is stored for that host,
and the clone's `origin` is recorded without it, so later checks and updates keep working.

- **One credential per host.** It is used for every repository on that host — scheme, host and
  port must match, so `git.example.com:8447` and `git.example.com` are two hosts.
- **Where it lives.** `<agentDir>/git-credentials`, mode `0600`, beside the provider
  credentials, in git's own `credential-store` format. It is unreadable from a confined
  terminal or agent shell, and is never sent back to the browser: **Settings → Accounts → Git
  hosts** lists the host and user name only, and removes them.
- **What uses it.** Only the git commands of Agent resources. The project's own Git features and
  the terminal keep using your own git configuration.
- **Your own git authentication comes first.** A credential helper, an SSH agent or a key the
  server already has is asked before the stored credential, and nothing it answers is copied
  into the store. If it answers with a wrong credential, git stops there: fix or remove it.
- **SSH is not managed.** An SSH refusal is named, but no key is stored. Give the server's user
  a key without a passphrase (or an agent) in its `~/.ssh`, with the host in `known_hosts`, or
  use the repository's HTTPS address.
- **`credentialsLock: true`** shows the hosts without offering to add or remove one, refuses
  both from any client, and does not store a credential written into an address.

To configure a host from the server side instead, give the server's user a git credential
helper, for example:

```sh
git config --global credential.helper store
printf 'https://%s:%s@%s\n' "$USER_NAME" "$TOKEN" git.example.com:8447 >> ~/.git-credentials
chmod 600 ~/.git-credentials
```

In a container, that home directory must survive the container being recreated — see
[Docker: persistent data](docker.md#local-builds-and-persistent-data).

## Configuration file

The server reads the **first** of these that exists, and only that one — configurations are
never merged, so the file you are reading is the configuration that is running:

1. `--config <path>`
2. `--profile <name>` → `<user config dir>/profiles/<name>.json`
3. `$PI_OUTPOST_CONFIG`
4. `$PI_OUTPOST_PROFILE` → `<user config dir>/profiles/<name>.json`
5. `./pi-outpost.config.json` (the directory you launch from)
6. `<user config dir>/config.json`

`<user config dir>` is `$XDG_CONFIG_HOME/pi-outpost`, or `~/.config/pi-outpost`. A file you
name explicitly must exist; the two implicit locations are simply skipped. Found nothing? The
server refuses to start and tells you to run `pi-outpost init`.

**Profiles.** `--profile work` (or `$PI_OUTPOST_PROFILE`) reads
`<user config dir>/profiles/work.json`. A profile is an ordinary configuration file — same
keys, same rules — so `pi-outpost --profile work` from anywhere gives you the setup you
configured once.

**Precedence.** For any setting that appears in more than one place: **flag > environment
variable > file > default** — except the fields you can change from Settings, where what you
applied wins and persists. Environment variables: `PI_OUTPOST_PORT` (falling back to `PORT`,
which platforms inject), `PI_OUTPOST_HOST`, `PI_OUTPOST_CWD`, `PI_OUTPOST_AGENT_DIR`,
`PI_OUTPOST_TOKEN`, `PI_OUTPOST_TLS_CERT`, `PI_OUTPOST_TLS_KEY`,
`PI_OUTPOST_ALLOW_INSECURE_HTTP` (`0` or `1`), `PI_OFFLINE`, `PI_OUTPOST_TAILSCALE` (the
`tailscale` program, when it is in an unusual place).

One exception, and it is deliberate: **a sandbox that grants write or bash but names no
`sandbox.root` refuses a `--cwd`/`PI_OUTPOST_CWD` override.** Such a sandbox falls back to
`cwd`, so an inherited variable (a shell profile, a CI job, a compose file) could otherwise
turn "write inside my project" into "write inside `/`" without touching the file that
granted it. Name the root, and the grant says what it covers.

Relative paths are resolved against the configuration file's directory. A larger example lives
in [`pi-outpost.config.example.json`](../pi-outpost.config.example.json).

### Workspace and sandbox

| Key | Effect |
|-----|--------|
| `cwd` | Agent working directory, and the default project |
| `agentDir` | Own config dir (auth, models, settings, sessions) — fully separate from `~/.pi/agent`. It starts with **no credentials**: see [Model credentials](#model-credentials). Exported as `PI_CODING_AGENT_DIR` for extensions that look it up themselves; the terminal panel keeps yours |
| `sandbox` | Absent: the [default sandbox](sandboxing.md#the-default) — the project, writable, and a shell confined by the runner the server picks (`"bashRunner": "auto"`). `false`: no sandbox at all |
| `sandbox.root` | Read-only zone: read/ls/grep/find are confined to this directory, symlinks resolved — plus, read-only, the directories of the skills the session loaded. Defaults to `cwd`. Applies to the `cwd` project; every other open project is confined to its own directory |
| `sandbox.allowWrite` | Adds edit/write, confined to `sandbox.writableRoot` (default `false`). Never inside a `.pi` directory, which holds the configuration that confines the agent — see [docs/sandboxing.md](sandboxing.md#what-is-confined) |
| `sandbox.writableRoot` | Read-write zone: a subdirectory of `root` that edit/write are further confined to. Defaults to `root` itself. Ignored while `allowWrite` is false, and applies to the `cwd` project only: every other open project is writable in its whole directory |
| `sandbox.allowBash` | Adds bash — **not path-confined** unless `bashRunner` or `bashFrom` confines it (default `false` in a section you write; on in the default sandbox) |
| `sandbox.bashRunner` | `"auto"`: the server picks this machine's runner and uses it once its check passes, refusing every command otherwise — see [the default](sandboxing.md#the-default). `"none"`: the shell runs unconfined. Otherwise, runs every command of pi-outpost's own `bash` inside a sandbox runner — `"mxc"`, MXC run in process through its SDK, installed with pi-outpost (Windows 11; see [MXC comes with pi-outpost](#mxc-comes-with-pi-outpost)), landstrip's binary (Linux), or — as an option on Linux, loosening Docker's profile — `"mxc"` there too, MXC's Bubblewrap backend (see [docs/sandboxing.md](sandboxing.md#linux-as-an-option-mxc)), or on Apple-silicon macOS `"mxc"`, MXC's Seatbelt backend (see [docs/sandboxing.md](sandboxing.md#macos-on-apple-silicon-mxc)), or on any Mac `"seatbelt"`, macOS' own `sandbox-exec` (see [docs/sandboxing.md](sandboxing.md#macos-every-mac-seatbelt)) — with the policy of a confined terminal: reads in the root, writes in the writable zone, no keys. A missing or failing runner refuses each command, never runs it unconfined. Exclusive with `bashFrom`. See [docs/sandboxing.md](sandboxing.md#recommended-setup) |
| `sandbox.bashShell` | The shell `bashRunner` runs commands in (default `/bin/bash`). With `"bashRunner": "none"`, a PowerShell shell gives the agent its `powershell` tool, unconfined. Required on Windows with a named runner: `powershell.exe` (the agent then gets a `powershell` tool instead of `bash`), or, for a POSIX shell, [Git Bash](sandboxing.md#git-bash-on-windows) from Git for Windows 2.98 (`"C:\\Program Files\\Git\\bin\\bash.exe"`; older ones cannot start in the sandbox) or busybox-w32's `sh.exe` — a full path, or a bare name found on `PATH`. `powershell` or `powershell.exe` by name — and the shell `"bashRunner": "auto"` picks on Windows — is PowerShell 7 (`pwsh.exe`) where it is installed, on `PATH` or in `Program FilesPowerShell`: Windows PowerShell 5.1 has no `&&` or `||`, which models write anyway (where 5.1 is what there is, the agent is told). A full path keeps exactly the shell it names |
| `sandbox.bashImage` | Experimental, Windows 11 with MXC: a Linux image (e.g. `buildpack-deps:bookworm-scm`) every command of the agent's `bash` runs in, through MXC's WSLC backend — a real bash, with only the root mounted (at `/mnt/c/…`). Needs MXC as `bashRunner` and no `bashShell`; the writable zone is the whole root. See [docs/sandboxing.md](sandboxing.md#a-real-bash-wslc-experimental) |
| `sandbox.allowedHosts` | With MXC (Windows 11, Linux with [its Docker flags](sandboxing.md#linux-as-an-option-mxc), or [Apple-silicon macOS](sandboxing.md#macos-on-apple-silicon-mxc)) or [Seatbelt](sandboxing.md#macos-every-mac-seatbelt) (any Mac): the only hosts the agent's shell may reach — names (`"registry.npmjs.org"`) or suffixes (`"*.githubusercontent.com"`). Outbound traffic is denied and a proxy the server runs is the only way out; any other host is refused with a reason naming it. Needs MXC or Seatbelt as `bashRunner` and no `bashImage`. Absent: the network is open. See [docs/sandboxing.md](sandboxing.md#the-network-only-named-hosts) |
| `sandbox.readOnlyPaths` | Directories every command of the agent's confined shell may read, in every project: tools installed for you that the `PATH` does not lead to (the Pythons uv keeps, a program elsewhere). Read only; a relative path is the configuration file's folder's. Checked at each launch as a grant is — the agent directory, the configuration, `.pi`, a drive's root and the home directory itself are skipped, and said in the log. Not with `bashImage`. Settings do not edit it. See [docs/sandboxing.md](sandboxing.md#tools-installed-for-you-sandboxreadonlypaths) |
| `sandbox.hostLoopback` | MXC's process container on Windows, without `allowedHosts`: `true` (default) opens the host's loopback to commands, which Python's asyncio needs; services listening on this machine become reachable. `false` closes it; asyncio then hangs, except on an up-to-date Windows 11 26H2. Other runners ignore it. See [docs/sandboxing.md](sandboxing.md#the-loopback-and-python) |
| `sandbox.privateNetwork` | MXC's process container on Windows, without `allowedHosts`: `true` opens the private network to commands and the confined terminal — the intranet, a company's mirror or git server — and, as Windows grants it, inbound connections from it. Absent or `false` (default), it is closed: a connection there fails with WSAEACCES (10013), and the command's output says so. Only you open it. Other runners ignore it. See [docs/sandboxing.md](sandboxing.md#the-private-network) |
| `sandbox.gitWritable` | `true`: the repository's `.git` stays writable to the agent's confined commands, as the rest of the zone. Absent or `false`: read-only where it exists — a commit asks for a grant on it. In the file only, never from Settings. See [sandboxing](sandboxing.md#what-is-confined). |
| `sandbox.automationWritable` | `true`: the project's automation at the writable root — `.vscode`, `.idea`, `.devcontainer`, `.claude`, `.husky`, `.gitmodules`, `.mcp.json`, `.envrc` — stays writable to the agent's confined commands and file tools, as the rest of the zone. Absent or `false`: read-only, also before it exists where the runner can hold that; a command that writes one asks for a grant on it. In the file only, never from Settings. See [sandboxing](sandboxing.md#what-is-confined). |
| `sandbox.cacheDir` | Where confined commands' tools keep their downloads, writable by them and read by nothing unconfined, so a dependency is downloaded once per user: on Windows under MXC's process container (Cargo, Gradle, Go, Maven, NuGet, bun, npm, uv, pip, and `APPDATA`); on macOS and Linux under every runner (Go, Cargo, npm, uv, pip, clang's module cache), default `~/Library/Caches/pi-outpost/sandbox-cache` on macOS and `${XDG_CACHE_HOME:-~/.cache}/pi-outpost/sandbox-cache` on Linux (`/data/cache/…` in the Docker image). Windows default `%LOCALAPPDATA%pi-outpostsandbox-cache`. Refused at the home directory, where the agent directory or the configuration is, or inside the sandbox root. Delete the folder to reset it. See [docs/sandboxing.md](sandboxing.md#toolchains-and-the-sandbox-cache) |
| `sandbox.toolEnvironment` | MXC's process container on Windows: variables for a tool pi-outpost does not set up itself, or replacing its own, with `${cache}` standing for the sandbox cache — `{ "COMPOSER_HOME": "${cache}/composer", "SBT_OPTS": "-Dsbt.global.base=${cache}/sbt" }`. A variable grants no access: to let a tool read its installation or home elsewhere, add it to `sandbox.readOnlyPaths`. The sandbox's own variables (`PATH`, `TEMP`, `TMP`, `TMPDIR`, `LOCALAPPDATA`, `USERPROFILE`, `HOME`, `SystemRoot`, `windir`, `SHELL`) are refused |
| `sandbox.outsideCommands` | `"ask"` (default) or `"never"`. With a `bashRunner` and grants on, the agent may ask to run one command outside the sandbox, as you (`git push` through your credential manager, an SSH agent); you approve it once, or always for a prefix like `git push`, kept as a rule of the project. `"never"`: no such tool. Settings do not edit it. See [docs/sandboxing.md](sandboxing.md#outside-the-sandbox-when-you-approve-it) |
| `sandbox.grants` | `"ask"` (default) or `"never"`. With a `bashRunner`, you are asked when a command connects to a host `allowedHosts` does not list (the connection waits for your answer), or when the agent needs a directory beyond the sandbox; allow it for that command or the rest of the session, or refuse — or keep the answer as a rule for the project. Only your click grants, and the agent directory and the configuration can never be granted. `"never"`: nobody is asked, the list alone decides, and no rule is made or applied. Settings do not edit it. See [docs/sandboxing.md](sandboxing.md#grants-beyond-the-sandbox-when-you-say-so) |
| `sandbox.bashFrom` | Hands bash to a sandboxing extension instead: its package source as pi lists it (`"npm:pi-landstrip"`) or the path of its file or directory. pi-outpost then supplies no `bash` of its own — which would otherwise shadow the extension's, since an application's tool wins over an extension's of the same name. The session refuses to start unless that extension registers `bash`, and a Settings change that would leave it without one is rolled back. Only while `allowBash` is on. See [Confining bash with an extension](#confining-bash-with-an-extension) |
| `sandboxLocks` | Which sandbox fields Settings may **not** change: `root`, `writableRoot`, `allowWrite`, `allowBash` |
| `workspaceLock` | Pin the server to one project: opening, closing and switching are refused, and no control is offered |
| `workspaceIdleTimeoutMs` | How long an unused project stays alive before it is retired (default `1800000` — 30 min; `0` never retires). A project running a turn, waiting for you, or ready for review is never retired |
| `openProjects` | The set of open projects. **Written by the server** when you open or close one — not hand-authored |
| `files.watch` | Watch the directories the file browser has listed, and those of the files being shown, so the tree and an open file or drawn diagram follow the workspace whoever changed it (default `true`). Set `false` where a watch is a liability — a network mount that emits no events, a spent inotify budget. The tree's ↻ control re-lists by hand either way |

### Confining bash with an extension

> **Installing a sandboxing extension is not enough.** Without `sandbox.bashFrom`, pi-outpost's own
> `bash` shadows the extension's confined one: the extension loads, reports its sandbox as on, and the
> agent's commands still run unconfined. pi-outpost warns when it sees this, in its log and in the
> browser. [docs/sandboxing.md](sandboxing.md) says what is and is not confined, and how to check it.

pi-outpost confines its file tools to the sandbox, but `bash` cannot be path-confined: once
`allowBash` is on, a command runs with everything the server's user can do. A sandboxing
extension such as [pi-landstrip](https://pi.dev/packages/pi-landstrip) supplies a `bash` that
runs inside an operating-system sandbox (seccomp on Linux) with its own file and network
policy. Install it with `pi install npm:pi-landstrip` (into the same agent directory the server
uses), then name it:

```json
{
  "sandbox": { "root": ".", "allowWrite": true, "allowBash": true, "bashFrom": "npm:pi-landstrip" }
}
```

Without `bashFrom`, the extension loads but its `bash` is shadowed by pi-outpost's own, and
commands run unconfined. With it, the session checks that the `bash` in place comes from that
extension and refuses to start otherwise, naming the `bash` it found. The extension's policy is
its own (pi-landstrip reads `~/.pi/agent/sandbox.json` and `.pi/sandbox.json`); pi-outpost does
not interpret it. The terminal panel, on by default (`terminal.enabled`), is a separate shell that
no extension confines — unless `terminal.sandbox` names a sandbox runner, which then confines every
terminal to the sandbox (see [docs/sandboxing.md](sandboxing.md#recommended-setup)).
Otherwise turn it off where that matters (`"terminal": { "enabled": false }`), and lock it with
`sandboxLocks.terminal`.

Without an extension, `sandbox.bashRunner` confines pi-outpost's own `bash` with the same runners as
the terminal: each command runs inside the runner, with the terminal's policy. On Windows 11 this is
the way that works today (MXC with Windows PowerShell, nothing to install); see
[docs/sandboxing.md](sandboxing.md#recommended-setup).

When a confined command needs one thing more — a host the allowlist does not name, a directory beside
the project — you are asked instead of widening the configuration: a connection to an unlisted host
waits while you decide, and a directory is asked for by the agent with the command that needs it. Allow
it for that command, for the session, or refuse. The
agent directory and the configuration can never be granted. See
[docs/sandboxing.md](sandboxing.md#grants-beyond-the-sandbox-when-you-say-so).

#### MXC comes with pi-outpost

MXC (Microsoft, MIT) ships as an SDK,
[`@microsoft/mxc-sdk`](https://www.npmjs.com/package/@microsoft/mxc-sdk), which pi-outpost declares
as an **optional dependency**. In npm, *optional* does not mean *opt-in*: `npm install -g
pi-outpost`, `npx --allow-scripts=node-pty,koffi pi-outpost` and `npm ci` **install it by default**, with nothing to add. It only
means that an install which fails for that package does not fail pi-outpost's install, and that
`--omit=optional` (or `npm config set omit optional`) leaves it out. To use it, write the word
`"mxc"` instead of a path:

```json
{
  "sandbox": {
    "root": "C:\\work\\app",
    "allowWrite": true,
    "allowBash": true,
    "bashRunner": "mxc",
    "bashShell": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"
  },
  "terminal": { "enabled": true, "sandbox": "mxc" }
}
```

`"mxc"` runs MXC **in process**, through the SDK's API, as Microsoft recommends: its native library
(`mxc_ffi`) for this machine's architecture (`x64` or `arm64`), loaded through `koffi`. No executor of
MXC's is started for the agent's shell, its self-check or its diagnosis. Two exceptions. The confined
**terminal on Windows** runs under MXC's executor, `wxc-exec.exe` (signed by Microsoft, in the same
package), because the SDK's Windows pseudo-terminal takes its request on the command line, which a
terminal's request outgrows. And on **Linux** everything runs through MXC's executor, `lxc-exec`, started
with the command's own environment: in process, Bubblewrap would hold the server's where a command can
read it. A configuration written before that names one of MXC's executors
(`wxc-exec.exe`, `lxc-exec`, `mxc-exec-mac`) still works: the path is read as `"mxc"`, and the
startup line says so. If the SDK is not there, the server refuses to start and says so; reinstall
without `--omit=optional`:

```powershell
npm install -g --allow-scripts=node-pty,koffi pi-outpost --include=optional
```

The **standalone executable** has no `node_modules`: it carries the SDK's JavaScript inside, and
loads MXC's native parts from **beside `pi-outpost.exe`** — `mxc_ffi.dll`, `node_modules\koffi` and
`node_modules\@koromix\koffi-win32-x64` (about 3 MB), plus `wxc-exec.exe` for the terminal.
A release's archive has them. `pi-outpost build-exe` puts them there when the package is installed, and says so when it is not; the
executable then refuses `"mxc"` with the reason.
The package is about 100 MB and is installed on every platform, though only Windows uses it; an
install that must stay small can omit it and name no `"mxc"`.

### Agent resources

| Key | Effect |
|-----|--------|
| `agentRuntime` | `{ "mode": "embedded" }` (default) keeps the pi SDK session in this process; `{ "mode": "rpc", "executable": "pi", "args": [] }` supervises a `pi --mode rpc` child. See [Agent runtimes](#agent-runtimes) |
| `agentRuntime.startupTimeoutMs` / `commandTimeoutMs` / `shutdownGraceMs` | RPC child startup, per-command and graceful-shutdown ceilings. Defaults: `60000`, `300000` and `5000` ms |
| `tools` | Tool allowlist when no sandbox is configured, e.g. `["read","grep","find","ls"]` |
| `noExtensions` / `extensionPaths` / `extensionScripts` | Disable extension discovery, or name extension files and directories the deployment loads |
| `userExtensionPaths` | Extension directories added from Settings. Written by the server; `extensionPaths` stays yours |
| `extensionLock` | Forbid adding or removing extension paths from Settings |
| `credentialsLock` | Forbid credential changes from the browser; provider states remain visible and CLI login/logout remain available |
| `noSkills` / `skillPaths` | Disable skill discovery, or name skill files and directories. `skillPaths` loads even under `noSkills`. Disabling matters for real isolation: skills otherwise also load from `~/.agents/skills` and from `.agents/skills` walked up from `cwd`, neither of which `agentDir` scopes |
| `userSkillPaths` | Skill directories added from Settings, loaded after `skillPaths` |
| `userSkillCollections` | Git repositories added as skill collections: `[{ "path", "managed", "enabledSkills": ["folder/skill", …] }]`. Only the listed skill directories load, after `userSkillPaths`. Written by the server |
| `noPromptTemplates` / `promptPaths` | Same for prompt templates (`agentDir` and the project's `cwd/.pi/prompts`) |
| `allowedModels` | Restrict the models sessions run on to these `{ "provider", "id" }` pairs: the switcher offers only them, a session starting on another model (the agent directory's default) is moved to the first, and a client asking for another is refused. Without it, every built-in model whose provider has auth is listed — often more variants than a deployment actually serves |
| `blockedCommands` | Slash commands users may neither see nor run: globs over the command's name, without the slash (`["setup*", "skill:internal-*"]`), matched regardless of case. A blocked command is left out of the composer's list, is never asked to complete its arguments, and a prompt invoking it anyway is refused by the server with a message that does not name it. The extension that registered it stays loaded — its hooks, tools and other commands carry on |
| `allowedCommands` | When set, the only slash commands offered and run; `blockedCommands` still wins. A message that only begins with a slash — `/tmp is full` — is still sent as a message |
| `thinkingLevels` | Declare what thinking levels a model accepts, for one the runtime cannot describe. See [Thinking levels](#thinking-levels) |
| `systemPrompt` / `systemPromptFile` | Replace pi's built-in system prompt entirely (mutually exclusive). Project context files, skills and `appendSystemPrompt` still layer on top |
| `appendSystemPrompt` | Extra paragraphs appended after the system prompt |
| `webContext` | Tell the agent its replies render in this interface — markdown, inline images, file links (default `true`) |
| `offline` | Never fetch remote model catalogs. On a host that cannot reach them, that request hangs and stalls every credential change by 20 s. Built-in and `models.json` providers are unaffected. `--offline` and `PI_OFFLINE` also turn it on |

### Documents

| Key | Effect |
|-----|--------|
| `pdf.maxBytes` | Largest PDF the viewer may load and `pdf_extract` may read (default `26214400` — 25 MB). Images shown inline (PNG, JPEG, GIF, WebP, SVG, AVIF) share this limit; every other file keeps the 1 MB limit |
| `pdf.ocr` | OCR of scanned (textless) PDF pages with the Windows built-in OCR engine (the one Edge and PowerToys use), so `pdf_extract` returns their text marked as OCR output: `"windows"` (default on Windows) or `"never"` (default on other platforms). On Windows it reads pages only where an OCR language pack is installed and PowerShell is not held in ConstrainedLanguage mode by AppLocker or WDAC; otherwise the result says why, and stops trying for the rest of the call. One call OCR-izes at most 20 pages and names the ones it left |
| `docx.maxBytes` / `pptx.maxBytes` | Largest Word document or presentation the Office tools may open (default `536870912` — 512 MB). Pictures make a file large without making its text so: `docx_extract` and `pptx_extract` read the parts they need in place, never the whole file, so a 300 MB document full of pictures costs them little. The tools that rewrite or render a file still load all of it. The viewer's Word export into `docx.template` keeps its own 25 MB limit. Whatever the file's size, one part may expand to at most 64 MB and a package may hold at most 20 000 parts |
| `xlsx.maxBytes` | The same ceiling for spreadsheets (default `26214400` — 25 MB) |
| `uploads.maxBytes` | Largest file a drop in the composer or on the file tree copies into the project (default `536870912` — 512 MB). The file is streamed to disk as it arrives, so this bounds the disk one drop may fill, not memory |
| `versions.enabled` | Keep what a file held before it is replaced ([how-to](how-to.md#get-back-what-a-file-held-before)), in `<agentDir>/outpost-versions` (default `true`). `false` keeps nothing new; what was kept stays until its age limit, or until you delete that folder |
| `versions.maxTotalBytes` | Disk space for all the versions together, every project included (default `524288000` — 500 MB). The oldest are erased first |
| `versions.maxFileBytes` | Largest file whose content is kept (default `52428800` — 50 MB). A larger one is listed without its content |
| `versions.maxAgeDays` | Days a version is kept (default `30`) |
| `versions.maxPerFile` | Versions kept of one file (default `50`) |
| `mail.maxBytes` | The same ceiling for `mail_extract` (default `26214400` — 25 MB). A message carrying a deck is the size of the deck; what bounds one *call* is the body cap in the tool, since an attachment costs a path rather than its bytes |
| `docx.template` | The Word template (`.dotx` or `.docx`) the viewer's Word export can write into, and the one `docx_create` and `docx_styles` use when the agent names no template ([how-to](how-to.md#your-organisations-template-by-default-or-an-example)). Relative to the configuration file; it may sit outside the workspace, and its folder does not become readable. A file that is missing or unusable is reported when it is used, not at startup |
| `pptx.template` | The PowerPoint template (`.potx` or `.pptx`) `pptx_create` and `pptx_layouts` use when the agent names no template. Without it, the built-in Office theme. Same rules as `docx.template` |
| `office.renderer` | Which application `pptx_render` and `docx_render` draw with: `"auto"` (default — on Windows PowerPoint for decks and Word for documents, then LibreOffice, then ONLYOFFICE), `"powerpoint"`, `"word"`, `"libreoffice"` or `"onlyoffice"`. `"powerpoint"` and `"word"` each apply to their own kind of file; the other kind is drawn as with `"auto"` |
| `office.libreofficePath` / `office.onlyofficePath` | The `soffice` or `docbuilder` executable, when it is not where it installs by default. Relative to the configuration file |
| `office.renderTimeoutMs` | How long one rendering, or one `docx_compare` comparison, may take (default `120000`) |
| `pptx.renderer`, `pptx.libreofficePath`, `pptx.onlyofficePath`, `pptx.renderTimeoutMs` | Deprecated since 0.30: the 0.29 names of the `office.*` keys above. Still read, each named in a warning at startup; when both are set, the `office.*` key wins and the conflict is logged |
| `structuredExchange.maxBytes` | Largest structured-exchange document the viewer may open (default `8000000`, the widest ceiling any supported schema version declares). Each version's own ceiling is applied after the document says which one it claims, so a version 1 document is still bounded at its published 4 MB. Recognition is by the document's declared `schema`, never by its extension, so other JSON keeps the 1 MB preview limit. A larger value is clamped to the contract's |

### Server and interface

| Key | Effect |
|-----|--------|
| `server.port` | Port to listen on (default `3141`). `--port` and `PI_OUTPOST_PORT`/`PORT` override it |
| `server.host` | Address to bind (default `127.0.0.1` — only change this if you have read the security note above) |
| `server.tls.certFile` / `server.tls.keyFile` | PEM certificate (including its chain) and matching unencrypted private key for native HTTPS/WSS, TLS 1.2 or newer. Both are required. File paths are relative to the config; `PI_OUTPOST_TLS_CERT` / `PI_OUTPOST_TLS_KEY` override them relative to the launch directory. Invalid, expired or unreadable material refuses startup |
| `server.allowInsecureHttp` | Default `false`: off-loopback HTTP refuses startup. Explicit `true` permits a protected proxy/container hop and emits a warning; it does not encrypt that hop. `PI_OUTPOST_ALLOW_INSECURE_HTTP=0` or `1` overrides. Keep direct access blocked. See [HTTPS and SSH](deployment.md#remote-transport-https-or-ssh) |
| `server.allowedOrigins` | Extra exact Origins accepted on the WebSocket, and given CORS headers on the HTTP endpoints |
| `server.connectPhone` | Default `true`. `false` turns [Connect a phone](how-to.md#connect-a-phone) off: the section leaves Settings, `pi-outpost pair` is refused, no device can be paired, those paired before are refused, and an address shared on Tailscale is no longer accepted. Read at startup |
| `server.token` | Shared secret required on the WebSocket, `/branding`, `/files/raw`, `/files/download`, `/files/upload` and `/files/docx-template` (`PI_OUTPOST_TOKEN` overrides). Absent: the server generates one at first start and keeps it in the agent directory as `outpost-token` (see [the access token](getting-started.md)); on loopback only — off loopback a token you set is required |
| `openBrowser` | Whether starting the server opens the interface (default: wherever a desktop session exists) |
| `openIn` | `"window"` (its own window, the default) or `"browser"` (a tab). `openBrowser` still decides *whether* |
| `branding` | `title` (default `"π"`), `welcome` message, `accentColor` |
| `branding.defaultTheme` | `"light"` \| `"dark"` \| `"system"` (default), used when the client has no stored preference |
| `branding.allowThemeToggle` | Show the theme toggle (default `true`). Set `false` when a host app drives the theme |
| `terminal.enabled` | Integrated interactive web terminal (default `true`). Commands typed with `!` run as the terminal does: unconfined unless `terminal.sandbox` is set. `false` turns both off: `!` then runs in the agent's shell. Turn it off, or set `terminal.sandbox`, where an unconfined shell must not be reachable from the interface. See [Integrated Terminal](features.md#integrated-terminal) and [Run a shell command yourself](how-to.md#run-a-shell-command-yourself) |
| `terminal.shell` | Path to the shell executable (default on Windows: PowerShell 7 when it is installed, on `PATH` or in `Program Files\PowerShell\7`, then Windows PowerShell, then cmd — confined, Windows PowerShell; `$SHELL` -> `/bin/zsh` -> `/bin/bash` on Unix). On Windows a command typed with `!` runs in PowerShell, or in this shell when it is a `bash.exe` |
| `terminal.shellArgs` | Arguments passed to the shell (default: `["-l"]` on Unix login shells) |
| `terminal.sandbox` | A sandbox runner (landstrip's binary, `"mxc"` for MXC — on Windows 11, Linux or Apple-silicon macOS, see [MXC comes with pi-outpost](#mxc-comes-with-pi-outpost) — or `"seatbelt"` for macOS' own `sandbox-exec` on any Mac) every terminal — and every command typed with `!` — runs inside, confined to the sandbox root, with no keys in its environment. A missing or failing runner means no terminal, never an unconfined one. See [docs/sandboxing.md](sandboxing.md#recommended-setup) |
| `embed.workspaceControls` | What a mounted widget offers: `"settings"` (default, one project), `"root"` (a compact root chooser), `"projects"` (open/switch/close) |
| `updateCheck` / `updateRegistry` / `changelogNotice` | See [Staying up to date](deployment.md#staying-up-to-date) |
| `gitPath` | Path to the git executable. Unset, git is found on `PATH` and then where installers put it. See [Git](#git) |


Drag the terminal’s top border up or down to adjust its height; the browser remembers the setting. The focused border also accepts Up/Down and Home. Maximizing then restoring keeps the chosen height.

Choose an installed shell beside the terminal’s `+` button before opening a new tab. Existing tabs keep their shell. On Windows, PowerShell 7 is the default where it is installed (Windows PowerShell otherwise, and under `terminal.sandbox`) unless `terminal.shell` is configured; Git Bash is offered only without terminal confinement, and WSL's `bash.exe` (in `System32` or `WindowsApps`) is never taken for it. `Ctrl+C` copies selected output, or interrupts the command when nothing is selected. `Ctrl+V` and `Ctrl+Shift+V` paste into the terminal (`Cmd+C/V` on macOS). After a connection loss, open terminals start a new shell session and say so in their buffer; previous running processes are not resumed.

### The agent's browser

The agent [opens the pages it builds](how-to.md#let-the-agent-test-the-page-it-builds) in a browser
installed on the server's machine.

| Key | Default | |
| --- | --- | --- |
| `browser.enabled` | `true` | `false` takes the browser's tools from the agent |
| `browser.executable` | — | The absolute path of the browser to use: Edge, Chrome, or another built on Chromium |

Without `browser.executable`, it is the same kind as the one in which you accept the page, Edge or Chrome; with
Firefox or Safari, which cannot be driven this way, the first installed of Edge, Chrome, Chromium and Brave. When none is
installed, as in the Docker image, the agent does not have these tools. Only the embedded runtime offers them, not
[`rpc`](#agent-runtimes).

```json
{ "browser": { "executable": "C:\\Tools\\Chromium\\chrome.exe" } }
```

### Dictation

A microphone button in the composer turns speech into text. The browser records, and the server transcribes on its own
machine: no recording is written to disk, logged or sent to another service, unless you name
[a speech server](#a-speech-server-on-your-network). The text lands at the cursor and is never
sent by itself, so that you can correct it. Ordinary speech comes out well; product and file names often do not.

It is off by default, and what it needs does not come with pi-outpost. On the server's machine:

```bash
pi-outpost voice install
```

This installs the speech engine (from the registry your npm is configured with) and its model (from Hugging Face), about
800 MB together, in `<user config dir>/voice`, which updating pi-outpost leaves alone. It then offers to turn dictation on
in the configuration file; restart pi-outpost afterwards. `pi-outpost voice enable` and `pi-outpost voice disable` do it at
any time. Add `--profile <name>` or `--config <path>` for another configuration than the one read by default.

| Key | Effect |
|-----|--------|
| `voice.enabled` | Show the microphone and accept recordings (default `false`) |
| `voice.language` | Language spoken, as a code such as `"fr"`. By default the model finds it, among 25 European languages |
| `voice.maxSeconds` | Longest recording (default `120`, at most `600`). It ends by itself there |
| `voice.server` | A [speech server](#a-speech-server-on-your-network) that transcribes instead of this machine |
| `voice.model` | Another model file (GGUF, for [transcribe.cpp](https://github.com/handy-computer/transcribe.cpp)), relative to the configuration file. It is used without a check |

- **HTTPS.** Browsers give the microphone only to pages opened over HTTPS or from the machine itself (`127.0.0.1`,
  `localhost`). Elsewhere the button says so. See [remote transport](deployment.md#remote-transport-https-or-ssh).
- **Memory.** About 1.4 GB on the server while in use, given back after five minutes. Recordings are transcribed one at
  a time; on a 2017 desktop processor, 50 seconds of speech take about 7 seconds.
- **An executable** needs [the files beside it](sea-packaging.md#what-an-executable-needs-beside-it):
  alone, it has dictation only through a [speech server](#a-speech-server-on-your-network).
- `pi-outpost voice remove` deletes the engine and the model.

#### A speech server on your network

If a server of yours already offers a speech model on the OpenAI transcription route (`/v1/audio/transcriptions`), such as
vLLM with Voxtral or Whisper, pi-outpost can send it the recordings. Then nothing is installed on this machine:

```bash
pi-outpost voice server https://ai.example.com/v1 --model voxtral-small-24B
```

It checks that the server offers this model, writes both in the configuration file and turns dictation on. Without
`--model`, it lists the models offered. `pi-outpost voice install` goes back to this machine. The file then holds:

```json
{
  "voice": {
    "enabled": true,
    "server": { "url": "https://ai.example.com/v1", "model": "voxtral-small-24B" }
  }
}
```

- **`model`** is the name the server lists at `<url>/models`. To use another model, change this name and restart.
- **The key**, if the server wants one, goes in the environment variable `PI_OUTPOST_VOICE_API_KEY` before starting
  pi-outpost, and before `voice server` too. It is refused in the configuration file, and never reaches the browser.
- **The voice leaves this machine**, for that server only. The microphone button names it. Over `http://` it travels
  unencrypted.
- **When the server fails**, the reason is shown and your draft is unchanged. The local engine is not used instead, and
  `voice.server` cannot be combined with `voice.model`.
- **An internal certificate** is trusted as described [above](#behind-a-tls-inspecting-proxy).
- Models that only offer the realtime route (`/v1/realtime`), such as Voxtral Realtime, are not supported.

#### A machine that cannot reach Hugging Face

Download [parakeet-ultra-Q8_0.gguf](https://huggingface.co/handy-computer/parakeet-ultra-gguf/resolve/39eeb55181f0d354fd934f06e92fd8d5037fed8e/parakeet-ultra-Q8_0.gguf)
(740 MB) on any machine and bring it to the server's. Then:

1. Check it: `Get-FileHash parakeet-ultra-Q8_0.gguf` on Windows, `sha256sum` on Linux, `shasum -a 256` on macOS must give
   `007a59761e9258779f189df396b50d12b83bb5b79e66df4b955c230d2f2a0a59`.
2. Install it: `pi-outpost voice install --model-file parakeet-ultra-Q8_0.gguf`. A wrong or damaged file is refused. The
   engine still comes from your npm registry.
3. Accept to turn dictation on when asked, and restart.

#### Keeping the model on another disk

The model can be anywhere the server can read. Put the file downloaded as above where you want it, then:

```bash
pi-outpost voice install --model-file /other/disk/parakeet-ultra-Q8_0.gguf --in-place
```

The file is checked and used there, without a copy. When you accept to turn dictation on, `voice.model` is set to it in the
configuration file. Only the engine, about 70 MB, goes in `<user config dir>/voice`. `pi-outpost voice remove` leaves
your file alone.

### Git

Git features need a git to run. It is looked for in this order:

1. `gitPath`, when the configuration names one
2. `git`, as `PATH` resolves it
3. The standard install locations — `C:\Program Files\Git\cmd\git.exe` and friends on
   Windows, `/usr/bin/git` and the Homebrew and Xcode paths on macOS, `/usr/bin/git` and
   `/usr/local/bin/git` on Linux

The third step exists because git is routinely installed and absent from the `PATH` a
server process inherits — a Windows machine where VS Code shows git perfectly while a
service launched from a shortcut cannot find it at all.

A `gitPath` that is not a runnable git fails startup, naming it. It never falls back to
another git: naming an executable is an instruction, and quietly running a different one
would answer questions about the wrong installation.

The git state follows changes made anywhere — a commit, checkout or reset from a terminal or
another tool updates the badges, the branch, the change gutter and an open commit map within
a moment, though
only the repository's own directory moved.

When git features are missing, **Settings says why**: the executable could not be run, this
project is not in a repository, or git refused it — with git's own message, which for the
common "detected dubious ownership" names both the directory and the remedy.

### Thinking levels

The thinking-level control offers only the levels the current model accepts — which the
runtime normally reports. For a model declared against your own endpoint it cannot: the
SDK does not recognise the name, the control falls back to offering everything, and a
model that cannot think at all gets a slider that goes to `xhigh` and snaps back.

Declare the answer instead:

```json
{
  "thinkingLevels": [
    { "provider": "maison", "levels": ["off"] },
    { "provider": "maison", "id": "big", "levels": ["off", "low", "medium"] }
  ]
}
```

An entry without `id` covers every model of that provider; where both could apply, the one
naming the model wins. Levels are normalised as a runtime-reported list is — unknown names
dropped, canonical order, no additional levels inserted — and an entry naming no usable level
fails startup rather than leaving a model nothing can be asked of.

Some models require reasoning: Claude Opus 5.5, for example, requires at least `low` and
does not offer `off`. Models that support disabling reasoning still offer `off`.

A declaration is **authoritative**: it replaces what the runtime reports, because the
setting exists precisely for the models the runtime is guessing about. A `set_thinking`
naming a level outside a declared set is refused rather than forwarded, whichever client
sends it.

Changing the model **settles** the level on the new model's scale: a session on `high`
moving to a model that stops at `low` lands on `low`, and one moving to a model that
accepts no thinking lands on `off`. It steps up only when the new model has no accepted
level at or below the previous one, landing on that model's lowest level. The interface
is told what it settled at, so it cannot go on showing a
level the agent is not using. A model with a single accepted level says so in the control
rather than offering a slider with nowhere to go.

### Theming

Light and dark themes ship with the interface. Precedence: a local pick from the toggle
(persisted in `localStorage`) or an explicit override (the embed widget's `theme` option or
`setTheme()`, or a host page's `postMessage`) beats `branding.defaultTheme`, which falls
back to the OS preference.

**⋯** → **Change the theme** in the header offers **Light**, **Dark** and **System**. System follows OS
color-scheme changes immediately; the browser remembers the selected preference.

### Agent runtimes

`agentRuntime.mode` decides what actually runs the agent. `embedded` (the default) keeps a
pi SDK session inside this process. `rpc` supervises a `pi --mode rpc` child — to match an
existing pi installation, or to isolate a crash.

Pi 1.5.1 defaults to `"cacheWarming": "idle"`: for eligible prompt caches it can send
refresh requests between agent runs for up to 30 minutes when the refresh is expected
to pay for itself. These provider requests can be billed. Set `cacheWarming` in
`<agentDir>/settings.json`, Pi's global settings: `"streaming"` retains the previous
behavior, and `"off"` disables warming. See [Pi's settings](https://github.com/earendil-works/pi/blob/v1.5.1/packages/coding-agent/docs/settings.md#model-and-thinking).

On Windows, an MCP server's `command` holds the program only: since Pi 1.8.0 a command written with
its arguments, such as `"npx -y some-server"`, fails to start. Put the arguments in `args`
(`"command": "npx", "args": ["-y", "some-server"]`).

With extensions enabled, the embedded session loads Pi's built-in `codemode`, `tool_search`
and MCP extensions too. Their activation follows Pi's settings and MCP configuration: add
`"defaultTools": ["+codemode", "+tool_search"]` to `~/.pi/agent/settings.json` to switch them
on. That setting is honoured with a sandbox too, for every tool except Pi's own built-ins —
the sandbox supplies its confined `read`/`write`/`edit`/… and a setting cannot bring back the
unconfined ones (a sandbox without `allowBash` stays without `bash`). A `tools` list in this
server's config replaces `defaultTools` entirely, so name `codemode` and `tool_search` there
if you use one.

MCP servers connect in the background, so their tools can appear in **Settings → Agent resources**
shortly after a session starts, or after you return to a project that was idle. Pi's `tool_search`
looks only for tools that are not loaded yet. When a tool already loaded matches the search,
pi-outpost names it in the result so that the agent calls it directly.

An extension of your own that keeps a tool out of the prompt until needed should register it
with `exposure: "deferred"`, not as an inactive tool (`defaultActive: false`). `tool_search`
only finds deferred tools: an inactive `direct` tool that leaves the active set — on a resume,
a `/tree` move, or anything else that rebuilds it — cannot be found again, and the agent
searches for it in vain. A deferred one can, and in the embedded runtime a call to its name
from memory also runs it and declares it for the rest of the conversation. Your extension can
still switch it on itself with `setActiveTools`.

The `codemode` card starts compact. Expand it to see the script, its nested calls
and their result, including while it is running. They remain in that card after
reloading the conversation.

**The embedded SDK runtime is the supported target; `rpc` is best effort.** Features are
designed, measured and proven against the SDK session. The RPC dialect gets what it can
express: where a capability has no equivalent there, it is reported as unavailable rather
than faked, and a feature may land for `embedded` first — or only. That is a deliberate
priority, not an oversight, and the list below is what it costs today.

pi-outpost appends `--mode rpc` and derives `--session-dir` itself, so `args` may contain
neither, nor `--tools`/`--system-prompt` (those come from `tools`/`systemPrompt`), nor any
flag that would make the child print something and exit. The rest of the configuration
travels to the child, and pi-outpost's own tools go with it, so the same file describes the
same agent either way.

Two things to know before switching: **`sandbox` cannot be combined with `rpc`** and the
pair is refused at load — the sandbox is a replacement toolset this server builds, and a
child builds its own; isolate it with a container or a dedicated user instead. And a few
features have no RPC equivalent and say so rather than failing quietly: storing credentials,
declaring a provider, changing the sandbox from Settings, tree navigation, and editing a
past message. Sessions are not auto-titled there either.

The child can be a Pi-derived agent rather than pi itself. [Prime Agent](https://github.com/PrimeIntellect-ai/prime-agent)
runs with `"executable": "prime-agent"` (or its source launcher, `prime-agent.sh`). Its
conversation tree is shown as one linear branch. Its only built-in tool is `ipython`, so a
`tools` list naming `read`, `write`, `grep`, `find` or `ls` is refused at startup. Its
schedules, heartbeats and agent-to-agent messages have no control in the interface. It
executes model-generated Python with your permissions and is not a sandbox either.
