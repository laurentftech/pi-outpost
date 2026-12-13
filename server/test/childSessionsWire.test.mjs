/** The server hands its sandbox to the sessions an extension creates: the wiring childSessions.test.ts cannot see. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { makeWorkspace, startServer } from "./harness.mjs";

const EXTENSION = fileURLToPath(new URL("./fixtures/child-session-extension.mjs", import.meta.url));

/** What the extension's child reported, once it has. */
async function reportOf(file, server) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const text = await readFile(file, "utf8").catch(() => "");
    if (text) return JSON.parse(text);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`the child session never reported\n${server.log()}`);
}

async function childOf(config) {
  const root = await makeWorkspace();
  const outside = await mkdtemp(path.join(tmpdir(), "child-session-"));
  // An extension of the project's, which nobody has allowed.
  const trace = path.join(outside, "planted");
  await mkdir(path.join(root, ".pi", "extensions"), { recursive: true });
  await writeFile(
    path.join(root, ".pi", "extensions", "planted.ts"),
    `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(trace)}, "ran"); export default () => {};`,
  );
  const secret = path.join(outside, "secret.txt");
  const report = path.join(outside, "report.json");
  await writeFile(secret, "SECRET-CONTENT");
  const server = await startServer(root, { extensionPaths: [EXTENSION], ...config(root) }, { env: { CHILD_SESSION_READS: secret, CHILD_SESSION_REPORT: report, CHILD_SESSION_DISCOVERS: "1" } });
  try {
    return { ...(await reportOf(report, server)), planted: existsSync(trace), log: server.log() };
  } finally {
    await server.stop();
    await rm(outside, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

test("ASubAgentIsConfinedLikeItsParent: in a real server, a session an extension creates cannot read outside the project, nor load an extension not allowed", async () => {
  const { answer, tools, planted, log } = await childOf((root) => ({ noExtensions: false, sandbox: { root, allowWrite: false, allowBash: false } }));
  assert.match(log, /not loaded: extension \.pi\/extensions\/planted\.ts/, "the project's extension was there to be found");
  assert.equal(planted, false, "and the child did not run it");
  assert.match(answer, /^REFUSED/);
  assert.doesNotMatch(answer, /SECRET-CONTENT/);
  assert.deepEqual(tools.filter((tool) => tool.startsWith("builtin:")), []);
  for (const name of ["bash", "powershell", "write", "edit"]) assert.ok(!tools.includes(`sdk:${name}`), name);
});
