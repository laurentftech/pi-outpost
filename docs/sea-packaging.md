# Packaging pi-outpost as a standalone executable (Node SEA)

Node's [Single Executable Applications](https://nodejs.org/api/single-executable-applications.html)
(SEA) feature bundles the server **and the built web UI** into one executable with
the Node runtime baked in — end users need nothing installed, no `npm install`,
no terminal, and **no separate web/ folder** next to the executable. The UI is
inlined at build time into the bundle.

> **Requires Node ≥ 26** (for `--build-sea` + `mainFormat: "module"` support).

## The two ways to get one

**Download it.** Current releases carry these platform executables under
[Releases](https://github.com/laurentftech/pi-outpost/releases): `pi-outpost-<version>-macos-arm64`,
`-linux-x64`, `-windows-x64.exe`. Nothing installed, nothing built.

No Intel macOS artifact is currently published. On an Intel Mac, build your own with
`npx --allow-scripts=node-pty,koffi pi-outpost build-exe` — the fallback path used for the macOS x64 runtime is covered by
the build command's launch smoke test.

On macOS and Linux, mark it executable first — a release asset is a plain HTTP
download, which carries no POSIX permission bits no matter what CI set them to, so
every download lands non-executable:

```bash
chmod +x pi-outpost-<version>-<os>-<arch>
```

Skip this and it fails closed rather than misleadingly: `Permission denied`, exit
126, nothing about signing or Gatekeeper. Windows needs no equivalent — a `.exe`
carries no execute bit to lose.

### Verify a download

Releases after v0.60.1 carry a signed
[SLSA build provenance](https://slsa.dev/provenance/) attestation for every attached
file: it proves the file was built by this repository's release workflow from the
tagged commit. With the GitHub CLI:

```bash
gh attestation verify pi-outpost-<version>-<os>-<arch> -R laurentftech/pi-outpost
```

The same Sigstore bundle is attached to the release as `pi-outpost-<version>.sigstore.json`,
for checking without the GitHub API (`gh attestation verify <file> -R laurentftech/pi-outpost
--bundle pi-outpost-<version>.sigstore.json`). This is provenance, not operating-system code
signing: it does not change what Gatekeeper or SmartScreen do, described next.

They are **not signed for distribution**, and no code fix closes that. The ad-hoc
signature described below satisfies Apple Silicon's kernel-level requirement that a
binary carry *some* signature to run at all — a different check from Gatekeeper's,
and it does not satisfy it. Gatekeeper acts on the quarantine attribute a browser or
`curl` sets on anything downloaded from the internet, unrelated to the `chmod` above,
and it is not a dismiss-and-continue warning on first launch:

- **macOS** refuses to open a fresh download outright — not a warning dialog with an
  obvious way through. Clear it once with
  `xattr -d com.apple.quarantine ./pi-outpost-<version>-macos-<arch>`, or open it via
  Control-click → Open, or via System Settings → Privacy & Security, which surfaces
  an **Open Anyway** button once the first attempt has been blocked.
- **Windows** SmartScreen shows "Windows protected your PC" with only **Don't run**
  visible; click **More info**, then **Run anyway**. A managed or corporate machine
  may have that button removed by policy — there is no user-side bypass then.

Real signing means a paid Apple Developer ID plus notarisation, and a code-signing
certificate on Windows; neither is done here.

**Build it from the package you have:**

```bash
npm install pi-outpost
npx --allow-scripts=node-pty,koffi pi-outpost build-exe          # → ./pi-outpost (./pi-outpost.exe on Windows)
```

That is the whole procedure. The command writes the SEA config itself — including
the module format and an encoding without a byte order mark, the two details that
used to make this fail unreadably — builds, signs the result where the platform
requires it, and prints the path.

It also puts a `pdfjs/` folder beside the executable: pdf.js's standard fonts, cMaps
and the WebAssembly decoders of JBIG2 and JPEG 2000, which office scanners encode a
page's text with. Keep it with the executable. Without it, `pdf_extract` and
`pdf_render` cannot decode such a scan's text, and OCR reads a blank page. The
executables downloaded from Releases do not carry this folder yet; copy
`node_modules/pi-outpost/dist/pdfjs` from an installed package beside one to give it
the decoders.

```
--out <path>   where to write it (default: ./pi-outpost, ./pi-outpost.exe on Windows)
--force        replace an existing file at that path
```

On **Node ≥ 26** it first uses `node --build-sea`. If that executable fails its launch
smoke test on a platform where direct SEA building is unreliable, the command may fall back
to injecting the shipped `sea-prep.blob` into a copy of the same Node runtime with
`postject`, and says so. Node versions older than 26 are refused: they cannot load the
ES-module SEA blob used by pi-outpost.

On macOS the result is signed ad-hoc (`codesign --sign -`). That is what makes a
modified binary *launch* at all: without it the kernel kills it, naming neither the
signature nor the remedy. It is not a distribution signature.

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

## Build from source

```bash
npm run build --workspace web       # web UI
npm run build --workspace pi-outpost # produces both .mjs bundles in cli/dist/ (UI inlined)
npm run build:sea --workspace server # .exe + sea-prep.blob in server/dist/ (UI inlined)
```

`server/src/embedded-web.ts` is a build artifact and is **not** in git: `npm install`
writes an empty one (`scripts/ensure-embedded-web.mjs`) so a fresh clone starts and
typechecks, and the builds below fill it in.

A filled one is only ever for packaging. The server prefers the inlined bundle over
`web/dist`, so leaving one around means rebuilding `web/` changes nothing you can
see — you debug a fix that is already correct. `npm run dev`, `npm start` and
`npm run bench` therefore empty it first (`ensure-embedded-web.mjs --reset`);
development serves what is on disk. After running a packaging build by hand, expect
the next `npm run dev` to clear it, and never commit it.

The `build:sea` step in `server/scripts/build-sea.mjs`:
1. **Builds the web UI** (`npm run build --workspace web`) and **inlines it** into
   `server/src/embedded-web.ts` so the bundle is self-contained.
2. **Bundles** `server/src/index.ts` via esbuild into one ESM file (`bundle.mjs`).
3. **Generates a cross-platform blob** (`sea-prep.blob`) via `--experimental-sea-config`.
4. **Outside CI**, builds a host-specific executable named `server/dist/pi-outpost.exe`
   via `--build-sea`. Release jobs use `pi-outpost build-exe --out …` instead, so each
   published artifact gets its platform-specific name and launch smoke test.

## Server-only / embed mode (no inlined UI)

By default the bundle inlines the entire web UI (≈ 185 assets) so the
executable is self-contained. When you only need the **server** — e.g. to embed
the UI as a Shadow-DOM widget in another app, or to serve a `web/` folder you
build/update separately — skip the inlining with `BUILD_EMBED_WEB=0`:

```bash
BUILD_EMBED_WEB=0 npm run build --workspace pi-outpost   # server bundle, no inlined UI
BUILD_EMBED_WEB=0 npm run build:sea --workspace server   # .exe, no inlined UI
```

With `BUILD_EMBED_WEB=0`:

- `server/src/embedded-web.ts` is written **empty** (`EMBEDDED_WEB = {}`), so the
  server falls back to serving the UI from a `web/` folder on disk (the
  `fastifyStatic` path in `server/src/index.ts`).
- The build still copies `web/dist` to `cli/dist/web/`, and the `.exe` looks for
  `./web` next to it. To point at a different location, set
  `PI_OUTPOST_WEB_DIST=/path/to/web/dist` at runtime.
- Updating the UI is then a matter of rebuilding `web/` — no need to recompile
  the server or re-inject the SEA blob.

This is the recommended setup when the executable is a **backend for an embedded
widget** rather than a standalone desktop app.

## Using the cross-platform blob (supported Node runtimes)

The `sea-prep.blob` is included in the npm package and can be injected into
a Node.js 26 binary of the same major version using postject. Older runtimes cannot load its
ES-module entry point:

```powershell
copy "C:\path\to\node.exe" pi-outpost.exe
npx postject pi-outpost.exe NODE_SEA_BLOB node_modules/pi-outpost/dist/sea-prep.blob `
  --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2 `
  --overwrite
signtool sign /fd SHA256 pi-outpost.exe   # re-sign after injection
```

> `pi-outpost build-exe` does this for you, including the `--macho-segment-name
> NODE_SEA` that macOS needs and the ad-hoc signature without which the result is
> killed at launch. Reach for the manual form only when you are debugging the
> command itself.

## Extensions with real npm imports

An extension named in `extensionScripts` lives on disk beside the executable, and
until now it could only import Node built-ins: there are no `node_modules` next to a
single file, so `import { Type } from "typebox"` had nothing to resolve against.

It works now. The packages the agent is built from — `typebox`, `@earendil-works/pi-tui`,
`@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai/*` — are served to
extensions from inside the executable:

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

**How.** jiti — the loader the SDK reads extensions through — takes a `virtualModules`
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

You get the same objects the agent itself uses, not a second copy: the versions are
whatever the executable was built with, and an extension cannot pin its own.

## Files the SDK reads beside its modules are inlined

Three things the agent uses load a file found next to a module, and the executable has
nothing next to it: photon's WebAssembly (the `read` tool resizes every image with it),
QuickJS's `quickjs.wasm` (codemode runs scripts in it), and codemode's worker script.
Without them the agent reads no image — `read` answers "[Image omitted: could not be
resized …]" and the model describes a picture it never saw — and codemode fails on its first
script. Both build paths (`server/scripts/build-sea.mjs` and `cli/scripts/build.mjs`'s
`pi-outpost.sea.mjs`) inline them with `server/scripts/sea-inline-assets.mjs`: the wasm bytes
into the code that reads them, the worker as a `data:` URL. If the SDK changes the code
being replaced, the build stops instead of shipping an executable without them.

Still read from disk, so absent from the executable: pdf.js's standard fonts, cMaps and
JBIG2/JPEG 2000 decoders (`pdf_extract` reports such text as unextractable, and the images of
a scan encoded that way do not decode), and Mermaid's renderer (a diagram is written as its
source with a note). The npm package has neither limit.

