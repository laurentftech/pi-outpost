/**
 * The token a server generates when none is configured (`auth` › OptionalSharedToken).
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { GENERATED_TOKEN_FILE, generatedToken } from "../src/serverToken.ts";

const run = promisify(execFile);
const dirs: string[] = [];
const fresh = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "outpost-token-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("generated token", () => {
  test("NoTokenConfigured: made once, kept in the agent directory, the same on the next start", () => {
    const agentDir = path.join(fresh(), "agent");
    const first = generatedToken(agentDir);
    assert.match(first, /^[0-9a-f]{64}$/);
    assert.equal(readFileSync(path.join(agentDir, GENERATED_TOKEN_FILE), "utf8").trim(), first);
    assert.equal(generatedToken(agentDir), first);
    if (process.platform !== "win32") assert.equal(statSync(path.join(agentDir, GENERATED_TOKEN_FILE)).mode & 0o777, 0o600);
  });

  test("servers starting together agree on one token", async () => {
    const agentDir = fresh();
    const module = pathToFileURL(fileURLToPath(new URL("../src/serverToken.ts", import.meta.url))).href;
    const script = `const { generatedToken } = await import(${JSON.stringify(module)}); process.stdout.write(generatedToken(${JSON.stringify(agentDir)}));`;
    const outputs = await Promise.all(
      Array.from({ length: 6 }, () => run(process.execPath, ["--import", "tsx/esm", "--input-type=module", "-e", script])),
    );
    const tokens = new Set(outputs.map((output) => output.stdout));
    assert.equal(tokens.size, 1);
    assert.equal(readFileSync(path.join(agentDir, GENERATED_TOKEN_FILE), "utf8").trim(), [...tokens][0]);
  });

  test("deleting the file rotates the token", () => {
    const agentDir = fresh();
    const first = generatedToken(agentDir);
    rmSync(path.join(agentDir, GENERATED_TOKEN_FILE));
    assert.notEqual(generatedToken(agentDir), first);
  });

  test("a token file that cannot be read is an error, not a missing token", () => {
    const agentDir = fresh();
    mkdirSync(path.join(agentDir, GENERATED_TOKEN_FILE));
    assert.throws(() => generatedToken(agentDir), (error: NodeJS.ErrnoException) => error.code === "EISDIR");
  });

  // A dangling link reads as no file, yet the name is taken: the publish fails with EEXIST and
  // finds nothing to agree on. Windows needs a privilege to make a symbolic link.
  test("a name taken by something that holds no token is refused, and the draft is removed", { skip: process.platform === "win32" }, () => {
    const agentDir = fresh();
    symlinkSync(path.join(agentDir, "nowhere"), path.join(agentDir, GENERATED_TOKEN_FILE));
    assert.throws(() => generatedToken(agentDir), /exists but holds no token/);
    assert.deepEqual(readdirSync(agentDir), [GENERATED_TOKEN_FILE]);
  });

  test("an empty file is refused, not taken for a token", () => {
    const agentDir = fresh();
    writeFileSync(path.join(agentDir, GENERATED_TOKEN_FILE), "  \n");
    assert.throws(() => generatedToken(agentDir), /holds no token/);
  });
});
