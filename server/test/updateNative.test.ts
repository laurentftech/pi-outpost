import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, test } from "node:test";
import { nativePackageFor, type InstallChannel, npmChangeInvocation, npmInstallInvocation, NODE_PACKAGE, runUpdateCommand } from "../src/update.ts";
import { runNativeSwitch } from "../src/updateNative.ts";

const NATIVE = "@pi-outpost/native-linux-x64";
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

/**
 * An npm that really writes and removes the packages' folders, under its own rule: one package per command.
 * `fails` is asked before each command, and may break it.
 */
async function machine(over: { node?: string; native?: string; latest?: string; fails?: (command: string) => boolean; starts?: (program: string) => boolean } = {}) {
  const prefix = await mkdtemp(path.join(os.tmpdir(), "pi-outpost-switch-"));
  roots.push(prefix);
  const root = path.join(prefix, "node_modules");
  await mkdir(root);
  const latest = over.latest ?? "0.91.0";
  const put = async (modules: string, name: string, version: string) => {
    const home = path.join(modules, ...name.split("/"));
    await mkdir(home, { recursive: true });
    await writeFile(path.join(home, "package.json"), JSON.stringify({ name, version }));
  };
  if (over.node) await put(root, "pi-outpost", over.node);
  if (over.native) await put(root, NATIVE, over.native);
  const installed = async (name: string) => {
    const file = path.join(root, ...name.split("/"), "package.json");
    return existsSync(file) ? (JSON.parse(await readFile(file, "utf8")) as { version: string }).version : undefined;
  };

  const lines: string[] = [];
  const commands: string[] = [];
  const install = async (_command: string, args: string[], _env?: NodeJS.ProcessEnv, cwd?: string) => {
    // On Windows the whole command is cmd.exe's last argument.
    const command = process.platform === "win32" ? args.at(-1)!.replace(/^npm\.cmd /, "") : args.join(" ");
    commands.push(command);
    if (over.fails?.(command)) return 1;
    const target = command.split(" ").at(-1)!;
    if (command.startsWith("uninstall -g")) {
      await rm(path.join(root, ...target.split("/")), { recursive: true, force: true });
      return 0;
    }
    const at = target.lastIndexOf("@");
    const [name, asked] = [target.slice(0, at), target.slice(at + 1)];
    const version = asked === "latest" ? latest : asked;
    if (!command.startsWith("install -g")) {
      assert.ok(cwd, "tried in a folder of its own");
      await put(path.join(cwd, "node_modules"), name, version);
      return 0;
    }
    if (await installed(name === NATIVE ? "pi-outpost" : NATIVE)) return 1; // EEXIST
    await put(root, name, version);
    return 0;
  };
  const versionOf = async (program: string) => {
    const file = path.join(path.dirname(program), "package.json");
    if (!existsSync(file) || over.starts?.(program) === false) return undefined;
    return (JSON.parse(await readFile(file, "utf8")) as { version: string }).version;
  };
  const go = (options: { checkOnly?: boolean; channel?: InstallChannel; native?: null; lookupImpl?: () => Promise<unknown>; checkingDisabled?: boolean } = {}) =>
    runNativeSwitch({
      version: over.node ?? over.native ?? "0.90.0",
      checkOnly: false,
      channel: "global",
      native: { name: NATIVE },
      published: { name: NATIVE },
      globalRoot: root,
      lookupImpl: async () => latest,
      install,
      versionOf,
      log: (line) => lines.push(line),
      ...options,
    });
  return { go, commands, root, said: () => lines.join("\n"), node: () => installed("pi-outpost"), native: () => installed(NATIVE), beside: async () => (await readdir(prefix)).sort() };
}

