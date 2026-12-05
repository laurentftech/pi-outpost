/**
 * The cached session list answers what `SessionManager.list` answers, from the files that
 * changed only. Compared with the SDK on the same files: the per-file reading is a port
 * of its private `buildSessionInfo`, and this is where a change in the SDK shows first.
 */
import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, rm, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { clearSessionListCache, listSessions } from "../src/sessionList.ts";

const line = (entry: unknown) => `${JSON.stringify(entry)}\n`;
const header = (id: string, cwd: string, timestamp = "2026-11-01T10:00:00.000Z") => line({ type: "session", version: 3, id, timestamp, cwd });
/** Ids of one length: a rewrite of the same text must keep the file's size exactly. */
let nextId = 0;
const message = (role: string, content: unknown, extra: Record<string, unknown> = {}) =>
  line({ type: "message", id: `m${String(++nextId).padStart(6, "0")}`, parentId: null, timestamp: "2026-11-02T10:00:00.000Z", message: { role, content, ...extra } });

let base: string;
let project: string;
let other: string;
let dir: string;

/** Every shape `buildSessionInfo` decides something about. */
async function writeFixtures(into: string): Promise<void> {
  await mkdir(into, { recursive: true });
  const files: Record<string, string> = {
    "a-plain.jsonl": header("a", project) + message("user", "how do I start?", { timestamp: 1_790_000_000_000 }) + message("assistant", [{ type: "text", text: "like this" }, { type: "thinking", thinking: "x" }], { timestamp: 1_790_000_100_000 }),
    "b-named.jsonl": header("b", project) + line({ type: "session_info", name: "  refactor  " }) + message("user", "split it"),
    "c-cleared.jsonl": header("c", project) + line({ type: "session_info", name: "old" }) + line({ type: "session_info", name: "" }) + message("user", "x"),
    "d-empty-session.jsonl": header("d", project, "2026-10-01T00:00:00.000Z"),
    "e-malformed.jsonl": header("e", project) + "{not json\n\n" + message("user", "after a bad line"),
    "f-no-header.jsonl": message("user", "orphan"),
    "g-other-project.jsonl": header("g", other) + message("user", "elsewhere"),
    "h-bad-content.jsonl": header("h", project) + message("user", { not: "an array" }),
    "i-tool-only.jsonl": header("i", project) + message("toolResult", [{ type: "text", text: "tool" }]) + message("assistant", []),
    "j-tie-1.jsonl": header("j1", project) + message("user", "tie", { timestamp: 1_780_000_000_000 }),
    "k-tie-2.jsonl": header("k2", project) + message("user", "tie", { timestamp: 1_780_000_000_000 }),
    "l-empty-file.jsonl": "",
    "notes.txt": "not a session",
  };
  for (const [name, content] of Object.entries(files)) await writeFile(path.join(into, name), content);
}

before(async () => {
  base = await mkdtemp(path.join(tmpdir(), "pi-session-list-"));
  project = path.join(base, "project");
  other = path.join(base, "other");
  await mkdir(project);
  await mkdir(other);
});
after(async () => rm(base, { recursive: true, force: true }));
beforeEach(async () => {
  clearSessionListCache();
  dir = await mkdtemp(path.join(base, "sessions-"));
  await writeFixtures(dir);
});

describe("the cached session list", () => {
  // openlore: scenario=TheListIsTheSdksList spec=session-search
  test("lists what SessionManager.list lists, in its order, filtering another project's sessions out", async () => {
    const expected = await SessionManager.list(project, dir);
    assert.deepEqual(await listSessions(project, dir), expected);
    assert.ok(expected.length >= 8, "the fixtures make a real list");
    assert.ok(!expected.some((info) => info.id === "g"), "another project's session is filtered out");
    // And again from the cache, unchanged.
    assert.deepEqual(await listSessions(project, dir), expected);
  });

  test("lists what SessionManager.list lists in the project's own directory, where nothing is filtered", async () => {
    const agentDir = path.join(base, "agent");
    const previous = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = agentDir;
    try {
      const own = path.join(agentDir, "sessions", `--${path.resolve(project).replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`);
      await writeFixtures(own);
      const expected = await SessionManager.list(project);
      assert.ok(expected.some((info) => info.id === "g"), "the default directory keeps every session it holds");
      assert.deepEqual(await listSessions(project), expected);
      assert.deepEqual(await listSessions(project, own), await SessionManager.list(project, own));
    } finally {
      if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previous;
    }
  });

  // openlore: scenario=OnlyChangedFilesAreRead spec=session-search
  test("reads a file again only when its size or modification time moved", async () => {
    const file = path.join(dir, "b-named.jsonl");
    // A whole-second time, which every filesystem keeps exactly, so it can be put back.
    // The file is written here, not stat'ed: its size is the text's, known in advance.
    const when = 1_790_000_000;
    const original = header("b", project) + line({ type: "session_info", name: "  refactor  " }) + message("user", "split it");
    await writeFile(file, original);
    await utimes(file, when, when);
    await listSessions(project, dir);
    // Same length, same time: a rewrite the cache cannot see, and so proves it did not read.
    const rewritten = header("b", project) + line({ type: "session_info", name: "  REFACTOR  " }) + message("user", "split it");
    assert.equal(Buffer.byteLength(rewritten), Buffer.byteLength(original));
    await writeFile(file, rewritten);
    await utimes(file, when, when);
    assert.equal((await listSessions(project, dir)).find((info) => info.id === "b")?.name, "refactor");

    // Appended to: read again.
    await appendFile(file, message("assistant", "done"));
    const listed = await listSessions(project, dir);
    assert.equal(listed.find((info) => info.id === "b")?.messageCount, 2);
    assert.deepEqual(listed, await SessionManager.list(project, dir));
  });

  // openlore: scenario=CreatedAndDeletedSessionsAreSeenAtOnce spec=session-search
  test("sees a session created or deleted at once", async () => {
    await listSessions(project, dir);
    await writeFile(path.join(dir, "m-new.jsonl"), header("m", project) + message("user", "new one"));
    await unlink(path.join(dir, "a-plain.jsonl"));
    const listed = await listSessions(project, dir);
    assert.ok(listed.some((info) => info.id === "m"));
    assert.ok(!listed.some((info) => info.id === "a"));
    assert.deepEqual(listed, await SessionManager.list(project, dir));
  });

  test("answers an empty list for a directory that does not exist, as the SDK does", async () => {
    const missing = path.join(base, "missing");
    assert.deepEqual(await listSessions(project, missing), await SessionManager.list(project, missing));
  });
});
