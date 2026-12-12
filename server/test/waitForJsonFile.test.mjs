/**
 * The wait every "what did the agent get back" test stands on. The fixture runs in the server's
 * process and writes with writeFileSync: for a moment the file exists and holds nothing.
 */
import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { makeWorkspace, waitForJsonFile } from "./harness.mjs";

test("a file created but not filled yet is waited for, not returned empty", async (t) => {
  const root = await makeWorkspace();
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "result.json");
  await writeFile(file, "");
  const waiting = waitForJsonFile(file, 10_000);
  setTimeout(() => void writeFile(file, '[{"text":"ran'), 150);
  setTimeout(() => void writeFile(file, '[{"text":"ran confined"}]'), 400);
  assert.equal(await waiting, '[{"text":"ran confined"}]');
});

test("a file never filled fails by its name and what it held", async (t) => {
  const root = await makeWorkspace();
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "result.json");
  await writeFile(file, "");
  await assert.rejects(waitForJsonFile(file, 200), /result\.json never written whole: ""/);
});
