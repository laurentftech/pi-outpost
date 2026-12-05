/**
 * The saved sessions of a project, read once per file and not once per listing.
 *
 * `SessionManager.list` reads every session file to the end — transcripts included —
 * each time it is called, and it is called when the session menu opens, at each
 * keystroke of a session search, and before every switch. Its cost grows with the
 * number and size of the sessions: about a second for 500 here, more where an antivirus
 * reads each file opened. Between two listings almost nothing changes, usually only the
 * conversation being had.
 *
 * So each file's summary is kept with the size and modification time it was read at,
 * and read again only when one of them moves. The directory is read and every file
 * stat'ed on each call, so a session created, deleted or appended to is seen at once:
 * the answer is always what `SessionManager.list` would give, which
 * `sessionList.test.ts` checks against it on the same files.
 *
 * The directory and the working-directory filter are the SDK's own functions. Reading
 * one file is a port of its private `buildSessionInfo`, which is the part to recheck
 * when the SDK changes — the comparison test is there to fail first.
 */
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { getAgentDir, type SessionInfo } from "@earendil-works/pi-coding-agent";
import { getDefaultSessionDir } from "../../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js";
import { normalizePath, pathsEqual, resolvePath } from "../../node_modules/@earendil-works/pi-coding-agent/dist/utils/paths.js";

interface CachedFile {
  size: number;
  mtimeMs: number;
  /** `null` for a file that is not a session (no session header): skipped, as the SDK does. */
  info: SessionInfo | null;
}

/** Per session directory, per file. */
const cache = new Map<string, Map<string, CachedFile>>();

/** As the SDK: ten files read at a time, many more stat'ed. */
const READ_CONCURRENCY = 10;
const STAT_CONCURRENCY = 64;

/** What `SessionManager.list(cwd, sessionDir)` returns, from the files that changed since the last call. */
export async function listSessions(cwd: string, sessionDir?: string): Promise<SessionInfo[]> {
  const dir = sessionDir ? normalizePath(sessionDir) : getDefaultSessionDir(cwd);
  // The SDK filters by working directory only in a directory that is not this project's own.
  const filterCwd = sessionDir !== undefined && !pathsEqual(dir, defaultSessionDirPath(cwd));
  const resolvedCwd = resolvePath(cwd);

  let names: string[];
  try {
    // In the SDK's order, newest name first, which decides between sessions of equal date.
    names = (await readdir(dir)).filter((name) => name.endsWith(".jsonl")).sort((a, b) => b.localeCompare(a));
  } catch {
    cache.delete(dir);
    return [];
  }
  const known = cache.get(dir) ?? new Map<string, CachedFile>();
  const files = names.map((name) => path.join(dir, name));
  const stats = await mapLimit(files, STAT_CONCURRENCY, (file) => stat(file).catch(() => undefined));

  const stale: number[] = [];
  for (const [index, file] of files.entries()) {
    const stats_ = stats[index];
    const cached = known.get(file);
    if (!stats_ || !cached || cached.size !== stats_.size || cached.mtimeMs !== stats_.mtimeMs) stale.push(index);
  }
  const read = await mapLimit(stale, READ_CONCURRENCY, async (index) => {
    const stats_ = stats[index];
    return stats_ ? await readSessionInfo(files[index]!, stats_.mtime) : null;
  });

  const next = new Map<string, CachedFile>();
  for (const [index, file] of files.entries()) {
    const stats_ = stats[index];
    if (!stats_) continue; // gone between the listing and the stat
    const position = stale.indexOf(index);
    next.set(file, position === -1 ? known.get(file)! : { size: stats_.size, mtimeMs: stats_.mtimeMs, info: read[position] ?? null });
  }
  // Rebuilt from the directory, so a deleted session leaves the cache with its file.
  cache.set(dir, next);

  const sessions = [...next.values()]
    .map((entry) => entry.info)
    .filter((info): info is SessionInfo => info !== null)
    .filter((info) => !filterCwd || (info.cwd !== "" && pathsEqual(resolvePath(info.cwd), resolvedCwd)));
  return sessions.sort((a, b) => b.modified.getTime() - a.modified.getTime());
}

