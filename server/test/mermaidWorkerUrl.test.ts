/**
 * Where the server finds Mermaid's worker: beside the bundle when it was bundled, the office
 * package's own module when run from source, and the latter too when the module is not a file.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { defaultMermaidWorkerUrl } from "@pi-outpost/office/mermaidRender.ts";
import { serverMermaidRenderer, workerUrl } from "../src/mermaid.ts";

describe("the Mermaid worker's URL", () => {
  test("a bundle with mermaid-worker.mjs beside it uses that file", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mermaid-bundle-"));
    try {
      writeFileSync(path.join(dir, "mermaid-worker.mjs"), "");
      const bundle = pathToFileURL(path.join(dir, "pi-outpost.mjs")).href;
      assert.equal(workerUrl(bundle).href, pathToFileURL(path.join(dir, "mermaid-worker.mjs")).href);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("run from source, or from a module that is not a file, it is the office package's worker", () => {
    assert.equal(workerUrl().href, defaultMermaidWorkerUrl().href);
    // An executable's own module URL: not a file, nothing beside it.
    assert.equal(workerUrl("node:sea-main").href, defaultMermaidWorkerUrl().href);
    assert.equal(workerUrl("not a url").href, defaultMermaidWorkerUrl().href);
  });

  test("in an executable, it is the file beside the executable, there or not", () => {
    const beside = path.resolve("somewhere");
    assert.equal(workerUrl("node:sea-main", beside).href, pathToFileURL(path.join(beside, "mermaid-worker.mjs")).href);
  });

  test("the renderer is made once and shared", () => {
    assert.equal(serverMermaidRenderer(), serverMermaidRenderer());
  });
});
