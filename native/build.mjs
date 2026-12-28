/**
 * Builds this system's native package, the precompiled program, in `native/dist/` (systems: manifest.mjs).
 *
 *   npm run build:native      after `npm run build --workspace cli`; with Bun, which compiles for its own system only
 *
 * The program is the bundle `pi-outpost` publishes, compiled by Bun. What a bundle cannot hold is of two
 * kinds: files, which this package carries, and native modules, which npm installs as its dependencies.
 * Everything in the manifest comes from what is installed and built here, so no version is written twice.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { installedMxcNative, placeMxcExecutor, placePdfjsAssets, producedExecutableRuns } from "../server/src/buildExe.ts";
import { installedCompanions, packageRootOf, placeCompanions } from "../server/src/exeCompanions.ts";
import { compileNativeExecutable } from "../server/src/nativeBuild.ts";
import { mxcRunsInProcess } from "../server/src/mxcExecutor.ts";
import { nativeFiles, nativeManifest, SYSTEM, SYSTEMS } from "./manifest.mjs";

const HERE = import.meta.dirname;
const ROOT = path.resolve(HERE, "..");
const CLI = path.join(ROOT, "cli");
const OUT = path.join(HERE, "dist");
const fail = (message) => {
  console.error(`[build:native] ${message}`);
  process.exit(1);
};
const log = (line) => console.log(line.replace("[build-exe]", "[build:native]"));

const system = SYSTEMS[SYSTEM];
if (system === undefined) fail(`no native package for ${SYSTEM}`);
const inProcess = mxcRunsInProcess();
const bunAt = process.argv.indexOf("--bun");
const cli = JSON.parse(readFileSync(path.join(CLI, "package.json"), "utf8"));
if (!existsSync(path.join(CLI, "dist", "pi-outpost.sea.mjs"))) fail("no bundle: run `npm run build --workspace cli` first");

/** Everything is found before a minute is spent compiling. A published package lacks nothing: here an absence stops. */
const resolver = createRequire(path.join(ROOT, "server", "src", "from.js"));
const versionOf = (name, from = resolver) => {
  const root = packageRootOf(() => from.resolve(name), name);
  if (root === undefined) fail(`${name} is not installed`);
  return JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;
};
const mxc = path.dirname(resolver.resolve("@microsoft/mxc-sdk/package.json"));
const { ffi } = installedMxcNative(process.platform, process.arch);
if (inProcess && ffi === undefined) fail("MXC's library is not installed: the program could not confine the agent");
const { parts, missing } = installedCompanions(path.join(ROOT, "server", "src"));
if (missing.length > 0) fail(`not installed or not built here: ${missing.map(({ name }) => name).join(", ")}`);
const dependencies = {
  // node-pty on Windows only: elsewhere the terminal is Bun's own (server/src/bunPty.ts).
  ...Object.fromEntries(["@napi-rs/canvas", "@resvg/resvg-js", "jsdom", ...(process.platform === "win32" ? ["node-pty"] : [])].map((name) => [name, versionOf(name)])),
  // MXC's SDK is compiled in, and calls its library through the koffi it was installed with.
  ...(inProcess ? { koffi: versionOf("koffi", createRequire(path.join(mxc, "package.json"))) } : {}),
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
let program;
try {
  program = compileNativeExecutable({ out: system.program, cwd: OUT, inputsFrom: path.join(CLI, "dist"), log, ...(bunAt > 0 ? { bun: process.argv[bunAt + 1] } : {}) });
} catch (error) {
  fail(error.message);
}
const { detail } = producedExecutableRuns(program);
if (detail !== cli.version) fail(`the bundle is of ${detail}, and the package would be ${cli.version}: build the cli again`);

placeMxcExecutor(program, { platform: process.platform, log });
if (placePdfjsAssets(program, { log }) === undefined) fail("incomplete: see above");
if (inProcess) cpSync(ffi, path.join(OUT, path.basename(ffi)));
cpSync(path.join(mxc, "LICENSE.md"), path.join(OUT, "LICENSE-mxc.md"));
placeCompanions(program, { log, sources: { parts: new Map([...parts].filter(([place]) => !place.startsWith("node_modules/"))), missing } });
for (const file of ["LICENSE", "CHANGELOG.md"]) cpSync(path.join(ROOT, file), path.join(OUT, file));
cpSync(path.join(HERE, "README.md"), path.join(OUT, "README.md"));
for (const file of Object.keys(nativeFiles(system))) if (!existsSync(path.join(OUT, file))) fail(`${file} is missing: see above`);
writeFileSync(path.join(OUT, "package.json"), `${JSON.stringify(nativeManifest(cli, dependencies, SYSTEM), null, 2)}\n`);
console.log(`[build:native] ${OUT}: ${cli.version}`);
