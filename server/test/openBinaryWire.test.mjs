/** `read_file` with `orOpen`, over a real server and a real WebSocket: open-binary-files. */
import assert from "node:assert/strict";
import { realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { connect, makeWorkspace, startServer } from "./harness.mjs";
import { fakeLauncher } from "./nativeLauncher.mjs";

let root, launcher, server, client;

before(async () => {
  root = await realpath(await makeWorkspace({ "notes.txt": "text\n", "long.txt": "x".repeat(1_100_000) }));
  const zeros = (bytes) => Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.alloc(bytes)]);
  await writeFile(path.join(root, "part.dwg"), zeros(20));
  await writeFile(path.join(root, "large.sldprt"), zeros(3_000_000));
  await writeFile(path.join(root, "tool.exe"), zeros(20));
  await writeFile(path.join(root, "disguised.docx"), Buffer.from("MZ\0\0"));
  launcher = await fakeLauncher();
  server = await startServer(root, {}, { env: launcher.env });
  client = connect(server.wsUrl());
  await client.waitFor("hello", 30_000);
});
after(async () => {
  client?.close();
  await server?.stop();
});

let count = 0;
async function read(file, options = { orOpen: true }, from = client) {
  const requestId = `file:${++count}`;
  const before = (await launcher.opened())?.length ?? 0;
  from.send({ type: "read_file", path: file, requestId, ...options });
  const answer = await from.waitFor((m) => m.requestId === requestId, 15_000);
  return { answer, opened: (await launcher.opened())?.slice(before) };
}

// openlore: scenario=ABinaryFileOpensInItsApplication spec=file
test("ABinaryFileOpensInItsApplication: small or past the preview limit, opened once and acknowledged", async () => {
  for (const file of ["part.dwg", "large.sldprt"]) {
    const { answer, opened } = await read(file);
    assert.deepEqual({ type: answer.type, operation: answer.operation, path: answer.path }, { type: "file_operation_result", operation: "open_native", path: file });
    if (opened) assert.deepEqual(opened, [path.join(root, file)]);
  }
});

// openlore: scenario=AProgramIsNotStarted spec=file
test("AProgramIsNotStarted: by its name, or by its content under a document's name", async () => {
  for (const file of ["tool.exe", "disguised.docx"]) {
    const { answer, opened } = await read(file);
    assert.equal(answer.type, "file_browser_error", file);
    assert.match(answer.message, /is a program/);
    if (opened) assert.deepEqual(opened, []);
  }
});

// openlore: scenario=TextStaysInTheViewer spec=file
test("TextStaysInTheViewer: a text is read, a long one refused for its size, and nothing opens", async () => {
  const text = await read("notes.txt");
  assert.equal(text.answer.content, "text\n");
  const long = await read("long.txt");
  assert.equal(long.answer.reason, "too-large");
  assert.deepEqual([...(text.opened ?? []), ...(long.opened ?? [])], []);
});

// openlore: scenario=OnlyTheTreesGestureOpens spec=file
test("OnlyTheTreesGestureOpens: a plain read, and one bound to a digest, open nothing", async () => {
  for (const options of [{}, { orOpen: true, sha256: `sha256:${"0".repeat(64)}` }]) {
    const { answer, opened } = await read("part.dwg", options);
    assert.equal(answer.type, "file_browser_error");
    if (opened) assert.deepEqual(opened, []);
  }
});

// openlore: scenario=FromAnotherDeviceNothingOpensHere spec=file
test("FromAnotherDeviceNothingOpensHere: a browser behind a proxy is told to download the file", async () => {
  const { default: WebSocket } = await import("ws");
  const remote = new WebSocket(server.wsUrl(), { headers: { "x-forwarded-for": "100.64.0.7" } });
  const answered = new Promise((resolve, reject) => {
    remote.on("error", reject);
    remote.on("message", (data) => {
      const message = JSON.parse(String(data));
      if (message.type === "hello") remote.send(JSON.stringify({ type: "read_file", path: "part.dwg", requestId: "file:remote", orOpen: true }));
      if (message.requestId === "file:remote") resolve(message);
    });
  });
  const before = (await launcher.opened())?.length;
  const answer = await answered;
  remote.close();
  assert.equal(answer.type, "file_browser_error");
  assert.match(answer.message, /Download it/);
  assert.equal((await launcher.opened())?.length, before);
});

test("a path outside the project is refused before anything opens", async () => {
  const { answer } = await read("../outside.dwg");
  assert.equal(answer.reason, "outside-root");
});
