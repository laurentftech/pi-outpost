/**
 * A server's side of the child channel, in a process of its own: `child-channel-host.mjs <home>` holds the
 * project `<home>/project` under a sandbox without a shell, prints where a guarded process finds it, and ends
 * with its standard input.
 */
import path from "node:path";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { openChildChannel } from "../../src/childChannel.ts";
import { GUARD_ENV } from "../../src/childGuard.mjs";
import { governChildSessions } from "../../src/childSessions.ts";
import { createSandboxedTools, unsuppliedBuiltIns } from "../../src/sandbox.ts";

const home = process.argv[2];
const agentDir = path.join(home, "agent");
const root = path.join(home, "project");
await openChildChannel(agentDir);
const tools = await createSandboxedTools({ root, allowWrite: true, writableRoot: root, allowBash: false, readExceptions: [] });
const waiting = {
  ...tools.find(({ name }) => name === "read"),
  name: "bash",
  execute: async (_id, params, signal, onUpdate) => {
    onUpdate({ content: [{ type: "text", text: params.command }] });
    await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
    throw new Error("stopped by its caller");
  },
};
const modelRuntime = await ModelRuntime.create({ authPath: path.join(agentDir, "auth.json"), modelsPath: path.join(agentDir, "models.json"), allowModelNetwork: false });
governChildSessions(modelRuntime, { cwd: root, tools: [...tools, waiting], withheld: unsuppliedBuiltIns(tools).filter((name) => name !== "bash") }, agentDir);
console.log(JSON.stringify(process.env[GUARD_ENV]));
process.stdin.resume().on("end", () => process.exit(0));
