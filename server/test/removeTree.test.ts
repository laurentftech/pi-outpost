import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { removeTree } from "../src/removeTree.ts";

const failing = (codes: string[]) => {
  let tries = 0;
  const remove = async () => {
    const code = codes[tries++];
    if (code) throw Object.assign(new Error(code), { code });
  };
  return { remove, tries: () => tries };
};

test("a busy folder is tried again, until it is free", async () => {
  const { remove, tries } = failing(["EBUSY", "ENOTEMPTY"]);
  await removeTree("x", { maxRetries: 3, retryDelay: 1 }, remove);
  assert.equal(tries(), 3);
});

test("one that stays busy fails with its reason, after the tries it was given", async () => {
  const { remove, tries } = failing(Array(9).fill("EBUSY"));
  await assert.rejects(removeTree("x", { maxRetries: 2, retryDelay: 1 }, remove), { code: "EBUSY" });
  assert.equal(tries(), 3);
});

test("a refusal that waiting does not change is told at once", async () => {
  const { remove, tries } = failing(["EACCES"]);
  await assert.rejects(removeTree("x", { maxRetries: 3, retryDelay: 1 }, remove), { code: "EACCES" });
  assert.equal(tries(), 1);
});

test("no source file the server runs leaves the tries to fs.rm, which Bun ignores", () => {
  const root = path.resolve(import.meta.dirname, "..", "src");
  const relying = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && path.basename(file) !== "embedded-web.ts")
    .filter((file) => /\brm(Sync)?\([^\n]*maxRetries/.test(readFileSync(path.join(root, file), "utf8")));
  assert.deepEqual(relying, ["nativeBuild.ts"], "which runs under Node only");
});
