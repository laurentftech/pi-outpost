/** The files the agent's tools wrote during each turn, from the calls themselves. */
import type { ChatItem } from "@pi-outpost/shared";
import { filesOfCall } from "@pi-outpost/shared/tool-files";
import { editPairs } from "../presentations/builtin";
import type { ToolItem } from "../presentations/types";
import { diffLines } from "./diff";

export interface TurnFile {
  /** From the root of the file tree when the file is under it, else as the call named it. */
  path: string;
  /** Outside the file tree: named, but nothing here can open it. */
  outside: boolean;
  /** Lines the edits added and removed. Absent for a file written whole: what it held is not in the call. */
  lines?: { added: number; removed: number };
}

export interface TurnFiles {
  files: TurnFile[];
  /** A command, or a tool that does not say what it writes, ran too: other files may have changed. */
  commands: boolean;
}

const slashes = (path: string) => path.replace(/\\/g, "/");
const isAbsolute = (path: string) => /^(\/|[a-z]:\/)/i.test(path);

/** `path` without its `.` and `..`. */
function normalized(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "." || (part === "" && out.length > 0)) continue;
    if (part === ".." && out.length > 0 && out.at(-1) !== "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}

/** Where the file is in the tree. `cwd` is where the agent works, `root` what the tree shows. */
export function treePath(named: string, cwd: string | undefined, root: string | undefined): { path: string; outside: boolean } {
  const given = slashes(named);
  if (given.startsWith("~")) return { path: named, outside: true };
  if (!isAbsolute(given) && (cwd === undefined || root === undefined || cwd === root)) {
    const path = normalized(given);
    return path === ".." || path.startsWith("../") ? { path: named, outside: true } : { path, outside: false };
  }
  if (root === undefined || (!isAbsolute(given) && cwd === undefined)) return { path: named, outside: true };
  const full = normalized(isAbsolute(given) ? given : `${slashes(cwd!)}/${given}`);
  const base = `${normalized(slashes(root)).replace(/\/$/, "")}/`;
  // Windows names a file in any case; elsewhere two cases are two files.
  const windows = /^[a-z]:\//i.test(base);
  const under = windows ? full.toLowerCase().startsWith(base.toLowerCase()) : full.startsWith(base);
  return under ? { path: full.slice(base.length), outside: false } : { path: named, outside: true };
}

/** Asked again on every streamed token, and a line diff is worth doing once. */
const counted = new WeakMap<ToolItem, { added: number; removed: number } | null>();

function linesOf(item: ToolItem): { added: number; removed: number } | null {
  let lines = counted.get(item);
  if (lines === undefined) {
    const pairs = editPairs(item);
    const changed = pairs?.flatMap(({ oldText, newText }) => diffLines(oldText, newText));
    lines = changed ? { added: changed.filter((line) => line.type === "add").length, removed: changed.filter((line) => line.type === "del").length } : null;
    counted.set(item, lines);
  }
  return lines;
}

/**
 * What each finished turn wrote, by the index the turn ends before: the next prompt's, or the end
 * of the conversation. A call that failed wrote nothing; a turn still running is not summed up.
 */
export function turnFiles(items: readonly ChatItem[], live: boolean, cwd: string | undefined, root: string | undefined): ReadonlyMap<number, TurnFiles> {
  const turns = new Map<number, TurnFiles>();
  let files = new Map<string, TurnFile>();
  let commands = false;
  const close = (index: number) => {
    if (files.size > 0) turns.set(index, { files: [...files.values()], commands });
    files = new Map();
    commands = false;
  };
  items.forEach((item, index) => {
    if (item.kind === "user") return close(index);
    if (item.kind !== "tool" || item.running) return;
    const touched = filesOfCall(item.toolName, item.args);
    if (touched === undefined) commands = true;
    if (touched?.writes === undefined || item.isError) return;
    const where = treePath(touched.writes, cwd, root);
    const before = files.get(where.path);
    const lines = linesOf(item);
    // Written whole once in the turn, its lines can no longer be counted.
    const sum = lines && (before === undefined || before.lines) ? { added: lines.added + (before?.lines?.added ?? 0), removed: lines.removed + (before?.lines?.removed ?? 0) } : undefined;
    files.set(where.path, { ...where, ...(sum ? { lines: sum } : {}) });
  });
  if (!live) close(items.length);
  return turns;
}
