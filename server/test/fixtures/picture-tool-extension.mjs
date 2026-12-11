/**
 * A tool that answers with pictures, as an MCP server's image tool does: text, a PNG, an SVG a
 * browser would draw from a data URL but must not be given, and text again.
 */
export const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

export default function (pi) {
  pi.registerTool({
    name: "picture_tool",
    label: "picture_tool",
    description: "Answer with a picture.",
    parameters: { type: "object", properties: {} },
    async execute() {
      return {
        content: [
          { type: "text", text: "Here is the picture:" },
          { type: "image", data: PNG, mimeType: "image/png" },
          { type: "image", data: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64"), mimeType: "image/svg+xml" },
          { type: "text", text: "That was the picture." },
        ],
        details: undefined,
      };
    },
  });
}
