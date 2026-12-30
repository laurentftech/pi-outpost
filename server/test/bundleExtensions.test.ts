/** `--with-extension`: what is read from a folder, what is refused, what goes beside the program, and what Bun makes of the code. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as sdk from "@earendil-works/pi-coding-agent";
import { BuildExeError, run } from "../src/buildExe.ts";
import { builtInExtensions, evaluateExtension } from "../src/builtInExtensions.ts";
import { bundleExtensions, extensionsFolder, LENT_MODULES, readExtension, readExtensions, withExtensions } from "../src/bundleExtensions.ts";
import { parseCli } from "../src/cli.ts";
import { BUN_VERSION, buildNativeExecutable, type NativeBuildOptions } from "../src/nativeBuild.ts";
import { GREETING, writeExtensionPackage, writeFiles } from "./extensionPackageFixture.ts";

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "bundle-extensions-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const refusal = (...patterns: RegExp[]) => (error: unknown) => {
  assert.ok(error instanceof BuildExeError, String(error));
  for (const pattern of patterns) assert.match(error.message, pattern);
  return true;
};
const virtualModules = path.join(path.dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))), "core", "extensions", "virtual-modules.js");
const host = async () => ((await import(pathToFileURL(virtualModules).href)) as { VIRTUAL_MODULES: Record<string, object> }).VIRTUAL_MODULES;

describe("the option", () => {
  // openlore: scenario=TheOptionNeedsTheNativeBuild spec=built-in-extensions
  test("TheOptionNeedsTheNativeBuild: refused anywhere else, saying where it belongs", () => {
    for (const args of [["--with-extension", "a"], ["build-exe", "--with-extension", "a"], ["update", "--native", "--with-extension", "a"]]) {
      assert.throws(() => parseCli(args), /--with-extension.*belongs to.*build-exe --native/);
    }
    assert.deepEqual(parseCli(["build-exe", "--native", "--with-extension", "a", "--with-extension", "b"]).buildExe.extensions, ["a", "b"]);
    assert.deepEqual(parseCli(["build-exe", "--native"]).buildExe.extensions, []);
  });
});

describe("reading an extension", () => {
  test("a package's extensions, skills and prompts are those its package.json names", () => {
    const root = writeExtensionPackage(temp());
    const { folder: _folder, ...read } = readExtension(root, ".");
    assert.deepEqual(read, { name: "greeter", packageName: "@acme/greeter", version: "1.2.3", entries: ["src/index.ts"], skills: ["skills"], prompts: ["prompts"] });
  });

  test("a folder without a package.json, and a single file, are taken as pi takes them", () => {
    const root = writeFiles(temp(), { "mine/index.ts": "", "alone.ts": "" });
    assert.deepEqual([readExtension("mine", root).entries, readExtension("mine", root).name], [["index.ts"], "mine"]);
    assert.deepEqual([readExtension("alone.ts", root).entries, readExtension("alone.ts", root).name], [["alone.ts"], "alone"]);
  });

  test("what cannot be put in is refused by name: absent, by pattern, outside the folder, and two of one name", () => {
    const pi = (extensions: string[]) => ({ "package.json": { name: "x", pi: { extensions } }, "a.ts": "" });
    const root = writeFiles(temp(), { "notes.txt": "" });
    const holding = (extensions: string[]) => writeFiles(temp(), pi(extensions));
    assert.throws(() => readExtension("absent", root), refusal(/absent in the program: it does not exist/));
    assert.throws(() => readExtension("notes.txt", root), refusal(/notes\.txt.*neither a folder nor a script/));
    assert.throws(() => readExtension(holding(["./*.ts"]), root), refusal(/by pattern \(\.\/\*\.ts\)/));
    assert.throws(() => readExtension(holding(["../a.ts"]), root), refusal(/outside its folder/));
    assert.throws(() => readExtension(holding(["./b.ts"]), root), refusal(/\.\/b\.ts.*does not exist/));
    assert.throws(() => readExtensions([holding(["./a.ts"]), holding(["./a.ts"])], root), refusal(/both are named x/));
  });

  test("the names lent to them are those pi lends", async () => {
    assert.deepEqual([...LENT_MODULES].sort(), Object.keys(await host()).sort());
  });
});

/** A Bun that bundles as told, and compiles by writing the file it is asked for. */
const standInBun = (bundling: { ok: boolean; output: string }) => {
  const run: NonNullable<NativeBuildOptions["run"]> = (_command, args) => {
    if (args[0] === "--version") return { ok: true, output: BUN_VERSION, missing: false };
    if (args[0]!.endsWith("extensionBundler.mjs")) {
      if (bundling.ok) writeFileSync((JSON.parse(readFileSync(args[1]!, "utf8")) as { output: string }).output, "extensions");
      return { ...bundling, missing: false };
    }
    writeFileSync(args[args.indexOf("--outfile") + 1]!, readFileSync(args.find((arg) => arg.endsWith("pi-outpost.mjs"))!));
    return { ok: true, output: "", missing: false };
  };
  return run;
};
const build = (cwd: string, extensions: string[], options: NativeBuildOptions = {}) =>
  buildNativeExecutable({
    cwd,
    extensions,
    inputsFrom: writeFiles(temp(), { "pi-outpost.sea.mjs": "#!/usr/bin/env node\nbundle" }),
    platform: "win32",
    arch: "x64",
    log: () => {},
    candidates: ["/bun"],
    run: standInBun({ ok: true, output: "" }),
    check: () => ({ ok: true, detail: "" }),
    checkExtensions: () => ({ ok: true, detail: "" }),
    ...options,
  });

