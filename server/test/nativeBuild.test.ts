/** `build-exe --native`: which Bun it takes, what it refuses, and what it leaves behind. The commands are stood in for. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { BuildExeError } from "../src/buildExe.ts";
import { BUN_VERSION, bunCandidates, buildNativeExecutable, findBun, nativeCompileArgs, type NativeBuildOptions } from "../src/nativeBuild.ts";
import { SYSTEMS } from "../../native/manifest.mjs";

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "native-build-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** Buns at these paths, of these versions; each compiles by writing the file it is asked for. */
const buns = (versions: Record<string, string>) => {
  const calls: { command: string; args: string[]; cwd?: string }[] = [];
  const run: NonNullable<NativeBuildOptions["run"]> = (command, args, options = {}) => {
    calls.push({ command, args, ...options });
    if (versions[command] === undefined) return { ok: false, output: "ENOENT", missing: true };
    if (args[0] === "--version") return { ok: true, output: `${versions[command]}\n`, missing: false };
    writeFileSync(args[args.indexOf("--outfile") + 1]!, "native");
    return { ok: true, output: "", missing: false };
  };
  return { run, calls };
};

/** A build on Windows x64, whatever this machine is, from a bundle, with a Bun at `/bun`. */
const build = (cwd: string, options: NativeBuildOptions = {}) => {
  const inputsFrom = temp();
  writeFileSync(path.join(inputsFrom, "pi-outpost.sea.mjs"), "bundle");
  return buildNativeExecutable({ cwd, inputsFrom, platform: "win32", arch: "x64", log: () => {}, candidates: ["/bun"], run: buns({ "/bun": BUN_VERSION }).run, check: () => ({ ok: true, detail: "" }), ...options });
};

const refusal = (pattern: RegExp) => (error: unknown) => error instanceof BuildExeError && pattern.test(error.message);

describe("the Bun it compiles with", () => {
  test("the first of the supported version is taken, passing over others and what does not run", () => {
    assert.equal(findBun(undefined, ".", buns({ "/old": "1.4.5", "/good": BUN_VERSION }).run, ["/absent", "/old", "/good"]), "/good");
  });

  // openlore: scenario=TheCompilerIsMissing spec=standalone-executable
  test("TheCompilerIsMissing: refused with the npm command that installs it, and nothing is downloaded", () => {
    const cwd = temp();
    const { run, calls } = buns({});
    assert.throws(() => build(cwd, { run }), refusal(/npm install -g @oven\/bun-windows-x64@1\.5\.0/));
    assert.deepEqual(calls.map(({ command, args }) => [command, ...args]), [["/bun", "--version"]]);
    assert.deepEqual(readdirSync(cwd), []);
  });

  // openlore: scenario=TheCompilerIsAnotherVersion spec=standalone-executable
  test("TheCompilerIsAnotherVersion: refused naming both versions, found or named by the user, and nothing is left", () => {
    const cwd = temp();
    const named = path.resolve(cwd, "my-bun.exe");
    const { run } = buns({ "/bun": "1.4.5", [named]: "1.6.0" });
    assert.throws(() => build(cwd, { run }), refusal(/Bun 1\.4\.5.*Bun 1\.5\.0/));
    assert.throws(() => build(cwd, { run, bun: "my-bun.exe" }), refusal(/Bun 1\.6\.0.*Bun 1\.5\.0/));
    assert.deepEqual(readdirSync(cwd), []);
  });

  test("one named by the user that does not run is refused, not replaced by another", () => {
    assert.throws(() => build(temp(), { bun: "absent.exe" }), refusal(/absent\.exe is not a Bun that runs/));
  });

  test("npm's global folder is searched too, for a pi-outpost run by npx", () => {
    const root = path.resolve("global", "node_modules");
    const last = (platform: NodeJS.Platform, arch: string) => [...bunCandidates(import.meta.url, () => root, platform, arch)].at(-1);
    assert.equal(last("win32", "x64"), path.join(root, "@oven", "bun-windows-x64", "bin", "bun.exe"));
    assert.equal(last("linux", "x64"), path.join(root, "@oven", "bun-linux-x64", "bin", "bun"));
    assert.equal(last("darwin", "arm64"), path.join(root, "@oven", "bun-darwin-aarch64", "bin", "bun"));
    assert.equal(last("darwin", "x64"), path.join(root, "@oven", "bun-darwin-x64", "bin", "bun"));
    assert.equal(last("linux", "arm64"), undefined);
  });
});

