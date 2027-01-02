/** What `build-exe` puts beside an executable so that it does what the npm package does. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { requirePackage, setBesideDir } from "@pi-outpost/office/beside.ts";
import { installedCompanions, placeCompanions } from "../src/exeCompanions.ts";

function within(run: (base: string) => void): void {
  const base = mkdtempSync(path.join(tmpdir(), "companions-"));
  try {
    run(base);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

/** Write a package under `modules`, whose entry says its own version. */
function install(modules: string, name: string, manifest: Record<string, unknown> = {}, files: string[] = []): void {
  const dir = path.join(modules, "node_modules", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name, version: "1", main: "index.js", ...manifest }));
  writeFileSync(path.join(dir, "index.js"), `module.exports = ${JSON.stringify(manifest.version ?? "1")};`);
  for (const file of files) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), file);
  }
}

const HERE = `${process.platform}-${process.arch}`;

/** An installed pi-outpost: its bundle's folder, and what npm puts around it. */
function installation(base: string): string {
  const dist = path.join(base, "dist");
  for (const file of ["skills/one/SKILL.md", "bench-tasks/a/task.json", "voice/worker.mjs", "mermaid-worker.mjs"]) {
    mkdirSync(path.dirname(path.join(dist, file)), { recursive: true });
    writeFileSync(path.join(dist, file), file);
  }
  for (const name of ["@napi-rs/canvas", "@resvg/resvg-js"]) {
    install(base, name, { optionalDependencies: { [`${name}-here`]: "1", [`${name}-elsewhere`]: "1" } });
    install(base, `${name}-here`);
  }
  install(base, "node-pty", {}, [`prebuilds/${HERE}/pty.node`, `prebuilds/${HERE}/pty.pdb`, "prebuilds/other-cpu/pty.node", "lib/index.js", "src/pty.cc"]);
  // Two versions of one package: npm nests the one that lost the top.
  install(base, "jsdom", { dependencies: { shared: "1", direct: "1" } });
  install(base, "shared", { version: "top" });
  install(base, "direct", { dependencies: { shared: "2" } });
  install(path.join(base, "node_modules", "direct"), "shared", { version: "nested" });
  return dist;
}

// openlore: scenario=ABuiltExecutableHasWhatThePackageHas spec=standalone-executable
test("ABuiltExecutableHasWhatThePackageHas: files, packages and their dependencies are copied where the executable looks", () =>
  within((base) => {
    const sources = installedCompanions(installation(base));
    assert.deepEqual(sources.missing, []);
    // A project of the user's, with folders of the same names.
    const project = path.join(base, "elsewhere");
    mkdirSync(path.join(project, "skills"), { recursive: true });
    writeFileSync(path.join(project, "skills", "theirs.md"), "theirs");
    const out = path.join(project, "pi-outpost-files");
    const lines: string[] = [];
    placeCompanions(path.join(project, "pi-outpost.exe"), { sources, force: true, log: (line) => lines.push(line) });
    assert.equal(readFileSync(path.join(project, "skills", "theirs.md"), "utf8"), "theirs", "the user's own folder is left alone");
    for (const file of ["skills/one/SKILL.md", "bench-tasks/a/task.json", "voice/worker.mjs", "mermaid-worker.mjs"]) assert.equal(readFileSync(path.join(out, file), "utf8"), file);
    const modules = path.join(out, "node_modules");
    for (const name of ["@napi-rs/canvas-here", "@resvg/resvg-js-here", "jsdom", "direct"]) assert.ok(existsSync(path.join(modules, name, "package.json")), name);
    // Each dependent still resolves the version it was installed with.
    assert.equal(createRequire(path.join(modules, "jsdom", "index.js"))("shared"), "top");
    assert.equal(createRequire(path.join(modules, "direct", "index.js"))("shared"), "nested");
    // node-pty for this machine only, without its debugging symbols and sources.
    assert.ok(existsSync(path.join(modules, "node-pty", "prebuilds", HERE, "pty.node")));
    for (const left of [`prebuilds/${HERE}/pty.pdb`, "prebuilds/other-cpu", "src"]) assert.equal(existsSync(path.join(modules, "node-pty", left)), false, left);
    assert.equal(lines.length, 1, lines.join("\n"));
  }));

// openlore: scenario=WhatIsNotInstalledIsSaid spec=standalone-executable
test("WhatIsNotInstalledIsSaid: each absence names what the executable will not do, and the rest is placed", () =>
  within((base) => {
    const dist = installation(base);
    rmSync(path.join(dist, "skills"), { recursive: true });
    rmSync(path.join(base, "node_modules", "node-pty"), { recursive: true });
    rmSync(path.join(base, "node_modules", "@napi-rs", "canvas-here"), { recursive: true });
    const lines: string[] = [];
    const placed = placeCompanions(path.join(base, "out", "pi-outpost.exe"), { sources: installedCompanions(dist), log: (line) => lines.push(line) });
    assert.match(lines.join("\n"), /skills is not installed here: no bundled skills/);
    assert.match(lines.join("\n"), /node-pty is not installed here: no integrated terminal/);
    assert.match(lines.join("\n"), /@napi-rs\/canvas is not installed here: no page or slide pictures/);
    assert.equal(placed.some((file) => file.includes("canvas")), false);
    assert.ok(existsSync(path.join(base, "out", "pi-outpost-files", "node_modules", "jsdom")));
  }));

test("this checkout has every one of them, bar the built Mermaid worker", () => {
  assert.deepEqual(installedCompanions().missing.filter(({ name }) => name !== "mermaid-worker.mjs"), []);
});

// openlore: scenario=TheProjectsModulesNeverRunInTheProgram spec=native-package
test("TheProjectsModulesNeverRunInTheProgram: an executable takes a package from beside it only, never from what its runtime finds", () =>
  within((base) => {
    install(base, "only-beside", { version: "beside" });
    const absent = (id: string) => {
      throw new Error(`Cannot find ${id}`);
    };
    try {
      assert.throws(() => requirePackage("only-beside", absent), /Cannot find only-beside/);
      setBesideDir(base);
      assert.equal(requirePackage("only-beside", absent), "beside");
      // What Bun finds in the directory the program was started from: not even asked.
      assert.equal(requirePackage("only-beside", () => "the project's"), "beside");
      assert.throws(() => requirePackage("nowhere", () => "the project's"), /nowhere/);
      assert.throws(() => requirePackage("nowhere", absent), /nowhere/);
    } finally {
      setBesideDir(undefined);
    }
    assert.equal(requirePackage("only-beside", () => "installed"), "installed");
  }));
