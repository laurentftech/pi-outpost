/**
 * Deletes a folder, trying again while something still holds it.
 *
 * On Windows a program that has just ended, an antivirus or a watcher keeps a folder busy for a moment.
 * `fs.rm` has `maxRetries` for that, and Bun ignores it: the native program gave up at once, where
 * Node waited and succeeded. So the tries are made here, spaced as Node spaces them.
 */
import { rm } from "node:fs/promises";

/** What Node itself tries again after. */
const PASSING = new Set(["EBUSY", "EMFILE", "ENFILE", "ENOTEMPTY", "EPERM"]);

export async function removeTree(
  target: string,
  { maxRetries, retryDelay = 100 }: { maxRetries: number; retryDelay?: number },
  remove: (target: string) => Promise<void> = (folder) => rm(folder, { recursive: true, force: true }),
): Promise<void> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await remove(target);
    } catch (error) {
      if (tries > maxRetries || !PASSING.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
      await new Promise((resolve) => setTimeout(resolve, tries * retryDelay));
    }
  }
}