## Slide pictures and SVG fallbacks need the canvas package

`pptx_render` and `docx_render` draw slide and page pictures, and `pptx_create` and
`pptx_update` draw the PNG fallback of an SVG, with `@napi-rs/canvas` — a native, optional package
the executable does not contain. In the executable, `pptx_render` still converts the deck with
PowerPoint, LibreOffice or ONLYOFFICE and still reports text that runs off a slide, and
`docx_render` still reports the page count, the chapters and text that reached no page, but
neither returns pictures, and both say so; an SVG picture
gets an empty fallback, so PowerPoint 2016 and later show it and older readers show nothing.
The npm package has neither limit.

## MXC's native parts sit beside the executable

MXC, which confines the agent's shell with `"mxc"`, runs in process through its SDK. The executable carries
the SDK's JavaScript, but not the native files a bundle cannot hold: MXC's library (`mxc_ffi.dll`,
`libmxc_ffi.so`, `libmxc_ffi.dylib`), `node_modules/koffi` and its platform package
`node_modules/@koromix/koffi-<os>-<arch>` (about 3 MB), and on Windows `wxc-exec.exe` for the confined terminal.
`pi-outpost build-exe` places them beside the executable it builds, from the installed `@microsoft/mxc-sdk`,
and says so when that package is missing; the executable then refuses `"mxc"` with the reason.

