# Design

## Context

The published package holds one finished bundle (`pi-outpost.sea.mjs`), which `build-exe --native` hands to Bun. Whoever
builds has no esbuild and no source. An extension on disk is read by jiti, which translates it and lends it pi's packages
from the bundle (`virtualModules`). Tried with three real extensions, they read files beside themselves in 156, 138 and 9
modules, and two use native modules.

## Goals / Non-Goals

**Goals:** a reproducible program holding a chosen set of extensions; the same behaviour as from their files.

**Non-Goals:** compiling in whatever is installed; built-in extensions in the executable `node --build-sea` makes;
hiding an extension's source (its files are placed with the program); updating one without rebuilding the program; themes.

## Decisions

**An explicit list, by path.** `--with-extension node_modules/pi-lens` builds the same program again from the same lockfile.
Taking "what is installed here" would make the program depend on the machine that built it. One that cannot be compiled in
stops the build: a program silently lacking one would be found out by its users.

**Each extension is one function in the program.** Bun bundles its entry into a module whose every import is a call, which is
then the body of an async function (some extensions have an `await` at their top). Calling it evaluates the extension's modules afresh. As plain imports they
would be evaluated once per process and two open projects would share their state, which files read by jiti do not. The
function is kept per project folder, as the SDK keeps an extension's factory, and called again on a reload. The build
then loads each in the program it made, before keeping it.

**The modules reach the server through one global, set by a file imported first.** The bundle is finished: it cannot
import them by name. The build adds an import at its head; the file sets `Symbol.for("pi-outpost.built-in-extensions")`,
which `builtInExtensions.ts` reads. Nothing of an extension runs then, only when a session loads it.

**Pi's packages are left out and lent.** Imports of the names in the SDK's virtual module map become calls
answered from that same map. The map is not exported by the SDK; the bundle's build reads it by its file, as
`sea-inline-assets.mjs` does for others, and stops if it moves.

**The package's files travel with it.** `collect` in `exeCompanions.ts` already lays a package and its dependencies out;
each extension gets its own `pi-outpost-files/extensions/<name>/node_modules`, so versions never mix. In the bundled code
`import.meta.url`, `__dirname` and the like become the place of that module there. Native modules and packages that cannot
be bundled are loaded from there too. This costs disk, not start time, and lets the RPC process load the same files.

**Pi's own way to turn one off.** `-builtin:<name>`, as for those pi builds in, with its rules for a project overriding the
agent. Nothing new to learn. The rule is applied here rather than by the SDK's `{ builtin: true }`, so that one choice serves
both runtimes, the skills and prompts, and what Settings says.

**The installed copy wins.** Someone who installs a package wants that version, perhaps to get a fix sooner. The opposite
would make an installation look done and change nothing. Settings says which one runs. The SDK's own `replaceable` is not
used: it compares tools and commands, so an extension with hooks only would run twice.

**Settings reads one more field beside the packages.** `builtInExtensions` travels with `piPackages` in the snapshot and in
`pi_packages`, optional, so an older page ignores it.

## Risks / Trade-offs

- An extension may rely on something bundling changes → the build fails where it can tell; the documentation asks to try the program before handing it out.
- Bun's bundler and ahead-of-time compiler are pinned to one version, as already → a change of Bun is a change of ours.
- The program and its folder must be moved together, as already for the rest of `pi-outpost-files`.
