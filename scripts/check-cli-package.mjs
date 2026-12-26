#!/usr/bin/env node
/**
 * Guard against a `pi-outpost` tarball that installs and cannot build an executable.
 *
 * `pi-outpost build-exe` promises one command and no download: the spec says the
 * package "SHALL also carry what building a standalone executable from it requires, so
 * that an installation is sufficient on its own". It reads exactly two artifacts —
 * the inlined bundle and the SEA preparation blob — and neither is covered by any gate
 * that reads the source tree, because both are build outputs.
 *
 * The blob is the one that actually goes missing. It is produced by a separate
 * `build:sea` step, and it used to be copied into the package only if it happened to
 * exist. A publish where that step had not run shipped a package whose fallback path
 * was simply absent — and that fallback is not a legacy nicety: it is what produces a
 * working executable on macOS x64, where `node --build-sea` currently segfaults.
 *
 * Asserted against the tarball rather than the output directory, because `files` in
 * package.json is the other half of the promise and a change there fails the same way.
 *
 * Run after `npm run build --workspace cli`.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const CLI = path.join(ROOT, "cli");

const fail = (message, detail) => {
  console.error(`[check-cli-package] ${message}`);
  if (detail) console.error(`\n${detail}`);
  process.exit(1);
};

/**
 * `npm pack --dry-run --json`, run without a shell on every platform.
 *
 * Windows makes this awkward twice over: the executable is `npm.cmd`, so the bare name
 * resolves to nothing (ENOENT), and since the CVE-2024-27980 fix Node refuses to spawn
 * a `.cmd` at all unless `shell: true` (EINVAL). So npm is invoked the way npm invokes
 * itself: node running npm's own CLI entry point, whose path npm exports as
 * `npm_execpath` to the scripts it runs.
 */
function packedFiles() {
  const cli = process.env.npm_execpath;
  const [command, argv, useShell] = cli
    ? [process.execPath, [cli], false]
    : [process.platform === "win32" ? "npm.cmd" : "npm", [], true];

  const output = execFileSync(command, [...argv, "pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: CLI,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    shell: useShell && process.platform === "win32",
  });
  // Two shapes, because npm changed one: an array of packed packages before npm 11,
  // an object keyed by package name after. Accept both.
  const parsed = JSON.parse(output);
  const packed = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
  if (!Array.isArray(packed?.files)) {
    throw new Error(
      `"npm pack --json" reported no file list (got ${
        Array.isArray(parsed) ? "an empty array" : `keys: ${Object.keys(parsed).join(", ") || "none"}`
      })`,
    );
  }
  return packed.files;
}

const packed = new Set(packedFiles().map((f) => f.path.replace(/\\/g, "/")));

if (!packed.has("CHANGELOG.md")) {
  fail("the tarball is missing CHANGELOG.md — run `npm run build --workspace cli` so agents can read release notes");
}

/** What `build-exe` reads, and why the build is dead without each one. */
const required = [
  ["dist/pi-outpost.sea.mjs", "the inlined bundle every build path starts from"],
  ["dist/sea-prep.blob", "the blob the fallback injects when --build-sea produces something that will not run"],
];

const missing = required.filter(([relative]) => !packed.has(relative));
if (missing.length > 0) {
  fail(
    "the tarball is missing what `pi-outpost build-exe` reads:",
    missing.map(([relative, why]) => `  ${relative} — ${why}`).join("\n") +
      `\n\nRun \`npm run build:sea --workspace server\` and \`npm run build --workspace cli\`, then re-check.` +
      `\nPublished as-is, \`npx pi-outpost build-exe\` fails on a fresh install.`,
  );
}

/**
 * pdf.js's own files. The bundle carries pdf.js, but pdfjs-dist is not installed with the
 * package, so these travel in dist/pdfjs (cli/scripts/build.mjs) and are found there by
 * pdfjsAssetDirs(). Published without them, a scan's JBIG2 or JPEG 2000 text never
 * decodes — OCR reads a blank page — and nothing in a checkout notices, because there
 * pdfjs-dist resolves from node_modules.
 */
