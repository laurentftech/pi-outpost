/**
 * Finding out that a newer pi-outpost exists, and moving to it.
 *
 * The whole difficulty is that "update" means four different things depending on
 * how the running copy was installed, and getting it wrong is worse than doing
 * nothing: `npm install -g` from a source checkout installs a *second* copy
 * somewhere else and leaves the running one untouched, while reporting success.
 * So the channel is inferred from evidence, and an installation that matches
 * nothing is refused rather than guessed at.
 *
 * Detection is a pure function over evidence the caller gathers, so every branch
 * is testable without a global install, an npx cache, or a compiled binary.
 */
import fs from "node:fs/promises";
import type { OutpostUpdateNotice } from "@pi-outpost/shared";
import { realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isStandaloneExecutable, ownExecutable } from "./standalone.ts";

/** How the running copy was installed, which decides what upgrading it means. */
export type InstallChannel =
  /** A source checkout: the version was never replaced at build time. */
  | "checkout"
  /** A one-off runner (npx and friends) that fetches on every invocation. */
  | "ephemeral"
  /** A globally installed package — the one case worth automating. */
  | "global"
  /** A single-file executable with the runtime baked in. */
  | "executable"
  /** Evidence that matches none of the above. Refuse; do not guess. */
  | "unknown";

/** What detection looks at. Gathered by the caller so the rule itself stays pure. */
export interface ChannelEvidence {
  /** Build-time version, or "dev" when it was never substituted. */
  version: string;
  /**
   * The script node was asked to run, absent in a SEA — with symlinks resolved.
   *
   * `process.argv[1]` is the path as typed, and npm's global install is reached
   * through `<prefix>/bin/<name>`, a symlink into `<prefix>/lib/node_modules`.
   * Classifying the link itself finds no `node_modules` segment and calls a
   * perfectly ordinary global install "unknown", so the real file is what the
   * rule sees. The unresolved path is still what the refusal prints: that is the
   * one the user typed and can check.
   */
  entryPath: string | undefined;
  /** `process.execPath` — node itself, or the self-contained binary. */
  execPath: string;
  /** Whether the runtime reports being a single-file executable. */
  isSea: boolean;
  /**
   * npm's global `node_modules`, when it can be discovered.
   *
   * Without it a `node_modules` path cannot be told from a project's own dependency
   * tree, and the safe answer is "unknown" — refuse and print the evidence — rather
   * than a guess that installs into the wrong place.
   */
  globalRoot?: string;
}

/** Path segments that mark a one-off runner's cache, on every platform. */
const EPHEMERAL_SEGMENTS = ["_npx", ".npx"];

const segments = (pathname: string): string[] => pathname.split(/[\\/]/);

/**
 * Which installation the running process belongs to.
 *
 * Order matters and is deliberate — first match wins:
 *
 * 1. **checkout**, from the version alone. A working tree has no published
 *    version to be behind, and this is the one signal no path can fake.
 * 2. **executable**, because one has no script entry to reason about — unless it is a
 *    native package's own, which the next two then tell apart by its path.
 * 3. **ephemeral**, before `global`: an npx cache *is* a `node_modules` tree, so
 *    testing for `node_modules` first would call every npx run a global install
 *    and try to upgrade it.
 * 4. **global**, the remaining published-and-installed case.
 *
 * `npm_config_global` is deliberately not consulted. It describes the npm
 * invocation that started the process — absent when the binary is run directly,
 * and present when some wrapper script happens to set it.
 */
export function detectChannel(evidence: ChannelEvidence): InstallChannel {
  if (evidence.version === "dev") return "checkout";
  // An executable npm installed is upgraded like the package it is.
  const native = evidence.isSea ? nativePackageAt(evidence.execPath) : undefined;
  if (evidence.isSea && native === undefined) return "executable";

  const entry = native === undefined ? evidence.entryPath : evidence.execPath;
  if (entry === undefined || entry === "") return "unknown";

  const parts = segments(entry);
  if (parts.some((part) => EPHEMERAL_SEGMENTS.includes(part))) return "ephemeral";
  // `node_modules` alone is not a global install — it is also every project that
  // depends on pi-outpost, and `./node_modules/.bin/pi-outpost` reaches here. Calling
  // that global would make `update` run `npm install -g`, which upgrades or creates a
  // *different* copy somewhere else and reports success for the local one still
  // running. That is precisely the failure the channel exists to prevent, so the
  // global root has to be known rather than assumed.
  if (parts.includes("node_modules")) {
    const root = evidence.globalRoot;
    if (root === undefined || root === "") return "unknown";
    // npm says its folder as it was configured, and a program knows its real one: under a version
    // manager's link, or macOS' /var, the two differ.
    return isInside(entry, root) || isInside(realPath(entry), realPath(root)) ? "global" : "unknown";
  }
  return "unknown";
}

function realPath(file: string): string {
  try {
    return realpathSync.native(file); // unlike the other, it also expands Windows' short names (RUNNER~1)
  } catch {
    return file;
  }
}

