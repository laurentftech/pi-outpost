/**
 * `pi-outpost update --native`: from the package on Node to the precompiled program.
 *
 * npm gives a command to one package only, so the two cannot be installed together and one has to go before the
 * other arrives. In between there is no `pi-outpost` at all. So the program is first downloaded and started in a
 * folder of its own, where it can fail without harm, and what was installed is put back if the exchange fails.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { removeTree } from "./removeTree.ts";
import {
  currentEvidence,
  detectChannel,
  fetchLatestVersion,
  globalNodeModules,
  isNewer,
  nativePackageFor,
  NODE_PACKAGE,
  npmChangeInvocation,
  type NpmInstallInvocation,
  npmExactVersion,
  npmInstallInvocation,
  type PublishedPackage,
  refuseToInstall,
  runInstaller,
  runningPackage,
  runUpdateCommand,
  type UpdateCommandOptions,
} from "./update.ts";

export interface NativeSwitchOptions extends Omit<UpdateCommandOptions, "install"> {
  /** The native package for this system. Found from the system, except in tests, where `null` is a system without one. */
  native?: PublishedPackage | null;
  /** npm's global `node_modules`. */
  globalRoot?: string;
  install?: (command: string, args: string[], env?: NodeJS.ProcessEnv, cwd?: string) => Promise<number>;
  /** The version a program prints, or undefined when it does not start. */
  versionOf?: (program: string) => Promise<string | undefined>;
}

const PROGRAM = process.platform === "win32" ? "pi-outpost.exe" : "pi-outpost";

