import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

export type BoundedFileRead =
  | { kind: "missing" }
  | { kind: "not-file" }
  | { kind: "too-large"; size: number }
  | { kind: "error"; error: unknown }
  | { kind: "ok"; size: number; bytes: Buffer };

/** The same checks as `BoundedFileRead`, with the file left open instead of read. */
export type BoundedFileOpen =
  | { kind: "missing" }
  | { kind: "not-file" }
  | { kind: "too-large"; size: number }
  | { kind: "error"; error: unknown }
  | { kind: "ok"; size: number; handle: fs.FileHandle };

const READ_CHUNK_BYTES = 64 * 1024;

function samePath(first: string, second: string): boolean {
  const left = path.resolve(first);
  const right = path.resolve(second);
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/**
 * Open `target` as a regular file no larger than `maxBytes`, without following symlinks or
 * blocking on FIFOs, and check that what was opened is what the path names. On success the
 * caller owns the handle; on every other outcome it is already closed.
 */
async function openChecked(target: string, maxBytes: number): Promise<Exclude<BoundedFileOpen, { kind: "ok" }> | { kind: "open"; handle: fs.FileHandle; size: number }> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError("maxBytes must be a non-negative safe integer");
  const input = await fs.open(
    target,
    process.platform === "win32" ? "r" : fsConstants.O_RDONLY | fsConstants.O_NONBLOCK | fsConstants.O_NOFOLLOW,
  ).catch(() => null);
  if (input === null) return { kind: "missing" };
  try {
    const stat = await input.stat();
    if (!stat.isFile()) {
      await input.close().catch(() => undefined);
      return { kind: "not-file" };
    }
    if (stat.size > maxBytes) {
      await input.close().catch(() => undefined);
      return { kind: "too-large", size: stat.size };
    }
    // O_NOFOLLOW protects the leaf on POSIX; Node has no equivalent open flag on
    // Windows. Verify the opened file identity and canonical path after opening
    // on every platform, catching a swapped leaf or parent directory as well.
    const [openedStat, pathStat, realPath] = await Promise.all([
      input.stat({ bigint: true }),
      fs.stat(target, { bigint: true }),
      fs.realpath(target),
    ]);
    if (
      openedStat.dev !== pathStat.dev ||
      openedStat.ino === 0n ||
      openedStat.ino !== pathStat.ino ||
      !samePath(realPath, target)
    ) {
      await input.close().catch(() => undefined);
      return { kind: "error", error: new Error("File changed or resolved through a symbolic link while opening") };
    }
    return { kind: "open", handle: input, size: stat.size };
  } catch (error) {
    await input.close().catch(() => undefined);
    return { kind: "error", error };
  }
}

/** Read and size-check the same open regular file, without following symlinks or blocking on FIFOs. */
export async function readFileSafely(target: string, maxBytes: number): Promise<BoundedFileRead> {
  const opened = await openChecked(target, maxBytes);
  if (opened.kind !== "open") return opened;
  const input = opened.handle;
  try {
    const chunks: Buffer[] = [];
    let bytesRead = 0;
    while (bytesRead <= maxBytes) {
      const chunk = Buffer.allocUnsafe(Math.min(READ_CHUNK_BYTES, maxBytes + 1 - bytesRead));
      const read = await input.read(chunk, 0, chunk.length, null);
      if (read.bytesRead === 0) break;
      chunks.push(chunk.subarray(0, read.bytesRead));
      bytesRead += read.bytesRead;
    }
    if (bytesRead > maxBytes) return { kind: "too-large", size: bytesRead };
    return { kind: "ok", size: bytesRead, bytes: Buffer.concat(chunks, bytesRead) };
  } catch (error) {
    return { kind: "error", error };
  } finally {
    await input.close().catch(() => undefined);
  }
}

/**
 * Open the file with `readFileSafely`'s checks, and leave it open for reading in place: a
 * reader that needs a few parts of a large file reads those, not the whole of it. The caller
 * closes the handle.
 */
export async function openFileSafely(target: string, maxBytes: number): Promise<BoundedFileOpen> {
  const opened = await openChecked(target, maxBytes);
  return opened.kind === "open" ? { kind: "ok", size: opened.size, handle: opened.handle } : opened;
}
