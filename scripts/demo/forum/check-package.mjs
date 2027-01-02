/**
 * Makes the forum film's package and uses it as a person does, away from the repository:
 * `node scripts/demo/forum/check-package.mjs [directory]`, where the package is left.
 *
 * It is installed in an empty directory, asked for its help, and made to copy the example; then every scene of the
 * film, and the example, is loaded from there. Nothing is filmed: that takes a browser, ffmpeg and a pi-outpost.
 */
import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const out = path.resolve(process.argv[2] ?? ".");
const packed = execFileSync(process.execPath, [path.join(import.meta.dirname, "pack.mjs"), out], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const elsewhere = await mkdtemp(path.join(tmpdir(), "pi-outpost-film-check-"));
// npm and npx are batch files on Windows, which only a shell starts.
const run = (command) => execSync(command, { cwd: elsewhere, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
try {
  await writeFile(path.join(elsewhere, "package.json"), "{}");
  run(`npm install --no-audit --no-fund "${packed}"`);
  const installed = path.join(elsewhere, "node_modules/@pi-outpost/forum-film");
  const { version } = JSON.parse(await readFile(path.join(installed, "package.json"), "utf8"));
  assert.equal(path.basename(packed), `pi-outpost-forum-film-${version}.tgz`, "the file the release names and links");

  assert.match(run("npx --no-install pi-outpost-film --help"), /--init <directory>/);
  run("npx --no-install pi-outpost-film --init my-scenes");

  const load = async (directory) => {
    const files = (await readdir(directory)).filter((name) => /^\d.*\.mjs$/.test(name));
    assert.ok(files.length > 0, `no scene in ${directory}`);
    // A process of its own, so that no file is still held when the directory is removed.
    for (const file of files) execFileSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(new URL(`file:///${path.join(directory, file).replaceAll("\\", "/").replace(/^\//, "")}`).href)})`], { cwd: elsewhere, stdio: "inherit" });
    return files.length;
  };
  const scenes = await load(path.join(installed, "forum/scenes"));
  await load(path.join(elsewhere, "my-scenes"));
  console.log(`${packed}: installed away from the repository, ${scenes} scenes and the example load`);
} finally {
  await rm(elsewhere, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
