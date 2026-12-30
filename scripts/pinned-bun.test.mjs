// The Bun that compiles the released programs is installed from tools/bun/package-lock.json, so its
// tarball is checked against an integrity hash (docs/development.md#the-pinned-bun). These tests keep
// that the only way CI gets it, and keep its version and systems those the build accepts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const json = (path) => JSON.parse(read(path));

test("the pinned Bun is the one the build accepts, for each of its systems, with its hash", () => {
  const source = read("server/src/nativeBuild.ts");
  const version = /BUN_VERSION = "([^"]+)"/.exec(source)?.[1];
  const packages = [...new Set(source.match(/@oven\/bun-[a-z0-9-]+(?=")/g))].sort();
  assert.ok(version !== undefined && packages.length > 0, "nativeBuild.ts names its Bun");
  assert.deepEqual(json("tools/bun/package.json").optionalDependencies, Object.fromEntries(packages.map((name) => [name, version])));
  const { "": root, ...locked } = json("tools/bun/package-lock.json").packages;
  assert.deepEqual(root.optionalDependencies, json("tools/bun/package.json").optionalDependencies);
  assert.deepEqual(Object.keys(locked).sort(), packages.map((name) => `node_modules/${name}`));
  for (const [name, entry] of Object.entries(locked)) {
    assert.equal(entry.version, version, name);
    assert.match(entry.integrity, /^sha512-/, name);
  }
});

test("no workflow or action fetches Bun another way", () => {
  const tracked = execFileSync("git", ["ls-files", "-z", ".github"], { encoding: "utf8" }).split("\0");
  const files = tracked.filter((path) => /^\.github\/(workflows|actions)\//.test(path));
  assert.ok(files.includes(".github/actions/setup-bun/action.yml"));
  const offenders = files.filter((path) => /(npm (install|i|exec)|npx)\b[^\n]*\bbun\b|oven-sh\/setup-bun|bun\.sh\/install/.test(read(path)));
  assert.deepEqual(offenders, []);
});
