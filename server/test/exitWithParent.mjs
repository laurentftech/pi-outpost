/**
 * Ends a test server whose test process is gone: `--import .../exitWithParent.mjs?pid=<test process>`.
 *
 * A test process stops its servers, but one that is killed, crashes, or fails halfway through
 * its setup does not get to, and each server left behind holds its memory and its port until
 * someone looks for it. The id travels in the address, not as the parent's: a server that
 * restarts itself hands its arguments on, and is then nobody's child.
 */
import { isMainThread } from "node:worker_threads";

const pid = Number(new URL(import.meta.url).searchParams.get("pid"));

if (isMainThread && pid > 0) {
  setInterval(() => {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === "ESRCH") process.exit(1);
    }
  }, 1000).unref();
}
