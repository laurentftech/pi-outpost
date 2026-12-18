/**
 * `pi-outpost-mcp`: the standalone package's command, started as a child process and spoken to
 * with the MCP SDK's own client over stdio, as an MCP client does — the same shape of check as
 * server/test/officeMcp.test.ts, on the bin the package publishes (`src/main.ts` here, the
 * bundle in dist/).
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { after, before, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const run = promisify(execFile);
const PKG_DIR = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const ENTRY = path.join(PKG_DIR, "src", "main.ts");
// node --import=<tsx loader URL>, not the tsx .cmd wrapper: spawn cannot run a batch file on Windows.
const TSX_LOADER = pathToFileURL(path.join(PKG_DIR, "..", "node_modules", "tsx", "dist", "esm", "index.mjs")).href;

const OFFICE_TOOLS = [
  "pptx_extract", "pptx_layouts", "pptx_create", "pptx_update", "pptx_render",
  "docx_extract", "docx_styles", "docx_create", "docx_update", "docx_restyle", "docx_render",
  "drawio_check", "bpmn_check", "diagram_arrange",
];

// openlore: scenario=NpxStartsTheOfficeServer spec=standalone-mcp-package
describe("pi-outpost-mcp office, over stdio", () => {
  let project: string;
  let client: Client;

  before(async () => {
    project = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-pkg-project-"));
    client = new Client({ name: "mcp-pkg-test", version: "0.0.0" });
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [`--import=${TSX_LOADER}`, ENTRY, "office"],
      cwd: project,
      stderr: "pipe",
    }));
  });

  after(async () => {
    await client.close();
    await fs.rm(project, { recursive: true, force: true });
  });

  test("the client gets the same office tools as pi-outpost mcp office", async () => {
    const serverInfo = client.getServerVersion();
    assert.equal(serverInfo?.name, "pi-outpost-office");
    const { tools } = await client.listTools();
    const expected = process.platform === "win32" ? [...OFFICE_TOOLS, "docx_compare"] : OFFICE_TOOLS;
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [...expected].sort());
  });
});

// openlore: scenario=NpxStartsTheOfficeServer spec=standalone-mcp-package
describe("pi-outpost-mcp, the command", () => {
  test("no server or an unknown one starts nothing", async () => {
    for (const args of [[], ["nope"]]) {
      await assert.rejects(run(process.execPath, [`--import=${TSX_LOADER}`, ENTRY, ...args]), (error: unknown) => {
        const failure = error as { code: number; stdout: string; stderr: string };
        assert.equal(failure.code, 2);
        assert.equal(failure.stdout, "");
        assert.match(failure.stderr, /pi-outpost-mcp/);
        return true;
      });
    }
  });

  test("--write-skills copies the two office skills", async () => {
    const target = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-pkg-skills-"));
    try {
      const { stdout } = await run(process.execPath, [`--import=${TSX_LOADER}`, ENTRY, "office", "--write-skills", target]);
      for (const skill of ["docx-from-template", "pptx-from-template"]) {
        const written = await fs.readFile(path.join(target, skill, "SKILL.md"), "utf8");
        const shipped = await fs.readFile(path.join(PKG_DIR, "..", "skills", skill, "SKILL.md"), "utf8");
        assert.equal(written, shipped);
        assert.match(stdout, new RegExp(skill));
      }
    } finally {
      await fs.rm(target, { recursive: true, force: true });
    }
  });
});