describe("the program's build", () => {
  // openlore: scenario=AFolderWithoutAnExtensionIsRefused spec=built-in-extensions
  test("AFolderWithoutAnExtensionIsRefused: naming the folder, before anything is written", () => {
    const cwd = temp();
    const empty = writeFiles(temp(), { "package.json": { name: "nothing" } });
    assert.throws(() => build(cwd, [empty]), (error) => refusal(/holds no extension/)(error) && (error as Error).message.includes(empty));
    assert.deepEqual(readdirSync(cwd), []);
  });

  test("one that Bun cannot bundle, or that does not load in the program, leaves no program", () => {
    const cwd = temp();
    const greeter = writeExtensionPackage(temp());
    assert.throws(() => build(cwd, [greeter], { run: standInBun({ ok: false, output: 'greeter: src/index.ts imports "gone"' }) }), refusal(/greeter: src\/index\.ts imports "gone"/));
    assert.throws(() => build(cwd, [greeter], { checkExtensions: () => ({ ok: false, detail: "greeter: it threw" }) }), refusal(/do not load there/, /greeter: it threw/));
    assert.deepEqual(readdirSync(cwd), []);
  });

  // openlore: scenario=OnlyTheNamedExtensionsAreIn spec=built-in-extensions
  test("OnlyTheNamedExtensionsAreIn: the files placed are the named one's, without pi's packages, keys or what it does not depend on", () => {
    const cwd = temp();
    const parent = temp();
    const greeter = writeExtensionPackage(path.join(parent, "greeter"));
    writeExtensionPackage(path.join(parent, "another"));
    const { path: target } = build(cwd, [greeter]);
    assert.equal(readFileSync(target, "utf8"), '#!/usr/bin/env node\nimport "./built-in-extensions.mjs";\nbundle');
    const folder = path.join(cwd, ...extensionsFolder(target).split("/"));
    assert.deepEqual(readdirSync(folder), ["greeter"]);
    const modules = path.join(folder, "greeter", "node_modules");
    assert.deepEqual(readdirSync(modules).sort(), ["@acme", "greeter-deep", "greeter-words"]);
    assert.deepEqual(readdirSync(path.join(modules, "@acme", "greeter")).sort(), ["greeting.txt", "package.json", "prompts", "skills", "src"]);
  });

  test("of a folder under development, only what it would publish and what it names goes along", () => {
    const cwd = temp();
    const folder = writeFiles(temp(), { "package.json": { name: "x", files: ["lib", "*.json"], pi: { extensions: ["./index.ts"] } }, "index.ts": "", "lib/a.js": "", "data.json": {}, "notes.txt": "", "test/a.js": "", LICENSE: "" });
    const target = build(cwd, [folder]).path;
    assert.deepEqual(readdirSync(path.join(cwd, ...extensionsFolder(target).split("/"), "x", "node_modules", "x")).sort(), ["LICENSE", "data.json", "index.ts", "lib", "package.json"]);
  });

  test("building again without it takes its files away", () => {
    const cwd = temp();
    const { path: target } = build(cwd, [writeExtensionPackage(temp())]);
    const folder = path.join(cwd, ...extensionsFolder(target).split("/"));
    assert.ok(existsSync(folder));
    build(cwd, [], { force: true });
    assert.equal(existsSync(folder), false);
  });

  test("the module is imported first, after a first line a system reads", () => {
    assert.equal(withExtensions("code", "x.mjs"), 'import "./x.mjs";\ncode');
    assert.equal(withExtensions("#!/usr/bin/env node\r\ncode", "x.mjs"), '#!/usr/bin/env node\r\nimport "./x.mjs";\ncode');
  });
});

