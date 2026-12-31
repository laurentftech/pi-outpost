/**
 * What a tool's end carries reaches the browser, through the real server, live and in the snapshot a
 * client joining later gets: its pictures (openspec tool-result-images) and its times (conversation-steps).
 */
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";
import { PNG } from "./fixtures/picture-tool-extension.mjs";

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const MODEL = { provider: "scripted-tools-test", id: "scripted-tools-test" };

// openlore: scenario=AToolsPictureIsShown spec=tool-result-images
// openlore: scenario=APictureNotShownIsCounted spec=tool-result-images
// openlore: scenario=APictureSurvivesAReload spec=tool-result-images
// openlore: scenario=TheDurationSurvivesAReload spec=conversation-steps
test("a tool's picture reaches the browser with its end and in a later snapshot; one not drawn is counted", { timeout: 120_000 }, async (t) => {
  const root = await realpath(await makeWorkspace());
  const outside = await mkdtemp(path.join(tmpdir(), "tool-images-"));
  const server = await startServer(
    root,
    { extensionPaths: [fixture("scripted-tools-provider.mjs"), fixture("picture-tool-extension.mjs")], allowedModels: [MODEL] },
    { env: { SCRIPTED_TOOLS_LOG: path.join(outside, "requests.jsonl") } },
  );
  const client = connect(server.wsUrl());
  t.after(async () => {
    client.close();
    await server.stop();
    await rm(outside, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  });
  await client.waitFor("hello");

  const asked = Date.now();
  client.send({ type: "prompt", text: `STEPS:${JSON.stringify([{ tool: "picture_tool", args: {} }])}` });
  const ended = await client.waitFor("tool_end");
  assert.deepEqual(ended.images, [{ data: PNG, mimeType: "image/png" }], "the PNG, as the tool returned it");
  assert.equal(ended.imagesOmitted, 1, "the SVG is not sent, and is counted");
  assert.match(ended.text, /Here is the picture:/);
  // The server is another process: on Windows its clock is some milliseconds off this one's.
  const apart = 1_000;
  const times = [asked, ended.startedAt, ended.endedAt, Date.now()];
  assert.ok(ended.startedAt <= ended.endedAt, `ended after it started: ${times}`);
  assert.ok(asked - apart <= ended.startedAt && ended.endedAt <= Date.now() + apart, `timed by the host, after the prompt: ${times}`);
  await client.waitFor((message) => message.type === "agent_end" || (message.type === "status" && message.isStreaming === false));

  const later = connect(server.wsUrl());
  t.after(() => later.close());
  const hello = await later.waitFor("hello");
  const tool = hello.items.find((item) => item.kind === "tool" && item.toolName === "picture_tool");
  assert.ok(tool, "the tool call is in the snapshot");
  assert.deepEqual(tool.images, [{ data: PNG, mimeType: "image/png" }]);
  assert.equal(tool.imagesOmitted, 1);
  assert.equal(tool.startedAt, ended.startedAt, "the same start as live");
  assert.ok(Math.abs(tool.endedAt - ended.endedAt) < 1000, "and the same end, to the display's precision");
});
