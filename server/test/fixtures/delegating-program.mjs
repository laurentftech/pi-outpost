/**
 * The sub-agent of `sub-agent-extension.mjs`, in a process of its own: `node delegating-program.mjs <its
 * command's arguments> <parent session id>`. It leaves its process id in `delegate.pid`.
 */
import { writeFileSync } from "node:fs";
import extension from "./sub-agent-extension.mjs";

const [args, parent] = process.argv.slice(2);
extension({
  registerCommand: (name, { handler }) => {
    if (name === "delegate") void handler(args, { cwd: process.cwd(), sessionManager: { getSessionId: () => parent } });
  },
});
writeFileSync("delegate.pid", String(process.pid));