/** Path containment, case-insensitively on the platforms that need it. */
function isInside(child: string, parent: string): boolean {
  const normalise = (value: string) => {
    const trimmed = value.replace(/[\\/]+$/, "");
    return process.platform === "win32" ? trimmed.toLowerCase().replace(/\//g, "\\") : trimmed;
  };
  const a = normalise(child);
  const b = normalise(parent);
  return a === b || a.startsWith(b + (process.platform === "win32" ? "\\" : "/"));
}

// --- what the registry says ---------------------------------------------------

/** The package this binary is published as. */
export const PACKAGE_NAME = "pi-outpost";

/** What npm installed. Every one of them gives the command `pi-outpost`. */
export interface PublishedPackage {
  name: string;
  /** Its dependencies whose install script must run, for `--allow-scripts`. */
  scripts?: string;
}
export const NODE_PACKAGE: PublishedPackage = { name: PACKAGE_NAME, scripts: "node-pty,koffi" };
/** The precompiled programs, one package per system (native/manifest.mjs). None has an install script to allow. */
export const NATIVE_PACKAGES: PublishedPackage[] = [
  { name: "@pi-outpost/native-windows-x64" },
  { name: "@pi-outpost/native-linux-x64" },
  { name: "@pi-outpost/native-macos-arm64" },
  { name: "@pi-outpost/native-macos-x64" },
];

/** The native package for a system, or undefined where none is published. */
export function nativePackageFor(platform: NodeJS.Platform = process.platform, arch: string = process.arch): PublishedPackage | undefined {
  const system = { win32: "windows", linux: "linux", darwin: "macos" }[platform as string];
  return NATIVE_PACKAGES.find(({ name }) => name === `@pi-outpost/native-${system}-${arch}`);
}

/** The native package an executable is part of, or undefined: one downloaded, or built by `build-exe`. */
function nativePackageAt(execPath: string): PublishedPackage | undefined {
  // Where npm puts it and nowhere else: the package's own folder, directly in a `node_modules`.
  const folder = segments(execPath).slice(0, -1);
  return NATIVE_PACKAGES.find(({ name }) => folder.slice(-3).join("/").toLowerCase() === `node_modules/${name}`);
}

/** The package to look up and to install for the running copy. */
export const publishedPackage = (evidence: Pick<ChannelEvidence, "isSea" | "execPath">): PublishedPackage =>
  (evidence.isSea ? nativePackageAt(evidence.execPath) : undefined) ?? NODE_PACKAGE;

/**
 * Where a standalone executable comes from now.
 *
 * It used to be "rebuild it yourself, see docs" — true when no binary was
 * distributed. Releases carry one per platform since ship-standalone-executables,
 * so the refusal can point at a download instead of a build procedure.
 */
export const RELEASES_URL = "https://github.com/laurentftech/pi-outpost/releases";

/** A version's GitHub Release: the release workflow creates one per tag, notes included. */
export const releaseNotesUrl = (version: string): string => `${RELEASES_URL}/tag/v${version}`;

/** Used only when npm is not installed (not when npm reports a registry error). */
export const PUBLIC_REGISTRY = "https://registry.npmjs.org";

/**
 * The environment for a short-lived npm child, with the parent's coverage sink blanked.
 *
 * Under `--experimental-test-coverage` node exports NODE_V8_COVERAGE, and any child
 * that has it writes its own coverage file into the same directory. npm is a large
 * program and these calls have a five-second ceiling, so a slow one is killed partway
 * through writing — and the parent's reporter then dies on the truncated file with
 * "failed to parse coverage". Every test passes and the job fails anyway, naming
 * nothing. The same reasoning as server/test/childEnv.mjs, at the other spawn site.
 *
 * Blanked, not removed: node's child_process copies the parent's NODE_V8_COVERAGE
 * into any child environment that does not name it, so a removed key comes straight
 * back. An empty value is kept, and turns coverage off in the child.
 *
 * Nothing is lost: npm's own coverage was never attributable to this project.
 */
function envForNpm(): NodeJS.ProcessEnv {
  return { ...process.env, NODE_V8_COVERAGE: "" };
}

/**
 * How to run npm, as an argv vector.
 *
 * On Windows `npm` is `npm.cmd`, a batch file: `CreateProcess` cannot execute it,
 * so every `execFile`/`spawn` of the bare name fails with ENOENT before npm is
 * ever consulted. The registry probe swallowed that and fell back to the public
 * registry, and the installer reported "the installer exited with 1" — on the
 * one deployment this code exists to serve, a site air-gapped behind an internal
 * proxy whose address lives only in the operator's `.npmrc`, which npm alone can
 * read. Reported from such a site, on Windows, where this had never worked.
 *
 * The Windows lookup and installer builders below therefore invoke `cmd.exe`
 * with fixed command text and keep configuration values in npm's environment.
 *
 * `npm_execpath` still wins where npm exported it: that is npm telling us which
 * npm is running, and it is a `.js` file run by this node, on every platform.
 */
export function npmExecutable(platform: NodeJS.Platform = process.platform): string {
  return platform === "win32" ? "npm.cmd" : "npm";
}

/**
 * Registry lookups additionally prefer the npm that started this process, when there
 * is one. The installer deliberately does not: it must run the npm the operator
 * would run by hand, reading their own configuration, rather than whichever npm
 * happened to launch the server.
 */
export function npmCommand(
  platform: NodeJS.Platform = process.platform,
  execpath: string | undefined = process.env.npm_execpath,
): [command: string, argv: string[]] {
  if (execpath) return [process.execPath, [execpath]];
  return [npmExecutable(platform), []];
}

export interface NpmViewInvocation {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
}

function npmEnvironmentWithOverride(
  registry: string | undefined,
  base: NodeJS.ProcessEnv = envForNpm(),
): NodeJS.ProcessEnv {
  if (!registry) return { ...base };
  const env = Object.fromEntries(
    Object.entries(base).filter(([key]) => key.toLowerCase() !== "npm_config_registry"),
  );
  env.npm_config_registry = registry;
  return env;
}

/**
 * Build the npm-view process without asking a shell to parse configuration data.
 *
 * Windows cannot execute npm.cmd directly through execFile. When there is no
 * npm_execpath to run with Node, cmd.exe receives a completely fixed command
 * string; the optional registry travels through npm's environment instead. That
 * keeps registry URLs (and their shell metacharacters) out of cmd.exe's input.
 */
/**
 * A package name, checked against npm's own rules before it goes anywhere near a
 * command line. The names come from the agent's settings, and on Windows the lookup
 * runs through cmd.exe: a name is the one piece of that command a file controls.
 */
export function npmPackageName(name: string): string {
  if (!/^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/.test(name) || name.length > 214) {
    throw new Error(`"${name}" is not an npm package name`);
  }
  return name;
}

/**
 * An exact version, or the `latest` dist-tag. The only other piece of an `npm view`
 * command line a user controls, so it is held to the same rule as the name: no range,
 * no tag, nothing cmd.exe would read as syntax.
 */
export function npmExactVersion(version: string): string {
  if (version === "latest") return version;
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version) || version.length > 64) {
    throw new Error(`"${version}" is not an exact version`);
  }
  return version;
}