A release executable is a single file: downloaded alone, it has none of them, and `"mxc"` is refused. Build
your own with `build-exe` where pi-outpost is installed, or copy those files from an installation beside it.

## Skills are not inside the executable

The npm package ships the bundled skills under `dist/skills/`, and the server finds
them on the filesystem beside itself. The SEA build inlines the server and the web UI
into one file and **does not embed that directory**, so the standalone executable
starts with no bundled skills.

This degrades rather than breaks. `present_structure` and the rest of the tools work
exactly as they do elsewhere; what is missing is the instructions that tell the agent
what a valid structured-exchange document looks like, so it is more likely to send
one that gets refused and to need a second attempt.
Likewise without `pptx-from-template` and `docx-from-template`: the presentation and Word tools
still appear once a template is named, but nothing teaches the agent to render its deck or
document and fix what the render shows.

To give the executable its skills, put them somewhere on disk and name that directory
in the config:

```json
{
  "skillPaths": ["./skills"]
}
```

Copy `node_modules/pi-outpost/dist/skills/` next to the executable to get the ones the
package would have provided. A path given this way is loaded even under `noSkills`,
which is deliberate on the SDK's part but worth knowing.

## Extension loading with the SEA build

Both `extensionPaths` and `extensionScripts` load `.ts`/`.mjs` files from the
filesystem through the pi SDK's jiti loader — not through a native `import()`,
which an earlier version of this page claimed and which could never have reached a
file the blob does not contain. jiti reads the file at runtime and, inside an
executable, serves the agent's own packages to it as virtual modules (see
[Extensions with real npm imports](#extensions-with-real-npm-imports)):

```json
{
  "noExtensions": true,
  "extensionScripts": ["./my-extension.mjs"]
}
```

Each file must default-export an `ExtensionFactory`:

```js
export default (pi) => {
  pi.registerCommand("hello", {
    description: "Say hello",
    handler: async (args, ctx) => {
      ctx.ui.notify("Hello!", "info");
    },
  });
};
```

Paths are resolved relative to the config file's directory, same as every
other relative path in the config.

### Static imports at build time (`src/sea-extensions.ts`)

For extensions that should be baked into the bundle itself (no external file
to deploy alongside the binary), add them as static imports in
`server/src/sea-extensions.ts`:

```ts
import myExtension from "../extensions/my-extension.ts";

export const seaExtensionFactories: ExtensionFactory[] = [myExtension];
```

This goes through the SDK's `extensionFactories` instead of `import()` — no
dynamic loading, so esbuild bundles it like any other import. The tradeoff:
the set of extensions is fixed at build time.

`sea-extensions.ts` is empty by default and has no effect on the normal
`npm run dev` / `npm run start` flow, which reads `extensionScripts` from
config as usual.

## Also worth knowing

- The `.exe` needs its own config file (`--config path/to/pi-outpost.config.json`)
  or one of the auto-discovery locations (see `--help`). Unlike `npm run dev`,
  there is no dev config fallback.
- `pi`'s self-referential docs (answering questions about pi's SDK) read
  `README.md`/`docs`/`examples/` from the SDK's package directory. Those
  aren't bundled into the SEA blob, so that feature silently stops working.
  Set `$env:PI_PACKAGE_DIR` to a copy of the SDK's doc directory if needed.
- On Windows, an unsigned `.exe` triggers SmartScreen for downloaded files.
  Sign it with `signtool sign /fd SHA256 pi-outpost.exe` before distribution.
