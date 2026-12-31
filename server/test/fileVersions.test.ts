/** The store of earlier contents (openspec: file-versions): what is kept, once, and within which limits. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { loadConfig } from "../src/config.ts";
import { createFileBrowserMessageHandlers } from "../src/fileBrowserMessageHandlers.ts";
import { filesOfCall } from "@pi-outpost/shared/tool-files";
import { createFileVersionHooks } from "../src/fileVersionHooks.ts";
import { DEFAULT_VERSIONS, FileVersions, MAX_FOLLOWED, mayKeep, USER_BURST_MS, type VersionsConfig } from "../src/fileVersions.ts";

const DAY = 24 * 60 * 60 * 1000;
let root: string;
let project: string;
let store: string;
let clock: number;

const open = (config: Partial<VersionsConfig> = {}) => new FileVersions(store, { ...DEFAULT_VERSIONS, ...config }, () => clock);
const file = (name: string) => path.join(project, name);
/** One change by `actor`: what it replaces kept, the write, what it left remembered. */
async function change(versions: FileVersions, name: string, content: string | Buffer, actor = `turn-${clock}`, cause: "agent" | "user" = "agent") {
  await versions.keep(file(name), actor, cause, cause === "agent" ? "write" : undefined);
  await fs.writeFile(file(name), content);
  await versions.settled(file(name), actor);
  clock += 1000;
}
const contents = async (versions: FileVersions, name: string) =>
  Promise.all((await versions.list(file(name))).map(async ({ id }) => {
    const found = await versions.content(file(name), id);
    return found ? fs.readFile(found.path, "utf8") : null;
  }));
async function storedBytes(): Promise<number> {
  let total = 0;
  for (const entry of await fs.readdir(store, { recursive: true, withFileTypes: true }).catch(() => [])) {
    if (entry.name.endsWith(".bin")) total += (await fs.stat(path.join(entry.parentPath, entry.name))).size;
  }
  return total;
}

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "versions-")));
  project = path.join(root, "project");
  store = path.join(root, "agent", "outpost-versions");
  await fs.mkdir(project);
  clock = Date.now();
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe("what makes a version", () => {
  test("OneVersionPerTurn: several edits of one turn keep the first content, the next turn one more", async () => {
    const versions = open();
    await fs.writeFile(file("a.txt"), "one");
    await change(versions, "a.txt", "two", "turn-1");
    await change(versions, "a.txt", "three", "turn-1");
    assert.deepEqual(await contents(versions, "a.txt"), ["one"]);
    await change(versions, "a.txt", "four", "turn-2");
    assert.deepEqual(await contents(versions, "a.txt"), ["three", "one"]);
  });

  test("a change by someone else during the turn is kept", async () => {
    const versions = open();
    await fs.writeFile(file("a.txt"), "one");
    await change(versions, "a.txt", "two", "turn-1");
    await fs.writeFile(file("a.txt"), "by hand");
    await change(versions, "a.txt", "three", "turn-1");
    assert.deepEqual(await contents(versions, "a.txt"), ["by hand", "one"]);
  });

  test("the user's saves make one version within five minutes, another after", async () => {
    const versions = open();
    await fs.writeFile(file("a.txt"), "one");
    await change(versions, "a.txt", "two", "user", "user");
    await change(versions, "a.txt", "three", "user", "user");
    assert.deepEqual(await contents(versions, "a.txt"), ["one"]);
    clock += USER_BURST_MS;
    await change(versions, "a.txt", "four", "user", "user");
    assert.deepEqual(await contents(versions, "a.txt"), ["three", "one"]);
  });

  test("AnUnchangedFileMakesNoVersion: a call that fails, or writes the same bytes", async () => {
    const versions = open();
    await fs.writeFile(file("a.txt"), "one");
    await versions.keep(file("a.txt"), "turn-1", "agent", "edit");
    assert.deepEqual(await versions.list(file("a.txt")), []);
    await change(versions, "a.txt", "one", "turn-2");
    await change(versions, "a.txt", "one", "turn-3");
    assert.deepEqual(await versions.list(file("a.txt")), []);
    await change(versions, "a.txt", "two", "turn-4");
    assert.deepEqual(await contents(versions, "a.txt"), ["one"]);
  });

  test("a write of the same size within one tick of the disk's clock is still seen", async () => {
    const versions = open();
    const written = new Date();
    for (const [content, turn] of [["one", "turn-1"], ["two", "turn-2"]] as const) {
      await fs.writeFile(file("a.txt"), content);
      await fs.utimes(file("a.txt"), written, written);
      await versions.keep(file("a.txt"), turn, "agent", "write");
      clock += 1000;
    }
    await fs.writeFile(file("a.txt"), "six");
    assert.deepEqual(await contents(versions, "a.txt"), ["two", "one"]);
  });

  test("two captures at once keep one copy", async () => {
    const versions = open();
    await fs.writeFile(file("a.txt"), "one");
    await Promise.all([1, 2, 3, 4].map((n) => versions.keep(file("a.txt"), `turn-${n}`, "agent", "write")));
    assert.equal(await storedBytes(), 3);
  });

  test("SecretsAreNotKept: neither by a named write nor ahead of a command", async () => {
    const versions = open();
    for (const name of [".env", ".env.local", "server.pem", "id_ed25519", ".npmrc"]) {
      await fs.writeFile(file(name), "secret");
      await versions.follow(project, file(name));
      await change(versions, name, "changed");
      assert.equal(mayKeep(file(name)), false, name);
    }
    await versions.commandStarts(project, "turn", "bash");
    assert.equal(await storedBytes(), 0);
    assert.equal(mayKeep(path.join(project, ".git", "config")), false);
    assert.equal(mayKeep(path.join(project, "environment.md")), true);
  });
});