export function npmViewInvocation(
  registry?: string,
  platform: NodeJS.Platform = process.platform,
  npmExecPath = process.env.npm_execpath,
  packageName: string = PACKAGE_NAME,
  version = "latest",
): NpmViewInvocation {
  const viewArgs = ["view", `${npmPackageName(packageName)}@${npmExactVersion(version)}`, "version", "--json"];
  if (platform === "win32" && !npmExecPath?.trim()) {
    return {
      command: "cmd.exe",
      args: ["/d", "/s", "/c", `npm.cmd ${viewArgs.join(" ")}`],
      env: npmEnvironmentWithOverride(registry),
    };
  }

  const [command, prefix] = npmCommand(platform, npmExecPath);
  return {
    command,
    args: [...prefix, ...viewArgs, ...(registry ? ["--registry", registry] : [])],
    env: envForNpm(),
  };
}

/**
 * Build the process that asks npm where its global `node_modules` is.
 *
 * The same rule as `npmViewInvocation`, for the same reason. Run as a bare `npm.cmd`,
 * current Node refuses to start a batch file without a shell (CVE-2024-27980); the
 * error was swallowed, the global root stayed unknown, and on Windows `pi-outpost
 * update` refused a global install it had just found a newer version for.
 */
export function npmRootInvocation(
  platform: NodeJS.Platform = process.platform,
  npmExecPath = process.env.npm_execpath,
): NpmViewInvocation {
  if (platform === "win32" && !npmExecPath?.trim()) {
    return {
      command: "cmd.exe",
      args: ["/d", "/s", "/c", "npm.cmd root -g"],
      env: envForNpm(),
    };
  }
  const [command, prefix] = npmCommand(platform, npmExecPath);
  return { command, args: [...prefix, "root", "-g"], env: envForNpm() };
}

export interface NpmInstallInvocation extends NpmViewInvocation {
  displayCommand: string;
  displayArgs: string[];
}

/**
 * Build a Windows-safe npm command that changes packages, keeping registry data out of cmd.exe.
 *
 * On Windows `args` and `target` are the text cmd.exe reads: fixed words, a checked package name, a checked version.
 */
export function npmChangeInvocation(args: string[], target: string, registry?: string, platform: NodeJS.Platform = process.platform): NpmInstallInvocation {
  const displayCommand = npmExecutable(platform);
  const displayArgs = [...args, ...(registry ? ["--registry", registry] : []), target];
  if (platform === "win32") {
    return {
      command: "cmd.exe",
      args: ["/d", "/s", "/c", ["npm.cmd", ...args, target].join(" ")],
      env: npmEnvironmentWithOverride(registry, process.env),
      displayCommand,
      displayArgs,
    };
  }
  return { command: displayCommand, args: displayArgs, env: { ...process.env }, displayCommand, displayArgs };
}

/** The global installation of a package, at its newest version unless an exact one is named. */
export function npmInstallInvocation(
  registry?: string,
  platform: NodeJS.Platform = process.platform,
  published: PublishedPackage = NODE_PACKAGE,
  version = "latest",
): NpmInstallInvocation {
  const policy = published.scripts === undefined ? [] : [`--allow-scripts=${published.scripts}`];
  return npmChangeInvocation(["install", "-g", ...policy], `${npmPackageName(published.name)}@${npmExactVersion(version)}`, registry, platform);
}

/** Long enough for a slow link, short enough that `update --check` stays a command. */
export const REGISTRY_TIMEOUT_MS = 10_000;

/**
 * Three answers, and the third is the one that matters.
 *
 * "could not check" must never collapse into "current": an operator who is told
 * they are up to date because a proxy ate the request has been told something
 * false, and will not ask again.
 */
export type VersionCheck =
  | { status: "newer"; running: string; latest: string }
  | { status: "current"; running: string; latest: string }
  /**
   * The registry answered, and the running version is not on the same scale — a
   * checkout's `"dev"`, or any scheme this does not parse. Separate from "current"
   * for the reason "failed" is: answering "you are the newest published version" to
   * a working tree is false, and it is the answer that stops someone looking.
   */
  | { status: "incomparable"; running: string; latest: string }
  | { status: "failed"; running: string; reason: string };

/** The narrow seam tests replace: ask the package manager for one dist-tag. */
export type VersionLookup = (
  options: {
    signal: AbortSignal;
    registry?: string;
    /** The package to look up; pi-outpost itself when absent. */
    packageName?: string;
    /** An exact version to look for instead of the `latest` dist-tag. */
    version?: string;
    /** True only when the lookup must not keep the process alive. */
    background: boolean;
  },
) => Promise<unknown>;

/**
 * Ask npm itself for the latest dist-tag.
 *
 * Resolving npm's registry URL and then issuing our own HTTP request was only a
 * partial delegation: it bypassed the authentication, CA bundle, proxy and other
 * transport settings in `.npmrc`. That made `npm view` work behind a corporate
 * Nexus while `pi-outpost update` still tried (or failed) on a different path.
 * Keeping the whole exchange inside npm makes its configuration the single source
 * of truth. An explicit pi-outpost override is still passed as `--registry`.
 */