/** The bundling itself is Bun's. `BUN` names one; CI has it, and a machine without passes these over. */
const bun = process.env.BUN;
describe("the code Bun makes", { skip: bun === undefined && !process.env.CI ? "BUN names no Bun" : false }, () => {
  const bundle = (folders: string[]) => {
    assert.ok(bun !== undefined && execFileSync(bun, ["--version"], { encoding: "utf8" }).trim() === BUN_VERSION, `BUN must name a Bun ${BUN_VERSION}`);
    const [workspace, staging] = [temp(), temp()];
    return { staging, module: bundleExtensions(readExtensions(folders, "."), { bun, run, workspace, staging, folder: "beside" }) };
  };
  const evaluated = async (folders: string[]) => {
    const { staging, module } = bundle(folders);
    for (const folder of folders) rmSync(folder, { recursive: true });
    await import(pathToFileURL(module).href);
    return { staging, extensions: builtInExtensions() };
  };
  const loads = async (factories: sdk.ExtensionFactory[]) => {
    const global = globalThis as { greeterLoads?: string[] };
    global.greeterLoads = [];
    for (const factory of factories) await factory({ registerCommand: () => {} } as unknown as sdk.ExtensionAPI);
    return global.greeterLoads;
  };

  // openlore: scenario=NoSecondCopyOfPi spec=built-in-extensions
  test("NoSecondCopyOfPi: it runs with its folder deleted, on this program's own classes, and counts anew each time it is evaluated", async () => {
    const { staging, extensions } = await evaluated([writeExtensionPackage(temp())]);
    assert.deepEqual(extensions.map(({ name, version }) => [name, version]), [["greeter", "1.2.3"]]);
    const first = await evaluateExtension(extensions[0]!, staging, host);
    assert.deepEqual(await loads(first), [GREETING]);
    // Kept, it goes on counting; evaluated again, it starts afresh.
    assert.deepEqual(await loads(first), [GREETING.replace(" 1 ", " 2 ")]);
    assert.deepEqual(await loads(await evaluateExtension(extensions[0]!, staging, host)), [GREETING]);
    const { seen } = (await extensions[0]!.modules[0]!(
      (file) => ({ url: pathToFileURL(path.join(staging, file)).href, dirname: "", filename: "", require: createRequire(path.join(staging, file)), resolve: String }),
      (specifier) => (specifier === "@earendil-works/pi-coding-agent" ? sdk : createRequire(import.meta.url)(specifier)),
    )) as { seen?: { SessionManager: unknown } };
    assert.equal(seen?.SessionManager, sdk.SessionManager);
  });

  // openlore: scenario=AMissingImportIsNamed spec=built-in-extensions
  test("AMissingImportIsNamed: the extension, the file and the package are, and an optional one is not refused", () => {
    const folder = writeFiles(temp(), {
      "package.json": { name: "broken", pi: { extensions: ["./index.ts"] } },
      "index.ts": 'import "./inner.ts";\nexport default () => {};\n',
      "inner.ts": 'import gone from "gone";\ntry { require("optional-and-absent"); } catch {}\nconsole.log(gone);\n',
    });
    assert.throws(() => bundle([folder]), (error) => refusal(/broken: inner\.ts imports "gone", which is not installed with it/)(error) && !(error as Error).message.includes("optional-and-absent"));
  });

  test("a dependency already bundled, with a `require` of its own, is left as it is", async () => {
    const folder = writeFiles(temp(), {
      "package.json": { name: "packed", dependencies: { prebuilt: "1.0.0" }, pi: { extensions: ["./index.js"] } },
      "index.js": 'const prebuilt = require("prebuilt"); module.exports = () => { globalThis.packedSaid = prebuilt; };',
      "node_modules/prebuilt/package.json": { name: "prebuilt", version: "1.0.0", main: "index.js" },
      "node_modules/prebuilt/index.js": `module.exports = (function (modules) {
        const load = (id) => { const module = { exports: {} }; modules[id](load, module, module.exports); return module.exports; };
        return load(0);
      })([function (require, module, exports) { module.exports = "from " + require(1); }, function (require, module, exports) { module.exports = require("two"); }]
        .concat([]).reduce((all, one, id) => Object.assign(all, { [id]: one }), { two: function (require, module, exports) { module.exports = "inside"; } }));`,
    });
    const { staging, extensions } = await evaluated([folder]);
    const [factory] = await evaluateExtension(extensions[0]!, staging, host);
    await factory!({} as sdk.ExtensionAPI);
    assert.equal((globalThis as unknown as { packedSaid: string }).packedSaid, "from inside");
  });

  test("a dependency in TypeScript's UMD form goes in with what it loads", async () => {
    const folder = writeFiles(temp(), {
      "package.json": { name: "umd", dependencies: { universal: "1.0.0" }, pi: { extensions: ["./index.js"] } },
      "index.js": 'const { said } = require("universal"); module.exports = () => { globalThis.umdSaid = said; };',
      "node_modules/universal/package.json": { name: "universal", version: "1.0.0", main: "index.js" },
      "node_modules/universal/index.js": `(function (factory) {
        if (typeof module === "object" && typeof module.exports === "object") { var v = factory(require, exports); if (v !== undefined) module.exports = v; }
        else if (typeof define === "function" && define.amd) { define(["require", "exports", "./inner"], factory); }
      })(function (require, exports) { exports.said = require("./inner"); });`,
      "node_modules/universal/inner.js": 'module.exports = "from its own file";',
    });
    const { staging, extensions } = await evaluated([folder]);
    const [factory] = await evaluateExtension(extensions[0]!, staging, host);
    await factory!({} as sdk.ExtensionAPI);
    assert.equal((globalThis as unknown as { umdSaid: string }).umdSaid, "from its own file");
  });

  test("one in CommonJS runs; a native module, and an optional package that is absent, are looked for beside the program when asked for", async () => {
    const folder = writeFiles(temp(), {
      "package.json": { name: "native", pi: { extensions: ["./index.js"] } },
      "binding.node": "not a real one",
      "index.js": `Object.defineProperty(exports, "__esModule", { value: true });
      exports.default = () => {
        globalThis.nativeSaid = [];
        try { require("./binding.node"); } catch (error) { globalThis.nativeSaid.push(String(error)); }
        try { require("absent"); } catch (error) { globalThis.nativeSaid.push(error.code); }
        globalThis.nativeSaid.push(__dirname);
      };`,
    });
    const { staging, extensions } = await evaluated([folder]);
    const [factory] = await evaluateExtension(extensions[0]!, staging, host);
    await factory!({} as sdk.ExtensionAPI);
    const [binding, absent, dirname] = (globalThis as unknown as { nativeSaid: string[] }).nativeSaid;
    const place = path.join(staging, "beside", "native", "node_modules", "native");
    assert.ok(binding!.includes("binding.node"), binding);
    assert.equal(absent, "MODULE_NOT_FOUND");
    assert.equal(dirname, place);
  });
});
