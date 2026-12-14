/** The agent's `find` where fd is missing: the same tool, the same answers (src/findFiles.ts). */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, afterEach, before, describe, test } from "node:test";
import { promisify } from "node:util";
import { createFindToolDefinition, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { createFindTool, FD_MISSING, findFiles, forgetFdMissing } from "../src/findFiles.ts";
import { createSandboxedTools } from "../src/sandbox.ts";

const run = promisify(execFile);
const hasFd = await run("fd", ["--version"]).then(() => true, () => false);

async function answer(tool: ToolDefinition, params: object, signal?: AbortSignal): Promise<string[]> {
  const result = (await tool.execute("t", params as never, signal, undefined, undefined as never)) as { content: { text: string }[] };
  return result.content[0]!.text.split("\n").filter(Boolean);
}

describe("find without fd", () => {
  let root: string;
  let empty: string;
  const saved = { path: process.env.PATH, agentDir: process.env.PI_CODING_AGENT_DIR, offline: process.env.PI_OFFLINE };

  before(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "pi-outpost-find-")));
    empty = await fs.mkdtemp(path.join(os.tmpdir(), "pi-outpost-noagent-"));
    const files = [
      "README.md", "src/App.ts", "src/app.test.ts", "src/deep/Util.ts", "src/deep/data.json", "pkg/src/b.ts", ".github/ci.yml", "a+b.ts",
      "dist/out.ts", "logs/today.log", "logs/keep.log", "src/generated/x.ts", "node_modules/lib/index.ts", "inner/dist/kept.ts", "inner/secret.ts",
    ];
    for (const file of files) {
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.writeFile(path.join(root, file), "");
    }
    await fs.writeFile(path.join(root, ".gitignore"), "dist/\n*.log\n!keep.log\nnode_modules\n");
    await fs.writeFile(path.join(root, "src", ".gitignore"), "/generated\n");
    await fs.writeFile(path.join(root, "inner", ".gitignore"), "secret.ts\n");
    // Two repositories, one inside the other: the outer one's rules stop at the inner one's door.
    for (const dir of [root, path.join(root, "inner")]) {
      await fs.mkdir(path.join(dir, ".git"));
      await fs.writeFile(path.join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");
    }
  });
  afterEach(() => {
    forgetFdMissing();
    process.env.PATH = saved.path;
    for (const [name, value] of [["PI_CODING_AGENT_DIR", saved.agentDir], ["PI_OFFLINE", saved.offline]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  after(async () => {
    for (const dir of [root, empty]) await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  /** A machine without fd that cannot download it. */
  const airGapped = () => {
    process.env.PATH = empty;
    process.env.PI_CODING_AGENT_DIR = empty;
    process.env.PI_OFFLINE = "1";
  };

  const CASES: [pattern: string, where: string | undefined, expected: string[]][] = [
    ["*.ts", undefined, ["a+b.ts", "inner/dist/kept.ts", "pkg/src/b.ts", "src/App.ts", "src/app.test.ts", "src/deep/Util.ts"]],
    ["app.ts", undefined, ["src/App.ts"]],
    ["App*", undefined, ["src/App.ts"]],
    ["src/*.ts", undefined, ["src/App.ts", "src/app.test.ts"]],
    ["./src/*.ts", undefined, ["src/App.ts", "src/app.test.ts"]],
    ["**/src/*.ts", undefined, ["pkg/src/b.ts", "src/App.ts", "src/app.test.ts"]],
    ["src/**", undefined, ["src/.gitignore", "src/App.ts", "src/app.test.ts", "src/deep/", "src/deep/Util.ts", "src/deep/data.json"]],
    ["*.log", undefined, ["logs/keep.log"]],
    ["*.yml", undefined, [".github/ci.yml"]],
    ["deep", undefined, ["src/deep/"]],
    ["*.{json,md}", undefined, ["README.md", "src/deep/data.json"]],
    ["*.ts", "src", ["App.ts", "app.test.ts", "deep/Util.ts"]],
    ["nothing-such", undefined, ["No files found matching pattern"]],
  ];

  // openlore: scenario=FindWorksWithoutFd spec=file
  test("FindWorksWithoutFd: on a machine with no fd and no network, the sandbox's find answers as fd would", async () => {
    airGapped();
    // What it was like: pi's own tool fails, with the very words the fallback waits for.
    await assert.rejects(answer(createFindToolDefinition(root) as ToolDefinition, { pattern: "*.ts" }), { message: FD_MISSING });
    const tools = await createSandboxedTools({ root, allowWrite: false, allowBash: false, readExceptions: [] } as never);
    const find = tools.find((tool) => tool.name === "find")!;
    for (const [pattern, where, expected] of CASES) {
      assert.deepEqual((await answer(find, { pattern, ...(where ? { path: where } : {}) })).sort(), [...expected].sort(), `${pattern} in ${where ?? "."}`);
    }
    await assert.rejects(answer(find, { pattern: "*", path: ".." }), /outside the sandbox/);
    await assert.rejects(answer(find, { pattern: "*", path: "absent" }), /Path not found/);
    const limited = await answer(find, { pattern: "*.ts", limit: 2 });
    assert.equal(limited.filter((line) => line.endsWith(".ts")).length, 2);
    assert.match(limited.at(-1)!, /2 results limit reached/);
  });

  test("FindWorksWithoutFd: the cases above are fd's own answers", async (t) => {
    if (!hasFd) return t.skip("no fd on this machine");
    const find = createFindToolDefinition(root) as ToolDefinition;
    for (const [pattern, where, expected] of CASES) {
      // fd --hidden also lists .git, which a replacement for it is asked to leave out.
      const said = (await answer(find, { pattern, ...(where ? { path: where } : {}) })).filter((line) => !/(^|\/)\.git\//.test(line));
      assert.deepEqual(said.sort(), [...expected].sort(), `${pattern} in ${where ?? "."}`);
    }
  });

  test("FindWorksWithoutFd: fd is asked for once, then left alone; any other failure is passed on", async () => {
    airGapped();
    const find = createFindTool(root);
    await answer(find, { pattern: "*.md" });
    // With fd "back", the tool does not look for it again: each look could be a download that times out.
    process.env.PATH = saved.path;
    assert.deepEqual(await answer(find, { pattern: "*.md" }), ["README.md"]);
    await assert.rejects(answer(find, { pattern: "*" }, AbortSignal.abort()), /aborted/i);
  });

  test("FindWorksWithoutFd: a link is listed, not followed, so a search cannot leave its folder", async (t) => {
    const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "pi-outpost-link-")));
    try {
      await fs.writeFile(path.join(dir, "own.ts"), "");
      try {
        await fs.symlink(root, path.join(dir, "away"), "junction");
      } catch {
        return t.skip("links cannot be made here");
      }
      assert.deepEqual((await findFiles("*.ts", dir, { limit: 10 })).map((file) => path.relative(dir, file)), ["own.ts"]);
      assert.deepEqual((await findFiles("away", dir, { limit: 10 })).map((file) => path.relative(dir, file)), ["away"]);
    } finally {
      await fs.rm(path.join(dir, "away"), { force: true });
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