/**
 * npm's stderr, as one sentence a reader can act on.
 *
 * npm answers a missing package with ten lines: a code, the request, the same code
 * again, an explanation, a note about tarballs, and the path of a debug log. Shown whole
 * in a settings panel — where this reason lands — it buries the one fact that matters,
 * and names a log file nobody asked about. The first line that says something keeps that
 * fact; the rest is dropped, and the whole text stays available where it came from.
 */
export function condenseNpmError(stderr: string): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((line) => line.replace(/^npm (?:error|ERR!|warn)\s*/i, "").trim())
    .filter((line) => line !== "" && !/^A complete log of this run/i.test(line));
  // A bare code or number on its own line is npm repeating itself around the message.
  const informative = lines.find((line) => !/^(?:code\s+)?[A-Z0-9_]{2,8}$/.test(line) && line.length > 3);
  const code = lines.find((line) => /^code\s+\S+$/i.test(line))?.replace(/^code\s+/i, "");
  const message = informative ?? lines[0] ?? "";
  const trimmed = message.length > 200 ? `${message.slice(0, 197)}…` : message;
  return code && !trimmed.includes(code) ? `${trimmed} (${code})` : trimmed;
}

const npmViewLatestVersion: VersionLookup = async (options) => {
  const { execFile } = process.getBuiltinModule("node:child_process");
  const { command, args, env } = npmViewInvocation(options.registry, process.platform, process.env.npm_execpath, options.packageName, options.version);

  return await new Promise<unknown>((resolve, reject) => {
    const child = execFile(
      command,
      args,
      {
        encoding: "utf8",
        env,
        maxBuffer: 256 * 1024,
        shell: false,
        signal: options.signal,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            reject(error);
            return;
          }
          reject(new Error(condenseNpmError(stderr) || error.message));
          return;
        }
        // npm prints nothing for a version it does not have: not an error, no version.
        if (stdout.trim() === "") {
          resolve(undefined);
          return;
        }
        try {
          const parsed: unknown = JSON.parse(stdout.trim());
          resolve(extractSingleVersion(parsed));
        } catch {
          reject(new Error("npm answered without a JSON version"));
        }
      },
    );

    // A startup check is a courtesy, never a reason the process must stay alive.
    // The child and both pipe handles are ref'd independently by Node.
    if (options.background) {
      child.unref();
      (child.stdout as { unref?: () => void } | null)?.unref?.();
      (child.stderr as { unref?: () => void } | null)?.unref?.();
    }
  });
};

/**
 * Normalise npm's `view <pkg>@latest version --json` answer into one version string.
 *
 * npm has returned this field as a bare JSON string (`"9.9.9"`) and, since npm 12, as a
 * one-element JSON array (`["9.9.9"]`). Both describe the same dist-tag; collapsing them
 * here keeps the version check immune to which npm is on the PATH. Anything else — an
 * object, an empty array, a multi-element array — is not "a version", and is refused so
 * the caller reports a failed check rather than comparing against a guess.
 */
export function extractSingleVersion(parsed: unknown): string {
  const versions = Array.isArray(parsed) ? parsed : [parsed];
  const strings = versions.filter((value): value is string => typeof value === "string" && value !== "");
  if (strings.length === 1) return strings[0];
  throw new Error("npm answered without a version");
}

/**
 * Preserve update checks for a self-contained executable on a host without npm.
 * This is a fallback for an absent executable only: an npm registry/auth/CA error
 * must be reported as-is, never retried through a request that bypasses `.npmrc`.
 */
export const directRegistryLatestVersion: VersionLookup = async (options) => {
  const configured = options.registry ?? process.env.npm_config_registry;
  const base = configured?.trim() || PUBLIC_REGISTRY;
  // A scoped name keeps its `@` and encodes its `/`: `@scope%2Fname`, as registries expect.
  const name = npmPackageName(options.packageName ?? PACKAGE_NAME).replaceAll("/", "%2F");
  const target = new URL(`${base.replace(/\/+$/, "")}/${name}/${npmExactVersion(options.version ?? "latest")}`);
  const transport = target.protocol === "http:"
    ? await import("node:http")
    : await import("node:https");

  return await new Promise<unknown>((resolve, reject) => {
    const request = transport.request(
      target,
      { headers: { accept: "application/json" }, signal: options.signal },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          const status = response.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            reject(new Error(`the registry answered ${status}`));
            return;
          }
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { version?: unknown };
            resolve(body.version);
          } catch {
            reject(new Error("the registry answered without JSON"));
          }
        });
        if (options.background) response.socket?.unref();
      },
    );
    if (options.background) request.on("socket", (socket) => socket.unref());
    request.on("error", reject);
    request.end();
  });
};

export const defaultLatestVersionLookup: VersionLookup = async (options) => {
  try {
    return await npmViewLatestVersion(options);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return await directRegistryLatestVersion(options);
  }
};

/**
 * Ask the registry for the newest published version.
 *
 * Exactly one version string is taken from npm's answer. Nothing from it is
 * executed, interpolated into a command, or trusted beyond a string comparison —
 * the install path names `@latest` rather than anything fetched, so a hostile
 * answer cannot choose what gets installed.
 */