/** Forget every summary: for the tests. */
export function clearSessionListCache(): void {
  cache.clear();
}

/**
 * The SDK's private `getDefaultSessionDirPath`: where this project's sessions go by
 * default, without creating that directory as `getDefaultSessionDir` does.
 */
function defaultSessionDirPath(cwd: string): string {
  const resolvedCwd = resolvePath(cwd);
  const safePath = `--${resolvedCwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;
  return path.join(resolvePath(getAgentDir()), "sessions", safePath);
}

async function mapLimit<T, R>(items: readonly T[], limit: number, map: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = Array.from({ length: items.length });
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await map(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

type Entry = { type?: unknown; [key: string]: unknown };
type Message = { role?: unknown; content?: unknown; timestamp?: unknown };

/** One file's summary: the SDK's `buildSessionInfo`, line for line in what it keeps. */
async function readSessionInfo(filePath: string, mtime: Date): Promise<SessionInfo | null> {
  try {
    let header: Entry | null = null;
    let messageCount = 0;
    let firstMessage = "";
    const allMessages: string[] = [];
    let name: string | undefined;
    let lastActivityTime: number | undefined;
    const stream = createReadStream(filePath, { encoding: "utf8" });
    try {
      const lines = createInterface({ input: stream, crlfDelay: Infinity });
      for await (const line of lines) {
        const entry = parseLine(line);
        if (!entry) continue;
        if (!header) {
          if (entry.type !== "session") return null;
          header = entry;
          continue;
        }
        if (entry.type === "session_info") {
          // As the SDK: a name that is not a string throws, and the file is skipped.
          name = (entry.name as string | undefined)?.trim() || undefined;
        }
        if (entry.type !== "message") continue;
        messageCount++;
        const activityTime = messageActivityTime(entry);
        if (typeof activityTime === "number") lastActivityTime = Math.max(lastActivityTime ?? 0, activityTime);
        const message = entry.message as Message;
        if (!hasContent(message)) continue;
        if (message.role !== "user" && message.role !== "assistant") continue;
        const text = textContent(message);
        if (!text) continue;
        allMessages.push(text);
        if (!firstMessage && message.role === "user") firstMessage = text;
      }
    } finally {
      stream.destroy();
    }
    if (!header) return null;
    const cwd = typeof header.cwd === "string" ? header.cwd : "";
    const headerTime = typeof header.timestamp === "string" ? new Date(header.timestamp).getTime() : Number.NaN;
    const modified =
      typeof lastActivityTime === "number" && lastActivityTime > 0
        ? new Date(lastActivityTime)
        : !Number.isNaN(headerTime)
          ? new Date(headerTime)
          : mtime;
    return {
      path: filePath,
      id: header.id as string,
      cwd,
      name,
      parentSessionPath: header.parentSession as string | undefined,
      created: new Date(header.timestamp as string),
      modified,
      messageCount,
      firstMessage: firstMessage || "(no messages)",
      allMessagesText: allMessages.join(" "),
    };
  } catch {
    return null;
  }
}

function parseLine(line: string): Entry | null {
  if (!line.trim()) return null;
  try {
    return JSON.parse(line) as Entry;
  } catch {
    return null;
  }
}

function hasContent(message: Message | undefined): message is Message & { role: string } {
  return typeof message?.role === "string" && "content" in message;
}

function textContent(message: Message): string {
  const content = message.content;
  if (typeof content === "string") return content;
  // As the SDK: content that is not an array throws, and the file is skipped.
  return (content as Array<{ type?: unknown; text?: unknown }>)
    .filter((block: { type?: unknown }) => block.type === "text")
    .map((block: { text?: unknown }) => block.text)
    .join(" ");
}

function messageActivityTime(entry: Entry): number | undefined {
  const message = entry.message as Message | undefined;
  if (!hasContent(message)) return undefined;
  if (message.role !== "user" && message.role !== "assistant") return undefined;
  if (typeof message.timestamp === "number") return message.timestamp;
  const time = new Date(entry.timestamp as string).getTime();
  return Number.isNaN(time) ? undefined : time;
}
