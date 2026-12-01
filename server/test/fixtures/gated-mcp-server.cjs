/**
 * An MCP server that connects when the test says so: it answers `initialize` once the file named
 * by its first argument exists. So a test shows what is told before and after, without guessing
 * how long a connection takes.
 */
const fs = require("node:fs");
const gate = process.argv[2];
const lines = require("node:readline").createInterface({ input: process.stdin });

const TOOLS = [
  { name: "zebra_lookup", description: "Look up a zebra", inputSchema: { type: "object", properties: {} } },
  { name: "heron_count", description: "Count the herons", inputSchema: { type: "object", properties: {} } },
];
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const whenOpen = (then) => (fs.existsSync(gate) ? then() : setTimeout(() => whenOpen(then), 25));

lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const reply = (result) => send({ id: message.id, result });
  if (message.method === "initialize") {
    whenOpen(() => reply({ protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "gated", version: "1" } }));
  } else if (message.method === "tools/list") reply({ tools: TOOLS });
  else if (message.method === "tools/call") reply({ content: [{ type: "text", text: `${message.params.name} answered` }] });
  else if (message.method === "ping") reply({});
  else send({ id: message.id, error: { code: -32601, message: "Method not found" } });
});
lines.on("close", () => process.exit(0));
