/**
 * Room in libuv's thread pool for the sandboxed commands of Windows.
 *
 * MXC's SDK reads a command's stdout and stderr there as files, each read holding a thread of the pool
 * until the command writes or ends: two threads for as long as a quiet command runs. The pool has four,
 * and everything the server reads from the disk goes through it, so two commands at once — two
 * sub-agents, two projects — left the page unserved and the next command unstarted. Elsewhere the SDK
 * reads from sockets, and a terminal's confinement is a process of its own.
 *
 * libuv sizes the pool once, at its first use, so this must come before any. In the npm package and the
 * executable, being the first import of `index.ts` is enough. Run from source, `tsx` uses the pool while it
 * compiles what it has no cache of: there, `--import` names this file before `tsx`. Hence plain JavaScript.
 */
import { stat } from "node:fs";

/** Ten commands at once, and room left for the files. Not more: Windows commits 8 MB of memory for each thread. */
const WINDOWS_POOL_SIZE = 24;

const VARIABLE = "UV_THREADPOOL_SIZE";

/** Sizes this process's pool, unless whoever started it chose a size. Nothing started from here inherits it. */
export function sizeThreadPool(platform) {
  if (platform !== "win32" || process.env[VARIABLE] !== undefined) return;
  process.env[VARIABLE] = String(WINDOWS_POOL_SIZE);
  // Any use of the pool creates it, at once, with the size just named.
  stat(".", () => {});
  delete process.env[VARIABLE];
}

sizeThreadPool(process.platform);
