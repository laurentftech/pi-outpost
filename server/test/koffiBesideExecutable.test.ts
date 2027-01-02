/** koffi in an executable: `server/scripts/koffi-beside-executable.cjs`, which the bundles alias it to. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { envWithoutCoverageSink } from "./childEnv.mjs";
import { anchorRequires, PROGRAM_BANNER } from "../scripts/program-anchor.mjs";

const SERVER = path.resolve(import.meta.dirname, "..");

// openlore: scenario=NodeOnThePathKeepsTheSandbox spec=native-package
test("NodeOnThePathKeepsTheSandbox: koffi comes from beside pi-outpost once process.execPath names node", async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "koffi-beside-")));
  try {
    const koffi = async (folder: string) => {
      const home = path.join(root, folder, "node_modules", "koffi");
      await mkdir(home, { recursive: true });
      await writeFile(path.join(home, "package.json"), JSON.stringify({ name: "koffi", main: "index.cjs" }));
      await writeFile(path.join(home, "index.cjs"), `module.exports = ${JSON.stringify(folder)};`);
    };
    // One beside the program, one beside node, one in the project the server is started from.
    for (const folder of ["program", "node", "project"]) await koffi(folder);
    const program = path.join(root, "program", "pi-outpost.exe");
    await writeFile(program, "");
    const script = path.join(root, "start.mjs");
    await writeFile(script, `
import { createRequire } from "node:module";
process.execPath = ${JSON.stringify(program)};
globalThis.Bun = { isStandaloneExecutable: true };
const { presentNodeToExtensions } = await import(${JSON.stringify(pathToFileURL(path.join(SERVER, "src", "standalone.ts")).href)});
presentNodeToExtensions(${JSON.stringify(path.join(root, "node", "node.exe"))});
const koffi = createRequire(import.meta.url)(${JSON.stringify(path.join(SERVER, "scripts", "koffi-beside-executable.cjs"))});
console.log(JSON.stringify({ execPath: process.execPath, koffi }));
`);
    const said = execFileSync(process.execPath, ["--import", import.meta.resolve("tsx"), script], { cwd: path.join(root, "project"), env: envWithoutCoverageSink(), encoding: "utf8", windowsHide: true });
    assert.deepEqual(JSON.parse(said), { execPath: path.join(root, "node", "node.exe"), koffi: "program" });
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});

test("both bundles an executable is made of look for modules beside the program", async () => {
  for (const file of ["server/scripts/build-sea.mjs", "cli/scripts/build.mjs"]) {
    const script = await readFile(path.join(SERVER, "..", file), "utf8");
    assert.match(script, /^\s*(js: )?PROGRAM_BANNER,\r?$/m, file);
    assert.match(script, /^await anchorBundle\((SEA_BUNDLE|BUNDLE_PATH)\);\r?$/m, file);
  }
});

test("in an executable the bundle's requires look beside the program, and its own address stays: pi knows Bun's programs by it", async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "program-anchor-")));
  try {
    const program = path.join(root, "program", "pi-outpost.exe");
    for (const [folder, holds] of [["program", "the program's"], ["bundle", "the bundle's"]] as const) {
      const home = path.join(root, folder, "node_modules", "pi-outpost-probe");
      await mkdir(home, { recursive: true });
      await writeFile(path.join(home, "index.js"), `module.exports = ${JSON.stringify(holds)};`);
    }
    await writeFile(program, "");
    const script = path.join(root, "bundle", "bundle.mjs");
    const bundled = `import { createRequire as createRequire2 } from "node:module";
console.log(JSON.stringify([require("pi-outpost-probe"), createRequire2(import.meta.url)("pi-outpost-probe"), import.meta.url]));`;
    await writeFile(script, `${PROGRAM_BANNER}\n${anchorRequires(bundled)}`);
    const prepare = path.join(root, "prepare.mjs");
    await writeFile(prepare, `process.execPath = ${JSON.stringify(program)}; globalThis.Bun = { isStandaloneExecutable: true };`);
    const say = (...args: string[]) => JSON.parse(execFileSync(process.execPath, [...args, script], { env: envWithoutCoverageSink(), encoding: "utf8", windowsHide: true })) as string[];
    const address = pathToFileURL(script).href;
    assert.deepEqual(say(), ["the bundle's", "the bundle's", address]);
    assert.deepEqual(say("--import", pathToFileURL(prepare).href), ["the program's", "the program's", address]);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});
