# Getting started

[Home](../README.md) · [How-to](how-to.md)

- [Start in 5 minutes](#start-in-5-minutes)

## Start in 5 minutes

You need Node ≥ 24 (what the pi SDK itself requires) and either an API key or an account
login supported by a model provider. You do *not* need
[pi](https://github.com/earendil-works/pi) installed — its SDK is bundled here.

**1. Go to the project you want to work on.** The configuration is written here, and the
agent starts out confined to this directory.

```bash
cd ~/projects/my-app
```

**2. Write a starter configuration.**

```bash
npx --allow-scripts=node-pty,koffi pi-outpost init
```

That gives the agent this directory to read and write, and a shell confined by this
machine's sandbox runner — refused, never unconfined, where none can confine it (see
[the default sandbox](sandboxing.md#the-default)).

**3. Start it.**

```bash
npx --allow-scripts=node-pty,koffi pi-outpost
```

It serves on `http://127.0.0.1:3141/` and opens the interface in a window of its own — no
tabs, no address bar. `--open-in browser` puts it in a normal browser tab, `--no-open`
leaves it closed.

**4. Give it a model.** With no credentials, the interface asks for them instead of showing
a chat that could only fail: pick a provider and sign in or paste an API key, or declare an
OpenAI-compatible endpoint of your own — a corporate gateway, vLLM, Ollama, LM Studio.
Nothing to restart; the chat works as soon as you save.

**5. Ask it something.** "What does this project do?" is a good first turn — it can read
everything under this directory, and you will see it search and open files as it goes.

Then, when you want it to actually change things, open `pi-outpost.config.json` and widen
the sandbox — or do it from the gear menu, which applies immediately and writes the same
file:

```json
{
  "cwd": ".",
  "sandbox": { "root": ".", "allowWrite": true, "writableRoot": "./src", "allowBash": false }
}
```

**No Node, no npm?** Each release carries an archive per platform under
[Releases](https://github.com/laurentftech/pi-outpost/releases): unpack it, keep its files
together, and run `pi-outpost` in it. It does what the npm package does. Unsigned, so macOS
blocks a fresh download outright and Windows SmartScreen warns on
first launch — both clear in a step; see [the first launch](sea-packaging.md#the-first-launch-of-a-download).
The same page covers [compiling it yourself with Bun](sea-packaging.md#build-it-with-bun).

### A precompiled program

The same pi-outpost also exists compiled ahead of time. On one Windows 11 machine it is ready in 0.8 s
instead of 2.8, and uses 87 MB after 40 prompts instead of 450 ([all figures](../README.md#native-program-no-nodejs-to-install)). npm installs it, from the registry you already use, with no script
to approve:

| System | Installation |
| --- | --- |
| Windows x64 | `npm install -g @pi-outpost/native-windows-x64` |
| Linux x64 (glibc) | `npm install -g @pi-outpost/native-linux-x64` |
| macOS on Apple silicon | `npm install -g @pi-outpost/native-macos-arm64` |
| macOS on Intel | `npm install -g @pi-outpost/native-macos-x64` |

The Intel Mac's exists since 0.91.0. In each release, it is published a little after the others.

The Linux program needs glibc 2.28 or later: each release starts it on Rocky Linux 8 and Debian 11.

**On Linux**, also install what the sandbox uses, or the agent's shell refuses every command (the `pi-outpost` package needs
it too): `sudo apt install bubblewrap slirp4netns iptables iproute2` on Debian and Ubuntu ([details](sandboxing.md#the-default)).

Its command is `pi-outpost`, as everywhere in this documentation. In 0.90.0 it is `pi-outpost-native`, which still works in
later versions.

**It takes the place of the `pi-outpost` package**: npm gives a command to one package only, and refuses the second with
`EEXIST`, on an update from 0.90.0 too. To move from one to the other, stop the running server, then:

```bash
pi-outpost update            # from 0.90.0 or older: it does not know --native
pi-outpost update --native   # --check says what it would replace
```

It downloads the program and starts it once before touching anything, then exchanges the packages, and puts the first one
back if that fails. Both read the same configuration, sessions and credentials, so nothing is lost. If a service starts the
file of the npm package by its path, make it start the command `pi-outpost`. To go back to Node:

```bash
npm uninstall -g @pi-outpost/native-linux-x64      # the package for your system
npm install -g --allow-scripts=node-pty,koffi pi-outpost
```

- About 110 MB to download, up to 380 MB installed.
- **It is not signed.** If an antivirus or an application control rule blocks it, use the `pi-outpost` package: it runs on Node,
  which is signed. Compiling it yourself gives an unsigned program too.
- **Keep Node on the `PATH`** if you use extensions: they start their helpers with it, and without it those do not start.
- **It follows `HTTP_PROXY` and `HTTPS_PROXY`**, even to `localhost`, unlike the package on Node: behind a company proxy,
  [set `NO_PROXY`](configuration.md#behind-a-company-proxy).
- Bun's ahead-of-time compiler, which makes it, is still experimental. The `pi-outpost` package on Node stays the reference.

### Why it insists on a configuration file

pi-outpost never starts without one: the agent's working directory, its tools and its
sandbox are decided there, and guessing them from whatever directory you happen to be
standing in is not a decision anyone wants made for them. `init` writes the default sandbox
out, so you can see it and change it:

```json
{
  "cwd": ".",
  "agentRuntime": { "mode": "embedded" },
  "sandbox": { "root": ".", "allowWrite": true, "allowBash": true, "bashRunner": "auto" },
  "server": { "port": 3141, "host": "127.0.0.1" },
  "branding": { "title": "π" }
}
```

Not sure which file is in force, or why a setting has the value it has? **`pi-outpost
config`** prints the resolved configuration and the file it came from, without starting
anything.

**The access token.** Every connection presents a token, on `127.0.0.1` too: a command confined
by the sandbox may reach the machine's loopback, and must not find a server that obeys it. Without
`server.token` or `PI_OUTPOST_TOKEN`, pi-outpost makes one at first start and keeps it in the agent
directory (`~/.pi/agent/outpost-token`), where the sandbox never reaches. The address printed at start,
and the window it opens, carry that generated token (`http://127.0.0.1:3141/?token=…`; a token you set
yourself is never printed): the browser keeps it and strips
it from the address bar, so you never type it. A browser that has not seen it shows the token screen;
paste the file's content there, once. Deleting the file gives you a new token at the next start.

> **Security note.** The server binds to `127.0.0.1` and validates the WebSocket `Origin`
> header. The agent can be given bash, edit and write tools — never expose this server on a
> network without a sandbox **and** a token you chose: set `server.token` (or the
> `PI_OUTPOST_TOKEN` environment variable, which wins) to a long random secret, e.g.
> `openssl rand -hex 32`. Binding off loopback without one is **refused**, not merely
> discouraged — the generated token does not count. Clients authenticate by opening
> `https://host:3141/?token=<secret>` once (stored locally, stripped from the URL) or via the
> embed widget's `token` option. Use a
> [native HTTPS/WSS, a TLS reverse proxy or an SSH tunnel](deployment.md#remote-transport-https-or-ssh)
> for transport encryption. Remote HTTP refuses startup by default; local HTTP remains available.
>
> The `sandbox` confines pi-outpost's file tools, not `bash`, extensions or MCP servers — see
> [what is and is not confined](sandboxing.md), and the [setup to use on each platform](sandboxing.md#recommended-setup).