export async function fetchLatestVersion(
  running: string,
  options: {
    lookupImpl?: VersionLookup;
    timeoutMs?: number;
    registry?: string;
    /** The package to look up; pi-outpost itself when absent. */
    packageName?: string;
    /**
     * Nobody asked for this check, so it may not hold the process open — the child,
     * its pipes and the timeout are unref'd. Defaults to false, which is the safe way
     * round: an answer that arrives late costs a caller some seconds, where an
     * answer that never arrives costs it the answer.
     */
    background?: boolean;
  } = {},
): Promise<VersionCheck> {
  const lookup = options.lookupImpl ?? defaultLatestVersionLookup;
  const background = options.background ?? false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REGISTRY_TIMEOUT_MS);
  // Unref'd for the same reason the npm child is, and under the same condition: for a
  // background check neither may be why a process that wants to exit does not. For a
  // command, this timer is what turns a registry that hangs into a reported failure
  // rather than a silent exit.
  if (background) timer.unref?.();
  try {
    const latest: unknown = await lookup({
      signal: controller.signal,
      background,
      ...(options.registry ? { registry: options.registry } : {}),
      ...(options.packageName ? { packageName: options.packageName } : {}),
    });
    if (typeof latest !== "string" || latest === "") {
      return { status: "failed", running, reason: "npm answered without a version" };
    }
    if (isNewer(latest, running)) return { status: "newer", running, latest };
    // "not newer" is three different facts, and only one of them is "up to date".
    // A version this cannot parse was never compared at all.
    if (!isComparableVersion(running)) return { status: "incomparable", running, latest };
    return { status: "current", running, latest };
  } catch (error) {
    const reason = controller.signal.aborted
      ? `no answer within ${options.timeoutMs ?? REGISTRY_TIMEOUT_MS} ms`
      : error instanceof Error
        ? error.message
        : String(error);
    return { status: "failed", running, reason };
  } finally {
    clearTimeout(timer);
  }
}

/** What the registry says about one package (and version), for installing it. */
export type PublishedVersion =
  | { status: "found"; version: string }
  | { status: "missing" }
  | { status: "failed"; reason: string };

/**
 * The version installing `packageName` would get — the `latest` dist-tag, or `version`
 * when one is given — asked through the same npm configuration as the update check.
 * A package or version the registry does not have is `missing`, kept apart from a
 * registry that could not be asked: only the first is the user's typo.
 */
export async function fetchPublishedVersion(
  packageName: string,
  version: string | undefined,
  options: { lookupImpl?: VersionLookup; timeoutMs?: number; registry?: string } = {},
): Promise<PublishedVersion> {
  const lookup = options.lookupImpl ?? defaultLatestVersionLookup;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REGISTRY_TIMEOUT_MS);
  try {
    const answer: unknown = await lookup({
      signal: controller.signal,
      background: false,
      packageName,
      ...(version !== undefined ? { version } : {}),
      ...(options.registry ? { registry: options.registry } : {}),
    });
    if (answer === undefined || answer === null || answer === "") return { status: "missing" };
    if (typeof answer !== "string") return { status: "failed", reason: "npm answered without a version" };
    return { status: "found", version: answer };
  } catch (error) {
    if (controller.signal.aborted) return { status: "failed", reason: `no answer within ${options.timeoutMs ?? REGISTRY_TIMEOUT_MS} ms` };
    const reason = error instanceof Error ? error.message : String(error);
    // npm's E404, or the direct fallback's 404: the registry answered, and it has no such thing.
    if (/\bE404\b|\b404\b/.test(reason)) return { status: "missing" };
    return { status: "failed", reason };
  } finally {
    clearTimeout(timer);
  }
}

// --- the command ---------------------------------------------------------------

/**
 * Everything here goes through the package registry, never a code-hosting site.
 *
 * That is not only tidiness: the deployment that needs update checking most is
 * air-gapped from the wider internet and reaches npm through an internal proxy.
 * A version read from a release page, or an upgrade that told the operator to
 * download one, would be unreachable exactly there.
 *
 * The self-contained executable is built from the published package rather than
 * downloaded (see docs/sea-packaging.md — no binary is distributed), so its
 * refusal names that, not a URL.
 */

/**
 * Should this host look for a newer version at all?
 *
 * `offline` is a default, not a veto. Air-gapped from model catalogs while
 * reaching npm through an internal proxy is a real deployment, and the rule that
 * conflated the two networks forbade checking on exactly the host that most
 * needs it: isolated, updated by hand, rarely.
 */
export function updateCheckEnabled(settings: { updateCheck?: boolean; offline?: boolean }): boolean {
  return settings.updateCheck ?? !settings.offline;
}

/** Which setting is standing in the way, for a message that can be acted on. */
export function whyCheckingDisabled(settings: { updateCheck?: boolean; offline?: boolean }): string {
  return settings.updateCheck === false ? `"updateCheck" is false` : `"offline" is set and "updateCheck" is not enabled`;
}

export interface UpdateCommandOptions {
  version: string;
  /** True for `--check`: report and touch nothing. */
  checkOnly: boolean;
  /** Configuration already said no network — refuse rather than hang. */
  checkingDisabled?: boolean;
  /** Which setting did that, so the refusal can be acted on. */
  disabledReason?: string;
  channel?: InstallChannel;
  /** Which package the running copy is. Found from its path, except in tests. */
  published?: PublishedPackage;
  lookupImpl?: VersionLookup;
  registry?: string;
  /** Runs the installer. Injected so a test never installs anything. */
  install?: (command: string, args: string[], env?: NodeJS.ProcessEnv) => Promise<number>;
  log?: (line: string) => void;
}

