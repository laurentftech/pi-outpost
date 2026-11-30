/**
 * The provider stack probe: off by default, and when on, it reads the stack the
 * provider's catch is about to drop.
 *
 * The end-to-end case runs in a child process, because `--import` is the only slot early
 * enough to register a load hook — the module graph is loaded before any of the parent's
 * code evaluates. A fake module carrying pi-ai's exact catch line stands in for the SDK:
 * asserting against the real one would make this test a hostage to which provider file
 * the SDK happens to ship, and the line is the contract the hook matches on.
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { test } from "node:test";
import { isEnabled } from "../src/providerStackHook.mjs";

const run = promisify(execFile);

/**
 * A `file://` URL, never a path — for both `--import` and the dynamic import below.
 *
 * On Windows a bare absolute path reaches the ESM loader as a URL whose scheme is the
 * drive letter: `D:\a\…` is protocol `d:`, and the loader refuses it with
 * ERR_UNSUPPORTED_ESM_URL_SCHEME. `fileURLToPath` was the wrong direction here — these
 * two values are consumed as module specifiers, not as filesystem paths.
 */
const HOOK = new URL("../src/providerStackHook.mjs", import.meta.url).href;

/** pi-ai's catch, reduced to the line the hook matches and a recursion to fall into. */
const FAKE_PROVIDER = `
const formatProviderError = (error) => String(error && error.message);
const normalizeProviderError = (error) => error;
export function stream() {
  const output = {};
  try {
    const recurse = () => recurse();
    recurse();
  } catch (error) {
    output.errorMessage = formatProviderError(normalizeProviderError(error));
  }
  return output;
}
`;

/** A provider module in a temp directory, plus the one-liner that drives it. */
async function fakeProvider() {
  const dir = await mkdtemp(path.join(tmpdir(), "pi-stack-"));
  // path.join, never a "/" template: this suite runs on Windows too.
  const module = path.join(dir, "openai-completions.js");
  await writeFile(module, FAKE_PROVIDER);
  return { dir, module };
}

/**
 * Drives the fake provider and prints both halves of what the probe produces: the
 * message the catch kept, and the diagnostic it now attaches to the assistant message.
 */
const driver = (module) =>
  `import(${JSON.stringify(pathToFileURL(module).href)}).then((m) => { const out = m.stream();` +
  ` console.log("message: " + out.errorMessage);` +
  ` console.log("diagnostics: " + JSON.stringify(out.diagnostics ?? null)); })`;