const pdfjsFiles = [
  ["dist/pdfjs/wasm/jbig2.wasm", "decodes JBIG2, the encoding of a scanned page's text"],
  ["dist/pdfjs/wasm/openjpeg.wasm", "decodes JPEG 2000"],
  ["dist/pdfjs/cmaps/UniJIS-UTF16-H.bcmap", "the cMaps CJK text is read with"],
  ["dist/pdfjs/standard_fonts/LiberationSans-Regular.ttf", "the standard fonts a PDF names without embedding"],
  ["dist/pdfjs/LICENSE", "pdf.js's licence, beside the files it covers"],
];
/** `pi-outpost bench` without its tasks has nothing to run: `bench list` would say so at once. */
if (!packed.has("dist/bench-tasks/c1-mail-total/task.json")) {
  fail("the tarball is missing dist/bench-tasks/ — run `npm run build --workspace cli` so `pi-outpost bench` has its tasks");
}

const missingPdfjs = pdfjsFiles.filter(([relative]) => !packed.has(relative));
if (missingPdfjs.length > 0) {
  fail(
    "the tarball is missing pdf.js's files:",
    missingPdfjs.map(([relative, why]) => `  ${relative} — ${why}`).join("\n") +
      `\n\nRun \`npm run build --workspace cli\`, then re-check.`,
  );
}

/**
 * What a producer built elsewhere reads, and why the package is not a contract without it.
 *
 * The schema is inlined in the bundle, so validation works whether or not these ship —
 * which is exactly why their absence is invisible here and total for the producer: they
 * would have a validator that judges their document and nothing that says what to send.
 * Both versions ship, because version 1 remains supported and a producer targeting it
 * must keep finding it.
 */
const contract = [
  ["dist/contract/schemas/structured-exchange-1.json", "the version 1 contract, still supported"],
  ["dist/contract/schemas/structured-exchange-2.json", "the enriched contract"],
  ["dist/contract/schemas/structured-exchange-3.json", "the enriched contract with timelines"],
  ["dist/contract/schemas/structured-exchange-profile-1.json", "the profile format a project declares its data model in"],
  ["dist/contract/schemas/structured-exchange-profile-registry-1.json", "the registry a project lists its profiles in"],
  ["dist/contract/schemas/structured-exchange-profile-registry-2.json", "the registry with the project's kind colours"],
  ["dist/contract/schemas/structured-exchange-rules-1.json", "the rules a project reviews its specifications against"],
  ["dist/contract/conformance/index.json", "the conformance suite's manifest — the executable half of the contract"],
  ["dist/contract/validate-structured-exchange.mjs", "the reference validator, runnable without a checkout"],
  ["dist/contract/structured-exchange-project-setup.md", "how to write a project's profiles and rules, which the README links to"],
];

const absent = contract.filter(([relative]) => !packed.has(relative));
if (absent.length > 0) {
  fail(
    "the tarball is missing what a producer needs to write against the contract:",
    absent.map(([relative, why]) => `  ${relative} — ${why}`).join("\n") +
      `\n\nRun \`npm run build --workspace cli\`, then re-check.` +
      `\nPublished as-is, the package validates a producer's document and cannot tell them what shape it should have.`,
  );
}

/**
 * What the RPC runtime loads into its child. The server refuses to start an RPC child
 * without it, and nothing that reads the source tree notices it is missing: a checkout
 * falls back to the TypeScript source beside rpcResourceArgs.ts, which a package lacks.
 */
const runtime = [
  ["dist/pi-outpost-app-relay.mjs", "the extension that carries extension apps out of that child"],
  ["dist/pi-outpost-tools.mjs", "the tools extension an `agentRuntime.mode: \"rpc\"` child is started with"],
  ["dist/voice/worker.mjs", "the process dictation runs the speech engine in"],
  ["dist/voice/package.json", "what `voice install` installs"],
  ["dist/voice/package-lock.json", "the exact versions and hashes `voice install` installs"],
  ["dist/mermaid-worker.mjs", "the worker docx_create and docx_update draw Mermaid diagrams in; without it they write the source"],
];

const unshipped = runtime.filter(([relative]) => !packed.has(relative));
if (unshipped.length > 0) {
  fail(
    "the tarball is missing what the RPC runtime loads:",
    unshipped.map(([relative, why]) => `  ${relative} — ${why}`).join("\n") +
      `\n\nRun \`npm run build --workspace cli\`, then re-check.` +
      `\nPublished as-is, every RPC configuration refuses to start.`,
  );
}

console.log(
  `[check-cli-package] ok — the tarball carries ${required.length} build inputs, ${contract.length} contract files, ${runtime.length} runtime extension and pdf.js's decoders, cMaps and fonts`,
);
