# Standalone executables

pi-outpost also exists as a program that needs neither Node.js nor npm: the server and the interface in one executable,
with [a few files beside it](#what-an-executable-needs-beside-it). It does what the npm package does.

It is compiled ahead of time with [Bun](https://bun.com/docs/compiler/aot). **This is the recommended way**: every published
program is made like this, and it [starts faster and uses less memory](../README.md#native-program-no-nodejs-to-install)
than the npm package. [Node SEA](#the-alternative-node-sea), which puts Node.js itself in the executable, is the alternative
for a machine where Bun cannot be used.

| You want | Do this |
|---|---|
| To use it | [Download it, or install it with npm](#get-the-program). Nothing to build |
| To compile it yourself | [Build it with Bun](#build-it-with-bun) |
| To compile it without Bun | [Build a Node SEA](#the-alternative-node-sea) |

## Get the program

**Download it.** Each release carries an archive per platform under
[Releases](https://github.com/laurentftech/pi-outpost/releases): `pi-outpost-<version>-windows-x64.zip`,
`-linux-x64.tar.gz`, `-macos-arm64.tar.gz` and, since 0.91.0, `-macos-x64.tar.gz` for Intel Macs. Unpack it, keep its files
together, and run the `pi-outpost` it holds:

```bash
tar -xzf pi-outpost-<version>-linux-x64.tar.gz
./pi-outpost-<version>-linux-x64/pi-outpost
```

**Or install it with npm**, from the registry you already use: see [the packages](getting-started.md#a-precompiled-program).
The command is then `pi-outpost` too (`pi-outpost-native` in 0.90.0).

The Intel Mac's archive is attached a little after the others, with a provenance bundle of its own
(`pi-outpost-<version>-macos-x64.sigstore.json`), and a release can come without it: GitHub is retiring the machines that
build it. Then, build your own.

Releases up to v0.89.1 carry a single file per platform instead: a Node SEA, without the files beside it.

### Verify a download

Releases after v0.60.1 carry a signed
[SLSA build provenance](https://slsa.dev/provenance/) attestation for every attached
file: it proves the file was built by this repository's release workflow from the
tagged commit. With the GitHub CLI:

```bash
gh attestation verify <the archive> -R laurentftech/pi-outpost
```

The same Sigstore bundle is attached to the release as `pi-outpost-<version>.sigstore.json`,
for checking without the GitHub API (`gh attestation verify <file> -R laurentftech/pi-outpost
--bundle pi-outpost-<version>.sigstore.json`). This is provenance, not operating-system code
signing: it does not change what Gatekeeper or SmartScreen do, described next.

### The first launch of a download

The programs are **not signed for distribution**, so the system objects to a fresh download:

- **macOS** refuses to open a fresh download outright — not a warning dialog with an
  obvious way through. Clear it once with
  `xattr -dr com.apple.quarantine pi-outpost-<version>-macos-arm64` (the folder), or open it via
  Control-click → Open, or via System Settings → Privacy & Security, which surfaces
  an **Open Anyway** button once the first attempt has been blocked.
- **Windows** SmartScreen shows "Windows protected your PC" with only **Don't run**
  visible; click **More info**, then **Run anyway**. A managed or corporate machine
  may have that button removed by policy — there is no user-side bypass then.

Real signing means a paid Apple Developer ID plus notarisation, and a code-signing
certificate on Windows; neither is done here.

## What an executable needs beside it

About 95 MB that an executable cannot hold sit next to it: the `pi-outpost-files` folder, `pdfjs`, `node_modules` and MXC's
files. **Move them together.** An archive has them all, and `build-exe` copies them from where pi-outpost is installed, naming
any that is not installed there. The single files of releases up to v0.89.1 have none.

| In `pi-outpost-files/` | Without it |
|---|---|
| `skills/` | No bundled skills: the agent is not told how to write a valid structure, or to check the deck or document it made |
| `node_modules/node-pty` | No integrated terminal (Windows, and any Node SEA; elsewhere Bun has its own) |
| `node_modules/@napi-rs/` | The agent sees no picture of a PDF page, a Word page or a slide; it still reads and writes them, and is told |
| `node_modules/@resvg/` | An SVG has no picture behind it for readers older than PowerPoint 2016, and Mermaid is not drawn |
| `mermaid-worker.mjs`, `node_modules/jsdom` and what it depends on | A Mermaid diagram is written in Word as its source, with a note |
| `voice/` | Dictation only through a [speech server](configuration.md#a-speech-server-on-your-network) |
| `bench-tasks/` | `pi-outpost bench` has no tasks |

| Beside the executable itself | Without it |
|---|---|
| `pdfjs/` | Some PDF text is reported as unextractable, and some scans do not decode |
| MXC's files, below | `"mxc"` is refused |

MXC confines the agent's shell. Its files are, on Windows and Apple silicon, its library (`mxc_ffi.dll`, `libmxc_ffi.dylib`),
`node_modules/koffi` and `node_modules/@koromix/koffi-<os>-<arch>`; on Windows also `wxc-exec.exe`, for the confined terminal;
on Linux, `lxc-exec` alone. An executable without them refuses `"mxc"` and says why.
An Intel Mac has none: Seatbelt, macOS' own, confines there.

## Starting it

Running the executable starts the server and, by default, opens the interface in a window of
its own at the address it actually bound — including when the configuration asked for port
`0` and the operating system chose. It falls back to a browser tab if a standalone window
cannot be launched; `--open-in browser` requests the tab explicitly. Launching it from a file
manager works the same way, which is the point: there is no terminal there for an address to
be printed to.

No browser is opened where none can be shown — no desktop session, a container, a
remote shell, a CI runner. `--open` and `--no-open` decide it explicitly, and
`"openBrowser": false` in the configuration pins it for a deployment. A browser that
fails to open never stops the server: the address is printed either way.

- It needs a configuration file, as the npm package does: `--config path/to/pi-outpost.config.json`, or one of the places
  `--help` lists. `pi-outpost init` writes a first one.
- `pi-outpost sandbox doctor` checks that the sandbox confines on this machine.

## Extensions

`extensionPaths` and `extensionScripts` load `.ts` and `.mjs` files from the disk, as with the npm package. Paths are relative
to the configuration file's folder. Each file default-exports a function that receives `pi`, as below.

An extension needs no `node_modules`: the packages the agent is built from (`typebox`, `@earendil-works/pi-tui`,
`@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai/*`) are served to it from inside the executable. They are the
agent's own copies, in the versions the executable was built with; an extension cannot pin its own.

```ts
// ext.ts, sitting next to pi-outpost, with no node_modules anywhere
import { Type } from "typebox";
import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";

const healthTool = defineTool({
  name: "health_check",
  label: "Health check",
  description: "Return a typed health result.",
  parameters: Type.Object({ verbose: Type.Optional(Type.Boolean()) }),
  async execute() {
    return { content: [{ type: "text", text: "ok" }] };
  },
});

export default function extension(pi: ExtensionAPI) {
  pi.registerTool(healthTool);
}
```

```json
{ "extensionScripts": ["./ext.ts"] }
```

**Helpers need Node.** Extensions that start programs of their own (language servers, sub-agents) need Node on the `PATH`;
without it, those helpers do not start. `voice install` needs npm, as it does with the npm package; dictation itself needs
neither.

<a id="a-native-executable-compiled-with-bun"></a>

## Build it with Bun

On Windows x64, Linux x64 and macOS (Apple silicon and Intel), with the npm package:

```bash
npm install -g @oven/bun-windows-x64@1.5.0     # the package for your system, from the table below
npm install -g --allow-scripts=node-pty,koffi pi-outpost
pi-outpost build-exe --native                  # → ./pi-outpost (.\pi-outpost.exe on Windows)
```

| System | Bun, from npm |
|---|---|
| Windows x64 | `@oven/bun-windows-x64@1.5.0` |
| Linux x64 | `@oven/bun-linux-x64@1.5.0` |
| macOS, Apple silicon | `@oven/bun-darwin-aarch64@1.5.0` |
| macOS, Intel | `@oven/bun-darwin-x64@1.5.0` |

Only version **1.5.0** of Bun is accepted, and it compiles only for the system it runs on. The command never downloads it:
without that exact version, it stops and says what to install. Compiling takes about a minute and 2 GB of memory. Bun is not
needed afterwards.

| Option | Effect |
|---|---|
| `--bun <path>` | Compile with this copy of Bun 1.5.0 |
| `--out <path>` | Where to write the executable |
| `--force` | Replace an existing file at that path |
| `--with-extension <path>` | Put an extension in the program. Repeat it for each one |

Up to 0.90.0, `--native` works on Windows only. To build what a release publishes, from a clone: see
[the native package](development.md#the-native-package).

### Put extensions in the program

To hand out one program with the extensions your team uses, already there and all in the same version, name each one:

```bash
npm install --prefix ./team pi-mcp-adapter pi-lens
pi-outpost build-exe --native \
  --with-extension ./team/node_modules/pi-mcp-adapter \
  --with-extension ./my-extension
```

A path is the folder of a package, or a single `.ts` or `.js` file. Only what you name goes in, whatever is installed on
your machine. The users install nothing, and the program starts faster than with the same extensions on disk.

- **Hand out the whole folder.** What the extensions read, and their native modules, are in `pi-outpost-files/extensions/`
  beside the program. An extension's own files are there in clear: compiling one in does not hide its code. Of a folder you
  develop in, only what `files` in its `package.json` lists goes along; without that list, everything but the names starting
  with a dot. **Check that no secret is among them.**
- **The build stops, saying why,** when an extension cannot go in: a missing package, for example. It also loads each one in
  the new program before keeping it. Still try their commands and tools before you hand it out.
- **Settings lists them apart**, under *Built into this program*. They have no update button: a new version comes with a new
  program.
- **An installed copy wins.** When a user installs the same package, that version runs, and Settings says so.
- **To turn one off**, add `"-builtin:<name>"` to `extensions` in pi's `settings.json`, the agent's or a project's:
  `{ "extensions": ["-builtin:pi-lens"] }`. The name is the package's, without its `@scope/`.
- **An extension that calls a server of yours** goes through the proxy where `HTTP_PROXY` or `HTTPS_PROXY` is set, which it
  does not on Node. Name that server in `NO_PROXY` on your users' machines ([details](configuration.md#behind-a-company-proxy)).

Themes are not included. A [Node SEA](#the-alternative-node-sea) cannot hold extensions.

### Good to know

- **Experimental**: that is how Bun describes this compiler. The npm package on Node remains the reference.
- **Not signed**: an antivirus or an application control rule may block it, as any program built on the spot.
- **It follows `HTTP_PROXY` and `HTTPS_PROXY`**, even to `localhost`, unlike the npm package:
  [what to put in `NO_PROXY`](configuration.md#behind-a-company-proxy).

## The alternative: Node SEA

Node's [Single Executable Applications](https://nodejs.org/api/single-executable-applications.html) (SEA) put a copy of Node.js
and the program in one file. It works on Windows, Linux and macOS without Bun, and **requires Node 26 or later**. It starts and
runs like the npm package, without the gains of the compiled program. No release publishes one any more.

```bash
npm install pi-outpost
npx --allow-scripts=node-pty,koffi pi-outpost build-exe          # → ./pi-outpost (./pi-outpost.exe on Windows)
```

`build-exe` without `--native` builds a SEA. `--out` and `--force` work as above. It places
[the same files](#what-an-executable-needs-beside-it) beside the result, and runs it once before calling it built.

- If the executable made by `node --build-sea` does not run, the command injects the package's `sea-prep.blob` into a copy of
  the same Node with `postject` instead, and says so.
- On macOS the result is signed ad-hoc (`codesign --sign -`), without which the system kills it at launch. That is not a
  distribution signature.

## For developers

### The inlined interface

`server/src/embedded-web.ts` is a build artifact and is **not** in git: `npm install`
writes an empty one (`scripts/ensure-embedded-web.mjs`) so a fresh clone starts and
typechecks, and the packaging builds fill it in.

A filled one is only ever for packaging. The server prefers the inlined bundle over
`web/dist`, so leaving one around means rebuilding `web/` changes nothing you can
see — you debug a fix that is already correct. `npm run dev`, `npm start` and
`npm run bench` therefore empty it first (`ensure-embedded-web.mjs --reset`);
development serves what is on disk. After running a packaging build by hand, expect
the next `npm run dev` to clear it, and never commit it.

### Server-only / embed mode (no inlined UI)

An executable carries the whole interface. When you only need the **server**, to embed the UI as a Shadow-DOM widget in
another app or to serve an interface you build and update separately, leave it out with `BUILD_EMBED_WEB=0`. From a clone,
with [Bun 1.5.0](#build-it-with-bun) installed:

```bash
BUILD_EMBED_WEB=0 npm run build --workspace pi-outpost   # the bundle, without the interface
npm run build:native                                     # the program, compiled by Bun
npm run archive:native                                   # native/archives/: the program with its files
```

Or as a Node SEA, in `server/dist/`:

```bash
npm run build --workspace web
BUILD_EMBED_WEB=0 npm run build:sea --workspace server
```

In PowerShell, set the variable first: `$env:BUILD_EMBED_WEB = "0"`.

The program then answers on `/ws`, `/branding` and `/health`, and has no page of its own. To have it serve an interface from
the disk, name its folder when you start it: `PI_OUTPOST_WEB_DIST=/path/to/web/dist`. The program compiled with
Bun does not look for a `web/` folder beside it. Updating the interface is then a matter of rebuilding `web/`, without recompiling the server.

This is the recommended setup when the executable is a **backend for an embedded widget** rather than a standalone app.

### Building a SEA from a clone

```bash
npm run build --workspace web        # web UI
npm run build:sea --workspace server # server/dist/: pi-outpost.exe and sea-prep.blob (UI inlined)
```

The `build:sea` step in `server/scripts/build-sea.mjs`:
1. **Inlines the web UI**, which must be built already, into
   `server/src/embedded-web.ts` so the bundle is self-contained.
2. **Bundles** `server/src/index.ts` via esbuild into one ESM file (`bundle.mjs`).
3. **Generates a cross-platform blob** (`sea-prep.blob`) via `--experimental-sea-config`.
4. **Outside CI**, builds a host-specific executable named `server/dist/pi-outpost.exe`
   via `--build-sea`. A release does not publish one: its programs are compiled with Bun
   (`native/`), and it only checks that `pi-outpost build-exe` still works on each system.

### Injecting the blob by hand

Only useful to debug `build-exe` itself, which does all this, with the segment name and the signature macOS needs. The `sea-prep.blob` is included in the npm package and can be injected into
a Node.js 26 binary of the same major version using postject. Older runtimes cannot load its
ES-module entry point:

```powershell
copy "C:\path\to\node.exe" pi-outpost.exe
npx postject pi-outpost.exe NODE_SEA_BLOB node_modules/pi-outpost/dist/sea-prep.blob `
  --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2 `
  --overwrite
signtool sign /fd SHA256 pi-outpost.exe   # re-sign after injection
```

### How extensions reach the bundled packages

jiti — the loader the SDK reads extensions through — takes a `virtualModules`
map of specifier to *already-loaded module object*, bypassing filesystem resolution.
The SDK builds that map from static imports and once selected it for its Bun binary
only; a Node executable is not that, so it fell through to `getAliases()`, whose
`require.resolve` throws inside a blob and took all extension loading with it. Both
build scripts widened that condition by hand until pi-coding-agent 0.84.3 fixed it
upstream (earendil-works/pi#8237); since then they recognise the SDK's own detection
and patch nothing. Which shapes count as recognised lives in
`scripts/sea-jiti-shape.mjs`, shared by both scripts and by the suite that guards
them, so an SDK that moves the anchor stops the build instead of producing an
executable whose extensions cannot import anything. The objects are already in the
bundle; nothing is written to disk, and nothing changes outside an executable —
`npm run dev` and `npm start` resolve packages normally.

### Files the SDK reads beside its modules are inlined

Three things the agent uses load a file found next to a module, and the executable has
nothing next to it: photon's WebAssembly (the `read` tool resizes every image with it),
QuickJS's `quickjs.wasm` (codemode runs scripts in it), and codemode's worker script.
Without them the agent reads no image — `read` answers "[Image omitted: could not be
resized …]" and the model describes a picture it never saw — and codemode fails on its first
script. Both build paths (`server/scripts/build-sea.mjs` and `cli/scripts/build.mjs`'s
`pi-outpost.sea.mjs`) inline them with `server/scripts/sea-inline-assets.mjs`: the wasm bytes
into the code that reads them, the worker as a `data:` URL. If the SDK changes the code
being replaced, the build stops instead of shipping an executable without them.

## Also worth knowing

- The agent's answers about pi's own SDK read the `README.md`, `docs` and `examples/` of the SDK's package, which an
  executable does not carry. Set `PI_PACKAGE_DIR` to a copy of that folder if you need them.
- To distribute a program you built on Windows, sign it first (`signtool sign /fd SHA256 <program>.exe`), or SmartScreen
  warns those who download it.