export async function runNativeSwitch(options: NativeSwitchOptions): Promise<number> {
  const say = options.log ?? ((line: string) => console.log(line));
  const native = options.native === undefined ? nativePackageFor() : (options.native ?? undefined);
  if (native === undefined) {
    say(`[pi] no precompiled program is published for this system (${process.platform} ${process.arch}); nothing was changed`);
    return 1;
  }
  const channel = options.channel ?? detectChannel(currentEvidence(options.version));
  if (refuseToInstall(channel, native, options.version, say)) return 1;

  const root = options.globalRoot ?? globalNodeModules();
  if (root === undefined) {
    say(`[pi] npm did not say where it installs global packages; nothing was changed`);
    return 1;
  }
  const replaced = await installedVersion(root, NODE_PACKAGE.name);
  if (replaced === undefined) {
    // The native package runs, alone: moving to it is only bringing it up to date.
    const { native: _native, globalRoot: _root, versionOf: _versionOf, ...update } = options;
    return await runUpdateCommand({ ...update, published: options.published ?? runningPackage() });
  }

  if (options.checkingDisabled) {
    say(`[pi] update checking is disabled: ${options.disabledReason ?? "configuration"}`);
    return 1;
  }
  const check = await fetchLatestVersion(options.version, {
    packageName: native.name,
    ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
    ...(options.registry ? { registry: options.registry } : {}),
  });
  if (check.status === "failed") {
    say(`[pi] could not look up ${native.name}: ${check.reason}`);
    say(`[pi] nothing was changed`);
    return 1;
  }
  if (isNewer(replaced, check.latest)) {
    say(`[pi] ${native.name} is still at ${check.latest}, older than pi-outpost ${replaced}; nothing was changed`);
    return 1;
  }
  say(`[pi] pi-outpost ${replaced} runs on Node; ${native.name} ${check.latest} is the precompiled program`);
  if (options.checkOnly) {
    say(`[pi] "pi-outpost update --native" would replace the first with the second`);
    return 0;
  }

  const install = options.install ?? runInstaller;
  const versionOf = options.versionOf ?? printedVersion;
  const run = async (invocation: NpmInstallInvocation, cwd?: string) => {
    say(`[pi] running: ${invocation.displayCommand} ${invocation.displayArgs.join(" ")}`);
    return await install(invocation.command, invocation.args, invocation.env, cwd);
  };
  const programIn = (modules: string) => path.join(modules, ...native.name.split("/"), PROGRAM);

  say(`[pi] trying it first, beside what is installed`);
  const tried = await tryIt(root, async (folder) => {
    if ((await run(npmChangeInvocation(["install", "--no-audit", "--no-fund"], `${native.name}@latest`, options.registry), folder)) !== 0) return "npm could not install it";
    const version = await versionOf(programIn(path.join(folder, "node_modules")));
    return version === undefined ? "it does not start on this machine" : { version };
  });
  if (typeof tried === "string") {
    say(`[pi] ${tried}; nothing was changed`);
    return 1;
  }

  // Interrupted here, there might be no pi-outpost left: npm gets the Ctrl-C as well and stops, and what follows puts it back.
  const ignore = () => {};
  process.on("SIGINT", ignore).on("SIGTERM", ignore);
  try {
    const removed = await run(npmChangeInvocation(["uninstall", "-g"], NODE_PACKAGE.name));
    if (removed !== 0 && (await installedVersion(root, NODE_PACKAGE.name)) === replaced) {
      // npm moves the whole folder aside or leaves it: on Windows it cannot while a server runs from it.
      say(`[pi] npm could not remove pi-outpost ${replaced}, which is still installed. If a server is running, stop it and try again`);
      return 1;
    }
    if (removed === 0) {
      // From npm's cache, which the trial filled: the exchange does not wait for the network, nor get another version.
      const installed = await run(npmChangeInvocation(["install", "-g", "--prefer-offline"], `${native.name}@latest`, options.registry));
      if (installed === 0 && (await versionOf(programIn(root))) === tried.version) {
        say(`[pi] installed ${native.name} ${tried.version}: "pi-outpost" now starts it. Restart the server to run it`);
        return 0;
      }
      if (installed === 0) await run(npmChangeInvocation(["uninstall", "-g"], native.name));
    }

    say(`[pi] the exchange failed; putting pi-outpost ${replaced} on Node back`);
    const back = npmInstallInvocation(options.registry, process.platform, NODE_PACKAGE, replaced);
    if ((await run(back)) === 0 && (await installedVersion(root, NODE_PACKAGE.name)) === replaced) {
      say(`[pi] pi-outpost ${replaced} is installed as before`);
    } else {
      say(`[pi] pi-outpost may be missing now. Stop any server still running, then type:`);
      say(`[pi]   ${back.displayCommand} ${back.displayArgs.join(" ")}`);
    }
    return 1;
  } finally {
    process.off("SIGINT", ignore).off("SIGTERM", ignore);
  }
}

/** Beside npm's global packages: the same disk and the same rights as the real installation will have. */
async function tryIt<T>(root: string, trial: (folder: string) => Promise<T>): Promise<T | string> {
  let folder: string;
  try {
    folder = await fs.mkdtemp(path.join(path.dirname(root), ".pi-outpost-native-"));
  } catch (error) {
    return `cannot write beside npm's global packages (${error instanceof Error ? error.message : String(error)})`;
  }
  try {
    // Its own project, or npm would install into the nearest one above it.
    await fs.writeFile(path.join(folder, "package.json"), '{ "private": true }\n');
    return await trial(folder);
  } finally {
    await removeTree(folder, { maxRetries: 10, retryDelay: 200 }).catch(() => {});
  }
}

async function installedVersion(root: string, name: string): Promise<string | undefined> {
  try {
    const { version } = JSON.parse(await fs.readFile(path.join(root, name, "package.json"), "utf8")) as { version: string };
    return npmExactVersion(version);
  } catch {
    return undefined;
  }
}

async function printedVersion(program: string): Promise<string | undefined> {
  const { execFile } = process.getBuiltinModule("node:child_process");
  return await new Promise((resolve) => {
    // A minute: an antivirus may read the whole program before its first start.
    execFile(program, ["--version"], { encoding: "utf8", timeout: 60_000, windowsHide: true }, (error, stdout) => resolve(error ? undefined : stdout.trim() || undefined));
  });
}
