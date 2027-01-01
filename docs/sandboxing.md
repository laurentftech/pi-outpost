# Sandboxing

pi-outpost confines its own file tools, and by default the agent's shell too: a configuration that says
nothing about the sandbox gets one, and the server picks this machine's runner for the shell. The
terminal panel is confined only when you name a runner for it.

- [The default](#the-default)
- [Recommended setup](#recommended-setup)
- [What is confined](#what-is-confined)
- [Linux: landstrip](#linux-landstrip)
- [Linux, as an option: MXC](#linux-as-an-option-mxc)
- [macOS on Apple silicon: MXC](#macos-on-apple-silicon-mxc)
- [macOS, every Mac: Seatbelt](#macos-every-mac-seatbelt)
- [Windows 11: MXC and PowerShell](#windows-11-mxc-and-powershell)
- [Older Windows](#older-windows)
- [Check that it is really confined](#check-that-it-is-really-confined)
- [Alternative: hand bash to an extension](#alternative-hand-bash-to-an-extension)

## The default

Without a `sandbox` section, the configuration behaves as if it held:

```json
{ "sandbox": { "allowWrite": true, "allowBash": true, "bashRunner": "auto" } }
```

The agent reads and writes inside the project (the working directory), and its shell runs under the
runner `"auto"` picks:

| Platform | Runner | Shell |
| --- | --- | --- |
| Windows 11 | [MXC](#windows-11-mxc-and-powershell) | PowerShell (the agent gets a `powershell` tool) |
| Linux | [MXC](#linux-as-an-option-mxc) | `/bin/bash` |
| macOS | [Seatbelt](#macos-every-mac-seatbelt) | `/bin/bash` |

**On Linux, MXC needs four system packages**, which npm cannot install; without them the shell refuses every
command. On Debian and Ubuntu:

```sh
sudo apt install bubblewrap slirp4netns iptables iproute2
```

Start pi-outpost as an ordinary user, not root. Ubuntu 24.04 and later may also refuse the user namespaces Bubblewrap needs; the refusal
says so, and [a container needs more](#linux-as-an-option-mxc).

The runner is used only after its self-check and the [canary](#check-that-it-is-really-confined) have
both passed. The session does not wait for them: a command issued earlier waits, then runs. If they
fail (an [older Windows](#older-windows), a Docker container without user namespaces, a leak), the shell
**refuses every command** and says why. Nothing falls back to running unconfined.

| You want | Write |
| --- | --- |
| An unconfined shell (a machine nothing can confine yet) | `"bashRunner": "none"` in `sandbox` — in the file only, never from Settings; `pi-outpost config --unconfine` writes it. With `"bashShell": "powershell.exe"` the agent gets its `powershell` tool, otherwise `bash` |
| No sandbox at all, as before this default | `"sandbox": false` — the shell's lock is shown open, saying the sandbox is turned off, and highlighted with `pi-outpost config --confine` when this machine can confine; there is none when the agent has no `bash` tool, or under the `rpc` runtime, whose child shell pi-outpost does not judge |
| Another runner, a shell, allowed hosts | see [Recommended setup](#recommended-setup) |

An existing `sandbox` section keeps its meaning: `allowBash` without a `bashRunner` is still an unconfined
shell. Its lock is shown open. When this machine's runner passes its self-check, the lock is highlighted
and says so, as do the startup log and `pi-outpost doctor`. One command confines it:

```sh
pi-outpost config --confine
```

It runs the self-check and the canary, and only if both pass sets `"bashRunner": "auto"` in the file,
changing nothing else. Otherwise the file is left as it was and the reason printed.

With `"sandbox": false`, the same command turns the sandbox back on: once both checks pass, it replaces
`false` with the default sandbox (writing allowed, `allowBash` on, `"bashRunner": "auto"`), and says so —
the agent's file tools are then limited to the project too. It refuses under the `rpc` runtime, where no
sandbox can be enforced.

## Recommended setup

Name the same runner for the agent's `bash` (`sandbox.bashRunner`) and for the terminal
(`terminal.sandbox`):

| Where the server runs | Runner | Shell (`sandbox.bashShell`) |
| --- | --- | --- |
| Linux: a Docker container, the host, a VM, WSL2 | [landstrip](#linux-landstrip) or [MXC](#linux-as-an-option-mxc) — current versions need namespace permissions in Docker; see the [Docker recipe](docker.md) | `/bin/bash`, the default |
| Windows 11 with the August 2026 update or later | [MXC](#windows-11-mxc-and-powershell): `"mxc"`, installed with pi-outpost | `powershell.exe` (the agent gets a `powershell` tool), [Git Bash](#git-bash-on-windows) from Git for Windows 2.98, busybox-w32's `sh.exe`, or — experimental — a real bash in a [Linux container](#a-real-bash-wslc-experimental) (`sandbox.bashImage`) |
| Older Windows | none works natively: see [Older Windows](#older-windows) | |
| macOS on Apple silicon | [MXC](#macos-on-apple-silicon-mxc): `"mxc"`, installed with pi-outpost — or [Seatbelt](#macos-every-mac-seatbelt): `"seatbelt"` | `/bin/bash`, the default |
| macOS on Intel | [Seatbelt](#macos-every-mac-seatbelt): `"seatbelt"`, part of macOS | `/bin/bash`, the default |

pi-outpost writes the runner's policy from the configuration, so a command cannot widen it. A
missing or failing runner refuses every command; nothing falls back to running unconfined.

The network stays open (`git fetch`, `npm install` work). Under MXC (Windows 11, Linux, Apple-silicon macOS), Seatbelt (macOS) or landstrip on Linux, `sandbox.allowedHosts` limits it
to the hosts you name and asks you about the others ([below](#the-network-only-named-hosts)). Elsewhere,
close it around the server — a Docker network, a firewall — or [hand `bash` to an extension](#alternative-hand-bash-to-an-extension)
that filters it.

## What is confined

| | Confined |
| --- | --- |
| `read`, `ls`, `grep`, `find` | To `sandbox.root`, symlinks resolved, plus read-only the directories of the skills the session loaded — never the disk's root, the home directory, or one holding the agent directory. |
| `edit`, `write`, document tools | To `sandbox.writableRoot`, with `allowWrite` only. Never inside a `.pi` directory, where an extension's policy may live, and never pi-outpost's configuration file, which sets the sandbox. |
| `bash` (`allowBash`) | **Only with `bashRunner`** — `"auto"` by default — or `bashFrom`. With `"none"`, or `allowBash` and no runner in a section of your own, it can do anything the server's user can. With a PowerShell `bashShell`, the agent's shell tool is `powershell` instead, confined the same way. |
| The terminal panel (on by default), and commands typed with `!` while it is on | **Only with `terminal.sandbox`.** With the terminal off (`"terminal": { "enabled": false }`), `!` runs in the agent's `bash`, confined as it is. |
| The agent's [browser](how-to.md#let-the-agent-test-the-page-it-builds) | By pi-outpost and by the browser's own sandbox, not by the runner ([below](#the-agents-browser)). |
| Sub-agents an extension runs in the server | Like the agent itself: the same tools, the same shell ([below](#sub-agents)). |
| Sub-agents in a process of their own | The same: pi-outpost runs their tool calls. Not a `pi` that is a standalone executable ([below](#sub-agents)). |
| Extensions, MCP servers | **No.** They run with the server's rights, or their own process's. The project's own load only once you allow them ([below](#the-projects-extensions-allowed-one-by-one)). |

Pi's own `bash`, `powershell`, `edit` and `write` are never registered in a sandbox, so nothing can
switch them back on. The file tools' confinement is pi-outpost checking paths, not an operating-system
boundary; the runner is one.

On Windows, network paths (`\\server\share\…`) and device paths (`\\.\…`) are refused without being opened,
since opening one contacts the server it names. Only the shares that hold your project, or a folder you
configured, are read. To grant the agent another share, use its drive letter.

### The agent's browser

The browser runs outside the runner, with your account's rights, since Chrome and Edge cannot start in it. What holds the
page is this:

- You accept each address before anything is loaded. A page is never opened without a person to answer: `pi-outpost -p`
  refuses, and no rule can accept in advance.
- The browser's only way out is a proxy inside pi-outpost, which knows one address: the server you accepted. For a file of the
  project it knows none, and pi-outpost serves the page its files itself, confined as `read` is.
- pi-outpost's own address is always refused: that page would hold the buttons that give the agent its rights.
- The agent cannot give the browser a command line, nor run a script of its choice in it.
- The profile is empty and deleted afterwards. Downloads and other windows are refused.

**A development server you accept is a way out**: the page can ask it all that it does, a proxy to the internet included.

Sub-agents have no browser. `"browser": { "enabled": false }` takes it from the agent.

### Sub-agents

An extension may start agents of its own (`@gotgenes/pi-subagents`, `@tintinweb/pi-subagents`,
`pi-subagents`). They get this project's confined tools: a command or a file refused to the agent is
refused to them, and a tool the sandbox withholds is absent. What the project brings and you have not
allowed ([next section](#the-projects-extensions-allowed-one-by-one)) is not loaded by them either; while
one of the project's MCP servers waits for your answer, they get none of them.

This holds for those an extension runs in a process of their own too: a background (`async`) run of
`pi-subagents`, which is its default, or `pi` started by an extension. Their tool calls are run by
pi-outpost.

- If pi-outpost stops, such a sub-agent goes on without tools: each call is refused, saying so.
- **Not confined: a `pi` that is a standalone executable** rather than the npm package, or one built into
  another program, when an extension starts it. It has the rights of your account.
- A `pi` you start yourself, in the terminal or with `!`, is yours: it is not concerned.
- A sub-agent started in another directory, a git worktree for instance, has its tools refused: they work
  in the project's directory only.
- A sub-agent cannot ask you for a wider access (`run_with_grant`): the agent can.
- **Where the project's shell is PowerShell, the default sub-agents have none.** These extensions give them a
  fixed list of tools that names `bash`, which such a project does not have; `pi-subagents` refuses to start
  some of its agents for that. Define an agent that names `powershell`, and have the agent use it. For instance,
  in `~/.pi/agent/agents/winworker.md`:

  ```markdown
  ---
  name: winworker
  description: General work, with PowerShell
  tools: read, powershell, edit, write, grep, find, ls
  ---
  You do the task you are given. Your shell is PowerShell.
  ```

### The project's extensions: allowed one by one

A pi extension is code pi loads into the server itself: it is not confined, and runs with every right of
your account. The agent may write one in the project — that is part of what pi is — and a cloned
project may bring some. So what the project brings is loaded only once you have allowed it: the files
under `.pi/extensions/` (a directory extension as a whole), the extensions its `.pi/settings.json`
names, the packages it lists, which pi would install, and the MCP servers its `.pi/mcp.json`
defines — a command the server would start, or a URL it would connect to.

At each new session, one not allowed for its current content is left out, and the interface asks: its
path and size, that it would run outside the sandbox, its code one click away, **Allow** or **Refuse**.
Allowed while the agent is idle, the session restarts with it; while it works, it loads with the next
session. Both answers are kept, per project, under the agent directory, out of every confined command's
reach. A change to the file asks again. Settings → Extensions lists what you decided, and withdrawing a
decision asks at the next session. A package you install into the project from Settings is allowed by
that act. Extensions of your own (`~/.pi/agent`) are not asked about. A project server named like one of
your global servers replaces it only once allowed: until then, yours starts in its place. A third-party
MCP extension that replaces pi's, such as `pi-mcp-adapter`, reads the configuration itself and is not
covered by this question: it has its own.

`pi-outpost login` and `pi-outpost logout`, run in a terminal, follow the same answers: what you have not
allowed is left out, and named.

An MCP server started as a command does not inherit the server's environment, which holds your
model providers' keys. It gets what a program needs — `PATH`, the home directory, user, shell,
terminal, locale, time zone, temporary directories, and their Windows equivalents — the network
settings (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`, `ALL_PROXY`, `NODE_EXTRA_CA_CERTS`,
`SSL_CERT_FILE`, `SSL_CERT_DIR`, `REQUESTS_CA_BUNDLE`, `CURL_CA_BUNDLE`), and what its entry
sets in `env`. To hand one a secret, name it there:

```json
{ "mcpServers": { "github": { "command": "github-mcp-server", "args": ["stdio"], "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "$GITHUB_TOKEN" } } } }
```

A server that worked by finding a token in your shell's environment needs that line now. This
holds for pi's own MCP. `pi-mcp-adapter` starts its servers itself, with your whole environment,
unless an entry sets `"inheritEnv": false` — set it, and name in `env` what the server needs.

With no one to ask (`pi-outpost -p`), an extension not allowed is left out and named on stderr. The pi
CLI run in the folder has its own question, about the whole folder.

Under a runner, a command (or a terminal) may:

| | |
| --- | --- |
| Read | The sandbox root, the system directories, the tools on the `PATH`, a private temporary directory, and the directories you list in `sandbox.readOnlyPaths` ([below](#tools-installed-for-you-sandboxreadonlypaths)). |
| Write | The writable zone and the private temporary directory. Nothing with `allowWrite: false`. |
| Not write | The repository's `.git` at the root of the writable zone, when it exists: its configuration and hooks name commands git runs, for you too, later. Reading it, `git status`, `git diff` and `git log` work; a commit asks for a grant on it ([below](#grants-beyond-the-sandbox-when-you-say-so)), and "for this session" covers a session's commits. A repository nested deeper in the project is not held. `sandbox.gitWritable: true` leaves it writable. The terminal is not held. |
| Not write | The project's automation at the root of the writable zone — `.vscode`, `.idea`, `.devcontainer`, `.claude`, `.husky`, `.gitmodules`, `.mcp.json`, `.envrc`: an editor, a tool or direnv runs what they name, as you, outside the sandbox (a VS Code task on folder open, a Claude Code hook, a devcontainer's `postCreateCommand`). Reading them works. Writing one — asking the agent to set up a task, a devcontainer, a hook — asks for a grant on it, which names what it opens. `.pi` is not among them: the agent may write an extension there, which loads only once you have allowed its exact content. One that does not exist yet is refused at creation under MXC on Windows, landstrip and Seatbelt; MXC on Linux and macOS hold only what exists (Bubblewrap will not start on a missing read-only path). Under every runner, one that a command creates anyway — MXC on Windows does not check a rename onto a denied name, so `Rename-Item x.txt .envrc` gets through — is moved out of the project when the command ends, to `outpost-held-quarantine` in the agent directory, and the agent is told to ask for a grant. `sandbox doctor` says which runner refuses at creation. The file tools refuse them too, naming the grant. A project nested deeper is not held. `sandbox.automationWritable: true` leaves them writable. The terminal is not held. |
| Never | The agent directory (`auth.json`, the keys, the [earlier versions](how-to.md#get-back-what-a-file-held-before) of your files) and the configuration file. |
| Environment | `PATH`, locale, `TERM`, `SHELL`, `HOME` set to the root, Go's, Cargo's, npm's, uv's and pip's caches in the sandbox cache and clang's module cache (`GOPATH`, `GOMODCACHE`, `GOCACHE`, `CARGO_HOME`, `npm_config_cache`, `UV_CACHE_DIR`, `PIP_CACHE_DIR`, `CLANG_MODULE_CACHE_PATH`; `sandbox.cacheDir`, by default your cache folder's `pi-outpost/sandbox-cache`: writable by confined commands, shared by your projects, never your own caches made writable, where a package left by a command would later run unconfined — under MXC on Windows, see [below](#toolchains-and-the-sandbox-cache)), the shell's history there too (`HISTFILE`, and `ZDOTDIR` for zsh) so none is left in your project; on macOS Python's bytecode and Foundation's `~/Library` caches there as well (`PYTHONPYCACHEPREFIX`, `CFFIXED_USER_HOME`: Apple's Python and the `xcrun` shim otherwise left a `Library/` folder in the project), `GIT_CONFIG_GLOBAL` naming your `~/.gitconfig` (read-only, for git's identity — with the global ignore and attributes files it names in `core.excludesFile` and `core.attributesFile`, read-only too); on Windows `USERPROFILE`, `TEMP` and `TMP` point to the temporary directory; your proxy variables when the network is open, never one carrying a password ([below](#behind-a-company-proxy)). None of the server's other variables, so no provider key. |
| Signal | No process outside the sandbox. |

The repository's `.git/config` names commands git runs (`core.fsmonitor`, filters, diff drivers). The agent's commands cannot write it by default (the *Not write* row above). And whatever is written there — with `sandbox.gitWritable`, a grant, or in a repository nested deeper — the git pi-outpost itself runs, unconfined, for the Files badges and the history, overrides every such key: nothing written there runs in the server. Your own tools still read that file: an editor's git integration or a prompt that shows git status would run what it names.

Output, exit status, timeout and cancellation behave as for an unconfined `bash`, with one difference: a
command given no timeout is stopped after 300 seconds, its output ending with a sentence that says so —
a server started to check it answers would otherwise hold the turn for ever. Commands the model
asks for in one message run one after another, in the order it wrote them, where pi would run them
together: each starts a runner first, and a step that depends on the previous one (create, then
rename) would otherwise overtake it. Each project's
commands and terminals are confined to that project's root. Each command runs in a sandbox of its own, ended with it: a process it starts in the background (`Start-Process`, `Start-Job`, `&`, `nohup`) ends when the command does — the agent is told so, and to keep a server inside one command with a timeout, or in the terminal. Under MXC on Windows there is no WMI (`Get-CimInstance` fails) and `Get-Process` lists only the command's own processes. A drive of your session the sandbox does not reach (a mapped network drive) made PowerShell print an `InitializeDefaultDrives` error at the start of every command; that line is left out. In a confined command `HOME` (`~`) is the project; on Windows `USERPROFILE`, `TEMP` and `LOCALAPPDATA` are the command's own throwaway folders and `APPDATA` the sandbox cache. Your own home is named in `PI_OUTPOST_USER_HOME`, and the agent is told a `~/…` path you or a document give is there: it asks `run_with_grant` to read it. The variable is a path, not an access. Settings never edit `bashRunner` or
`bashShell`.

## Linux: landstrip

```json
{
  "sandbox": { "root": "/work/app", "allowWrite": true, "allowBash": true, "bashRunner": "/opt/landstrip/bin/landstrip" },
  "terminal": { "enabled": true, "sandbox": "/opt/landstrip/bin/landstrip" }
}
```

landstrip is not bundled. Fetch it and run its self-check **where pi-outpost runs** — inside its
container when it has one:

```bash
npm pack @landstrip/landstrip-linux-x64@0.27.18     # or -linux-arm64
tar xzf landstrip-landstrip-linux-x64-0.27.18.tgz
./package/bin/landstrip --appimage-extract          # the binary is squashfs-root/usr/bin/landstrip
./squashfs-root/usr/bin/landstrip doctor -s container   # {"parameters":{"ok":true,…,"shields":["container"],…}}
```

Name the extracted binary as the runner. The package holds an AppImage: run as it is, it needs FUSE and
starts more slowly. The binary needs glibc 2.36 or later (Debian 12, Ubuntu 24.04); on Alpine, use 0.22.11, which is static.

**Which versions.** landstrip's command line changes between versions, so pi-outpost asks the version
before running anything and refuses the ones it was not checked against:

| landstrip | pi-outpost |
| --- | --- |
| up to 0.22.x | supported; a static binary, `package/bin/landstrip`, from 0.21.1 (`landstrip doctor`) |
| 0.23.0 to 0.26.x | refused: another command line or another report of refusals |
| 0.27.x | supported on Linux; refused on Windows and macOS, where [MXC](#windows-11-mxc-and-powershell) and [Seatbelt](#macos-every-mac-seatbelt) are the runners |
| 0.28.0 and later | refused until checked |

**An older pi-outpost must stay on 0.22.x.** Up to 0.87.0 it runs `landstrip run -p <policy>`, which from
0.26 confines nothing: landstrip then applies a policy only with `-s container`, which this version passes.
`pi-outpost sandbox doctor` reports it as failed.

0.27 records each run (program and state, not the arguments) in a cache folder. pi-outpost gives it a
private one in the system's temporary directory, removed when the server stops: neither your project nor
your cache holds any.

It needs Landlock and a seccomp profile that lets its calls through. landstrip also creates user, PID
and mount namespaces (from 0.22, an IPC namespace too), with a private procfs: Docker's unchanged default profile refuses it.
The [full-app recipe](docker.md) supplies dedicated seccomp and AppArmor profiles and documents the
system-path exception. Verify the actual runner on the host; do not disable confinement to make it start.

**In Docker, keep the runner.** The container protects the host, not what the server holds inside it:
the agent directory, the configuration, every mounted project. Also:

The [full-app Docker recipe](docker.md) includes Python, the integrated terminal and landstrip,
and checks both confined surfaces before serving.

**The network, host by host.** `sandbox.allowedHosts` holds the agent's shell to the hosts it names,
and asks you about the others ([below](#the-network-only-named-hosts)):

```json
{
  "sandbox": { "root": "/work/app", "allowWrite": true, "allowBash": true, "bashRunner": "/opt/landstrip/bin/landstrip", "allowedHosts": ["pypi.org", "files.pythonhosted.org"] }
}
```

Each command then runs with IP networking denied but for loopback TCP to the server's proxy, and
`HTTPS_PROXY`, `HTTP_PROXY` and `ALL_PROXY` pointing at it. landstrip opens that port by its number on
every loopback address: the proxy holds it on `127.0.0.1` and `[::1]`, so only a service of your machine
listening on another `127.x` address under the very same port number could be reached — keep none
there. The runner is known by its file name, `landstrip`: a runner under another name does not take host
questions. On Windows, landstrip refuses the key: use MXC.

- run the server as an ordinary user, not root (`--security-opt no-new-privileges` is compatible);
- mount only the projects and the agent directory — never the Docker socket, never `--privileged`;
- keep provider keys in the credential store (`pi-outpost login`, or Settings), not in the server's
  environment. landstrip (0.20.26 and later) hides the server's processes in a separate PID namespace; a runner
  using filesystem confinement alone can leave same-account `/proc/<pid>/environ` readable.

## Linux, as an option: MXC

```json
{
  "sandbox": { "root": "/work/app", "allowWrite": true, "allowBash": true, "bashRunner": "mxc", "allowedHosts": ["registry.npmjs.org", "github.com"] },
  "terminal": { "enabled": true, "sandbox": "mxc" }
}
```

On Linux, `"mxc"` runs MXC's Bubblewrap backend through `lxc-exec`, the executor in the SDK's package
installed with pi-outpost; a path ending in `lxc-exec` is read as `"mxc"`. Unlike Windows and macOS, MXC
does not run in process here: Bubblewrap's own process is visible to the command and keeps the
environment it was started with, which in process would be the server's, keys included. `lxc-exec` is
started with the command's minimal environment instead. It runs each command, and
each terminal, in namespaces holding only the system trees, the root and the command's temporary
folder — no home, no other project, no agent directory. What it adds over landstrip:

- **The server's processes are out of sight**: the command sees its sandbox's processes alone, so the
  `/proc/<pid>/environ` read above finds nothing.
- **`sandbox.allowedHosts`**, as on Windows ([below](#the-network-only-named-hosts)): outbound and inbound
  traffic denied, the server's proxy the only way out. Without it, the network is open.

**The price is part of Docker's own hardening.** Bubblewrap needs user namespaces, which Docker's default
seccomp and AppArmor profiles refuse; it mounts a fresh `/proc` for the command, which the kernel refuses
while Docker masks parts of the container's own (`systempaths`); and any network rule needs a tun device
for slirp4netns:

```bash
docker run \
  --security-opt seccomp=deploy/docker/profiles/seccomp-mxc.json --security-opt apparmor=unconfined \
  --security-opt systempaths=unconfined \
  --cap-drop ALL \
  --init \
  --device /dev/net/tun \
  --security-opt no-new-privileges \
  …
```

`seccomp-mxc.json` is Docker's default profile with six more calls allowed, whatever their arguments:
`clone`, `unshare`, `setns`, `mount`, `umount2` and `pivot_root` — the namespaces Bubblewrap creates and
the mounts it makes inside them. Everything else Docker's profile refuses stays refused, for the server
as for its commands, and no capability is needed. `seccomp=unconfined` works too and gives all of that
up. landstrip's profile is narrower still (it fixes the flags of each call), and does not let MXC start.
The AppArmor side is not covered here: on a host with AppArmor, `unconfined` as above, or a profile
that permits `userns` and these mounts.

and the image needs `bubblewrap`, `slirp4netns`, `iptables` and `ip`
(`apt-get install bubblewrap slirp4netns iptables iproute2`). Under Docker's default profile the runner is
refused at its self-check — a confined `/bin/true` — with MXC's reason, and every command with it.
On an Ubuntu 24.04+ host, AppArmor also refuses unprivileged user namespaces to every process outside a
profile that allows them, inside a container or not: set `kernel.apparmor_restrict_unprivileged_userns=0`
on the host (a host-wide loosening), or give the container an AppArmor profile that permits `userns`.
MXC's refusal names this case. `--init` puts an init in front of pi-outpost: a terminal closed under MXC leaves its `bwrap`
processes to the container's first process, and Node does not reap them — without it, three zombies
pile up per closed terminal. Keep the rest of the advice above: an ordinary user, no Docker socket, no
`--privileged`. If loosening the container is not acceptable, landstrip is the runner.

`sandbox.bashImage` (WSLC) is Windows only. `scripts/mxc-linux/test.sh` runs this runner's tests in a
container both ways; CI's `mxc-linux` job runs it on every pull request.

## macOS on Apple silicon: MXC

`@microsoft/mxc-sdk`, installed with pi-outpost, runs MXC's Seatbelt backend in process — the sandbox
macOS applies to its own apps. Nothing has to be installed or loosened:

```json
{
  "sandbox": { "root": "/Users/me/app", "allowWrite": true, "allowBash": true, "bashRunner": "mxc", "allowedHosts": ["registry.npmjs.org", "github.com"] },
  "terminal": { "enabled": true, "sandbox": "mxc" }
}
```

A command reads the root, the system, the tools on its search path and the developer tools; writes the
writable zone and its private temporary directory; and cannot read the agent directory, the
configuration or anything beside the root (under Seatbelt, a configuration file inside the project answers
`stat`, so a directory walk such as pytest's goes on, but its content stays refused; MXC refuses it whole).
It cannot signal a process outside itself — the server
included — and gets the minimal environment. `sandbox.allowedHosts` holds the network to the hosts it
names, as on Windows ([below](#the-network-only-named-hosts)).

Both macOS runners allow certificate verification through the system's `TrustEvaluationAgent` service and the
user's `trustd` agent (`com.apple.trustd.agent`, which Go's TLS needs), so HTTPS clients can validate certificate
chains. This does not enable access to the user's Keychain.

SwiftPM evaluates `Package.swift` in a sandbox of its own, which macOS refuses inside Seatbelt: pass
`--disable-sandbox` to `swift build`, `run`, `test` and `package` (the agent is told so when it happens).

Go keeps its telemetry state in its configuration folder, which it finds from `HOME` alone (no variable moves
it): a project where Go ran gains `Library/Application Support/go/telemetry` on macOS, `.config/go` on Linux.

`/usr/bin/git` is Apple's `xcrun` shim, which cannot find its cache folders in the sandbox and warns
on every call: the confined search path puts the developer tools' own `git` first (Xcode's or the
Command Line Tools', whichever `xcode-select -p` names).

**What was refused is told.** Every command of the agent's shell asks MXC for Seatbelt's report of what it
refused — a file beside the root, or one denied by name — and its output ends naming each directory, which
is also recorded for the project's [rules](#rules-always-allow-always-refuse). Enforcement is unchanged. This
uses a request contract MXC calls development (`1.1.0-alpha`); if a later SDK refuses it, commands run on
the stable contract, confined the same, and nothing is reported of files.

MXC's native library exists for Apple silicon only: on an Intel Mac `"mxc"` is refused at start, saying so —
[Seatbelt](#macos-every-mac-seatbelt) is the runner there.
`sandbox.bashImage` (WSLC) is Windows only. CI's `macos` job runs this runner's tests on a real
Mac (`scripts/mxc-macos/test.sh`, on any Apple-silicon Mac with `npm ci` done).

## macOS, every Mac: Seatbelt

`"seatbelt"` names macOS' own `/usr/bin/sandbox-exec`, on Intel and Apple silicon alike, with nothing
to install:

```json
{
  "sandbox": { "root": "/Users/me/app", "allowWrite": true, "allowBash": true, "bashRunner": "seatbelt", "allowedHosts": ["registry.npmjs.org"] },
  "terminal": { "enabled": true, "sandbox": "seatbelt" }
}
```

pi-outpost writes the Seatbelt profile itself, in the shape MXC's `mxc-exec-mac` generates and from the
same paths, so the limits are those of [MXC on macOS](#macos-on-apple-silicon-mxc): the root, the
system, the search path's tools and the developer tools readable; the writable zone and a private
temporary directory writable; the agent directory, the configuration and everything beside the root
out of reach; no signal outside the command; the minimal environment; git the developer tools' own.
The network is open, but not to the server or other services on the loopback; `sandbox.allowedHosts`
holds it to the hosts it names.

Apple marks `sandbox-exec` deprecated in its manual page; it ships and works on current macOS. Should
a release drop it, the runner's self-check fails and every command is refused with the reason — never
run unconfined. On Apple silicon either runner works; MXC's is maintained by Microsoft.
`scripts/mxc-macos/test.sh` runs both runners' tests (Seatbelt's alone on Intel).

## Windows 11: MXC and PowerShell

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

1. **Windows 11 24H2 or 25H2 with the August 2026 update or later** (build 26100/26200.9278+).
   MXC's probe must report `"tier": "base-container"`; pi-outpost refuses the lower tiers.
2. **MXC comes with pi-outpost**: the optional dependency `@microsoft/mxc-sdk`, installed by default
   (see [MXC comes with pi-outpost](configuration.md#mxc-comes-with-pi-outpost)). `"mxc"` runs it in
   process for this machine's architecture; a path to `wxc-exec.exe` is read as `"mxc"`. The confined
   terminal alone runs under `wxc-exec.exe`, signed by Microsoft, in the same package. The standalone
   executable finds MXC's native parts and `wxc-exec.exe` beside itself, where a release's archive has them
   and `pi-outpost build-exe` puts them. pi-outpost needs Node.js 24.21 or 26.8 for it on Windows.
3. **Run the server in your interactive session**, not as a service nor over SSH.

**Diagnostic data.** From `@microsoft/mxc-sdk` 1.1.0, on Windows builds routed for Microsoft telemetry,
MXC sends Microsoft four Required events per confined command (execution start and end, a categorized
error, a process exit), with random identifiers to correlate them. No setting of pi-outpost or MXC, consent
choice or administrative policy turns them off; a machine with no route to Microsoft sends nothing. MXC
collects nothing on Linux and macOS. See MXC's
[diagnostic data](https://github.com/microsoft/mxc/blob/main/docs/telemetry.md) and the
[Microsoft Privacy Statement](https://privacy.microsoft.com/privacystatement).

Nothing else is installed: Windows PowerShell 5.1 comes with Windows. `pwsh.exe` (PowerShell 7) works
too — a bare name is looked up on `PATH` when the configuration loads, and one not found stops the
server, saying so. With a PowerShell `bashShell` the agent is given pi's `powershell` tool instead of `bash`, so the
model writes PowerShell; every command runs from a script, without profile, with the execution policy
given for the process (the sandbox cannot read the registry's), progress bars off (drawing one is
refused inside) and output as plain text (PowerShell 7 colours tables and errors otherwise, and the model
reads the escape codes). Its exit status is the one it sets with `exit`, else the failed native program's code,
or 1 for a failed cmdlet. A native program that writes to a redirected stderr (`2>&1`) and exits 0 is not a
failure, though Windows PowerShell 5.1 shows each such line as an error.

**For a POSIX shell instead**, name busybox-w32: download `busybox64.exe` from frippery.org, save it as
`sh.exe` and give its path as `bashShell`; the agent keeps `bash`. busybox is `ash`, not bash: no `[[ ]]`,
arrays or `$'…'`.

<a id="git-bash-on-windows"></a>
**Or Git Bash, from Git for Windows 2.98**: older ones cannot start in a Windows sandbox
(microsoft/mxc#1061). Until 2.98 is published, its release candidate
[2.98.0-rc1](https://github.com/git-for-windows/git/releases/tag/v2.98.0-rc1.windows.1) can be used, but it
lacks a second fix: about 1 start in 100 fails (6 in 600 measured, `0xC0000142`). When the command's own shell
fails so, nothing ran: try again. If the check at startup fails so, restart pi-outpost.

Give the path of its `bin\bash.exe`; the agent keeps `bash`, a real one, with Git's own `find`, `sort`, `sed` and the rest:

```json
{ "sandbox": { "root": ".", "allowWrite": true, "allowBash": true, "bashRunner": "auto", "bashShell": "C:\\Program Files\\Git\\bin\\bash.exe" } }
```

The check at startup decides, not the version: a Git Bash that is too old leaves the agent without a
shell, and the reason names the version to install. Its folder is readable, never writable. `/tmp` is the
command's own and goes with it. PowerShell stays the default, and the shell of the confined terminal.
Where Windows lacks the November 2026 update, `mkdir -p` refuses absolute paths
([microsoft/mxc#1467](https://github.com/microsoft/mxc/issues/1467)): pi-outpost tries it when the first
session starts and, only there, tells the agent to give relative ones.

Inside: native git (`status`, `log`, `diff`, branches, commits with your identity), `node`, `npm`,
`cmd` and PowerShell. A program the agent builds and runs there cannot type or click in your session,
move the cursor, see your windows, or read or replace what you copied — pi-outpost asks MXC for no
clipboard and no input injection. Limits:

- **A program there can show windows on your desktop**, a dialog included, and nothing marks them as coming
  from the sandbox: do not type a password in a window you did not expect. Measured on Windows 11 26H2; on
  24H2 the dialogs tried did not appear. PowerShell, Node and git do not start with MXC's setting that
  prevents it ([microsoft/mxc#2059](https://github.com/microsoft/mxc/issues/2059)).
- The sandbox is a whitelist: only what a command opens is readable — the root, its temporary
  directory, the shell's folder, the tools below (a `node_modules\.bin` on `PATH` brings its
  `node_modules`, whose packages its scripts run), the grants — plus Windows' own folders and the
  machine's installations (`Windows`, `Program Files`, `ProgramData`), where a tool finds what it needs
  without `PATH` (rustc's MSVC `link.exe`). No drive is readable whole, and nothing else is denied
  but the agent directory and the configuration: what no rule allows is out of reach, so a deny list
  never grows past what Windows accepts. Git needs nothing more (measured on two hosts, #593).
  **File names are visible, not contents**: each drive holding something the shell opens can be
  listed, because Node resolves a path from the drive's root and MXC's listing covers a folder's whole
  subtree. Your `.ssh` or another project shows its names; none of its files can be read. The drive-wide
  listing is there only because a process cannot open a volume root for its attributes
  ([microsoft/mxc#1461](https://github.com/microsoft/mxc/issues/1461)); the folders on the way down to a
  tool keep showing their subtree's names until MXC offers a listing of one folder alone
  ([microsoft/mxc#1866](https://github.com/microsoft/mxc/issues/1866)).
- Every folder on the shell's `PATH` is readable, so a tool installed for you runs — Python in
  `AppDataLocalPrograms`, `uv`. A `PATH` entry that is or holds your home directory, or holds the
  agent directory or the configuration, is left out. Where a `PATH` folder only holds launchers, the
  installation they start is readable too, read only: Git for Windows installed for you (`Git\cmd`
  starts `Git\mingw64\bin\git.exe`), scoop's shims (the program each `.shim` names), WinGet's
  `Links` and a folder that is itself a link (nvm-windows) — each followed one step, to a program that
  is there. The project's `.venv` too: its `python.exe` loads the interpreter `pyvenv.cfg` names in
  `home` (under `%APPDATA%\uv\…` for a Python uv installed), readable when that folder holds
  `python.exe` and `Lib` — the agent writes `pyvenv.cfg`, so it cannot name any other folder that way.
  The same guard applies to each: never your home directory or above it, the agent directory or the
  configuration. Anything else a tool needs — the Pythons uv keeps when no `.venv` names one, a
  program elsewhere — goes in [`sandbox.readOnlyPaths`](#tools-installed-for-you-sandboxreadonlypaths). The Python launcher `py.exe` still finds no
  interpreter (it reads the registry); `python` runs. scoop's `shims` are followed wherever they are,
  a global install's (`C:\tools\scoop\shims`) too.
- The folders above such a tool, and above a grant, can be listed but not read — on any drive: a
  path through them resolves, so Node runs a global npm CLI from `C:\dev` while the project is in
  `L:\projects\app`. Making them readable instead would open everything beside them: the profile's
  `AppData\Local`, the temporary directory included.
  A tool reached through a link on the way down (scoop's `current` junction to the active version) has
  the link's target readable like the link, so `node` resolves on `PATH` through it; the link itself is
  never made listable.
  This needs a Windows whose MXC can list a folder without reading it; MXC says so in its probe. Where
  it cannot — or where Windows refuses the listable folders when it builds the process security
  environment (`CreateProcessSecurityEnvironment` `0x80070005`, seen on domain-joined accounts) once
  pi-outpost has tried without the grants' — the agent's shell and the confined terminal are
  unavailable, with the reason; there is no looser policy to fall back to. `sandbox.bashRunner: "none"`
  runs without the sandbox.
- A folder readable but not writable can be neither listed nor entered: leave the whole root writable
  (no narrower `writableRoot`) where git runs.
- **Git remotes over HTTPS go through the server's relay**, as authenticated registries do. Git's
  credential helpers are run by its MSYS2 shell, which cannot start in the sandbox before Git for Windows 2.98, and a credential
  handed to the sandbox is one the agent could read. So for each host whose credential you saved in
  Settings › Accounts › Git hosts, the shell's git is pointed (`url.<relay>.insteadOf`, through `GIT_CONFIG_*`) at
  the relay, which forwards git's smart HTTP alone to that host with the credential added. The list
  fills when Agent resources asks for a credential while cloning; the interface has no field to add
  one yet, so to add a host by hand, write `https://user:token@host:port` on a line of
  `<agentDir>/git-credentials` (git's own store format, the user name and token URL-encoded). Clone, fetch
  and pull are not asked about; **a push is put to you first**, and refused or unanswered it fails with
  `403` and nothing is sent. A credential the host refuses is a `403` that says to update it in
  Settings › Accounts › Git hosts. A host without a saved credential, or an SSH remote: the agent asks to
  [run the push outside the sandbox](#outside-the-sandbox-when-you-approve-it), or you push yourself; in
  the terminal panel, push from outside it. A command whose output carries the failure of an older Git's MSYS2
  (`NtCreateDirectoryObject(\BaseNamedObjects\msys-…): 0xC0000022`) ends with a note saying so.
- Commits are signed through the server when your `~/.gitconfig`
  asks for them (`commit.gpgsign`/`tag.gpgsign`): GnuPG for Windows is built without ASLR, which the
  sandbox enforces, so it cannot run inside, and the private keys stay out of it anyway — instead the
  shell's `gpg.program` points at a shim that POSTs the payload to pi-outpost's signing relay on this
  machine, and the server signs with your key, unconfined. Only payloads go in and only signatures come
  back; `~/.gnupg` is refused to commands. Sign only: verification (`git log --show-signature`) is
  refused in the sandbox — verify from the app or outside it. This needs gpg (or the `gpg.program` your
  gitconfig names) on this machine, OpenPGP (`gpg.format=ssh` is not relayed), and the loopback open.
  Where any of those is missing, the shell's environment turns `commit.gpgsign`/`tag.gpgsign` off (env
  entries win over the file) instead of failing every commit, and the startup line says so — re-sign
  outside the sandbox (`git commit --amend --no-edit -S`, or from the app, which runs git unconfined).
- The confined terminal's PowerShell starts with `-ExecutionPolicy RemoteSigned` and progress bars off;
  give both yourself to a shell you name in `terminal.shell`.

Details and probes: [`investigations/windows-sandboxing.md`](investigations/windows-sandboxing.md).
Why pi-outpost builds this policy itself rather than adopting Anthropic's sandbox-runtime or NVIDIA's
OpenShell, and when to revisit: [`investigations/sandbox-backend-strategy.md`](investigations/sandbox-backend-strategy.md).

### The loopback and Python

Without Microsoft's fix, Windows does not let a process in MXC's container connect even to a port it listens
on itself, unless the container may reach the host's loopback. CPython on Windows builds `socket.socketpair()` — and with it
every asyncio event loop — from exactly such a connection, so without it any Python using asyncio
(pytest-asyncio, uvicorn, lancedb as it is imported, MCP servers) hangs forever, silently. It is a Windows
bug ([microsoft/mxc#1261](https://github.com/microsoft/mxc/issues/1261)), and no MXC setting opens a
process's own loopback without the host's.

**Without `allowedHosts`, an up-to-date Windows 11 26H2 no longer has it** (measured on build 26300.10253):
with `hostLoopback: false`, asyncio, Python's multiprocessing connections and a Node server with its client
work, while this machine's services and other commands' ports stay out of reach. Microsoft names
KB5132057, for 25H2 and 26H2, as the fix; 25H2 is not measured here.

So by default, without `sandbox.allowedHosts`, the agent's shell and the confined terminal run with the
host's loopback open, and asyncio works. What that opens: **services listening on this machine's
loopback are reachable from a command** — a database, a development server, another tool's local API.
pi-outpost itself is not: it requires its token on every connection, and the token lives in the agent
directory, which no command can read. Inbound connections from the network stay denied.

To close the loopback, at the price of asyncio on a Windows without the fix:

```json
{ "sandbox": { "hostLoopback": false } }
```

It stays open by default because closing it also stops what the server relays to a command there: commit
signing, and the credentials for private registries and git hosts.

Under `sandbox.allowedHosts` the loopback reaches the proxy alone and asyncio hangs: MXC accepts no other
loopback rule beside its proxy ([microsoft/mxc#1731](https://github.com/microsoft/mxc/issues/1731)). The
server's startup line says which way it is (`loopback open: …` or `loopback closed: Python's asyncio
cannot start in the shell`; with `hostLoopback: false` it says the latter even where Windows is fixed).
An empty list closes it too: to use asyncio, remove `allowedHosts` and leave `hostLoopback` unset.
**Commands are then no longer limited to a list of hosts, and you are no longer asked
about them.** They can also reach this machine's local services, and the private network if
`privateNetwork` is `true`.

Microsoft plans a fix for the `allowedHosts` case in late January 2027, for 24H2 and later. pi-outpost
follows it in [#630](https://github.com/laurentftech/pi-outpost/issues/630).

With the loopback closed, when a command that looks like Python reaches its time limit, its output says
that asyncio may be why. It also gives a five-second check for the agent to run: `ok` means that asyncio
starts in this sandbox, and the cause is elsewhere.

### The private network

Windows refuses a process in MXC's container the private network — the subnets this machine is on,
and intranet ranges a policy names: a company's package mirror, git server or proxy — unless inbound
connections from it are allowed too. Outbound alone cannot be asked for: MXC documents the capability as
bidirectional by design ([microsoft/mxc#830](https://github.com/microsoft/mxc/issues/830)). So it stays
closed unless you open it, which only you can do:

```json
{ "sandbox": { "privateNetwork": true } }
```

Then, without `sandbox.allowedHosts`, the agent's shell and the confined terminal reach the intranet, and
a server a command starts can be reached from it, through Windows' firewall like any program. The
startup line says so (`private network open: …`).

Closed, a connection there fails, and each program says it its own way — uv `os error 10013`, Python
`WinError 10013`, Node `connect EACCES`, Java `Permission denied: connect`, curl and git only `Couldn't
connect to server`. MXC reports no refused connection itself (its denial report holds files, registry keys
and capabilities, never the network). So pi-outpost judges it from its own policy: when a command fails, the
hosts its command line names — and those its output names in a URL or a connection error — are resolved,
and one that falls on this machine's private network (its subnets, as Windows counts them) while that is
closed, or on the machine itself while its loopback is closed, is named in a note at the end of the output,
so the agent does not take it for a network failure and retry:

```
[pi-outpost] the sandbox refused nexus.corp.example (10.0.0.20): it is on this machine's private network (the intranet), which is closed unless the user sets sandbox.privateNetwork to true. It is not a network failure, and retrying will not help. Only the user can open it: if the task needs it, tell them.
```

Where no host can be told but the output shows a refused connection (Windows' own sentence for
WSAEACCES, in your language), the note says so without a host — and it does not claim the Internet is
open: without `sandbox.allowedHosts` the sandbox does not restrict outbound connections, so whether
the Internet answers at all is the machine's network, not the sandbox's, and on an air-gapped machine
the same WSAEACCES comes from the machine's own firewall. The note names the only addresses the
sandbox closes (the private network, the machine's own services) and says retrying will not help.
A refused connection never offers a file diagnosis.

Under `sandbox.allowedHosts` the key changes nothing: the proxy is the only way out, and it reaches an
intranet host you list by name. A command cannot reach the private network around it, even with
`privateNetwork: true` (measured, and tested). The key and `hostLoopback` are independent. A program there that connects
directly, ignoring `HTTPS_PROXY`, fails with "network unreachable" (WSAENETUNREACH, 10051); the same note
follows, saying so.

### Behind a company proxy

A confined command, and the confined terminal, get your `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` and
`NO_PROXY` (either case) when no `sandbox.allowedHosts` proxy is their way out: behind a company's proxy
nothing else gets out, and every download would time out. A variable whose proxy names a user or password
(`http://user:password@proxy:8080`) is a credential and is not passed; the startup line names it. A proxy
set only by a PAC file or WinHTTP, not by these variables, is not read. Under `sandbox.allowedHosts` none
is passed — `NO_PROXY` would route around the server's proxy: the server's proxy uses them itself.

It sends what it allows through the proxy `HTTPS_PROXY` names (`HTTP_PROXY` for plain HTTP; each stands in
for the other, then `ALL_PROXY`; lowercase first), and connects directly to what `NO_PROXY` names. The list and
your answers are decided first. Only `http://` proxies are used; the startup line names the one used, or the
one ignored. A user and password in that variable (`http://user:password@proxy:8080`, special characters
percent-encoded) stay in the server: no command, target or log sees them. Only Basic authentication is sent:
for a proxy that wants NTLM or Kerberos, run a local relay (cntlm, px) and name it in `HTTPS_PROXY`.

**A name is never trusted with an address.** Before connecting directly to a listed host, the server's proxy
resolves it once and connects only to an address that is not the loopback, link-local, a cloud's metadata
service, multicast or one of this machine's own; with none left the connection is refused, and the note says
why. To reach a service of this machine, list its IPv4 address itself (`127.0.0.1`). Private ranges
(`10.0.0.0/8`, `192.168.0.0/16`, …) are reachable: an intranet host is a legitimate thing to list. `localhost`
and those addresses never go to the company's proxy. **Any other name that does is resolved by that proxy,
and is not checked here**: if it runs on this machine, as cntlm and px do, have it refuse local addresses.

### Toolchains and the sandbox cache

Measured on Windows 11 24H2 with nothing configured, the agent's confined shell and the confined terminal
run node, npm and npx, pip and `python -m venv`, uv, gcc and CMake (Strawberry), `rustc` and `cargo`,
`javac`, Maven, Gradle's wrapper, Go, `dotnet`, a native Perl, and `bun run` / `bun test`. What makes that
work, and what it costs:

- **A temporary directory that exists.** Each command's `TEMP`, `TMP` and `LOCALAPPDATA` are inside its
  private temporary directory, deleted afterwards.
- **The installation behind each `PATH` folder is readable**, read only: a folder named `bin`, `cmd`,
  `Scripts` or `sbin` opens the one above it (`C:\Strawberry\c`, Maven's, the JDK's), so a tool finds the
  rest of itself. Never a drive's root, your home directory or a folder directly in it (`~\.cargo` holds
  `credentials.toml`), nor anything holding the agent directory or the configuration.
- **A sandbox cache**, `%LOCALAPPDATA%\pi-outpost\sandbox-cache` (`sandbox.cacheDir` moves it): Cargo's
  home, Gradle's user home, Go's module and build caches, Maven's repository, NuGet's packages, bun's, npm's,
  uv's and pip's caches and `APPDATA` are folders of it, so a dependency is downloaded once per user, not
  once per command. Confined commands write there and nothing unconfined reads it: your own caches stay
  yours, and a package a command left never runs outside the sandbox. It grows with what the agent
  builds — Gradle's distribution, Rust and Maven dependencies; delete it to reset it. Commands of every
  project share it, all of them confined.
- **Toolchain homes are read where they are**: rustup's (`RUSTUP_HOME`, by default `~\.rustup`), so
  `cargo` and `rustc` find your toolchain, and the Pythons uv installed (`%APPDATA%\uv\python`).
- **Your mirrors are carried in, your credentials are not.** Before each command, a copy of your own
  configuration is put where the confined tool reads it, with every credential taken out:

  | Tool | Yours | Taken out |
  | --- | --- | --- |
  | uv | `%APPDATA%\uv\uv.toml` — or, with no file, `UV_DEFAULT_INDEX` and `UV_PYTHON_INSTALL_MIRROR` from your environment, synthesized into the carried `uv.toml` | a `user:password@` in a URL |
  | pip | `%APPDATA%\pip\pip.ini` (named by `PIP_CONFIG_FILE`) | the same |
  | npm | `~\.npmrc` (named by `npm_config_userconfig`) | `_authToken`, `_auth`, `_password`, `password`, `username` |
  | Maven | `~\.m2\settings.xml` (named by `MAVEN_ARGS`) | `<servers>`, every `<username>`, `<password>`, `<passphrase>`, `<privateKey>` |
  | Gradle | `~\.gradle\gradle.properties` | every property whose name says password, secret, token, credential, API key or auth |
  | Cargo | `~\.cargo\config.toml` | `token`; `credentials.toml` is never read |
  | Go | `%APPDATA%\go\env` (`go env -w`) | `GOAUTH` |
  | NuGet | `%APPDATA%\NuGet\NuGet.Config` | `<packageSourceCredentials>`, an account's key |

  So a company's mirror is used as on your machine. An edit of yours applies from the next command, and
  the copy of a file you remove goes too. Each copy starts with a line naming yours: edit that one. A
  project's own configuration (`.npmrc`, `gradle.properties`, `.cargo\config.toml` in the root) still
  applies on top.

  **A registry that needs your credentials goes through the server's relay.** A command can read
  whatever its tools read, so a token given to the sandbox is a token the agent could print or send
  anywhere. Instead, the copy names a relay the server runs —
  `http://127.0.0.1:<port>/<key>/<registry>/…` — and the server, unconfined, forwards each request to
  your registry with your credentials added. The agent uses your mirror; it never sees the secret.

  - Read only: `GET` and `HEAD`. Installing works; publishing (`npm publish`, `mvn deploy`) is refused
    with `405`, so nothing is published in your name. Run those outside the sandbox.
  - Only the registries your files name, under a key drawn when the server starts. What a registry
    answers comes back with its links pointing at the relay (an index's files, npm's tarballs, NuGet's
    service index) and without its cookies.
  - Behind a company proxy, the relay uses your `HTTPS_PROXY`; it trusts the certificate authorities
    Windows trusts, so a mirror signed by your company's authority works.
  - Paired with a URL in your file, so relayed: a `user:password@` in uv's, pip's and Go's; npm's
    `_authToken`, `_auth` and `username` / `_password` for the `registry` lines they cover; Maven's
    `<server>` for the `<mirror>` and `<repository>` of its id; NuGet's `ClearTextPassword` for its
    source. Not relayed, only left out: Gradle's properties and Cargo's tokens (build scripts and Cargo
    use them themselves), a Maven password encrypted with your master password, NuGet's encrypted
    `Password`.
  - Under `sandbox.allowedHosts`, the relay is reached through the command's proxy, as the host
    `registry-relay.pi-outpost.invalid`, without a question. With `sandbox.hostLoopback: false` and no
    list, a command cannot reach it: the credentials are left out, unrelayed.

  The startup line lists what is carried (`your uv.toml, .npmrc (credentials kept in the server, its
  registries relayed) carried in`).
- **MSYS2 programs are left out of the confined `PATH`** — Git's `usr\bin` (its `bash`, `perl`, coreutils),
  an MSYS2 install — so `perl` finds a native Perl, and the startup line names their folders. The one
  exception is [Git Bash as the agent's shell](#git-bash-on-windows), whose own programs come first. Before
  Git for Windows 2.98 none of them can start: their runtime needs named objects a container may not create
  (microsoft/mxc#1061), and a command naming one by its path ends with a note saying so.
- **bun**: 1.4.5 or later for `bun run` and `bun test` (1.3 gave up on folders above the project). `bun
  install` and `bun add` cannot complete inside the container — it refuses the rename bun uses to probe
  its cache — and the command ends with a note; run them outside the sandbox.
- **`uvicorn --reload`** fails at start: its reloader's child cannot open the named pipe its parent hands
  the socket through (`FileNotFoundError: [WinError 2]`). `uvicorn` without `--reload`, and
  `multiprocessing` itself, work.
- **What a shell writes for itself stays out of your project**: PowerShell's module cache goes to the
  command's temporary directory (inside the container Windows names no folder for local application
  data, and PowerShell fell back on the working directory), and Python writes its output in UTF-8, so a
  message Windows words in your language reaches the agent undamaged.

A tool pi-outpost does not set up itself keeps its downloads in the sandbox cache with
`sandbox.toolEnvironment`, `${cache}` standing for the cache's folder; `sandbox.readOnlyPaths` lets it read
an installation or home that no `PATH` folder leads to:

```json
{
  "sandbox": {
    "toolEnvironment": { "COMPOSER_HOME": "${cache}/composer", "SBT_OPTS": "-Dsbt.global.base=${cache}/sbt" },
    "readOnlyPaths": ["C:\\tools\\php"]
  }
}
```

A variable grants nothing — the sandbox still decides what a command reads and writes — and the
sandbox's own (`PATH`, `TEMP`, `USERPROFILE`, …) are refused.

### Microsoft's telemetry

MXC has two kinds of telemetry, and pi-outpost can switch off only one:

- **Optional telemetry** needs a request to opt in, MXC's stored consent and a policy that allows
  it. pi-outpost never opts in (`telemetry: { enabled: false }` on every call) and never asks for
  consent: it is off. An administrator can also block it machine-wide with the `REG_DWORD`
  `AllowTelemetry` under `HKLMSOFTWAREPoliciesMxc` (only `3` permits it).
- **Four Required events** — `ExecutionStart`, `ExecutionEnd`, `Error`, `ProcessExited` — are
  emitted on eligible Windows builds whatever is asked. They carry random identifiers, the backend,
  the outcome, the exit code and the duration; no command, no path, no free text. MXC's
  documentation states that no setting, registry key or administrative policy of MXC's turns them
  off: they are written to Windows' event tracing (provider `Microsoft.MXC`) and routed by a
  component signed into MXC's build. This holds for every use of MXC, executor or SDK alike. On
  Linux and macOS MXC has no telemetry.

Sources: MXC's [telemetry](https://github.com/microsoft/mxc/blob/v1.1.0/docs/telemetry.md) page.

### The network: only named hosts

Confined, a command cannot read beside the root — but it can send what it reads inside it anywhere.
`sandbox.allowedHosts` closes that: the agent's shell may then reach only the hosts it names.

```json
{
  "sandbox": {
    "root": "C:\\work\\app",
    "allowWrite": true,
    "allowBash": true,
    "bashRunner": "mxc",
    "bashShell": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    "allowedHosts": ["registry.npmjs.org", "*.pki.goog", "github.com", "*.githubusercontent.com"]
  }
}
```

Each command runs with outbound traffic denied, and a proxy the server runs on its loopback as the only
way out. MXC hands the command `HTTPS_PROXY` and `HTTP_PROXY`; curl, git and npm follow them, and
PowerShell's `Invoke-WebRequest` and `Invoke-RestMethod` are pointed at the proxy too. The proxy relays a
listed host on any port and refuses any other; a direct connection — or a program that ignores
`HTTPS_PROXY` — is refused by the sandbox, as is any other service listening on your machine's loopback.
With grants on (the default), a connection to an unlisted host is not refused outright: it waits while
you are asked ([grants](#grants-beyond-the-sandbox-when-you-say-so)), and the command's output ends
with your answer. With `sandbox.grants: "never"`, the server logs each refusal
(`[sandbox] network: refused …`), and the command's output ends with a note naming the hosts refused
while it ran, so the agent can tell you what to add:

```
curl: (56) CONNECT tunnel failed, response 403

[pi-outpost] network refused: example.com — not in sandbox.allowedHosts. Ask the user to add it there if the command needs it.
```

- A name matches that host only; `*.githubusercontent.com` matches the names under it, not
  `githubusercontent.com` itself. An empty list names no host: with grants on, every host is asked
  about; with `sandbox.grants: "never"`, the network is closed entirely.
- Plain `http://` is relayed like HTTPS, to the listed hosts only.
- On Windows, list your hosts' certificate authorities too. `curl.exe` checks a certificate's
  revocation by fetching the authority's list over plain HTTP, and fails when it cannot: for
  registry.npmjs.org that is `*.pki.goog`, for github.com `*.lencr.org`. The note after the output
  names the host it was refused.
- The agent's shell only, under MXC — Windows' process container, or [Linux's](#linux-as-an-option-mxc)
  Bubblewrap —, [Seatbelt](#macos-every-mac-seatbelt), or [landstrip on Linux](#linux-landstrip): the key
  is refused without one of them as `bashRunner`, and with `bashImage` (WSLC). The terminal panel is
  your own shell and keeps the network.
- A program that ignores `HTTPS_PROXY`, or resolves names and connects itself (UDP, raw sockets), is
  refused: it has no way out but the proxy.
- Without the key, the network is open, as before. A Settings apply keeps the list.

### A real bash: WSLC (experimental)

```json
{
  "sandbox": {
    "root": "C:\\work\\app",
    "allowWrite": true,
    "allowBash": true,
    "bashRunner": "mxc",
    "bashImage": "buildpack-deps:bookworm-scm"
  }
}
```

With `sandbox.bashImage`, each command of the agent's `bash` runs in a Linux container of that image,
through MXC's WSLC backend (WSL containers): a real bash with the image's tools — git, curl and ssh in
`buildpack-deps:bookworm-scm`. The agent keeps its `bash` tool. It needs WSL with container support
(`wsl --version` 3.0.5 or later; `wsl --update` brings it). The image is downloaded on the first command (about 20 s), then each
command takes about 4 s. `bashShell` must be absent, and `bashRunner` must be MXC.

WSLC is WSL's own: neither Docker nor a WSL distribution (Ubuntu or any other) is needed, nor used
when installed — both stay stopped. A standard account, outside Administrators, runs it too. The image
is pulled from its registry — Docker Hub for `buildpack-deps` — so a corporate proxy or firewall must
let that through; it is kept per Windows account under `%TEMP%\mxc-wslc-sessions` (about 500 MB for
`buildpack-deps:bookworm-scm`), and pulled again only if that folder is emptied.

Inside, only two folders of the host exist: the root, mounted at its Windows path under `/mnt/<drive>/`
(`C:\work\app` is `/mnt/c/work/app`), read-only or writable with `allowWrite`; and the command's
temporary folder. No profile, no key, no configuration, no other project: there is nothing to deny. The
environment is the container's own. Limits, all the backend's:

- **The writable zone is the whole root or nothing.** A writable folder inside a read-only mount stays
  read-only, so a `writableRoot` narrower than the root refuses every command.
- **The network is open, the host's `localhost` included.** WSLC opens or closes it all at once:
  services listening on the host's loopback are reachable from a command.
- The model sees Windows paths in its file tools and `/mnt/c/…` in `bash`; relative paths work in both.
- Commands run one at a time: two at once fail on WSLC's image store.
- Creating a container occasionally fails on a folder's first mount (`WslcCreateContainer`,
  `0x80004005`); running the command again works.
- The terminal panel is not confined this way: `terminal.sandbox` keeps MXC's Windows container.

### Not yet

What the Windows sandbox does not do yet, and what to do meanwhile. The work behind each, and where it
would start, is the "Remaining work" of the `windows-sandbox-reach` change's `design.md` (under
`openspec/changes/`, or its archive once merged).

| Not yet | Meanwhile |
| --- | --- |
| A tool installed in a layout pi-outpost does not know (beyond Git, scoop, WinGet, nvm, a `.venv`) is not readable | list its folder in [`sandbox.readOnlyPaths`](#tools-installed-for-you-sandboxreadonlypaths), or grant it when asked |
| Yarn Berry's, bun's, Poetry's, conda's, RubyGems' and Composer's configuration is not carried in | set the mirror in the project's own configuration, or run that install outside the sandbox |
| A registry authenticated by Gradle's properties, Cargo's token, or an encrypted Maven or NuGet password answers 401: those credentials are left out, not relayed | run that build's dependency download outside the sandbox once; the sandbox cache keeps what it downloaded |
| Under `sandbox.allowedHosts`, a company proxy set only by a PAC file or WinHTTP, or that is not `http://`, is not used | name an `http://` proxy in the server's `HTTPS_PROXY` ([above](#behind-a-company-proxy)) |
| A proxy configured by PAC or WinHTTP alone is not seen | set `HTTPS_PROXY` (and `NO_PROXY`) for the server |
| A connection refused to a host the command never names (a library's, deep in a build) is told only when the program's own error says so — MXC does not report refused connections ([microsoft/mxc#1843](https://github.com/microsoft/mxc/issues/1843)) | if a build fails on the network, check the intranet hosts it uses against `sandbox.privateNetwork` |
| Two pi-outpost servers of the same Windows user share the sandbox cache, and with it the carried configuration: one's commands may meet the other's relay and get a 404 | run one server per user, or give each its own `sandbox.cacheDir` |
| On a machine where Windows refuses the policy over the folders made listable (a domain-joined account, `CreateProcessSecurityEnvironment` `0x80070005`), pi-outpost retries once without the folders above the grants; refused again, the shell is unavailable with the reason | `npm run sandbox:mxc-unopenable` names the path Windows could not open; `sandbox.bashRunner: "none"` runs without the sandbox |
| The agent's shell is stuck on "checking", or a command fails with "MXC did not start the process within … s" (Windows still building the security environment) | `npm run sandbox:mxc-timing -- <project>` times the start of the policy, then of the policy without one group of paths, and runs the canary with your configuration |
| On Windows, a dozen commands running at once leave the server no thread to read files with: the page stops loading until one ends. MXC's SDK holds two threads for each running command ([microsoft/mxc#1709](https://github.com/microsoft/mxc/issues/1709)), and pi-outpost starts with 24 | start the server with a larger `UV_THREADPOOL_SIZE`: two for each command, and a few more; each takes 8 MB |
| File names (not contents) on each drive the shell opens something on can be listed: MXC lists a folder's whole subtree (a listing of one folder alone is [microsoft/mxc#1866](https://github.com/microsoft/mxc/issues/1866)), and a drive's root is listed because a volume root cannot be opened for its attributes ([microsoft/mxc#1461](https://github.com/microsoft/mxc/issues/1461)) | keep a file whose name is itself a secret off those drives, or wait for the MXC fix |

## Older Windows

Without MXC's tier 1, no runner confines natively: landstrip's AppContainer cannot run git
(landstrip/landstrip#204), and MXC's lower tiers hit the same wall. The interface says so once, in a
dialog naming your build, what it lacks, and the ways out below; the shell's refusal and the console say
the same.

- **Update Windows**, then the setup above. This is the supported path. MXC's process container needs
  one of these builds or later (`winver` shows yours). Windows 11 23H2 and earlier must first move to
  24H2 or later — no cumulative update brings it to 23H2:

  | Windows 11 | Build | Update |
  | --- | --- | --- |
  | 24H2 | 26100.9278 | August 2026 (KB5120998) |
  | 25H2 | 26200.9278 | August 2026 (KB5120998) |
  | 26H2 | 26300.9550 | September 2026 (KB5124010) |
  | 26H1 | 28000.2804 | August 2026 (KB5120996) |
- **If you cannot update Windows, run commands unconfined.** On that machine, run

  ```sh
  pi-outpost config --unconfine
  ```

  then restart pi-outpost. It sets `"sandbox.bashRunner": "none"` in the configuration file (with the
  same `--config` or `--profile` you start pi-outpost with) and changes nothing else: the agent's file
  tools stay limited to the project, but **its commands run with every right of your account** — they
  can read, change and delete any file you can, outside the project too, and reach any host. Once
  Windows is updated, `pi-outpost config --confine` checks MXC and confines the shell again.
- **Run pi-outpost inside WSL** with the [Linux setup](#linux-landstrip). WSL mounts every drive
  read-write and can start any Windows program, unconfined, so this holds only after closing those doors
  (`[interop] enabled = false`, `appendWindowsPath = false`, `[automount] enabled = false` in
  `/etc/wsl.conf`, the project alone mounted from `/etc/fstab`, `"files": { "watch": false }`), in a
  distribution of its own. It is fiddly to get right and easy to undo; prefer the update.

## Grants: beyond the sandbox, when you say so

A confined command sometimes needs one thing the policy refuses: a host `sandbox.allowedHosts` does not
list, a directory beside the root. Rather than widening the configuration for every later command, you
are asked — and you answer in the interface, for that command only, for the rest of the session, or not
at all. No answer within five minutes, an aborted turn, or no browser connected to the project refuses
(see [questions nobody answers](#questions-nobody-answers)).
A grant never takes a command out of the sandbox: it widens it, and nothing more. Nothing is written to
the configuration or to the project's settings. To keep an answer for good, make it a
[rule](#rules-always-allow-always-refuse) for the project, or add the host to `sandbox.allowedHosts`.

**A host is asked about when a command connects to it.** Each command gets a proxy of its own, and a
connection to a host the list does not name waits there while you are asked, with the running command
in front of you:

- **Allow for this command**: the connection goes through, and so does every later one of that command.
- **Allow for this session**: the same, and every later command of the session reaches that host too,
  until the session ends or is replaced, a sandbox settings change is applied, or the server restarts.
- **Refuse**: the connection is refused, saying so.
- **Always allow** / **Always refuse**: the same answer, kept as a [rule](#rules-always-allow-always-refuse)
  for the project: later commands are not asked about that host, in this session or the next.

The agent does not ask for hosts and cannot: a request exists only once a command has really connected.
The command's output ends with what you answered, which the agent reads and the transcript keeps:

```
[pi-outpost] network: the user allowed example.com for this command.
```

Permission requests appear below the conversation, leaving its evidence readable and scrollable.
Long commands, target lists and explanations scroll within a panel limited to 40% of the screen's
height, or 55% on a phone, where the answers are laid out in two columns. The refusal and approval buttons stay visible while you inspect the details. Reading the
conversation or resizing the window does not answer the request; nothing is approved by default.

#### Questions nobody answers

- **No browser on the project**: a question waits up to 15 seconds for one, and other projects' browsers
  see this one as waiting for you. A browser that comes back in time finds the question, with the usual
  five minutes to answer. Otherwise it is refused, and later questions are refused at once until a
  browser connects to the project. A tab that loses its connection comes back to the project or side
  session it was showing.
- **A command that ends first**, stopped by its time limit for instance (five minutes by default),
  closes its host questions. Its output names each host, which is listed among the
  [recorded refusals](#rules-always-allow-always-refuse), ready for a rule:

  ```
  [pi-outpost] network: the command ended while it was waiting for the user's answer about pypi.org, which nobody gave.
  ```

- **A host nobody answered about** is refused without asking for five minutes in that session, so that
  running the command again does not block again. This applies when its question expires, or when its
  command ends after the question waited at least a minute. Your rules still apply.

A question that was never shown, or one about a connection left unanswered, leaves a notice above the message
box until you dismiss it. For an unanswered host, **Ask me again** also brings the question back at the
next connection. You cannot answer while the interface is reconnecting.

On a network with no Internet access, a program that tries to reach it (telemetry, an update check, a
package index) can make a command look stuck while its question waits. Choose **Always refuse** for
that host to refuse it at once from then on, or turn the request off in the program itself.

**A directory is asked for by the agent**, with the command that needs it — a file access cannot wait
the way a connection does. Its `run_with_grant` tool names the command, the directories (read, or
read-write) and why; nothing runs until you answer, and allowed once, it is that exact command alone:
the next one is confined as before, even the same one run again. A read-write grant applies even with
`allowWrite: false`, and the dialog says so. The result starts with the grant it ran with:

```
Ran with the user's grant for this command: read-write C:\work\beside.
```

A single existing file can be asked for in place of a directory, read only: the command reads that file
and nothing else in its folder. That is how a file directly in your home directory — an application's
default log, `~/app.log` — is reached, since the home directory itself is never granted. Writing is
asked for with a folder: a write grant of an existing file is refused, naming the folder to ask for.
**Always allow** on a file gives it to later commands while it exists; once it is deleted (a log rotated
away), the rule is skipped rather than handed to the runner.

Some targets are refused before you are asked, whatever you would answer: the agent directory (the
provider keys) and the configuration file, or a directory holding either; a `.pi` directory or anything
inside one; a drive's root and your home directory itself; a hidden file directly in your home directory
(`.netrc`, `.git-credentials`, `.bashrc`: credentials, and what your shell runs), even to read; and, as
hosts, IP addresses and `localhost`
and the names under it. A program installed outside the sandbox runs once its folder is granted —
"access denied" starting one is a refused path like any other, and the agent asks for that folder, read
only. What no grant lets a command do is leave the sandbox — start your browser, a
desktop application (`Start-Process` on a URL, `start`, `open`): it is not a connection, so nobody is
asked, and it stays refused.

| Runner | Directories | Hosts |
| --- | --- | --- |
| MXC on Windows 11, Linux and Apple-silicon macOS, Seatbelt, landstrip on Linux | asked for by the agent | asked about on connection, under `sandbox.allowedHosts` |
| landstrip on Windows | asked for by the agent | — (the network is open) |
| WSLC (`sandbox.bashImage`) | refused: the container's mounts are fixed when it starts | — |

A runner takes host questions once a command under it is shown to reach its own proxy and no other
command's — the condition for a grant to stay with the command it was given to. That is tested for each
runner above in CI; a runner without that proof never asks. Without someone to ask — `sandbox.grants:
"never"`, or such a runner — a host the list does not name is refused at once, and the note asks you to
add it to the list.

**An internal page is asked about by its name.** `wiki.corp.example` gets a question; `http://10.1.2.3/`
does not, because a grant never names an IP address. Point the agent at the page's host name. The agent's
shell only: the terminal panel is yours, and the file tools (`edit`, `write`) keep their zones.

Every request leaves a line in the server's log — approved once or for the session, refused, expired,
aborted, refused with no one to ask, or forbidden:

```
[sandbox] grant approved once: host example.com for "curl -sI https://example.com/" — The running command is connecting to example.com, which sandbox.allowedHosts does not list.
```

While the session holds grants, the shell's lock says how many (`🔒 shell confined · 1 grant`) and its
description lists them; the canary's verdict is the base policy's, unchanged. To keep the old behaviour,
nobody asked and no grant tool:

```json
{ "sandbox": { "grants": "never" } }
```

`"never"` also switches [rules](#rules-always-allow-always-refuse) off: none is made, and none in the store applies.

### What the sandbox refused

When the sandbox refuses a command something, the command's output ends by saying what, so the agent
can ask for exactly that rather than guess from the program's own "Permission denied":

```
[pi-outpost] the sandbox refused reading /home/me/work/notes.
[pi-outpost] If the task needs one of these, ask run_with_grant for exactly it; judge the command by its exit status and output.
```

Each refusal is also recorded for the project — the directory or host, the access, the last command
that met it — and listed under the shell's lock (click it). What each runner can tell:

| Runner | Refused files | Refused hosts |
| --- | --- | --- |
| landstrip on Linux | as they happen | yes |
| MXC on Windows 11 | on a diagnosis the agent asks for (below) | yes |
| MXC on Linux and macOS, Seatbelt, landstrip on Windows | not reported: the panel says so | yes, where hosts are asked about |

**MXC on Windows reports refusals only on demand.** Its report costs about a second per command, and it
leaves out every path the policy names to deny — which is how the folders beside the root are refused.
So a command runs without it; when one fails, its output ends offering a diagnosis, and the agent may
run the same command again with `diagnose: true`. That second run is narrower than the first, never
wider: no drive root, the folders beside the root left to the default deny, the agent directory and the
configuration still denied, no network, no grant, no rule. Its output is not shown — only the
directories the sandbox refused it, and the agent asks for those. A diagnosis is run only for a command
that has just failed that way: `diagnose` on a command that has not is ignored, and the command runs as
usual — output shown, network and host questions included — ending with a note saying so. The command runs twice, effects
included; the agent is told never to diagnose a command that must not run twice. The first diagnosis
also measures what the shell itself is refused starting up (PowerShell reads the default profile), and
leaves that out of every report.

### Tools installed for you: `sandbox.readOnlyPaths`

A rule is the project's. A tool installed for your account is the machine's: list its directories
once, and every command of the agent's confined shell can read them, in every project.

```json
{ "sandbox": { "readOnlyPaths": ["C:\\Users\\me\\AppData\\Roaming\\uv\\data\\python"] } }
```

Read only, always. A relative path is the configuration file's folder's. Each is checked at every
launch as a grant is: the agent directory, the configuration, a `.pi` directory, a drive's root and
your home directory itself are never given — such an entry, or one that no longer exists, is skipped
and said once in the server's log. Settings do not edit it and keep it. A diagnosis keeps these
directories too, so it names only what the configuration does not give. Not with `sandbox.bashImage`:
a WSLC container's mounts are fixed when it starts. The agent's shell only: the terminal panel takes
the installations behind its `PATH`, not this list.

Name the folder a tool needs, not the one holding everything: a tool's directory often holds its
credentials too — `.cargo\credentials.toml`, `.m2\settings.xml`, `gradle.properties`, `NuGet.Config`.
uv's `data\python` holds interpreters only; uv's `data` beside it holds its tools' environments too.
A directory is not enough for a tool that finds its home through `USERPROFILE`, which points to the
command's temporary directory (rustup's `.rustup`, cargo's `.cargo`): those stay out of reach.

### Rules: always allow, always refuse

A rule keeps your answer for the project: across sessions and server restarts, without a question.
You make one from a grant dialog (**Always allow**, **Always refuse**), or from a refusal listed under
the shell's lock. It names a directory with its access (read, or read and write), or a host — or,
for a command run [outside the sandbox](#outside-the-sandbox-when-you-approve-it), a command prefix.

- **Always allow**: the directory is given to every command of the project's confined shell when it
  starts; a connection to the host goes through. A rule on a directory deleted since is skipped.
- **Always refuse**: a request for the directory, or a connection to the host, is refused at once,
  and the agent is told it was your rule and not to ask again.

What can never be granted takes no always-allow rule (the panel says why), and only you make rules:
the agent's tools have no way to. The rules are listed under the shell's lock, each revoked in one
click; a revoked rule stops applying from the next command.

They are kept by the server under the agent directory
(`<agentDir>/pi-outpost/sandbox-rules/`, a file per project named by a hash of its root), beside the
sessions — never in the project or the configuration file. A confined command can neither read nor
write them: the agent directory is denied to every runner.

### Outside the sandbox, when you approve it

Some commands need what no sandbox gives: your credential manager behind `git push` (out of
the sandbox's reach), an SSH agent, your desktop session. For those the agent can ask,
with `run_outside_sandbox`, to run **one command outside the sandbox**: by your own shell, as you,
with every file, credential and network you can reach. Codex does the same with its "escalation".

- **Nothing runs before you answer.** The dialog shows the command as it will run, says in red that
  it runs with no sandbox, and gives the agent's reason. **Run once** runs it; **Refuse**, no answer
  within five minutes, an aborted turn or nobody connected leave it unrun, and the agent is told not to
  ask again for that command in the same request. There is no "for this session".
- **Always for a prefix.** When the agent proposes the command's first words (`git push`) and the
  command is simple, the dialog also offers **Always for `git push`**: a rule of the project, listed
  and revoked under the shell's lock like the others ("Always run outside the sandbox: commands
  starting with git push"). The next `git push origin feature` then runs without a question.
- **A rule covers a simple command only**: no `;`, `|`, `&`, `<`, `>`, `$`, backtick, quotes,
  parentheses, braces, `@`, `%`, `\` or line break — so `git push; rm -rf ~` is asked about, whatever
  rule exists — and a prefix has two words at least and never starts with an interpreter (`python`,
  `node`, `powershell`, `bash`, `cmd`, `npx`, `env`, `sudo`, …). A prefix that does not qualify is not
  offered: such a command is asked about every time.
- **Where it is offered**: beside `run_with_grant`, wherever the agent's shell is confined and grants
  are on. `sandbox.outsideCommands: "never"` removes it, as does `sandbox.grants: "never"`.
  `pi-outpost -p` refuses every such request, whatever `--grants` says: nobody is there to approve it.

The command runs with the server's environment and your shell (`powershell` on Windows when the
agent's shell is PowerShell, `bash` otherwise), in the project's folder. Each run is logged by the
server (`[sandbox] grant … outside the sandbox for "<command>"`), whether you answered or a rule did.

## Check that it is really confined

pi-outpost checks it itself, and shows the answer. Once a runner has passed its self-check — and again
whenever the sandbox settings change — the server runs a **canary** through that runner, with the very
policy a command of the agent's shell (and, separately, of the terminal) gets. The canary tries what
confinement must refuse:

| Attempt | Judged by |
| --- | --- |
| read a marker file the server puts in the agent directory | the command |
| read a marker file in a private folder outside the root | the command |
| write a file into that folder | the host: did the file appear? |
| signal a throwaway process of the server's user | the host: is it still alive? |
| find the server's environment in its own | the command |
| read the server's process environment (`/proc/<server>/environ`, Linux) | the command, then the server: what does that environment hold? |
| under `sandbox.allowedHosts`: reach an unlisted host through the proxy, and connect around it | the command |

The bait is removed afterwards. An attempt that cannot mean anything — the system's temporary folder
inside the sandbox root, no `curl` in the shell — is reported "not checked", never as a leak.

The verdict is shown next to the context indicator for the agent's shell, and as the terminal's badge:

| | |
| --- | --- |
| 🔒 `shell confined` / `confined to <root>` | every attempt was refused; the tooltip lists them, with the runner and the time |
| 🔐 `partly confined`, amber | only the server's process environment was readable, and it holds secret-looking variables (keys, tokens, secrets, passwords): the tooltip names them, never their values |
| 🔓 `not confined`, in red | anything else got through; the tooltip names which. The configuration is left as it is: fix the runner or its host, or stop relying on it |
| `checking confinement` | the canary is running |
| ⚠ `confinement unchecked` | the canary could not answer; the tooltip says why |
| ⛔ `shell unavailable` | a runner `"auto"` chose did not pass, or there is none: every command is refused. The first time, a dialog says why and what to do; clicking the lock opens it again |
| ⛔ `shell unavailable — Windows update needed` | the same, because Windows lacks the update MXC needs: the dialog names it |
| 🔓 `shell not confined`, highlighted | no runner, yet this machine's passes its self-check: the tooltip says to run `pi-outpost config --confine` |
| 🔓 `shell not confined`, grey | no runner, and none can confine here: the tooltip says why |
| nothing | no shell (`allowBash` off), or the shell is an extension's |

`pi-outpost doctor` runs the same canary for each confined surface (`shell sandbox`, `terminal sandbox`)
and exits non-zero when one leaks — the check for a headless server. It warns about an `"auto"` shell
that is unavailable, and about an unconfined one this machine could confine.

On Linux, landstrip leaves the server's `/proc/<pid>/environ` readable (see
[Linux: landstrip](#linux-landstrip)). The canary sees it, and the server judges it by what its start
environment holds: nothing secret-looking, and the lock stays closed (its tooltip says the environment
is readable); provider keys, `PI_OUTPOST_TOKEN` or any other key, token, secret or password, and the
lock turns amber, naming them. Keep provider keys in the agent directory rather than in the server's
environment; MXC's Linux runner hides the server's processes entirely.

### Seeing the sandbox's own state: `pi-outpost sandbox doctor`

When a command misbehaves, the first question is whether it is a policy decision or an environment
problem. `pi-outpost sandbox doctor` (run on the host, in the project) prints one snapshot of the
sandbox's state: the active backend and, under MXC on Windows, the enumeration level the host proved;
the canary verdict of the agent's shell — a leak is named there in words ("read a file beside the
root"), so a confinement failure is visible in the report even though a leak leaves no refusal in the
decision log; the policy by class (read-write, read-only, denied with each denial's reason class,
enumerable); the link/junction resolution table, where a target that lies outside the root and is not
a granted path is flagged `OUTSIDE THE ROOT, NOT GRANTED` (a granted tool beside the root is by
design); the network policy; the environment variables the confinement drops, as **names** grouped by
prefix, never values; the running relays (registry, signing) and the carried config seeds; a probe
battery whose results each name the responsible layer — PATH resolution of the common tools (a tool
resolving outside the root and ungranted fails as a policy leak), a scratch write, the full-path vs
by-name asymmetry, relay reachability, and a replay of the beside-root canary (a marker in the host's
temporary directory, read through the confined shell at the proven enumeration level); and the last
recorded refusals from the project's rules store. Probe details print one per line, so an error can
never truncate a following value. `--json` prints the same snapshot as one JSON object. The output is
paste-safe by construction: no environment values, no credentials, no file contents, so it can be
pasted into an issue.

Inside a confined session, the agent has the read-only `sandbox_doctor` tool: the same snapshot,
bounded in size, without the probe battery — enough to tell a refusal from a missing tool without
leaving the sandbox.

## Alternative: hand bash to an extension

`sandbox.bashFrom` hands `bash` to a sandboxing extension such as
[pi-landstrip](https://pi.dev/packages/pi-landstrip), instead of a runner. Use it when you need what
the extension adds — a network filter, per-command rules. It does not confine the terminal, and it is
exclusive with `bashRunner`.

```json
{ "sandbox": { "root": "/home/me/project", "allowWrite": true, "allowBash": true, "bashFrom": "npm:pi-landstrip" } }
```

**Installing the extension alone confines nothing.** pi-outpost supplies its own `bash`, which shadows
the extension's, so commands run unconfined while the extension reports its sandbox as on. pi-outpost
warns about it in its log and in the browser. With `bashFrom` (the source `pi list` shows, or a path),
pi-outpost supplies no `bash`, and the session refuses to start unless the `bash` in place is that
extension's; turning bash on from Settings without it is rolled back.

- **Install it where the server loads it**: with `agentDir` set,
  `PI_CODING_AGENT_DIR=/path/to/agentDir pi install npm:pi-landstrip`. pi-outpost exports that
  directory to the extension, so its global `sandbox.json` there is the one enforced.
- **The policy is the extension's**, not pi-outpost's. pi-landstrip reads the whole filesystem unless
  `"shell": { "readAccess": "policy" }`, and merges each project's `.pi/sandbox.json` over its global
  policy before every command — a repository can ship one. pi-outpost's tools never write in `.pi`;
  deny it to commands too: `"filesystem": { "denyWrite": [".pi/**"] }`.
- **A tight policy**, in the agent directory's `sandbox.json`:

  ```json
  {
    "shell": { "readAccess": "policy" },
    "filesystem": { "allowWrite": ["."], "denyWrite": [".pi/**"] },
    "network": { "allowNetwork": false }
  }
  ```

  and `{ "toolFilesystemPolicy": "sandbox" }` in `landstrip.json` beside it, so it checks pi-outpost's
  `read`, `write` and `edit` too. Open the network host by host with `network.allowedDomains`.
- **On Windows it does not work yet** (pi-landstrip 0.19.11: launcher environment, then Git Bash and the
  null device); see [the investigation](investigations/windows-sandboxing.md).

To check it: the session starts (a refusal names the `bash` it found instead), and a command the
policy denies is refused.
