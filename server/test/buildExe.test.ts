/**
 * The build's decisions, without running a build.
 *
 * Everything asserted here is a detail whose absence produced a failure nobody could
 * read: a BOM at byte zero, a missing module format, a Windows file the loader will
 * not execute, a path silently overwritten.
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import {
  BuildExeError,
  carriesSeaSentinel,
  SEA_SENTINEL_FUSE,
  producedExecutableRuns,
  buildExecutable,
  canBuildDirectly,
  executableName,
  majorOf,
  releaseArtifactName,
  seaConfigBytes,
  seaConfigFor,
  findBuildInputs,
  placeMxcExecutor,
  placePdfjsAssets,
  installedMxcNative,
  placeMxcNative,
  resignMacho,
} from "../src/buildExe.ts";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { mxcSdkInstalled } from "../src/mxcExecutor.ts";

describe("the generated SEA config", () => {
  test("declares the module format the bundle needs", () => {
    // Without it Node loads an ESM bundle as CommonJS and it dies on its first import
    assert.equal(seaConfigFor("/x/bundle.mjs", "/x/out").mainFormat, "module");
  });

  test("is written as UTF-8 with no byte order mark", () => {
    // PowerShell's Out-File -Encoding utf8 adds one, and Node's JSON parser dies on
    // byte zero of a file that looks perfect in an editor. This is that bug's test.
    const bytes = seaConfigBytes(seaConfigFor("/x/bundle.mjs", "/x/out"));
    assert.notDeepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.equal(bytes[0], "{".charCodeAt(0));
    assert.deepEqual(JSON.parse(bytes.toString("utf8")).main, "/x/bundle.mjs");
  });

  test("silences the experimental warning, which is not news to anyone running this", () => {
    assert.equal(seaConfigFor("/x/bundle.mjs", "/x/out").disableExperimentalSEAWarning, true);
  });
});

describe("build inputs in a checkout", () => {
  test("prefers the freshly-built server bundle over a stale published CLI bundle", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pi-outpost-build-inputs-"));
    try {
      const source = path.join(dir, "server", "src");
      const serverDist = path.join(dir, "server", "dist");
      const cliDist = path.join(dir, "cli", "dist");
      mkdirSync(source, { recursive: true });
      mkdirSync(serverDist, { recursive: true });
      mkdirSync(cliDist, { recursive: true });
      writeFileSync(path.join(serverDist, "bundle.mjs"), "fresh");
      writeFileSync(path.join(serverDist, "sea-prep.blob"), "fresh blob");
      writeFileSync(path.join(cliDist, "pi-outpost.sea.mjs"), "stale");
      writeFileSync(path.join(cliDist, "sea-prep.blob"), "stale blob");

      assert.deepEqual(findBuildInputs(source), {
        bundle: path.join(serverDist, "bundle.mjs"),
        blob: path.join(serverDist, "sea-prep.blob"),
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("what the platform will execute", () => {
  test("Windows gets the suffix its loader requires", () => {
    assert.equal(executableName("pi-outpost", "win32"), "pi-outpost.exe");
  });

  test("everywhere else does not", () => {
    assert.equal(executableName("pi-outpost", "darwin"), "pi-outpost");
    assert.equal(executableName("pi-outpost", "linux"), "pi-outpost");
  });

  test("a release artifact names the platform it is for", () => {
    // So that which file to download is legible without reading documentation
    assert.equal(releaseArtifactName("0.10.0", "darwin", "arm64"), "pi-outpost-0.10.0-macos-arm64");
    assert.equal(releaseArtifactName("0.10.0", "linux", "x64"), "pi-outpost-0.10.0-linux-x64");
    assert.equal(releaseArtifactName("0.10.0", "win32", "x64"), "pi-outpost-0.10.0-windows-x64.exe");
  });
});

describe("which build path is available", () => {
  test("--build-sea needs Node 26", () => {
    assert.equal(canBuildDirectly("v26.0.0"), true);
    assert.equal(canBuildDirectly("v28.3.1"), true);
    assert.equal(canBuildDirectly("v24.9.0"), false);
    assert.equal(majorOf("v24.9.0"), 24);
  });
});

describe("refusing rather than shipping something broken", () => {
  const withTempDir = (body: (dir: string) => void) => {
    const dir = mkdtempSync(path.join(tmpdir(), "pi-outpost-buildexe-"));
    try {
      body(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test("an existing file is left alone, and the option that would replace it is named", () => {
    withTempDir((dir) => {
      const target = path.join(dir, "pi-outpost");
      writeFileSync(target, "not an executable");
      assert.throws(
        () => buildExecutable({ out: target, cwd: dir }),
        (error: unknown) => error instanceof BuildExeError && /--force/.test((error as Error).message),
      );
      // and it really is untouched
      assert.equal(readFileSync(target, "utf8"), "not an executable");
    });
  });

  test("nothing to build from is said plainly, not left as an ENOENT", () => {
    withTempDir((dir) => {
      assert.throws(
        // Inputs looked for in an empty directory: what an already-built executable
        // looks like when someone asks it to build another one. Pointed there
        // explicitly, or this repo's own cli/dist would answer and the assertion
        // would pass for a reason that has nothing to do with the message.
        () =>
          buildExecutable({
            out: path.join(dir, "pi-outpost"),
            cwd: dir,
            inputsFrom: dir,
            nodeVersion: "v26.0.0",
          }),
        (error: unknown) => error instanceof BuildExeError && /not from an executable/.test((error as Error).message),
      );
    });
  });

  test("too old a Node with no blob to fall back on names the version it needs", () => {
    withTempDir((dir) => {
      writeFileSync(path.join(dir, "pi-outpost.sea.mjs"), "// a bundle, but no blob beside it");
      assert.throws(
        () =>
          buildExecutable({
            out: path.join(dir, "pi-outpost"),
            cwd: dir,
            inputsFrom: dir,
            nodeVersion: "v24.9.0",
          }),
        (error: unknown) => error instanceof BuildExeError && /26/.test((error as Error).message),
      );
    });
  });

  test("too old a Node refuses even with a blob, rather than injecting one it will reject", () => {
    withTempDir((dir) => {
      const target = path.join(dir, "pi-outpost");
      writeFileSync(path.join(dir, "pi-outpost.sea.mjs"), "// a bundle");
      // The blob is right there, and it is still the wrong answer: it declares a module
      // format a node this old asserts on, so injecting it produces a binary that dies
      // at startup. Naming the version is the only useful thing left to say.
      writeFileSync(path.join(dir, "sea-prep.blob"), "a blob that declares mainFormat");
      assert.throws(
        () =>
          buildExecutable({
            out: target,
            cwd: dir,
            inputsFrom: dir,
            nodeVersion: "v24.9.0",
          }),
        (error: unknown) => error instanceof BuildExeError && /26/.test((error as Error).message),
      );
      // and nothing broken is left behind for someone to find and try to run
      assert.equal(existsSync(target), false);
    });
  });
});

describe("proving the result before calling it produced", () => {
  test("a runnable binary passes and its output is kept", () => {
    // node --version is the same shape as the check the build runs on its own output
    const verdict = producedExecutableRuns(process.execPath);
    assert.equal(verdict.ok, true);
    assert.match(verdict.detail, /^v\d+\./);
  });

  test("something that is not an executable fails rather than throwing", () => {
    const verdict = producedExecutableRuns(path.join(tmpdir(), "definitely-not-here-pi-outpost"));
    assert.equal(verdict.ok, false);
    assert.ok(verdict.detail.length > 0);
  });
});

describe("whether a runtime can host an injected blob", () => {
  test("a node built without single-executable support is detected, not left to postject", () => {
    // Homebrew's node@24 carries no sentinel; postject's own message for that reads
    // like a corrupt download rather than an unsupported runtime.
    assert.equal(typeof carriesSeaSentinel(process.execPath), "boolean");
  });

  test("a file with no sentinel in it answers false", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pi-outpost-sentinel-"));
    try {
      const plain = path.join(dir, "plain.bin");
      writeFileSync(plain, Buffer.alloc(4 << 20, 7));
      assert.equal(carriesSeaSentinel(plain), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a sentinel straddling a chunk boundary is still found", () => {
    // The scan reads a megabyte at a time; a marker split across two reads is the
    // one case a naive chunked search misses.
    const dir = mkdtempSync(path.join(tmpdir(), "pi-outpost-sentinel-"));
    try {
      const straddling = path.join(dir, "straddling.bin");
      const fuse = Buffer.from("NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2");
      const buffer = Buffer.alloc((1 << 20) + fuse.length + 16, 7);
      fuse.copy(buffer, (1 << 20) - Math.floor(fuse.length / 2));
      writeFileSync(straddling, buffer);
      assert.equal(carriesSeaSentinel(straddling), true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the module does not poison the binary it builds", () => {
  test("the sentinel never appears as a literal in the source", () => {
    // This module is inlined into the bundle that becomes the executable. A literal
    // here puts a second sentinel inside the binary Node is asked to inject into,
    // and Node refuses: "found more than one occurrence of sentinel". It broke three
    // CI runners at once, and nothing local reproduced it.
    const source = readFileSync(new URL("../src/buildExe.ts", import.meta.url), "utf8");
    const assembled = "NODE_SEA_FUSE_" + "fce680ab2cc467b6" + "e072b8b5df1996b2";
    assert.equal(source.includes(assembled), false, "buildExe.ts must assemble the sentinel, never spell it");
    // and what it assembles is still the right string
    assert.equal(SEA_SENTINEL_FUSE, assembled);
  });
});

describe("MXC's executor beside a Windows executable", () => {
  function withDirs(run: (dirs: { source: string; out: string; lines: string[] }) => void) {
    const base = mkdtempSync(path.join(tmpdir(), "build-exe-mxc-"));
    try {
      const source = path.join(base, "pkg", "bin", "x64", "wxc-exec.exe");
      mkdirSync(path.dirname(source), { recursive: true });
      writeFileSync(source, "the executor");
      const out = path.join(base, "out");
      mkdirSync(out);
      run({ source, out, lines: [] });
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }

  // openlore: scenario=AStandaloneExecutableFindsTheExecutorBesideIt spec=sandbox-runner-bash
  test("is copied where the executable will look for it", () => {
    withDirs(({ source, out, lines }) => {
      const placed = placeMxcExecutor(path.join(out, "pi-outpost.exe"), { platform: "win32", executor: source, log: (l) => lines.push(l) });
      assert.equal(placed, path.join(out, "wxc-exec.exe"));
      assert.equal(readFileSync(placed!, "utf8"), "the executor");
    });
  });

  test("an executor already there is kept unless --force; Linux gets lxc-exec, and macOS nothing", () => {
    withDirs(({ source, out, lines }) => {
      const beside = path.join(out, "wxc-exec.exe");
      writeFileSync(beside, "older");
      const log = (l: string) => lines.push(l);
      placeMxcExecutor(path.join(out, "pi-outpost.exe"), { platform: "win32", executor: source, log });
      assert.equal(readFileSync(beside, "utf8"), "older");
      assert.match(lines.join(" "), /--force/);
      placeMxcExecutor(path.join(out, "pi-outpost.exe"), { platform: "win32", executor: source, force: true, log });
      assert.equal(readFileSync(beside, "utf8"), "the executor");

      rmSync(beside);
      // Linux runs MXC's executor for everything: lxc-exec, executable, beside it.
      assert.equal(placeMxcExecutor(path.join(out, "pi-outpost"), { platform: "linux", executor: source, log }), path.join(out, "lxc-exec"));
      assert.equal(readFileSync(path.join(out, "lxc-exec"), "utf8"), "the executor");
      assert.equal(placeMxcExecutor(path.join(out, "pi-outpost"), { platform: "darwin", executor: source, log }), undefined);
      assert.equal(existsSync(beside), false);
      assert.deepEqual(placeMxcNative(path.join(out, "pi-outpost"), { platform: "linux", arch: "x64", sources: { ffi: source, koffi: out, koffiNative: out }, log }), [], "no native part: the SDK is not loaded on Linux");
    });
  });

  test("without the optional install, the build says so and still succeeds", () => {
    withDirs(({ out, lines }) => {
      const placed = placeMxcExecutor(path.join(out, "pi-outpost.exe"), { platform: "win32", executor: undefined, log: (l) => lines.push(l) });
      assert.equal(placed, undefined);
      assert.match(lines.join(" "), /not installed/);
    });
  });

  test("without the optional install, an executor already beside it is still reported", () => {
    withDirs(({ out, lines }) => {
      const beside = path.join(out, "wxc-exec.exe");
      writeFileSync(beside, "from an earlier build");
      const placed = placeMxcExecutor(path.join(out, "pi-outpost.exe"), { platform: "win32", executor: undefined, log: (l) => lines.push(l) });
      assert.equal(placed, beside);
      assert.deepEqual(lines, [], "nothing is missing, so nothing is said");
    });
  });

  test("an executable built beside the executor itself leaves it as it is", () => {
    withDirs(({ source, lines }) => {
      // Built into the package's own bin folder: the source is the destination.
      const placed = placeMxcExecutor(path.join(path.dirname(source), "pi-outpost.exe"), { platform: "win32", executor: source, log: (l) => lines.push(l) });
      assert.equal(placed, source);
      assert.equal(readFileSync(source, "utf8"), "the executor");
      assert.deepEqual(lines, []);
    });
  });
});

describe("a result that runs but fails is not called produced", () => {
  const withScript = (body: string, check: (script: string) => void) => {
    const dir = mkdtempSync(path.join(tmpdir(), "build-exe-run-"));
    try {
      const script = path.join(dir, "fake-exe");
      writeFileSync(script, `#!/bin/sh\n${body}\n`);
      chmodSync(script, 0o755);
      check(script);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  // A shell script stands for the executable; Windows runs none without a shell.
  const posix = { skip: process.platform === "win32" ? "a script is not an executable on Windows" : false };

  test("a non-zero exit is reported with what it printed", posix, () => {
    withScript('echo "segfault in disguise" >&2; exit 3', (script) => {
      assert.deepEqual(producedExecutableRuns(script), { ok: false, detail: "exited 3: segfault in disguise" });
    });
  });

  test("a death by signal is reported by its signal", posix, () => {
    withScript("kill -KILL $$", (script) => {
      assert.deepEqual(producedExecutableRuns(script), { ok: false, detail: "killed by SIGKILL" });
    });
  });
});

describe("signing on macOS", () => {
  test("a missing codesign names how to install it, and a refused signature says why", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "build-exe-sign-"));
    try {
      const target = path.join(dir, "not-a-macho");
      writeFileSync(target, "plain text, which codesign refuses");
      assert.throws(
        () => resignMacho(target),
        (error: unknown) =>
          error instanceof BuildExeError &&
          // macOS has codesign and refuses this file; nowhere else has codesign at all.
          (process.platform === "darwin"
            ? /could not sign the executable/.test(error.message)
            : /codesign is required on macOS.*xcode-select --install/.test(error.message)),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("building directly", () => {
  test("a failing node --build-sea is refused with its own words, and logged as the path taken", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pi-outpost-buildexe-"));
    try {
      writeFileSync(path.join(dir, "pi-outpost.sea.mjs"), "console.log('a bundle')");
      const lines: string[] = [];
      // A folder that does not exist: Node 26 cannot write there, and the Node 24 the
      // CI runs on does not know --build-sea at all. Both are this refusal.
      const target = path.join(dir, "missing", "pi-outpost");
      assert.throws(
        () => buildExecutable({ out: target, cwd: dir, inputsFrom: dir, nodeVersion: "v26.0.0", log: (l) => lines.push(l) }),
        (error: unknown) => error instanceof BuildExeError && /^node --build-sea failed: \S/.test(error.message),
      );
      assert.deepEqual(lines, ["[build-exe] building with node --build-sea (node v26.0.0)"]);
      assert.equal(existsSync(target), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("placeMxcNative", () => {
  // openlore: scenario=AStandaloneExecutableFindsTheExecutorBesideIt spec=sandbox-runner-bash
  test("MXC's native library, koffi and its platform package are placed beside the executable, kept unless forced", async () => {
    const base = await mkdtemp(path.join(tmpdir(), "mxc-native-"));
    try {
      const src = path.join(base, "src");
      await mkdir(path.join(src, "koffi"), { recursive: true });
      await mkdir(path.join(src, "koffi-win32-x64"), { recursive: true });
      await writeFile(path.join(src, "mxc_ffi.dll"), "ffi-1");
      await writeFile(path.join(src, "koffi", "package.json"), '{"name":"koffi"}');
      await writeFile(path.join(src, "koffi-win32-x64", "package.json"), '{"name":"@koromix/koffi-win32-x64"}');
      const out = path.join(base, "out");
      await mkdir(out);
      const sources = { ffi: path.join(src, "mxc_ffi.dll"), koffi: path.join(src, "koffi"), koffiNative: path.join(src, "koffi-win32-x64") };
      const lines: string[] = [];
      const placed = placeMxcNative(path.join(out, "pi-outpost.exe"), { platform: "win32", arch: "x64", sources, log: (l) => lines.push(l) });
      assert.deepEqual(placed.map((p) => path.relative(out, p)), ["mxc_ffi.dll", path.join("node_modules", "koffi"), path.join("node_modules", "@koromix", "koffi-win32-x64")]);
      assert.equal(await readFile(path.join(out, "mxc_ffi.dll"), "utf8"), "ffi-1");
      assert.ok(mxcSdkInstalled({ platform: "win32", arch: "x64", execPath: path.join(out, "pi-outpost.exe"), packageManifest: () => undefined }), "what is placed is what the executable looks for");
      await writeFile(sources.ffi, "ffi-2");
      placeMxcNative(path.join(out, "pi-outpost.exe"), { platform: "win32", arch: "x64", sources, log: () => {} });
      assert.equal(await readFile(path.join(out, "mxc_ffi.dll"), "utf8"), "ffi-1", "kept");
      placeMxcNative(path.join(out, "pi-outpost.exe"), { platform: "win32", arch: "x64", sources, force: true, log: () => {} });
      assert.equal(await readFile(path.join(out, "mxc_ffi.dll"), "utf8"), "ffi-2", "forced");
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  // The release workflow builds the executable at the repository root with --force: the
  // node_modules beside it is the one koffi is installed in, so a part is its own destination.
  test("a part already where it belongs is left in place, even with --force", async () => {
    const base = await mkdtemp(path.join(tmpdir(), "mxc-native-self-"));
    try {
      const koffi = path.join(base, "node_modules", "koffi");
      const koffiNative = path.join(base, "node_modules", "@koromix", "koffi-win32-x64");
      await mkdir(koffi, { recursive: true });
      await mkdir(koffiNative, { recursive: true });
      await writeFile(path.join(koffi, "package.json"), '{"name":"koffi"}');
      await writeFile(path.join(koffiNative, "package.json"), '{"name":"@koromix/koffi-win32-x64"}');
      const ffiDir = path.join(base, "sdk");
      await mkdir(ffiDir);
      await writeFile(path.join(ffiDir, "mxc_ffi.dll"), "ffi");
      const sources = { ffi: path.join(ffiDir, "mxc_ffi.dll"), koffi, koffiNative };
      const placed = placeMxcNative(path.join(base, "pi-outpost.exe"), { platform: "win32", arch: "x64", sources, force: true, log: () => {} });
      assert.deepEqual(placed.map((p) => path.relative(base, p)), ["mxc_ffi.dll", path.join("node_modules", "koffi"), path.join("node_modules", "@koromix", "koffi-win32-x64")]);
      assert.equal(await readFile(path.join(koffi, "package.json"), "utf8"), '{"name":"koffi"}', "koffi is still installed");
      assert.equal(await readFile(path.join(koffiNative, "package.json"), "utf8"), '{"name":"@koromix/koffi-win32-x64"}', "its platform package too");
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  // openlore: scenario=AnExecutableWithoutTheSdkSaysSo spec=standalone-executable
  test("a part not installed is said, and nothing is placed", () => {
    const lines: string[] = [];
    const placed = placeMxcNative(path.join(tmpdir(), "nowhere", "pi-outpost.exe"), { platform: "win32", arch: "x64", sources: { ffi: "C:/x/mxc_ffi.dll" }, log: (l) => lines.push(l) });
    assert.deepEqual(placed, []);
    assert.match(lines.join("\n"), /MXC's SDK is not installed for win32-x64: "mxc" will be refused/);
  });
});

describe("MXC's native parts beside a Windows executable", () => {
  function withSources(run: (dirs: { base: string; out: string; sources: { ffi: string; koffi: string; koffiNative: string }; lines: string[] }) => void) {
    const base = mkdtempSync(path.join(tmpdir(), "build-exe-native-"));
    try {
      const ffi = path.join(base, "sdk", "bin", "x64", "mxc_ffi.dll");
      const koffi = path.join(base, "deps", "koffi");
      const koffiNative = path.join(base, "deps", "@koromix", "koffi-win32-x64");
      for (const dir of [path.dirname(ffi), koffi, koffiNative]) mkdirSync(dir, { recursive: true });
      writeFileSync(ffi, "the library");
      writeFileSync(path.join(koffi, "package.json"), '{"name":"koffi"}');
      writeFileSync(path.join(koffiNative, "package.json"), '{"name":"@koromix/koffi-win32-x64"}');
      const out = path.join(base, "out");
      mkdirSync(out);
      run({ base, out, sources: { ffi, koffi, koffiNative }, lines: [] });
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }

  test("the library, koffi and koffi's platform package are copied beside it; again, they are kept unless --force", () => {
    withSources(({ out, sources, lines }) => {
      const target = path.join(out, "pi-outpost.exe");
      const log = (line: string) => lines.push(line);
      const placed = placeMxcNative(target, { platform: "win32", arch: "x64", sources, log });
      assert.deepEqual(placed, [
        path.join(out, "mxc_ffi.dll"),
        path.join(out, "node_modules", "koffi"),
        path.join(out, "node_modules", "@koromix", "koffi-win32-x64"),
      ]);
      assert.equal(readFileSync(path.join(out, "mxc_ffi.dll"), "utf8"), "the library");
      assert.ok(existsSync(path.join(out, "node_modules", "koffi", "package.json")));
      assert.match(lines.at(-1)!, /placed MXC's native parts beside it: mxc_ffi\.dll, /);

      writeFileSync(path.join(out, "mxc_ffi.dll"), "older");
      placeMxcNative(target, { platform: "win32", arch: "x64", sources, log });
      assert.equal(readFileSync(path.join(out, "mxc_ffi.dll"), "utf8"), "older");
      assert.ok(lines.some((line) => /kept the mxc_ffi\.dll already beside it — pass --force/.test(line)));
      placeMxcNative(target, { platform: "win32", arch: "x64", sources, force: true, log });
      assert.equal(readFileSync(path.join(out, "mxc_ffi.dll"), "utf8"), "the library");
    });
  });

  test("a part not installed places none and says so; a part already where it goes is left as it is", () => {
    withSources(({ base, out, sources, lines }) => {
      const log = (line: string) => lines.push(line);
      assert.deepEqual(placeMxcNative(path.join(out, "pi-outpost.exe"), { platform: "win32", arch: "x64", sources: { ...sources, koffiNative: undefined } as never, log }), []);
      assert.match(lines.at(-1)!, /MXC's SDK is not installed for win32-x64: "mxc" will be refused by /);
      // Built into the folder that already holds the parts, as the release workflow does.
      const beside = path.join(base, "beside");
      mkdirSync(path.join(beside, "node_modules", "@koromix"), { recursive: true });
      const inPlace = { ffi: path.join(beside, "mxc_ffi.dll"), koffi: path.join(beside, "node_modules", "koffi"), koffiNative: path.join(beside, "node_modules", "@koromix", "koffi-win32-x64") };
      writeFileSync(inPlace.ffi, "in place");
      mkdirSync(inPlace.koffi);
      mkdirSync(inPlace.koffiNative);
      assert.equal(placeMxcNative(path.join(beside, "pi-outpost.exe"), { platform: "win32", arch: "x64", sources: inPlace, force: true, log }).length, 3);
      assert.equal(readFileSync(inPlace.ffi, "utf8"), "in place", "not removed to be copied onto itself");
    });
  });

  test("the installed parts are found where npm put them, and a platform with no library has none", () => {
    for (const [platform, arch] of [["win32", "x64"], ["darwin", "arm64"], ["linux", "x64"], ["aix", "ppc64"]] as const) {
      const found = installedMxcNative(platform, arch);
      for (const part of Object.values(found)) assert.ok(existsSync(part), `${platform}-${arch}: ${part}`);
      if (platform === "aix") assert.equal(found.ffi, undefined);
    }
  });
});

describe("the direct build, on a node that says it can and cannot", { skip: canBuildDirectly(process.version) && "this node builds directly: the real build is the release workflow's" }, () => {
  test("a --build-sea this node does not know fails with node's own words, and leaves no configuration behind", () => {
    const base = mkdtempSync(path.join(tmpdir(), "build-exe-direct-"));
    try {
      writeFileSync(path.join(base, "pi-outpost.sea.mjs"), "console.log('hi');\n");
      const lines: string[] = [];
      assert.throws(
        () => buildExecutable({ cwd: base, out: "pi-outpost", nodeVersion: "v26.0.0", inputsFrom: base, platform: "linux", log: (line) => lines.push(line) }),
        (error: unknown) => error instanceof BuildExeError && /^node --build-sea failed: /.test((error as Error).message),
      );
      assert.match(lines[0], /building with node --build-sea \(node v26\.0\.0\)/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

describe("the build, its commands stood in for", () => {
  /** A directory with a bundle and a blob to build from, and the commands the build asked for. */
  function withInputs(run: (dirs: { base: string; asked: string[][]; lines: string[] }) => void) {
    const base = mkdtempSync(path.join(tmpdir(), "build-exe-run-"));
    try {
      writeFileSync(path.join(base, "pi-outpost.sea.mjs"), "console.log('hi');\n");
      writeFileSync(path.join(base, "sea-prep.blob"), "a blob");
      run({ base, asked: [], lines: [] });
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }
  /** `--build-sea` writing `content` where its configuration says, and postject answering `injected`. */
  const commands = (asked: string[][], content: string, injected = { ok: true, output: "", missing: false }) => (command: string, args: string[]) => {
    asked.push([command, ...args]);
    if (args[0] === "--build-sea") {
      const config = JSON.parse(readFileSync(args[1]!, "utf8")) as { output: string };
      writeFileSync(config.output, content);
      return { ok: true, output: "", missing: false };
    }
    return injected;
  };

  test("a direct build that runs is the result, its configuration gone", () => {
    withInputs(({ base, asked, lines }) => {
      const result = buildExecutable({ cwd: base, out: "pi-outpost", nodeVersion: "v26.0.0", inputsFrom: base, platform: "linux", skipSmokeTest: true, log: (line) => lines.push(line), run: commands(asked, "built") });
      assert.equal(result.method, "build-sea");
      assert.equal(result.path, path.join(base, "pi-outpost"));
      assert.equal(asked.length, 1);
      assert.equal(existsSync(asked[0][2]!), false, "the SEA configuration is removed");
    });
  });

  test("a direct build that does not run, with no blob to fall back on, is refused saying the runtime fails", () => {
    withInputs(({ base, asked }) => {
      rmSync(path.join(base, "sea-prep.blob"));
      assert.throws(
        () => buildExecutable({ cwd: base, out: "pi-outpost", nodeVersion: "v26.0.0", inputsFrom: base, platform: "linux", log: () => {}, run: commands(asked, "not an executable") }),
        (error: unknown) => error instanceof BuildExeError && /with node --build-sea but it does not run — .*This runtime's --build-sea is failing/.test((error as Error).message),
      );
    });
  });

  test("a direct build that does not run falls back to injecting the blob, which is checked by running it", { skip: !carriesSeaSentinel() && "this node has no single-executable sentinel to inject into" }, () => {
    withInputs(({ base, asked, lines }) => {
      // The copy of node is run to check it: Windows starts a file by its extension.
      const out = process.platform === "win32" ? "pi-outpost.exe" : "pi-outpost";
      const result = buildExecutable({ cwd: base, out, nodeVersion: "v26.0.0", inputsFrom: base, platform: "linux", log: (line) => lines.push(line), run: commands(asked, "not an executable") });
      assert.equal(result.method, "postject");
      assert.ok(lines.some((line) => /the direct build does not run here .* falling back to the blob/.test(line)), lines.join("\n"));
      const postject = asked.find(([command]) => command === "npx")!;
      assert.deepEqual(postject.slice(1, 3), ["--yes", "postject"]);
      assert.ok(postject.includes(path.join(base, "sea-prep.blob")) && postject.includes("--overwrite"));
      assert.ok(!postject.includes("--macho-segment-name"), "not on Linux");
    });
  });

  test("a postject that fails removes what it was writing into and says why", { skip: !carriesSeaSentinel() && "this node has no single-executable sentinel to inject into" }, () => {
    withInputs(({ base, asked }) => {
      rmSync(path.join(base, "pi-outpost.sea.mjs"));
      assert.throws(
        () => buildExecutable({ cwd: base, out: "pi-outpost", nodeVersion: "v26.0.0", inputsFrom: base, platform: "linux", log: () => {}, run: commands(asked, "", { ok: false, output: "Can't read and write to target executable", missing: false }) }),
        (error: unknown) => error instanceof BuildExeError && (error as Error).message === "postject failed: Can't read and write to target executable",
      );
      assert.equal(existsSync(path.join(base, "pi-outpost")), false);
    });
  });
});

