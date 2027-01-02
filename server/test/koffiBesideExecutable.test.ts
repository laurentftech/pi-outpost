/** koffi in an executable: `server/scripts/koffi-beside-executable.cjs`, which the bundles alias it to. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { envWithoutCoverageSink } from "./childEnv.mjs";
import { BESIDE_FOLDER } from "@pi-outpost/office/beside.ts";
import { PROGRAM_BANNER, PROGRAM_DEFINE } from "../scripts/program-anchor.mjs";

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
  const bundled = await Promise.all(["server/scripts/build-sea.mjs", "cli/scripts/build.mjs"].map((file) => readFile(path.join(SERVER, "..", file), "utf8")));
  for (const script of bundled) {
    const bundle = script.slice(script.indexOf("koffi-beside-executable.cjs") - 2500, script.indexOf("koffi-beside-executable.cjs") + 800);
    assert.match(bundle, /\.\.\.PROGRAM_DEFINE/);
    assert.match(bundle, /^\s*(js: )?PROGRAM_BANNER,$/m);
  }
});

test("the bundle's own address is beside the program in an executable, and its file under node", async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "program-anchor-")));
  try {
    const program = path.join(root, "pi-outpost.exe");
    await writeFile(program, "");
    const script = path.join(root, "bundle.mjs");
    await writeFile(script, `${PROGRAM_BANNER}\nconsole.log(${PROGRAM_DEFINE["import.meta.url"]});`);
    const prepare = path.join(root, "prepare.mjs");
    await writeFile(prepare, `process.execPath = ${JSON.stringify(program)}; globalThis.Bun = { isStandaloneExecutable: true };`);
    const say = (...args: string[]) => execFileSync(process.execPath, [...args, script], { env: envWithoutCoverageSink(), encoding: "utf8", windowsHide: true }).trim();
    assert.equal(say(), pathToFileURL(script).href);
    assert.equal(say("--import", pathToFileURL(prepare).href), pathToFileURL(path.join(root, BESIDE_FOLDER, "program.mjs")).href);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
});