/** What the process should exit with. Zero only when there is nothing wrong. */
export async function runUpdateCommand(options: UpdateCommandOptions): Promise<number> {
  const say = options.log ?? ((line: string) => console.log(line));
  const channel = options.channel ?? detectChannel(currentEvidence(options.version));
  const published = options.published ?? runningPackage();

  if (options.checkingDisabled) {
    // Asked directly, so silence would be a lie: say which setting is in the way.
    say(`[pi] update checking is disabled: ${options.disabledReason ?? "configuration"}`);
    return 1;
  }

  // Not a background check: this one was asked for, and it is the only thing the
  // process has left to do. Nothing here may be unref'd, or the loop empties before
  // the registry answers and the command prints nothing at all.
  const check = await fetchLatestVersion(options.version, {
    packageName: published.name,
    ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
    ...(options.registry ? { registry: options.registry } : {}),
  });

  if (check.status === "failed") {
    // Never "you are up to date" — the check did not happen.
    say(`[pi] could not check for updates: ${check.reason}`);
    return 1;
  }

  // Report first, whatever happens next: the versions are the answer to --check,
  // and the context for a refusal.
  switch (check.status) {
    case "current":
      say(`[pi] pi-outpost ${check.running} is the newest published version`);
      break;
    case "newer":
      say(`[pi] pi-outpost ${check.running} is installed; ${check.latest} is available`);
      break;
    case "incomparable":
      // Not "you are current": this copy has no published version to be behind.
      say(`[pi] this copy reports version "${check.running}", which is not a published one`);
      say(`[pi]   the newest published version is ${check.latest}`);
      break;
  }

  if (options.checkOnly) return 0;

  // The channel decides before the version does. An installation this command cannot
  // upgrade cannot be upgraded whether or not something newer exists, and finding
  // that out only in the release where a newer version happens to exist is how the
  // refusal goes untested and then untrue. A checkout is the case that made this
  // obvious: its version never compares as newer, so the refusal sat unreachable.
  if (refuseToInstall(channel, published, options.version, say)) return 1;
  if (check.status !== "newer") {
    // Nothing to do, and saying so beats running an installer to no effect.
    say(`[pi] nothing to install`);
    return 0;
  }
  // `@latest`, never a string from the registry: a hostile answer cannot
  // choose what gets installed. An argv vector, never a shell string.
  //
  // `--registry` only when pi-outpost's own setting overrode npm's. Left off,
  // npm reads its own configuration and restating it would be one more way to
  // disagree with it — which is the whole reason the bare command is the default.
  // But when the override is set, npm has *not* been told about that registry:
  // the check would query the internal proxy and the install would then fetch
  // from the public one, announcing a private update and performing a different
  // one. Exactly the deployment the setting exists for.
  const invocation = npmInstallInvocation(options.registry, process.platform, published);
  say(`[pi] running: ${invocation.displayCommand} ${invocation.displayArgs.join(" ")}`);
  const run = options.install ?? runInstaller;
  const code = await run(invocation.command, invocation.args, invocation.env);
  if (code !== 0) {
    say(`[pi] the installer exited with ${code}; nothing was changed by pi-outpost itself`);
    return code;
  }
  say(`[pi] installed ${published.name} ${check.latest} — restart the server to run it`);
  return 0;
}

/** For an installation npm did not make, or not for good: say what to do instead. True when nothing may be installed. */
export function refuseToInstall(channel: InstallChannel, published: PublishedPackage, version: string, say: (line: string) => void): boolean {
  switch (channel) {
    case "checkout":
      say(`[pi] this copy is a source checkout, not an installed package — update it with "git pull"`);
      return true;
    case "ephemeral":
      say(`[pi] this copy runs from a one-off cache: your next "npx ${published.scripts === undefined ? "" : `--allow-scripts=${published.scripts} `}${published.name}" already fetches the newest version`);
      return true;
    case "executable":
      say(`[pi] this copy is a self-contained executable and will not replace itself`);
      say(`[pi]   download a newer build from ${RELEASES_URL}, or rebuild it from ${PACKAGE_NAME}@latest`);
      return true;
    case "unknown":
      say(`[pi] cannot tell how this copy was installed, so nothing was changed`);
      say(`[pi]   entry: ${process.argv[1] ?? "(none)"}`);
      // A command reached through a symlink is classified by what it points at, so
      // the target belongs in the evidence whenever it is not the path itself.
      {
        const evidence = currentEvidence(version);
        const resolved = evidence.entryPath;
        if (resolved !== undefined && resolved !== process.argv[1]) say(`[pi]   resolves to: ${resolved}`);
        // The comparison a global install is recognised by. Without it, a copy under
        // npm's own node_modules reads as unknown, and nothing said why.
        say(`[pi]   npm global node_modules: ${evidence.globalRoot ?? "unknown — npm root -g gave no answer"}`);
      }
      say(`[pi]   runtime: ${ownExecutable()}`);
      return true;
    case "global":
      return false;
  }
}

/** The installer as a child process: argv vector, no shell, output passed through. */
export async function runInstaller(command: string, args: string[], env?: NodeJS.ProcessEnv, cwd?: string): Promise<number> {
  const { spawn } = await import("node:child_process");
  return await new Promise<number>((resolve) => {
    const child = spawn(command, args, { stdio: "inherit", shell: false, env, cwd });
    child.on("error", () => resolve(1));
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

// --- remembering the answer ---------------------------------------------------

/** A day: often enough to be useful, rare enough not to be chatter. */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** What was seen, and when. Deliberately the smallest thing that answers both. */
export interface UpdateCache {
  latest: string;
  checkedAt: number;
}

/**
 * In `agentDir`, not the workspace: the workspace belongs to the agent and may be
 * sandboxed read-only, while `agentDir` is already pi-outpost's own state.
 */
export const cachePath = (agentDir: string): string => path.join(agentDir, "update-check.json");

/**
 * Where the agent directory is when the configuration does not name one.
 *
 * The SDK applies this same default internally, so the cache would otherwise land
 * beside a different directory than the sessions it belongs with.
 */
export const defaultAgentDir = (): string => path.join(os.homedir(), ".pi", "agent");

/**
 * The remembered answer, or nothing.
 *
 * Every failure — absent, unreadable, truncated, a shape from a future version —
 * is "nothing". This is an optimisation, never a source of truth, so a corrupt
 * file must cost one extra request rather than a startup error.
 */
export async function readCache(agentDir: string): Promise<UpdateCache | undefined> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(cachePath(agentDir), "utf8"));
    const cache = parsed as Partial<UpdateCache> | null;
    if (typeof cache?.latest !== "string" || typeof cache.checkedAt !== "number") return undefined;
    if (!Number.isFinite(cache.checkedAt)) return undefined;
    return { latest: cache.latest, checkedAt: cache.checkedAt };
  } catch {
    return undefined;
  }
}

