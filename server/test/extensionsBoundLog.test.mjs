/**
 * A late extension start is logged once.
 *
 * The runtime and the server each printed `extensions bound after …`, and the skills were
 * listed again although nothing had changed: a slow start read as if it had happened twice.
 */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const occurrences = (log, pattern) => [...log.matchAll(pattern)].length;

// openlore: scenario=ALateStartIsLoggedOnce spec=extension-startup
test("ALateStartIsLoggedOnce: one line for the binding, and the skills only when they changed", async (t) => {
  const root = await makeWorkspace();
  const extension = path.join(root, "slow-start-extension");
  await mkdir(extension, { recursive: true });
  await writeFile(
    path.join(extension, "index.ts"),
    'export default (pi) => { pi.on("session_start", async () => { await new Promise((resolve) => setTimeout(resolve, 4000)); }); };\n',
  );
  const server = await startServer(root, { extensionPaths: [extension] });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  await client.waitFor("hello", 60_000);
  await client.waitFor("extensions_bound", 60_000);
  // Sent after everything the binding logs: what it would have repeated is already there.
  await client.waitFor("agent_resource_inventory", 60_000);

  const log = String(server.log());
  assert.equal(occurrences(log, /\[pi\] extensions bound after \d+\.\ds/g), 1, log);
  assert.equal(occurrences(log, /\[pi\] skills: /g), 1, log);
});
