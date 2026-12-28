import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isStandaloneExecutable, ownExecutable, presentNodeToExtensions } from "../src/standalone.ts";

test("node running a script is not a standalone executable", () => {
  assert.equal(isStandaloneExecutable(), false);
  assert.equal(isStandaloneExecutable({ getBuiltinModule: () => ({ isSea: () => false }) }), false);
});

test("Node's single executable is recognised", () => {
  assert.equal(isStandaloneExecutable({ getBuiltinModule: (id) => (id === "node:sea" ? { isSea: () => true } : undefined) }), true);
});

test("an executable compiled by Bun is recognised, where node:sea does not exist", () => {
  assert.equal(isStandaloneExecutable({ getBuiltinModule: () => undefined, Bun: { isStandaloneExecutable: true } }), true);
});

test("bun running a script is not a standalone executable", () => {
  assert.equal(isStandaloneExecutable({ getBuiltinModule: () => undefined, Bun: { isStandaloneExecutable: false } }), false);
});

test("a runtime that throws when asked is not a standalone executable", () => {
  assert.equal(isStandaloneExecutable({ getBuiltinModule: () => { throw new Error("no such module"); } }), false);
});

test("no other source file asks node:sea itself", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
  const asking = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && path.basename(file) !== "embedded-web.ts")
    .filter((file) => /isSea\?*\.?\(/.test(readFileSync(path.join(root, file), "utf8")));
  assert.deepEqual(asking, ["standalone.ts"]);
});

test("extensions in an executable find node; pi-outpost still knows its own file", () => {
  const node = path.resolve("bin", "node.exe");
  const inExecutable = { execPath: "pi-outpost.exe" };
  presentNodeToExtensions(node, true, inExecutable);
  assert.equal(inExecutable.execPath, node);
  assert.equal(ownExecutable(), process.execPath);
});

test("nothing is replaced under node, without a node, or by a relative one", () => {
  for (const [node, standalone] of [[path.resolve("node.exe"), false], [undefined, true], ["node.exe", true]] as const) {
    const target = { execPath: "as it was" };
    presentNodeToExtensions(node, standalone, target);
    assert.equal(target.execPath, "as it was");
  }
});

/** Where `process.execPath` is meant to be a JavaScript runtime, or is read before extensions are loaded. */
const RUNTIME_WANTED = ["bench/toolchains.ts", "buildExe.ts", "confinementCanary.ts", "standalone.ts", "tailscale.ts", "update.ts", "voiceTranscriber.ts"];

test("no other source file takes process.execPath for pi-outpost's own", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
  const reading = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && path.basename(file) !== "embedded-web.ts")
    .filter((file) => /(?<!`)process\.execPath/.test(readFileSync(path.join(root, file), "utf8")))
    .map((file) => file.split(path.sep).join("/"));
  assert.deepEqual(reading.sort(), RUNTIME_WANTED);
});