/** Best effort: failing to remember an answer is not worth failing a startup over. */
export async function writeCache(agentDir: string, cache: UpdateCache): Promise<void> {
  try {
    await fs.mkdir(agentDir, { recursive: true });
    await fs.writeFile(cachePath(agentDir), `${JSON.stringify(cache)}\n`);
  } catch {
    // Nothing to do and nobody to tell: the next start simply asks again.
  }
}

/** Is a remembered answer still worth using? A clock that moved backwards is not. */
export function isFresh(cache: UpdateCache, now = Date.now(), intervalMs = CHECK_INTERVAL_MS): boolean {
  const age = now - cache.checkedAt;
  return age >= 0 && age < intervalMs;
}

/**
 * Is `candidate` a later release than `running`?
 *
 * Not `!==`: a version *ahead* of the registry is not out of date. That happens
 * to anyone running a build made between a tag and its publish, and telling them
 * to "upgrade" to something older is both wrong and confusing.
 *
 * Numeric on the three release fields, and a prerelease loses to the release it
 * qualifies (1.2.0-rc.1 is older than 1.2.0) — enough for the one question asked
 * here, and no dependency for it. An unparseable version compares as not newer,
 * so a version scheme this does not understand stays quiet instead of nagging.
 */
/** Whether a version string is on the scale `isNewer` compares — `"dev"` is not. */
export function isComparableVersion(value: string): boolean {
  return /^\d+\.\d+\.\d+(?:-.+)?$/.test(value.trim());
}

export function isNewer(candidate: string, running: string): boolean {
  const parse = (value: string) => /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(value.trim());
  const a = parse(candidate);
  const b = parse(running);
  if (a === null || b === null) return false;
  for (let field = 1; field <= 3; field++) {
    const left = Number(a[field]);
    const right = Number(b[field]);
    if (left !== right) return left > right;
  }
  // Same release numbers: a prerelease is older than the plain release it qualifies.
  const preA = a[4];
  const preB = b[4];
  if (preA === preB) return false;
  if (preA === undefined) return true;
  if (preB === undefined) return false;
  return comparePrerelease(preA, preB) > 0;
}

/**
 * SemVer precedence for two prerelease tags, compared identifier by identifier.
 *
 * Lexical comparison of the whole tag is the obvious shortcut and it is wrong at
 * exactly the point releases reach double digits: `"rc.10" < "rc.2"` as text, so
 * rc.10 read as older than rc.2 and an operator on rc.2 was told they were current.
 *
 * So each dot-separated identifier is compared on its own, and two numeric ones
 * numerically. A numeric identifier ranks below an alphanumeric one, and a tag that
 * runs out of identifiers first ranks below the longer one that shares its prefix
 * (`rc.1` before `rc.1.1`) — both straight from the spec.
 */