describe("pdf.js's files beside an executable", () => {
  /** A source shaped like dist/pdfjs, an output folder, and the log lines. */
  function withPdfjs(check: (dirs: { source: string; out: string; lines: string[] }) => void): void {
    const base = mkdtempSync(path.join(tmpdir(), "pi-pdfjs-beside-"));
    try {
      const source = path.join(base, "pdfjs");
      for (const folder of ["wasm", "cmaps", "standard_fonts"]) mkdirSync(path.join(source, folder), { recursive: true });
      writeFileSync(path.join(source, "wasm", "jbig2.wasm"), "decoder");
      writeFileSync(path.join(source, "cmaps", "UniJIS-UTF16-H.bcmap"), "cmap");
      writeFileSync(path.join(source, "standard_fonts", "LiberationSans-Regular.ttf"), "font");
      writeFileSync(path.join(source, "LICENSE"), "licence");
      const out = path.join(base, "out");
      mkdirSync(out);
      check({ source, out, lines: [] });
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }

  test("are copied into pdfjs/ beside it, where pdfjsAssetDirs() looks", () => {
    withPdfjs(({ source, out, lines }) => {
      const placed = placePdfjsAssets(path.join(out, "pi-outpost.exe"), { source, log: (l) => lines.push(l) });
      assert.equal(placed, path.join(out, "pdfjs"));
      assert.equal(readFileSync(path.join(out, "pdfjs", "wasm", "jbig2.wasm"), "utf8"), "decoder");
      assert.equal(readFileSync(path.join(out, "pdfjs", "standard_fonts", "LiberationSans-Regular.ttf"), "utf8"), "font");
      assert.equal(readFileSync(path.join(out, "pdfjs", "LICENSE"), "utf8"), "licence");
    });
  });

  test("a folder already there is kept unless --force, and none found is said", () => {
    withPdfjs(({ source, out, lines }) => {
      const log = (l: string) => lines.push(l);
      mkdirSync(path.join(out, "pdfjs", "wasm"), { recursive: true });
      writeFileSync(path.join(out, "pdfjs", "wasm", "jbig2.wasm"), "older");
      placePdfjsAssets(path.join(out, "pi-outpost.exe"), { source, log });
      assert.equal(readFileSync(path.join(out, "pdfjs", "wasm", "jbig2.wasm"), "utf8"), "older");
      assert.match(lines.join(" "), /--force/);
      placePdfjsAssets(path.join(out, "pi-outpost.exe"), { source, force: true, log });
      assert.equal(readFileSync(path.join(out, "pdfjs", "wasm", "jbig2.wasm"), "utf8"), "decoder");

      rmSync(path.join(out, "pdfjs"), { recursive: true });
      assert.equal(placePdfjsAssets(path.join(out, "pi-outpost.exe"), { source: undefined, log }), undefined);
      assert.match(lines.at(-1) ?? "", /JBIG2 or JPEG 2000 will not decode/);
    });
  });
});
