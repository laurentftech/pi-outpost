/** An extension that runs an agent in a process of its own: `/detach [program, out, request]` starts Node on them. */
import { spawn } from "node:child_process";

export default (pi) =>
  pi.registerCommand("detach", {
    description: "Run an agent in a process of its own",
    handler: async (args) => {
      const [program, out, request] = JSON.parse(args);
      spawn(process.execPath, [program, out, JSON.stringify(request)], { env: { ...process.env, NODE_V8_COVERAGE: "" }, stdio: "ignore", detached: true, windowsHide: true }).unref();
    },
  });