function comparePrerelease(left: string, right: string): number {
  const a = left.split(".");
  const b = right.split(".");
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xNumeric = /^\d+$/.test(x);
    const yNumeric = /^\d+$/.test(y);
    if (xNumeric && yNumeric) {
      const diff = Number(x) - Number(y);
      if (diff !== 0) return diff > 0 ? 1 : -1;
      continue;
    }
    if (xNumeric !== yNumeric) return xNumeric ? -1 : 1;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/**
 * The entry as a real file, or as given when it cannot be resolved.
 *
 * A deleted or unreadable entry is not worth failing over: the unresolved path
 * classifies exactly as it did before, which is "unknown" — refuse and print it.
 */
function resolveEntry(entryPath: string | undefined): string | undefined {
  if (entryPath === undefined || entryPath === "") return entryPath;
  try {
    return process.getBuiltinModule("node:fs").realpathSync.native(entryPath);
  } catch {
    return entryPath;
  }
}

/** The evidence of the process running right now. */
export function currentEvidence(version: string): ChannelEvidence {
  const entryPath = resolveEntry(process.argv[1]);
  const isSea = isStandaloneExecutable();
  // Resolved only when it could change the answer. `detectChannel` decides a checkout
  // from the version alone and an executable from the runtime, and neither needs to
  // know where npm keeps its global packages — so asking eagerly would spend a child
  // process, every time, on the two cases that never look at it. One of those is the
  // startup notice on a developer's machine.
  const file = isSea ? ownExecutable() : entryPath;
  const needsGlobalRoot =
    version !== "dev" && file !== undefined && segments(file).includes("node_modules") && (!isSea || nativePackageAt(file) !== undefined);
  const root = needsGlobalRoot ? globalNodeModules() : undefined;
  return {
    version,
    entryPath,
    execPath: ownExecutable(),
    isSea,
    ...(root !== undefined ? { globalRoot: root } : {}),
  };
}

/** The package of the process running right now. */
export const runningPackage = (): PublishedPackage => publishedPackage({ isSea: isStandaloneExecutable(), execPath: ownExecutable() });

/**
 * npm's global `node_modules`, or nothing.
 *
 * Asked of npm rather than derived from a layout, because the layout differs by
 * platform and by installer — `<prefix>/lib/node_modules` on unix, `<prefix>/node_modules`
 * on Windows, and somewhere else again under a version manager. The variable npm
 * exports to scripts it runs is preferred; the child process is the fallback.
 *
 * Nothing is not a failure: it makes a `node_modules` path "unknown", which refuses
 * and prints what it saw. That is the right answer when the alternative is installing
 * into a directory this process only guessed at.
 */
let globalRootMemo: { value: string | undefined } | undefined;

export function globalNodeModules(): string | undefined {
  if (globalRootMemo !== undefined) return globalRootMemo.value;
  globalRootMemo = { value: undefined };
  const prefix = process.env.npm_config_prefix?.trim();
  if (prefix) {
    globalRootMemo.value = path.join(prefix, process.platform === "win32" ? "" : "lib", "node_modules");
    return globalRootMemo.value;
  }
  try {
    const { execFileSync } = process.getBuiltinModule("node:child_process");
    // Through cmd.exe on Windows: a bare npm.cmd is refused by current Node, and a
    // refusal here reads, two calls later, as "cannot tell how this copy was installed".
    const { command, args, env } = npmRootInvocation();
    const out = execFileSync(command, args, {
      encoding: "utf8",
      timeout: 5_000,
      stdio: ["ignore", "pipe", "ignore"],
      shell: false,
      windowsHide: true,
      env,
    }).trim();
    globalRootMemo.value = out && out !== "undefined" ? out : undefined;
    return globalRootMemo.value;
  } catch {
    return undefined;
  }
}

// --- the notice at startup ------------------------------------------------------

export interface StartupNoticeOptions {
  version: string;
  /** Unset when the configuration names none: the SDK's own default is used. */
  agentDir?: string;
  /** The tri-state key and `offline`, exactly as loaded. */
  settings: { updateCheck?: boolean; offline?: boolean };
  registry?: string;
  channel?: InstallChannel;
  published?: PublishedPackage;
  lookupImpl?: VersionLookup;
  now?: number;
  log?: (line: string) => void;
  /** Told when a newer version is known, so the interface can say it too. */
  onNewer?: (notice: OutpostUpdateNotice) => void;
}


/**
 * The notice for an installation, or none. The instruction is the one the update
 * command gives for that installation, so the interface never sends anyone to a
 * command that would refuse them. A one-off runner already fetches the newest version
 * on its next run, so it gets no notice at all.
 */
export function updateNoticeFor(channel: InstallChannel, running: string, latest: string): OutpostUpdateNotice | undefined {
  switch (channel) {
    case "global":
    case "unknown":
      return {
        running,
        latest,
        instruction: 'Run "pi-outpost update" in a terminal, then restart it.',
        copy: "pi-outpost update",
        releaseNotes: releaseNotesUrl(latest),
      };
    case "executable":
      return { running, latest, instruction: `Download the new build from ${RELEASES_URL}.`, copy: RELEASES_URL, releaseNotes: releaseNotesUrl(latest) };
    case "ephemeral":
    case "checkout":
      return undefined;
  }
}

/**
 * Whether the startup check should reach the registry at all.
 *
 * Separate from the request so the whole rule is testable without a network, and so
 * the reasons stay legible next to each other rather than nested inside the caller.
 *
 * A checkout is refused here and not by the settings: a working tree has no
 * published version to be behind, so comparing it produces a notice that can only be
 * noise — and it would be noise on every start, for every developer.
 */
export function shouldCheckAtStartup(options: {
  settings: { updateCheck?: boolean; offline?: boolean };
  channel: InstallChannel;
}): boolean {
  if (!updateCheckEnabled(options.settings)) return false;
  return options.channel !== "checkout";
}

/**
 * Tell the operator a newer version exists, without ever being in their way.
 *
 * Three separate properties, and only the third is easy to lose:
 *
 * 1. **Ordering** — the caller invokes this after `listen`, so nothing here runs
 *    before the server answers.
 * 2. **Non-blocking** — nothing is awaited on the startup path. The returned promise
 *    is for tests to settle on; production drops it.
 * 3. **Not holding the process open** — both the request's socket and its timeout are
 *    `unref`'d, so a check still in flight is never the reason a process that wants
 *    to exit does not. This is the one that only shows up against a registry that
 *    hangs rather than refuses, which is why the request is not a `fetch`.
 *
 * Silent when current and silent on failure: the operator did not ask, so an error
 * about a background nicety is noise. `update --check` is where the same event is
 * loud, because there they did ask.
 */
export async function runStartupUpdateNotice(options: StartupNoticeOptions): Promise<void> {
  const say = options.log ?? ((line: string) => console.log(line));
  const now = options.now ?? Date.now();
  const channel = options.channel ?? detectChannel(currentEvidence(options.version));
  const published = options.published ?? runningPackage();

  if (!shouldCheckAtStartup({ settings: options.settings, channel })) return;

  // A cached answer inside the interval is used as-is: repeated restarts are the
  // normal way to run this, and each one asking the registry again is the difference
  // between a nicety and a nuisance.
  const agentDir = options.agentDir ?? defaultAgentDir();
  const cached = await readCache(agentDir);
  const tell = (latest: string) => {
    announce(say, options.version, latest);
    const notice = updateNoticeFor(channel, options.version, latest);
    if (notice) options.onNewer?.(notice);
  };
  if (cached !== undefined && isFresh(cached, now)) {
    if (isNewer(cached.latest, options.version)) tell(cached.latest);
    return;
  }

  const check = await fetchLatestVersion(options.version, {
    background: true,
    packageName: published.name,
    ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
    ...(options.registry ? { registry: options.registry } : {}),
  });
  // Silent on failure, and nothing cached: a failed check must not become a
  // remembered answer that suppresses the next real one.
  if (check.status === "failed") return;

  await writeCache(agentDir, { latest: check.latest, checkedAt: now });
  if (check.status === "newer") tell(check.latest);
}

function announce(say: (line: string) => void, running: string, latest: string): void {
  say(`[pi] pi-outpost ${latest} is available (running ${running}) — "pi-outpost update" to move to it`);
}