describe("ahead of a command", () => {
  test("a followed file overwritten or deleted by the command keeps what it held", async () => {
    const versions = open();
    for (const name of ["a.txt", "b.txt"]) {
      await fs.writeFile(file(name), `${name} before`);
      await versions.follow(project, file(name));
    }
    const watch = await versions.commandStarts(project, "turn-1", "bash");
    await fs.writeFile(file("a.txt"), "after");
    await fs.rm(file("b.txt"));
    await versions.commandEnded(watch);
    assert.deepEqual(await contents(versions, "a.txt"), ["a.txt before"]);
    assert.deepEqual(await contents(versions, "b.txt"), ["b.txt before"]);
    const [version] = await versions.list(file("a.txt"));
    assert.deepEqual([version!.cause, version!.tool], ["command", "bash"]);
  });

  test("AnUntouchedFileIsNotCopied: other commands add neither a copy nor a version", async () => {
    const versions = open();
    await fs.writeFile(file("a.txt"), "one");
    await versions.follow(project, file("a.txt"));
    await versions.commandEnded(await versions.commandStarts(project, "turn-1", "bash"));
    const names = await fs.readdir(store, { recursive: true });
    for (const turn of ["turn-1", "turn-2", "turn-3"]) await versions.commandEnded(await versions.commandStarts(project, turn, "bash"));
    assert.deepEqual(await fs.readdir(store, { recursive: true }), names);
    assert.deepEqual(await versions.list(file("a.txt")), []);
  });

  test("AChangeFromOutsideIsNotTheAgents: said so when the command left the file alone", async () => {
    const versions = open();
    await fs.writeFile(file("a.txt"), "one");
    await versions.follow(project, file("a.txt"));
    await versions.commandEnded(await versions.commandStarts(project, "turn-1", "bash"));
    await fs.writeFile(file("a.txt"), "from Word");
    const [version] = await versions.list(file("a.txt"));
    assert.deepEqual([version!.cause, version!.tool], ["other", undefined]);
    assert.deepEqual(await contents(versions, "a.txt"), ["one"]);
  });

  test("a folder is not followed, nor a file outside the project", async () => {
    const versions = open();
    await fs.mkdir(file("folder"));
    await fs.writeFile(path.join(root, "elsewhere.txt"), "x");
    await versions.follow(project, file("folder"));
    await versions.follow(project, path.join(root, "elsewhere.txt"));
    assert.deepEqual(await versions.followed(project), []);
  });
});

