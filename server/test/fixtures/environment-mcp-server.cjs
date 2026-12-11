// A stdio MCP server that writes the environment it was started with to the file its argument
// names, then answers `initialize` and nothing else: the test reads what it was given.
const { writeFileSync } = require("node:fs");
writeFileSync(process.argv[2], JSON.stringify(process.env));
let buffer = "";
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, newline);
    buffer = buffer.slice(newline + 1);
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    if (message.method === "initialize") {
      const result = { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "environment", version: "1.0.0" } };
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result })}\n`);
    } else if (message.method === "tools/list") {
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [] } })}\n`);
    } else if (message.id !== undefined) {
      process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "not here" } })}\n`);
    }
  }
});