test("every specifier this test hands Node is a file URL, not a path", async () => {
  // A Linux-visible guard on a Windows-only fault. Here `/tmp/x.js` is a perfectly good
  // module specifier, so nothing in this suite would notice the regression; on Windows
  // `D:\a\x.js` is read as protocol `d:` and the loader refuses it. Asserted on the
  // values rather than on behaviour, since the behaviour is correct on this platform.
  const { module } = await fakeProvider();
  assert.ok(HOOK.startsWith("file://"), `the --import specifier is a URL: ${HOOK}`);
  assert.match(driver(module), /import\("file:\/\//, "and so is the one the child imports");
});

test("the flag decides, and only a value meaning yes turns it on", () => {
  for (const off of [undefined, "", "   ", "0", "false", "no", "off", "FALSE"]) {
    assert.equal(isEnabled(off), false, `${JSON.stringify(off)} does not arm the probe`);
  }
  for (const on of ["1", "true", "yes", "on", "please"]) {
    assert.equal(isEnabled(on), true, `${JSON.stringify(on)} arms it`);
  }
});

test("off by default: the module is imported and nothing is rewritten", async () => {
  const { module } = await fakeProvider();
  const { stdout, stderr } = await run(
    process.execPath,
    ["--import", HOOK, "-e", driver(module)],
    { env: { ...process.env, PI_OUTPOST_PROVIDER_STACK: "" } },
  );
  assert.match(stdout, /message: Maximum call stack size exceeded/, "the turn still fails the way it did");
  assert.match(stdout, /diagnostics: null/, "and carries no diagnostic it did not ask for");
  assert.doesNotMatch(stderr, /provider stack/, "no probe, no output");
  assert.doesNotMatch(stderr, /probe armed on /, "and nothing was rewritten");
});

test("armed: the stack the catch was about to drop reaches stderr and the message", async () => {
  const { module } = await fakeProvider();
  const { stdout, stderr } = await run(
    process.execPath,
    ["--import", HOOK, "-e", driver(module)],
    { env: { ...process.env, PI_OUTPOST_PROVIDER_STACK: "1" } },
  );

  // The observed behaviour is unchanged: the probe reads, it does not intervene.
  assert.match(stdout, /message: Maximum call stack size exceeded/, "the turn fails exactly as before");

  assert.match(stderr, /provider stack probe armed on .*openai-completions\.js/, "it found the catch and said so");
  assert.match(stderr, /\[pi-outpost\] provider stack:/, "and printed a stack when the overflow came");
  assert.match(stderr, /RangeError: Maximum call stack size exceeded/, "a real one, with its error line");

  // The point of raising stackTraceLimit: ten frames of a recursion say only that
  // something repeated. The repeated frame, many times over, is the answer.
  const frames = stderr.split("\n").filter((line) => line.trim().startsWith("at "));
  assert.ok(frames.length > 50, `a deep trace, not V8's default ten (got ${frames.length})`);
  assert.ok(
    frames.filter((line) => line.includes("recurse")).length > 50,
    "and it names the function that recursed, which is what a real diagnosis reads",
  );

  // The durable half: the same stack, attached to the assistant message the way
  // pi-messages and openai-codex-responses attach theirs, so `censusOfTurn` records it
  // verbatim into turn-failures.jsonl instead of it living only in a terminal.
  const line = stdout.split("\n").find((l) => l.startsWith("diagnostics: "));
  assert.ok(line, "the driver reported the message's diagnostics");
  const diagnostics = JSON.parse(line.slice("diagnostics: ".length));
  assert.equal(diagnostics?.length, 1, "exactly one diagnostic, not a pile of them");
  const [diagnostic] = diagnostics;
  assert.equal(diagnostic.type, "provider_transport_failure", "the type the SDK's own helper uses");
  assert.equal(diagnostic.details.source, "pi-outpost provider stack probe", "and it says who attached it");
  assert.match(diagnostic.error.message, /Maximum call stack size exceeded/);
  assert.match(diagnostic.error.stack, /RangeError: Maximum call stack size exceeded/);
  assert.ok(
    diagnostic.error.stack.split("\n").filter((l) => l.includes("recurse")).length > 50,
    "carrying the same deep trace, not a truncated copy",
  );
  assert.ok(Number.isFinite(diagnostic.timestamp), "and a timestamp, as the helper produces");
});

test("a catch the hook does not recognise arms nothing, and says nothing false", async () => {
  const { dir } = await fakeProvider();
  // The same shape with the assignment rewritten — what a future SDK refactor looks like.
  const moved = path.join(dir, "moved.js");
  await writeFile(
    moved,
    `export function stream() {
       const output = {};
       try { const recurse = () => recurse(); recurse(); }
       catch (error) { output.errorMessage = String(error && error.message); }
       return output;
     }`,
  );
  const { stdout, stderr } = await run(
    process.execPath,
    ["--import", HOOK, "-e", driver(moved)],
    { env: { ...process.env, PI_OUTPOST_PROVIDER_STACK: "1" } },
  );
  assert.match(stdout, /message: Maximum call stack size exceeded/, "the module still runs");
  assert.match(stdout, /diagnostics: null/, "and no diagnostic is invented for a catch nobody rewrote");
  assert.doesNotMatch(stderr, /probe armed on /, "nothing claims to have been armed");
  assert.match(stderr, /the SDK's catch has moved/, "and the startup line already warned this could happen");
});

// The same rewrite, driven in this process: the child-process tests above show the end
// result, these show each decision `load` makes, one input at a time.
test("the rewrite leaves a module without the catch, or without a source, as it was", async () => {
  const { load } = await import("../src/providerStackRewrite.mjs");
  const plain = { format: "module", source: "export const answer = 42;" };
  assert.equal(await load("file:///plain.js", {}, async () => plain), plain, "no catch: the very result it was given");
  for (const source of [undefined, null]) {
    const builtin = { format: "builtin", source };
    assert.equal(await load("node:fs", {}, async () => builtin), builtin, `a ${String(source)} source is passed through`);
  }
});

test("the rewrite prepends the probe to the catch, keeps the assignment, and announces the module once", async () => {
  const { initialize, load } = await import("../src/providerStackRewrite.mjs");
  const announced = [];
  initialize({ postMessage: (url) => announced.push(url) });
  const needle = "output.errorMessage = formatProviderError(normalizeProviderError(error));";
  const source = Buffer.from(`try { run(); } catch (error) { ${needle} }`);
  const result = await load("file:///provider.js", { format: "module" }, async (url, context) => ({ format: context.format, source }));
  assert.deepEqual(announced, ["file:///provider.js"]);
  assert.equal(result.format, "module");
  assert.match(result.source, /provider_transport_failure[\s\S]*output\.errorMessage = formatProviderError\(normalizeProviderError\(error\)\);/);
  assert.equal(result.source.split(needle).length, 2, "the assignment still runs, once");
});

test("arming is a no-op when the flag says no, and raises the stack limit and registers when it says yes", async () => {
  const { armProviderStackProbe, STACK_TRACE_LIMIT } = await import("../src/providerStackHook.mjs");
  assert.equal(armProviderStackProbe({ PI_OUTPOST_PROVIDER_STACK: "0" }), undefined);
  const limit = Error.stackTraceLimit;
  const errors = [];
  const error = console.error;
  console.error = (...args) => errors.push(args.join(" "));
  try {
    const port = armProviderStackProbe({ PI_OUTPOST_PROVIDER_STACK: "1" });
    assert.ok(port, "the announcements' port");
    assert.equal(Error.stackTraceLimit, STACK_TRACE_LIMIT);
    port.emit("message", "file:///provider.js");
    port.close();
  } finally {
    console.error = error;
    Error.stackTraceLimit = limit;
  }
  assert.match(errors[0], /provider stack probe on \(PI_OUTPOST_PROVIDER_STACK\)/);
  assert.match(errors[1], /provider stack probe armed on file:\/\/\/provider\.js/);
});
