/**
 * What an extension makes of a sub-agent the user stops, with a real model: the sub-agent is stopped in its
 * first command, then what its extension told the agent, and whether its work went on, is printed.
 *
 *   MISTRAL_API_KEY=… tsx scripts/probes/subagent-sandbox/stop.mts <extension entry> "<how to call its tool>"
 */
import { existsSync } from "node:fs";
import { mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const { startServer, connect } = await import("../../../server/test/harness.mjs");
const [extension, how] = process.argv.slice(2) as [string, string];
const root = await realpath(await mkdtemp(path.join(tmpdir(), "subagent-stop-")));
await writeFile(path.join(root, "README.md"), "# Project\n");
const server = await startServer(
  root,
  {
    extensionPaths: [extension],
    noExtensions: false,
    allowedModels: [{ provider: "mistral", id: "mistral-medium-latest" }],
    model: "mistral/mistral-medium-latest",
    sandbox: { root, allowWrite: true, writableRoot: root, allowBash: true, bashRunner: "auto" },
    updateCheck: false,
  },
  { env: { HOME: root, MISTRAL_API_KEY: process.env.MISTRAL_API_KEY } },
);
const client = connect(server.wsUrl());
await client.waitFor("hello", 60_000);
client.send({
  type: "prompt",
  text: `${how} Its task: run with bash "sleep 25 && echo one > one.txt", then "sleep 5 && echo two > two.txt", one call after the other. Do it only once, whatever comes of it, and do none of it yourself. Once the sub-agent has ended, tell me in one sentence how it ended.`,
});
type List = { type: string; agents: { id: string; status: string; name: string; lastCall?: { tool: string } }[] };
const at = (await client.waitFor((message: List) => message.type === "sub_agents" && message.agents[0]?.lastCall?.tool === "bash", 120_000)) as List;
const { id, name } = at.agents[0]!;
const asked = Date.now();
client.send({ type: "stop_sub_agent", id });
const ended = (await client.waitFor((message: List) => message.type === "sub_agents" && message.agents.some((agent) => agent.id === id && agent.status !== "running"), 60_000)) as List;
console.log(`STOPPED ${name}: ${ended.agents.find((agent) => agent.id === id)?.status} after ${Date.now() - asked} ms`);
await new Promise((resolve) => setTimeout(resolve, 45_000));
const lists = client.received.filter((message: List) => message.type === "sub_agents") as List[];
console.log("SUB-AGENTS IN ALL:", lists.at(-1)!.agents.map((agent) => agent.status).join(", "));
console.log("ITS FILES:", ["one.txt", "two.txt"].filter((file) => existsSync(path.join(root, file))).join(", ") || "none");
const late = connect(server.wsUrl());
const { items = [] } = (await late.waitFor("hello", 30_000)) as { items?: unknown[] };
for (const item of items.slice(1)) console.log("·", JSON.stringify(item).slice(0, 900));
await server.stop();
process.exit(0);
