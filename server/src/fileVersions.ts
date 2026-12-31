/**
 * Earlier contents of the project's files, kept before something replaces them.
 *
 * What is kept is what a change is about to lose, never the result: the current file is always on
 * disk. A version is two files under `<agentDir>/outpost-versions/<hash of the file's path>/`: its
 * bytes (`<id>.bin`) and what is known of it (`<id>.json`), the second written last. There is no
 * index to share: the server and the agent runtime's own process both write here.
 *
 * The store is outside every project, where the confined agent cannot read: a copy must not become
 * a way around what the sandbox hides, nor show in `git status`.
 */
import { createHash, randomBytes } from "node:crypto";
import { constants, createReadStream, type BigIntStats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { isWithin, realResolve } from "./pathConfinement.ts";

export interface VersionsConfig {
  /** Keep versions at all. Default: true. */
  enabled: boolean;
  /** A version older than this is erased. */
  maxAgeDays: number;
  /** Versions kept of one file. */
  maxPerFile: number;
  /** A larger file is listed without its content. */
  maxFileBytes: number;
  /** All the contents together; the oldest go first. */
  maxTotalBytes: number;
}

export const DEFAULT_VERSIONS: VersionsConfig = {
  enabled: true,
  maxAgeDays: 30,
  maxPerFile: 50,
  maxFileBytes: 50 * 1024 * 1024,
  maxTotalBytes: 500 * 1024 * 1024,
};

/**
 * What was about to happen when the content was kept. "other": kept ahead of a command that left the
 * file alone, so whatever changed it since came from outside pi-outpost.
 */
export type VersionCause = "agent" | "command" | "user" | "restore" | "other";

export interface StoredVersion {
  id: string;
  /** The file it is an earlier content of. */
  file: string;
  /** When it was kept, in milliseconds. */
  keptAt: number;
  cause: VersionCause;
  /** The agent's tool, when it was one. */
  tool?: string;
  size: number;
  /** Absent when the content was too large to keep. */
  sha256?: string;
  /** The file's identity on disk when it was read. */
  signature: string;
  /** The file had just been written: the same signature does not say the same content. */
  fresh?: true;
}

/** What a command found before it ran: the followed files, each as it was on disk. */
export interface CommandWatch {
  at: number;
  actor: string;
  tool: string;
  before: Map<string, { signature: string; fresh: boolean }>;
}

const VERSION_ID = /^[0-9a-f]{24}$/;
/** The user's saves this close to the first one make one version. */
export const USER_BURST_MS = 5 * 60 * 1000;
/** Followed files per project; the oldest are forgotten. */
export const MAX_FOLLOWED = 500;
const FOLLOW_AGAIN_MS = 60 * 60 * 1000;
const FOLLOWED_LIST_BYTES = 256 * 1024;
/** How long a command waits for the followed files to be kept. */
export const COMMAND_KEEP_MS = 10_000;
/** A file without its other half is another process's write in progress, until it is this old. */
const ORPHAN_MS = 60 * 60 * 1000;

const LEFT_OUT_DIRECTORIES = new Set([".git", ".pi", "node_modules"]);
const SECRET_NAME = /^\.env(\..*)?$|^\.(netrc|npmrc|pypirc|git-credentials)$|^id_(rsa|dsa|ecdsa|ed25519)$|\.(pem|key|p12|pfx|ppk|jks|keystore|kdbx)$/i;

/** Whether a copy of `file` may be kept: not a secret by its name, nor what a tool manages itself. */
export function mayKeep(file: string): boolean {
  const parts = file.split(path.sep);
  return !SECRET_NAME.test(parts.at(-1)!) && !parts.some((part) => LEFT_OUT_DIRECTORIES.has(part.toLowerCase()));
}

const digest = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 32);
const comparable = (file: string) => (process.platform === "win32" ? file.toLowerCase() : file);
const signatureOf = (stat: BigIntStats) => `${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
/**
 * A file written this recently may be written again within the same tick of the disk's clock, and
 * keep its signature: only its content then tells whether it changed.
 */
const FRESH_MS = 100;
const isFresh = (stat: BigIntStats) => Date.now() - Number((stat.ctimeNs > stat.mtimeNs ? stat.ctimeNs : stat.mtimeNs) / 1_000_000n) < FRESH_MS;

async function regularFile(file: string): Promise<BigIntStats | undefined> {
  const stat = await fs.stat(file, { bigint: true }).catch(() => undefined);
  return stat?.isFile() ? stat : undefined;
}

/** Windows refuses to replace a file while another reads it, as a sweep or the other process may. */
async function renameOver(from: string, to: string): Promise<void> {
  for (const delay of [5, 20, 50, 100, 200]) {
    try {
      return await fs.rename(from, to);
    } catch (error) {
      if (!["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  await fs.rename(from, to);
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export class FileVersions {
  /** The state one actor left each file in: a change from exactly there is the same change going on. */
  private readonly left = new Map<string, { actor: string; signature: string; since: number }>();
  /** One capture of a file at a time. */
  private readonly queues = new Map<string, Promise<unknown>>();
  /** When each file was last written to its project's list. */
  private readonly followedHere = new Map<string, number>();
  private sweeping: Promise<void> | undefined;
  private sweepAgain = false;
  /** The contents' size at the last sweep, plus what was added here since; undefined before the first. */
  private total: number | undefined;
  /** Uses of a version under way: nothing is swept meanwhile. */
  private held = 0;

  constructor(
    readonly root: string,
    readonly config: VersionsConfig,
    private readonly now: () => number = Date.now,
  ) {}

  private directoryOf(file: string): string {
    return path.join(this.root, digest(comparable(file)));
  }

  /**
   * Keep the content `file` has now, before `actor` changes it. `file` is a real path. Nothing is
   * kept twice: neither a content already kept last, nor one that this same actor produced.
   */
  keep(file: string, actor: string, cause: VersionCause, tool?: string): Promise<void> {
    if (!this.config.enabled || !mayKeep(file)) return Promise.resolve();
    return this.inTurn(file, (directory) => this.keepNow(file, directory, actor, cause, tool));
  }

  private async inTurn(file: string, work: (directory: string) => Promise<void>): Promise<void> {
    const key = this.directoryOf(file);
    const previous = this.queues.get(key) ?? Promise.resolve();
    const run = previous.catch(() => {}).then(() => work(key));
    this.queues.set(key, run);
    try {
      await run;
    } finally {
      if (this.queues.get(key) === run) this.queues.delete(key);
    }
  }

  private async keepNow(file: string, directory: string, actor: string, cause: VersionCause, tool: string | undefined): Promise<void> {
    const stat = await regularFile(file);
    if (stat === undefined) return;
    const signature = signatureOf(stat);
    const left = this.left.get(directory);
    if (left?.actor === actor && left.signature === signature && (cause !== "user" || this.now() - left.since < USER_BURST_MS)) return;

    // Whether a command changes what is only followed is known when it ends: see `commandEnded`.
    const stamp = { keptAt: this.now(), cause: cause === "command" ? "other" : cause, ...(tool === undefined || cause === "command" ? {} : { tool }), signature, ...(isFresh(stat) ? { fresh: true as const } : {}) } satisfies Partial<StoredVersion>;
    const versions = await this.read(directory);
    const [newest] = versions;
    if (newest?.signature === signature && !newest.fresh) {
      if (cause !== "command") await this.describe(directory, { ...forgetting(newest), ...stamp });
      return;
    }
    const id = randomBytes(12).toString("hex");
    if (stat.size > BigInt(this.config.maxFileBytes)) {
      await fs.mkdir(directory, { recursive: true });
      await this.describe(directory, { id, file, size: Number(stat.size), ...stamp });
    } else {
      const content = path.join(directory, `${id}.bin`);
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      try {
        await fs.copyFile(file, content, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
        const sha256 = await sha256Of(content);
        if (newest?.sha256 === sha256) {
          await fs.rm(content, { force: true });
          await this.describe(directory, { ...forgetting(newest), ...stamp });
          return;
        }
        // The mode of the original may be read-only, which Windows would then refuse to erase.
        await fs.chmod(content, 0o600);
        await this.describe(directory, { id, file, size: (await fs.stat(content)).size, sha256, ...stamp });
      } catch (error) {
        await fs.rm(content, { force: true }).catch(() => {});
        throw error;
      }
    }
    this.total = this.total === undefined ? undefined : this.total + (stat.size > BigInt(this.config.maxFileBytes) ? 0 : Number(stat.size));
    // The whole store is only read again when it may be over a limit: a change must stay cheap.
    if (this.total === undefined || this.total > this.config.maxTotalBytes || versions.length >= this.config.maxPerFile) void this.sweep().catch(() => {});
  }

  /** Remember the state `actor` left `file` in, so its next change to it is not another version. */
  async settled(file: string, actor: string): Promise<void> {
    if (!this.config.enabled) return;
    const key = this.directoryOf(file);
    const stat = await regularFile(file);
    if (stat === undefined) return void this.left.delete(key);
    const before = this.left.get(key);
    const since = before?.actor === actor && this.now() - before.since < USER_BURST_MS ? before.since : this.now();
    this.left.set(key, { actor, signature: signatureOf(stat), since });
  }

  /**
   * Keep what a command may overwrite without naming it: the project's followed files. Resolves to
   * what `commandEnded` needs. Copies as many as it can in `COMMAND_KEEP_MS`, the latest followed
   * first: the command is not held longer.
   */
  async commandStarts(project: string, actor: string, tool: string): Promise<CommandWatch> {
    const watch: CommandWatch = { at: this.now(), actor, tool, before: new Map() };
    if (!this.config.enabled) return watch;
    const files = await this.followed(project);
    const deadline = Date.now() + COMMAND_KEEP_MS;
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let file = files.shift(); file !== undefined && Date.now() < deadline; file = files.shift()) {
          const stat = await regularFile(file);
          if (stat === undefined) continue;
          await this.keep(file, actor, "command", tool);
          watch.before.set(file, { signature: signatureOf(stat), fresh: isFresh(stat) });
        }
      }),
    );
    return watch;
  }

  /** Date the versions of what the command did change. */
  async commandEnded({ at, actor, tool, before }: CommandWatch): Promise<void> {
    for (const [file, { signature, fresh }] of before) {
      const stat = await regularFile(file);
      if (stat !== undefined && signatureOf(stat) === signature) {
        const [kept] = fresh ? await this.read(this.directoryOf(file)) : [];
        if (kept === undefined || !(await this.differs(file, stat, kept))) continue;
      }
      await this.inTurn(file, async (directory) => {
        const [newest] = await this.read(directory);
        if (newest?.signature === signature) await this.describe(directory, { ...newest, keptAt: at, cause: "command", tool });
      });
      await this.settled(file, actor);
    }
  }

  /** Write what is known of a version, whole or not at all. */
  private async describe(directory: string, version: StoredVersion): Promise<void> {
    const temporary = path.join(directory, `${version.id}.${randomBytes(4).toString("hex")}.tmp`);
    await fs.writeFile(temporary, JSON.stringify(version), { mode: 0o600, flag: "wx" });
    await renameOver(temporary, path.join(directory, `${version.id}.json`));
  }

  /** The versions in one directory, newest first. A description that cannot be read is passed over. */
  private async read(directory: string): Promise<StoredVersion[]> {
    const names = await fs.readdir(directory).catch(() => [] as string[]);
    const versions = await Promise.all(
      names.filter((name) => name.endsWith(".json")).map(async (name): Promise<StoredVersion | undefined> => {
        try {
          const version = JSON.parse(await fs.readFile(path.join(directory, name), "utf8")) as StoredVersion;
          return `${version.id}.json` === name && VERSION_ID.test(version.id) && Number.isFinite(version.keptAt) && Number.isFinite(version.size) ? version : undefined;
        } catch {
          return undefined;
        }
      }),
    );
    return versions.filter((version) => version !== undefined).sort((a, b) => b.keptAt - a.keptAt);
  }

  /** The versions of `file` that differ from what it holds now, newest first. */
  async list(file: string): Promise<StoredVersion[]> {
    const versions = await this.read(this.directoryOf(file));
    const [newest] = versions;
    const stat = newest === undefined ? undefined : await regularFile(file);
    if (newest === undefined || stat === undefined) return versions;
    // Kept before a change that did not happen, or has not yet: it is the current content.
    const isCurrent = (signatureOf(stat) === newest.signature && !newest.fresh) || !(await this.differs(file, stat, newest));
    return isCurrent ? versions.slice(1) : versions;
  }

  /** Whether `file` holds something else than `version`, by its content; unknown is said to differ. */
  private async differs(file: string, stat: BigIntStats, version: StoredVersion): Promise<boolean> {
    if (version.sha256 === undefined || stat.size !== BigInt(version.size)) return true;
    return (await sha256Of(file).catch(() => "")) !== version.sha256;
  }

  /** Where the bytes of a version of `file` are, or undefined: unknown, erased, or never kept. */
  async content(file: string, id: string): Promise<{ path: string; version: StoredVersion } | undefined> {
    if (!VERSION_ID.test(id)) return undefined;
    const directory = this.directoryOf(file);
    const version = (await this.read(directory)).find((candidate) => candidate.id === id);
    if (version?.sha256 === undefined) return undefined;
    const content = path.join(directory, `${id}.bin`);
    return (await regularFile(content)) === undefined ? undefined : { path: content, version };
  }

  /** Erase every version of `file`. */
  async erase(file: string): Promise<void> {
    await this.inTurn(file, (directory) => fs.rm(directory, { recursive: true, force: true }));
  }

  /** Run `work` with no version erased by the limits meanwhile: the one it uses may be the oldest. */
  async withoutSweeping<T>(work: () => Promise<T>): Promise<T> {
    this.held += 1;
    try {
      await this.sweeping?.catch(() => {});
      return await work();
    } finally {
      this.held -= 1;
      if (this.held === 0 && this.sweepAgain) void this.sweep().catch(() => {});
    }
  }

  /** Bring the store back within its limits. Asked again while it runs, it runs once more. */
  sweep(): Promise<void> {
    if (this.sweeping || this.held > 0) {
      this.sweepAgain = true;
      return this.sweeping ?? Promise.resolve();
    }
    this.sweeping = (async () => {
      do {
        this.sweepAgain = false;
        await this.sweepOnce();
      } while (this.sweepAgain && this.held === 0);
    })().finally(() => (this.sweeping = undefined));
    return this.sweeping;
  }

  private async sweepOnce(): Promise<void> {
    const directories = (await fs.readdir(this.root, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory() && entry.name !== FOLLOWED);
    const oldest = this.now() - this.config.maxAgeDays * 24 * 60 * 60 * 1000;
    const kept: { directory: string; version: StoredVersion }[] = [];
    for (const { name } of directories) {
      const directory = path.join(this.root, name);
      const versions = await this.read(directory);
      for (const [index, version] of versions.entries()) {
        if (index >= this.config.maxPerFile || version.keptAt < oldest) await this.remove(directory, version.id);
        else kept.push({ directory, version });
      }
      await this.removeOrphans(directory, new Set(versions.map((version) => version.id)));
    }
    const bytes = ({ version }: { version: StoredVersion }) => (version.sha256 === undefined ? 0 : version.size);
    let total = kept.reduce((sum, entry) => sum + bytes(entry), 0);
    if (total > this.config.maxTotalBytes) {
      // First the copies of what the file still holds: they are taken again when needed.
      const spare = new Set<StoredVersion>();
      for (const { version } of kept) {
        const stat = await regularFile(version.file);
        if (stat !== undefined && signatureOf(stat) === version.signature) spare.add(version);
      }
      kept.sort((a, b) => Number(spare.has(b.version)) - Number(spare.has(a.version)) || a.version.keptAt - b.version.keptAt);
      for (const entry of kept) {
        if (total <= this.config.maxTotalBytes) break;
        if (bytes(entry) === 0) continue;
        await this.remove(entry.directory, entry.version.id);
        total -= bytes(entry);
      }
    }
    this.total = total;
    await this.trimFollowed();
  }

  private async remove(directory: string, id: string): Promise<void> {
    // The description first: a version without its content would be offered and fail.
    await fs.rm(path.join(directory, `${id}.json`), { force: true });
    await fs.rm(path.join(directory, `${id}.bin`), { force: true });
  }

  private async removeOrphans(directory: string, known: ReadonlySet<string>): Promise<void> {
    for (const name of await fs.readdir(directory).catch(() => [] as string[])) {
      if (known.has(name.split(".")[0]!) && !name.endsWith(".tmp")) continue;
      const file = path.join(directory, name);
      const stat = await fs.stat(file).catch(() => undefined);
      if (stat && Date.now() - stat.ctimeMs > ORPHAN_MS) await fs.rm(file, { force: true });
    }
  }

  // --- Followed files: what a command may overwrite without naming it ---------------------------

  private followedFile(project: string): string {
    return path.join(this.root, FOLLOWED, `${digest(comparable(project))}.txt`);
  }

  /** Keep `file` before the commands to come: the agent read or wrote it, or the user opened it. */
  async follow(project: string, file: string): Promise<void> {
    if (!this.config.enabled || !mayKeep(file) || !isWithin(project, file) || /[\r\n]/.test(file)) return;
    // Written again after a while: the list keeps the latest used, and is dropped when unused.
    const written = this.followedHere.get(file);
    if (written !== undefined && this.now() - written < FOLLOW_AGAIN_MS) return;
    if ((await fs.stat(file).catch(() => undefined))?.isDirectory()) return;
    const list = this.followedFile(project);
    await fs.mkdir(path.dirname(list), { recursive: true, mode: 0o700 });
    // Appended, never rewritten: the agent's process and the server both add to it.
    await fs.appendFile(list, `${file}\n`, { mode: 0o600 });
    // Once written: neither a failure nor a second call meanwhile may take it for done.
    this.followedHere.set(file, this.now());
  }

  /** The files followed in `project`, the latest first. */
  async followed(project: string): Promise<string[]> {
    const text = await fs.readFile(this.followedFile(project), "utf8").catch(() => "");
    return [...new Set(text.split("\n").reverse())].filter((file) => file !== "").slice(0, MAX_FOLLOWED);
  }

  /** Drop the lists of projects nobody opens any more, and the lines past the limit. */
  private async trimFollowed(): Promise<void> {
    const oldest = Date.now() - this.config.maxAgeDays * 24 * 60 * 60 * 1000;
    const directory = path.join(this.root, FOLLOWED);
    for (const name of await fs.readdir(directory).catch(() => [] as string[])) {
      const list = path.join(directory, name);
      // One opened file from the measure to the write: the other process may drop the list meanwhile,
      // which must not bring it back.
      const handle = await fs.open(list, "r+").catch(() => undefined);
      if (handle === undefined) continue;
      let unused = false;
      try {
        const stat = await handle.stat();
        unused = stat.mtimeMs < oldest;
        if (!unused && stat.size > FOLLOWED_LIST_BYTES) {
          const lines = (await handle.readFile("utf8")).split("\n").filter(Boolean);
          await handle.truncate(0);
          await handle.write(`${[...new Set(lines.reverse())].slice(0, MAX_FOLLOWED).reverse().join("\n")}\n`, 0);
        }
      } finally {
        await handle.close();
      }
      if (unused) await fs.rm(list, { force: true });
    }
  }
}

const FOLLOWED = "followed";

/** What stays true of a version when it is kept again. */
function forgetting({ tool: _tool, fresh: _fresh, ...version }: StoredVersion): StoredVersion {
  return version;
}

/** The real path of `target` as the agent names it, from `cwd`. */
export const realPathFrom = (cwd: string, target: string): Promise<string> => realResolve(path.resolve(cwd, target));
