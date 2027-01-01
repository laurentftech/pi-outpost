/**
 * No tool of a real session contacts a Windows network or device path, its hooks included: what the
 * server does around a call resolves paths too, and a tool tried alone does not show it.
 * A named pipe stands for the server; each connection is attributed to the call it came during.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const PROVIDER = fileURLToPath(new URL("./fixtures/every-path-provider.mjs", import.meta.url));
const MODEL = { provider: "every-path", id: "every-path" };
const EXTENSIONS = ["", ".md", ".pdf", ".docx", ".xlsx", ".pptx", ".eml", ".json", ".drawio", ".bpmn", ".poster.html", ".png"];

// openlore: scenario=NothingAroundACallContactsIt spec=file
it("no tool of a session contacts a network or device path, nor what surrounds its call", { skip: process.platform === "win32" ? false : "a path of Windows", timeout: 240_000 }, async (t) => {
  const root = await makeWorkspace({ "dir/a.txt": "text" });
  const log = path.join(root, ".every.jsonl");
  const named = `\\\\.\\pipe\\pi-outpost-every-${process.pid}`;
  let latest = "the start";
  const contacts = new Map();
  for (const extension of EXTENSIONS) {
    const pipe = createServer((socket) => {
      contacts.set(latest, (contacts.get(latest) ?? 0) + 1);
      socket.on("error", () => {});
      socket.end();
    });
    await new Promise((ready) => pipe.listen(`${named}${extension}`, ready));
    t.after(() => pipe.close());
  }
  const server = await startServer(
    root,
    { sandbox: { root, allowWrite: true, allowBash: false }, extensionPaths: [PROVIDER], allowedModels: [MODEL] },
    { env: { EVERY_PATH_LOG: log, EVERY_PATH_NAMED: named } },
  );
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  await client.waitFor("hello", 30_000);
  client.send({ type: "set_model", ...MODEL });
  await client.waitFor("model_changed");
  client.send({ type: "prompt", text: "go" });
  const watch = setInterval(() => {
    const call = client.received.findLast((message) => message.type === "tool_start" || message.type === "tool_execution_start");
    if (call) latest = `${call.toolName ?? call.name} ${JSON.stringify(call.args ?? "").slice(0, 120)}`;
  }, 2);
  t.after(() => clearInterval(watch));
  await client.waitFor((message) => message.type === "agent_end", 200_000);

  // Shown again, the conversation renders its calls again.
  latest = "the conversation shown again";
  clearInterval(watch);
  const again = connect(server.wsUrl());
  t.after(() => again.close());
  await again.waitFor("hello", 30_000);
  await new Promise((done) => setTimeout(done, 500));

  assert.ok(existsSync(log), server.log().slice(-600));
  const calls = (await readFile(log, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const tried = new Set(calls.map(({ tool, argument }) => `${tool}.${argument}`));
  assert.deepEqual([...contacts], [], "what was contacted, and during which call");
  for (const known of ["read.path", "write.path", "edit.path", "drawio_check.path", "bpmn_check.path", "diagram_arrange.path", "docx_create.output_path"]) assert.ok(tried.has(known), `${known} was not tried: ${[...tried]}`);
});
