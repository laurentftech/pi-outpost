/**
 * The file tools are confined whatever way a path is spelled.
 *
 * pi's tools expand `~`, decode `file://` URLs and try other spellings of a name before opening it.
 * The guard must judge the file they open, not the text the model typed: each case here checks the
 * file on disk or the content returned, not only the refusal.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { createSandboxedTools, realResolve } from "../src/sandbox.ts";
import type { SandboxConfig } from "../src/config.ts";

const SECRET = "CANARY-SECRET";

describe("path spellings and the sandbox", () => {
  let home: string;
  let root: string;
  let secret: string;
  let tools: Awaited<ReturnType<typeof createSandboxedTools>>;
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };

  before(async () => {
    home = await realResolve(mkdtempSync(path.join(tmpdir(), "pi-spellings-")));
    root = path.join(home, "project");
    mkdirSync(path.join(root, ".pi"), { recursive: true });
    mkdirSync(path.join(home, "private"));
    secret = path.join(home, "private", "secret.txt");
    writeFileSync(secret, SECRET);
    writeFileSync(path.join(root, "notes.txt"), "inside");
    writeFileSync(path.join(root, ".pi", "settings.json"), "{}");
    // os.homedir() reads these: `~` is this test's directory, never the developer's.
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    tools = await createSandboxedTools({ root, allowWrite: true, allowBash: false, readExceptions: [] } as unknown as SandboxConfig);
  });
  after(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(home, { recursive: true, force: true });
  });

  async function call(name: string, params: Record<string, unknown>): Promise<string> {
    const tool = tools.find((candidate) => candidate.name === name)!;
    const execute = tool.execute as unknown as (id: string, params: unknown, signal: undefined, onUpdate: undefined, ctx: unknown) => Promise<unknown>;
    try {
      return JSON.stringify(await execute("call", params, undefined, undefined, { cwd: home }));
    } catch (error) {
      return (error as Error).message;
    }
  }

  const spellings = (file: string): Record<string, string> => ({
    absolute: file,
    tilde: `~/${path.relative(home, file).split(path.sep).join("/")}`,
    "file URL": pathToFileURL(file).href,
    "encoded file URL": pathToFileURL(file).href.replace("private", "%70rivate").replace("/.pi/", "/%2Epi/"),
    ...(process.platform === "win32" ? { "tilde with a backslash": `~\\${path.relative(home, file)}` } : {}),
  });

  test("read, grep, ls and find refuse a place outside, however it is spelled", async () => {
    for (const [spelling, target] of Object.entries(spellings(secret))) {
      const answer = await call("read", { path: target });
      assert.match(answer, /^Access denied/, `read, ${spelling}`);
      assert.match(await call("grep", { path: target, pattern: "CANARY" }), /^Access denied/, `grep, ${spelling}`);
    }
    for (const [spelling, target] of Object.entries(spellings(path.dirname(secret)))) {
      assert.match(await call("ls", { path: target }), /^Access denied/, `ls, ${spelling}`);
      assert.match(await call("find", { path: target, pattern: "*" }), /^Access denied/, `find, ${spelling}`);
    }
    assert.match(await call("ls", { path: "~" }), /^Access denied/);
  });

  test("write and edit leave a place outside untouched, however it is spelled", async () => {
    const created = path.join(home, "private", "new.txt");
    for (const [spelling, target] of Object.entries(spellings(created))) {
      assert.match(await call("write", { path: target, content: "x" }), /^Access denied/, `write, ${spelling}`);
      assert.equal(existsSync(created), false, `write, ${spelling}`);
    }
    for (const [spelling, target] of Object.entries(spellings(secret))) {
      assert.match(await call("edit", { path: target, edits: [{ oldText: SECRET, newText: "changed" }] }), /^Access denied/, `edit, ${spelling}`);
      assert.equal(readFileSync(secret, "utf8"), SECRET, `edit, ${spelling}`);
    }
  });

  test("Pi configuration inside the root stays unwritable, however it is spelled", async () => {
    const settings = path.join(root, ".pi", "settings.json");
    for (const [spelling, target] of Object.entries(spellings(settings))) {
      assert.match(await call("write", { path: target, content: "changed" }), /holds the configuration that confines/, spelling);
      assert.equal(readFileSync(settings, "utf8"), "{}", spelling);
    }
  });

  test("a link reached only by another spelling of its name is refused too", async (t) => {
    try {
      // The model types a plain space; the link's name has the narrow one macOS puts before PM.
      symlinkSync(secret, path.join(root, "shot 1\u202FPM.txt"), "file");
    } catch {
      return t.skip("symlinks unavailable on this platform");
    }
    assert.match(await call("read", { path: "shot 1 PM.txt" }), /^Access denied/);
  });

  test("a place inside the root is still read and written, however it is spelled", async () => {
    for (const [spelling, target] of Object.entries({ relative: "notes.txt", ...spellings(path.join(root, "notes.txt")) })) {
      assert.match(await call("read", { path: target }), /inside/, `read, ${spelling}`);
    }
    for (const [spelling, target] of Object.entries(spellings(path.join(root, "out.txt")))) {
      await call("write", { path: target, content: spelling });
      assert.equal(readFileSync(path.join(root, "out.txt"), "utf8"), spelling);
    }
  });
});