describe("the native build", () => {
  // openlore: scenario=NativeIsRefusedElsewhere spec=standalone-executable
  test("NativeIsRefusedElsewhere: refused where no Bun compiles it, naming build-exe without the option", () => {
    for (const [platform, arch] of [["linux", "arm64"], ["win32", "arm64"], ["freebsd", "x64"]] as const) {
      const { run, calls } = buns({ "/bun": BUN_VERSION });
      assert.throws(() => build(temp(), { platform, arch, run }), refusal(new RegExp(`not compiled on ${platform} ${arch}.*without --native`)));
      assert.deepEqual(calls, []);
    }
  });

  // openlore: scenario=EverySystemWithAPublishedProgramCompilesIt spec=standalone-executable
  test("EverySystemWithAPublishedProgramCompilesIt: under the system's own name, and signed on macOS before it is run", () => {
    // The systems come from what is published, so that one added there is asked for here.
    assert.ok(Object.keys(SYSTEMS).length >= 4);
    for (const system of Object.keys(SYSTEMS)) {
      const [platform, arch] = system.split("-") as [NodeJS.Platform, string];
      const cwd = temp();
      const order: string[] = [];
      const { run: bun } = buns({ "/bun": BUN_VERSION });
      const built = build(cwd, {
        platform,
        arch,
        run: (command, args, options) => {
          if (command !== "codesign") return bun(command, args, options);
          order.push(args[0]!);
          return { ok: true, output: "", missing: false };
        },
        check: () => (order.push("run"), { ok: true, detail: "" }),
      });
      assert.equal(built.path, path.join(cwd, platform === "win32" ? "pi-outpost-native.exe" : "pi-outpost-native"), system);
      assert.equal(readFileSync(built.path, "utf8"), "native", system);
      assert.deepEqual(order, platform === "darwin" ? ["--remove-signature", "--sign", "run"] : ["run"], system);
    }
  });

  test("the program is put at its path once it runs, compiled away from the user's folder and its bunfig.toml", () => {
    const cwd = temp();
    const { run, calls } = buns({ "/bun": BUN_VERSION });
    const built = build(cwd, { run });
    assert.equal(built.path, path.join(cwd, "pi-outpost-native.exe"));
    assert.equal(built.method, "bun-aot");
    assert.equal(readFileSync(built.path, "utf8"), "native");
    assert.equal(readdirSync(cwd).some((name) => name.startsWith(".pi-outpost-native-")), false);
    const { cwd: startedIn, args } = calls.at(-1)!;
    assert.ok(startedIn !== undefined && path.relative(cwd, startedIn).startsWith(".."));
    // The program remembers where its source was: a folder that is gone, not an installation it would reach into.
    const source = args.find((arg) => arg.endsWith(".mjs"))!;
    assert.equal(path.dirname(source), startedIn);
    assert.equal(existsSync(source), false);
  });

  test("the program is told to read neither .env nor bunfig.toml where it is started", () => {
    const args = nativeCompileArgs("in.mjs", "out.exe");
    for (const file of ["dotenv", "bunfig", "tsconfig", "package-json"]) assert.ok(args.includes(`--no-compile-autoload-${file}`), file);
  });

  test("a file already there is left alone unless --force, even when the new one does not run", () => {
    const cwd = temp();
    const target = path.join(cwd, "mine.exe");
    writeFileSync(target, "before");
    assert.throws(() => build(cwd, { out: "mine.exe" }), refusal(/already exists — pass --force/));
    assert.throws(() => build(cwd, { out: "mine.exe", force: true, check: () => ({ ok: false, detail: "crashed" }) }), refusal(/does not run — crashed/));
    assert.equal(readFileSync(target, "utf8"), "before");
    build(cwd, { out: "mine.exe", force: true });
    assert.equal(readFileSync(target, "utf8"), "native");
  });

  test("a compilation that fails says why, and leaves nothing", () => {
    const cwd = temp();
    assert.throws(() => build(cwd, { run: (_command, args) => (args[0] === "--version" ? { ok: true, output: BUN_VERSION, missing: false } : { ok: false, output: "out of memory", missing: false }) }), refusal(/out of memory/));
    assert.deepEqual(readdirSync(cwd), []);
  });

  test("no bundle, or no folder to write to, is said before Bun is looked for", () => {
    const empty = path.join(temp(), "a", "b", "c");
    mkdirSync(empty, { recursive: true });
    const { run, calls } = buns({ "/bun": BUN_VERSION });
    assert.throws(() => build(temp(), { inputsFrom: empty, run }), refusal(/no bundle beside this installation/));
    assert.throws(() => build(temp(), { out: path.join("absent", "x.exe"), run }), refusal(/absent does not exist/));
    assert.deepEqual(calls, []);
    assert.equal(existsSync(path.join(empty, "x.exe")), false);
  });
});