describe("limits", () => {
  test("TheOldestGoFirst: by count, by age and by total size", async () => {
    const counted = open({ maxPerFile: 2 });
    await fs.writeFile(file("a.txt"), "0");
    for (const content of ["1", "2", "3", "4"]) await change(counted, "a.txt", content);
    await counted.sweep();
    assert.deepEqual(await contents(counted, "a.txt"), ["3", "2"]);

    clock += 31 * DAY;
    await fs.writeFile(file("b.txt"), "recent");
    await change(counted, "b.txt", "now");
    await counted.sweep();
    assert.deepEqual(await contents(counted, "a.txt"), [], "older than thirty days");
    assert.deepEqual(await contents(counted, "b.txt"), ["recent"]);

    const sized = open({ maxTotalBytes: 25 });
    await fs.writeFile(file("c.txt"), "c".repeat(10));
    for (const letter of ["d", "e", "f"]) await change(sized, "c.txt", letter.repeat(10));
    await sized.sweep();
    assert.ok((await storedBytes()) <= 25);
    assert.deepEqual(await contents(sized, "c.txt"), ["e".repeat(10), "d".repeat(10)]);
    assert.deepEqual(await contents(sized, "b.txt"), [], "the oldest of all files went first");
  });

  test("the total is held as versions are added, without waiting for the hourly sweep", async () => {
    const versions = open({ maxTotalBytes: 100 });
    await fs.writeFile(file("a.txt"), "x".repeat(40));
    for (let i = 0; i < 6; i++) {
      await change(versions, "a.txt", String(i).repeat(40));
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const deadline = Date.now() + 5000;
    while ((await storedBytes()) > 100 && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.ok((await storedBytes()) <= 100);
  });

  test("a version in use is not erased by the limits", async () => {
    const versions = open({ maxPerFile: 1 });
    await fs.writeFile(file("a.txt"), "one");
    await change(versions, "a.txt", "two");
    const [oldest] = await versions.list(file("a.txt"));
    await versions.withoutSweeping(async () => {
      await versions.keep(file("a.txt"), "restore", "restore");
      await versions.sweep();
      assert.equal(await fs.readFile((await versions.content(file("a.txt"), oldest!.id))!.path, "utf8"), "one");
    });
    await versions.sweep();
    assert.equal(await versions.content(file("a.txt"), oldest!.id), undefined, "swept afterwards");
  });

  test("ATooLargeFileIsExplained: listed without its content", async () => {
    const versions = open({ maxFileBytes: 4 });
    await fs.writeFile(file("a.bin"), "12345");
    await change(versions, "a.bin", "6");
    const [version] = await versions.list(file("a.bin"));
    assert.deepEqual([version!.size, version!.sha256], [5, undefined]);
    assert.equal(await versions.content(file("a.bin"), version!.id), undefined);
    assert.equal(await storedBytes(), 0);
  });

  test("erased or turned off, nothing is left or stored", async () => {
    const versions = open();
    await fs.writeFile(file("a.txt"), "one");
    await change(versions, "a.txt", "two");
    assert.equal(await storedBytes(), 3);
    await versions.erase(file("a.txt"));
    assert.equal(await storedBytes(), 0);
    const off = open({ enabled: false });
    await off.follow(project, file("a.txt"));
    await change(off, "a.txt", "three");
    await off.commandStarts(project, "turn", "bash");
    assert.equal(await storedBytes(), 0);
  });

  test("a list of followed files grown too long keeps the latest, and an unused one is dropped", async () => {
    const versions = open();
    await versions.follow(project, file("a.txt"));
    const lists = path.join(store, "followed");
    const [name] = await fs.readdir(lists);
    const list = path.join(lists, name!);
    const followed = Array.from({ length: 5000 }, (_, i) => file(`${"long-name-".repeat(6)}${i}.txt`));
    await fs.writeFile(list, `${followed.join("\n")}\n`);
    await versions.sweep();
    assert.deepEqual((await fs.readFile(list, "utf8")).split("\n"), [...followed.slice(-MAX_FOLLOWED), ""]);
    const old = new Date(Date.now() - (DEFAULT_VERSIONS.maxAgeDays + 1) * DAY);
    await fs.utimes(list, old, old);
    await versions.sweep();
    assert.deepEqual(await fs.readdir(lists), []);
  });

  test("a description that cannot be read hides its version only, and an id is never a path", async () => {
    const versions = open();
    await fs.writeFile(file("a.txt"), "one");
    await change(versions, "a.txt", "two");
    await change(versions, "a.txt", "three");
    const [newest] = await versions.list(file("a.txt"));
    const names = await fs.readdir(store, { recursive: true });
    await fs.writeFile(path.join(store, names.find((name) => name.endsWith(`${newest!.id}.json`))!), "{");
    assert.deepEqual(await contents(open(), "a.txt"), ["one"]);
    assert.equal(await versions.content(file("a.txt"), `..${path.sep}..${path.sep}x`), undefined);
  });
});

test("LimitsAreConfigured: those set apply, the others keep their defaults, the wrong ones are refused", async () => {
  const load = async (versions: unknown) => {
    const config = path.join(root, "config.json");
    await fs.writeFile(config, JSON.stringify({ cwd: project, versions }));
    return loadConfig(root, { config }, {}, { quiet: true }).versions;
  };
  assert.deepEqual(await load(undefined), DEFAULT_VERSIONS);
  assert.equal(DEFAULT_VERSIONS.maxTotalBytes, 500 * 1024 * 1024);
  assert.deepEqual(await load({ maxTotalBytes: 1000, maxAgeDays: 7 }), { ...DEFAULT_VERSIONS, maxTotalBytes: 1000, maxAgeDays: 7 });
  assert.equal((await load({ enabled: false })).enabled, false);
  for (const wrong of [{ maxTotalBytes: 0 }, { maxPerFile: 1.5 }, { maxAgeDays: "7" }, { enabled: "no" }, { maxTotalMb: 5 }]) {
    await assert.rejects(load(wrong), /versions\./, JSON.stringify(wrong));
  }
});

test("a call says which file it writes, which it reads, or that it may change any", () => {
  assert.deepEqual(filesOfCall("write", { path: "a" }), { writes: "a" });
  assert.deepEqual(filesOfCall("docx_update", { path: "a.docx", output_path: "b.docx" }), { writes: "b.docx", reads: "a.docx" });
  assert.deepEqual(filesOfCall("pptx_update", { path: "a.pptx", overwrite: true }), { writes: "a.pptx" });
  assert.deepEqual(filesOfCall("read", { path: "a" }), { reads: "a" });
  assert.deepEqual(filesOfCall("ls", {}), {});
  for (const tool of ["bash", "powershell", "mcp_server_convert"]) assert.equal(filesOfCall(tool, { path: "a" }), undefined, tool);
});

test("a call that touches no file is not held while its project is looked up", async () => {
  let lookedUp = 0;
  let onCall: ((event: object, ctx: object) => unknown) | undefined;
  createFileVersionHooks(open(), () => {
    lookedUp += 1;
    return project;
  })({ on: (name: string, handler: typeof onCall) => void (name === "tool_call" && (onCall = handler)) } as never);
  await onCall!({ toolName: "tool_search", toolCallId: "1", input: { query: "x" } }, { cwd: project });
  assert.equal(lookedUp, 0);
  await onCall!({ toolName: "write", toolCallId: "2", input: { path: "a.txt" } }, { cwd: project });
  assert.equal(lookedUp, 1);
});

test("a file is shown once it is followed: a command run on seeing it finds it on the list", async () => {
  await fs.writeFile(file("a.txt"), "one");
  const versions = open();
  const follow = versions.follow.bind(versions);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const reached = new Promise<void>((resolve) => {
    versions.follow = async (...args) => {
      resolve();
      await held;
      await follow(...args);
    };
  });
  const sent: { type: string }[] = [];
  const handlers = createFileBrowserMessageHandlers({
    send: (_socket: unknown, message: { type: string }) => void sent.push(message),
    versions,
    structuredExchangeMaxBytes: () => 1_000_000,
  } as never);
  handlers.handle({ browserRoot: project } as never, {} as never, { type: "read_file", path: "a.txt", requestId: "r1" });
  await reached;
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(sent, []);
  release();
  for (let tries = 0; tries < 200 && sent.length === 0; tries++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(sent.map(({ type }) => type), ["file_content"]);
  assert.deepEqual(await versions.followed(project), [file("a.txt")]);
});

test("a file that could not be put on the list is put there the next time", async () => {
  await fs.writeFile(file("a.txt"), "one");
  const versions = open();
  await fs.mkdir(store, { recursive: true });
  await fs.writeFile(path.join(store, "followed"), "in the way");
  await assert.rejects(versions.follow(project, file("a.txt")));
  await fs.rm(path.join(store, "followed"));
  await versions.follow(project, file("a.txt"));
  assert.deepEqual(await versions.followed(project), [file("a.txt")]);
});
