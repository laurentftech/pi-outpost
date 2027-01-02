/** A small MCP server: finds the passages of a few standards that share the most words with a question. Yours would search real documents. */
import { McpServer, fromJsonSchema } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

// Made up for the demo.
const PASSAGES = [
  { source: "Cooling guide, 4.2", text: "A loop that cools traction batteries shall keep at least 60 % of its flow after the loss of one pump." },
  { source: "Cooling guide, 5.1", text: "The coolant shall be a water-glycol mixture, replaced every four years." },
  { source: "Test procedure, 2.3", text: "A fast charge test shall last at least 40 minutes, with the air held at 25 °C." },
];
const words = (text) => new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? []);

const server = new McpServer({ name: "documents", version: "1.0.0" });
server.registerTool(
  "search",
  {
    description: "Search the team's standards and procedures. Returns the passages that answer, each with its source.",
    inputSchema: fromJsonSchema({ type: "object", properties: { question: { type: "string" } }, required: ["question"] }),
  },
  async ({ question }) => {
    const asked = words(question);
    const score = ({ text }) => [...words(text)].filter((word) => asked.has(word)).length;
    const found = PASSAGES.filter((passage) => score(passage) > 1).sort((a, b) => score(b) - score(a));
    return { content: [{ type: "text", text: found.map(({ source, text }) => `[${source}] ${text}`).join("\n") || "Nothing found." }] };
  },
);
await server.connect(new StdioServerTransport());