describe("update --native", () => {
  // openlore: scenario=SwitchesToTheNativePackage spec=update
  test("SwitchesToTheNativePackage: tried first, then exchanged, each command said before it runs", async () => {
    const it = await machine({ node: "0.90.0" });
    assert.equal(await it.go(), 0, it.said());
    assert.deepEqual([await it.node(), await it.native()], [undefined, "0.91.0"]);
    assert.deepEqual(it.commands, [
      `install --no-audit --no-fund ${NATIVE}@latest`,
      "uninstall -g pi-outpost",
      `install -g --prefer-offline ${NATIVE}@latest`,
    ]);
    for (const command of it.commands) assert.ok(it.said().includes(command), command);
    assert.match(it.said(), /installed @pi-outpost\/native-linux-x64 0\.91\.0.*Restart the server/);
    assert.deepEqual(await it.beside(), ["node_modules"], "the trial's folder is gone");
  });

  // openlore: scenario=TheNativeProgramIsTriedFirst spec=update
  test("TheNativeProgramIsTriedFirst: one that cannot be fetched or does not start changes nothing", async () => {
    const unfetched = await machine({ node: "0.90.0", fails: (command) => command.startsWith("install --no-audit") });
    const unstarted = await machine({ node: "0.90.0", starts: () => false });
    for (const [it, reason] of [[unfetched, /npm could not install it; nothing was changed/], [unstarted, /does not start on this machine; nothing was changed/]] as const) {
      assert.equal(await it.go(), 1);
      assert.match(it.said(), reason);
      assert.equal(it.commands.length, 1, "only the trial ran");
      assert.deepEqual([await it.node(), await it.native(), await it.beside()], ["0.90.0", undefined, ["node_modules"]]);
    }
  });

  // openlore: scenario=AFailedSwitchPutsTheNodePackageBack spec=update
  test("AFailedSwitchPutsTheNodePackageBack: at the version it had, whether npm refuses or the program does not start", async () => {
    const refused = await machine({ node: "0.90.0", fails: (command) => command.includes("--prefer-offline") });
    // Starts in the trial's folder, and not once installed.
    const broken = await machine({ node: "0.90.0", starts: (program) => program.includes(".pi-outpost-native-") });
    for (const it of [refused, broken]) {
      assert.equal(await it.go(), 1);
      assert.deepEqual([await it.node(), await it.native()], ["0.90.0", undefined], it.said());
      assert.equal(it.commands.at(-1), "install -g --allow-scripts=node-pty,koffi pi-outpost@0.90.0");
      assert.match(it.said(), /pi-outpost 0\.90\.0 is installed as before/);
    }
  });

  // openlore: scenario=TheCommandToTypeIsGivenWhenNothingCouldBePutBack spec=update
  test("TheCommandToTypeIsGivenWhenNothingCouldBePutBack", async () => {
    const it = await machine({ node: "0.90.0", fails: (command) => command.startsWith("install -g") });
    assert.equal(await it.go(), 1);
    assert.match(it.said(), /may be missing now.*\n.*npm(?:\.cmd)? install -g --allow-scripts=node-pty,koffi pi-outpost@0\.90\.0$/);
    assert.doesNotMatch(it.said(), /as before/);
  });

  // openlore: scenario=APackageInUseIsLeftAsItIs spec=update
  test("APackageInUseIsLeftAsItIs: npm cannot remove it, and nothing else is attempted", async () => {
    const it = await machine({ node: "0.90.0", fails: (command) => command.startsWith("uninstall") });
    assert.equal(await it.go(), 1);
    assert.equal(it.commands.at(-1), "uninstall -g pi-outpost");
    assert.deepEqual([await it.node(), await it.native()], ["0.90.0", undefined]);
    assert.match(it.said(), /still installed. If a server is running, stop it/);
  });

  // openlore: scenario=BothPackagesBecomeTheNativeOne spec=update
  test("BothPackagesBecomeTheNativeOne: 0.90.0 allowed them side by side", async () => {
    const it = await machine({ node: "0.90.0", native: "0.90.0" });
    assert.equal(await it.go(), 0, it.said());
    assert.deepEqual([await it.node(), await it.native()], [undefined, "0.91.0"]);
  });

  // openlore: scenario=TheNativePackageAloneIsOnlyUpdated spec=update
  test("TheNativePackageAloneIsOnlyUpdated", async () => {
    const it = await machine({ native: "0.90.0" });
    assert.equal(await it.go(), 0, it.said());
    assert.deepEqual(it.commands, [`install -g ${NATIVE}@latest`]);
    assert.equal(await it.native(), "0.91.0");
  });

  // openlore: scenario=CheckSaysWhatTheSwitchWouldDo spec=update
  test("CheckSaysWhatTheSwitchWouldDo: both versions, and npm changes nothing", async () => {
    const it = await machine({ node: "0.90.0" });
    assert.equal(await it.go({ checkOnly: true }), 0);
    assert.deepEqual(it.commands, []);
    assert.match(it.said(), /pi-outpost 0\.90\.0 runs on Node; @pi-outpost\/native-linux-x64 0\.91\.0/);
  });

  // openlore: scenario=NoSwitchWithoutAFittingProgram spec=update
  test("NoSwitchWithoutAFittingProgram: no program for the system, none published, an older one, or checks turned off", async () => {
    const cases = [
      [{ native: null }, {}, /no precompiled program is published for this system/],
      [{ lookupImpl: async () => { throw new Error("404 Not Found"); } }, {}, /could not look up.*404 Not Found\n.*nothing was changed/],
      [{}, { latest: "0.89.0" }, /still at 0\.89\.0, older than pi-outpost 0\.90\.0; nothing was changed/],
      [{ checkingDisabled: true }, {}, /update checking is disabled/],
    ] as const;
    for (const [options, setup, reason] of cases) {
      const it = await machine({ node: "0.90.0", ...setup });
      assert.equal(await it.go(options), 1);
      assert.match(it.said(), reason);
      assert.deepEqual([it.commands, await it.node()], [[], "0.90.0"]);
    }
  });

  test("an installation npm did not make is refused as by a plain update", async () => {
    for (const [channel, reason] of [["checkout", /git pull/], ["ephemeral", /npx @pi-outpost\/native-linux-x64/], ["executable", /self-contained executable/], ["unknown", /cannot tell how/]] as const) {
      const it = await machine({ node: "0.90.0" });
      assert.equal(await it.go({ channel }), 1);
      assert.match(it.said(), reason);
      assert.deepEqual(it.commands, []);
    }
  });

  // openlore: scenario=APlainUpdateNeverSwitches spec=update
  test("APlainUpdateNeverSwitches: the package on Node stays the package on Node", async () => {
    const lines: string[] = [];
    const installs: string[] = [];
    await runUpdateCommand({
      version: "0.90.0", checkOnly: false, channel: "global", published: NODE_PACKAGE, lookupImpl: async () => "0.91.0",
      install: async (_command, args) => (installs.push(args.join(" ")), 0), log: (line) => lines.push(line),
    });
    assert.equal(installs.length, 1);
    assert.match(installs[0], / pi-outpost@latest$/);
  });

  test("every published package is found from its system, and no other", () => {
    assert.deepEqual(
      ([["win32", "x64"], ["linux", "x64"], ["darwin", "arm64"], ["darwin", "x64"], ["linux", "arm64"], ["win32", "arm64"], ["freebsd", "x64"]] as const).map(([platform, arch]) => nativePackageFor(platform, arch)?.name),
      ["windows-x64", "linux-x64", "macos-arm64", "macos-x64"].map((system): string | undefined => `@pi-outpost/native-${system}`).concat([undefined, undefined, undefined]),
    );
  });

  test("on Windows cmd.exe reads fixed words, a package name and an exact version, never the registry", () => {
    const back = npmInstallInvocation("https://r.example/?a&b", "win32", NODE_PACKAGE, "0.90.0");
    assert.deepEqual(back.args, ["/d", "/s", "/c", "npm.cmd install -g --allow-scripts=node-pty,koffi pi-outpost@0.90.0"]);
    assert.equal(back.env.npm_config_registry, "https://r.example/?a&b");
    assert.throws(() => npmInstallInvocation(undefined, "win32", NODE_PACKAGE, "1.0.0 & calc"), /not an exact version/);
    assert.deepEqual(npmChangeInvocation(["uninstall", "-g"], "pi-outpost", undefined, "win32").args.at(-1), "npm.cmd uninstall -g pi-outpost");
  });
});
