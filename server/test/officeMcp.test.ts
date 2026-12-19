/**
 * `pi-outpost mcp office`: the Word and PowerPoint tools served over MCP to another agent.
 *
 * The end-to-end tests start the real entry point (`src/index.ts mcp office`) as a child and
 * speak to it with the MCP SDK's own client over stdio, as opencode does: what they check is
 * what a client gets, not what the module would return if called directly.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import JSZip from "jszip";
import { createOfficeMcpServer, OFFICE_SKILLS, parseOfficeMcpArgs, runOfficeMcpCommand } from "../src/officeMcp.ts";

const SERVER_DIR = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const REPO_SKILLS = path.join(SERVER_DIR, "..", "skills");
const ENTRY = path.join(SERVER_DIR, "src", "index.ts");
// node --import=<tsx loader URL>, not the tsx .cmd wrapper: spawn cannot run a batch file on Windows.
const TSX_LOADER = pathToFileURL(path.join(SERVER_DIR, "..", "node_modules", "tsx", "dist", "esm", "index.mjs")).href;

const OFFICE_TOOLS = [
  "pptx_extract", "pptx_layouts", "pptx_create", "pptx_update", "pptx_render",
  "docx_extract", "docx_styles", "docx_create", "docx_update", "docx_restyle", "docx_render",
  "drawio_check",
  "bpmn_check",
  "diagram_arrange",
];

function text(result: { content: unknown }): string {
  return (result.content as Array<{ type: string; text?: string }>).filter((part) => part.type === "text").map((part) => part.text).join("\n");
}

// openlore: scenario=AnotherAgentGetsTheOfficeTools spec=office-mcp-server
// openlore: scenario=PathsStayInTheProject spec=office-mcp-server
// openlore: scenario=TheSkillsComeWithTheServer spec=office-mcp-server
describe("pi-outpost mcp office, over stdio", () => {
  let project: string;
  let outside: string;
  let client: Client;

  before(async () => {
    project = await fs.mkdtemp(path.join(os.tmpdir(), "office-mcp-project-"));
    outside = await fs.mkdtemp(path.join(os.tmpdir(), "office-mcp-outside-"));
    client = new Client({ name: "office-mcp-test", version: "0.0.0" });
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [`--import=${TSX_LOADER}`, ENTRY, "mcp", "office"],
      cwd: project,
      stderr: "pipe",
    }));
  });

  after(async () => {
    await client.close();
    await fs.rm(project, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  });

  test("another agent gets the office tools, with pi-outpost's descriptions and the guidelines in the instructions", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    const expected = process.platform === "win32" ? [...OFFICE_TOOLS, "docx_compare"] : OFFICE_TOOLS;
    assert.deepEqual([...names].sort(), [...expected].sort());
    const create = tools.find((tool) => tool.name === "pptx_create");
    assert.match(create?.description ?? "", /PowerPoint deck/);
    assert.deepEqual(create?.inputSchema.required?.slice().sort(), ["output_path", "slides"]);
    const instructions = client.getInstructions() ?? "";
    assert.match(instructions, /pptx-from-template/);
    assert.match(instructions, /docx-from-template/);
    // A guideline pi would have put beside the tool reaches the client through the instructions.
    assert.match(instructions, /Before pptx_create, call pptx_layouts/);
  });

  test("a deck and a document are written in the project, and read back", async () => {
    const deck = await client.callTool({
      name: "pptx_create",
      arguments: {
        output_path: "deck.pptx",
        slides: [
          { layout: "Title Slide", title: "Quarterly review", subtitle: "December" },
          { layout: "Title and Content", title: "Flow", mermaid: "flowchart LR; A-->B" },
        ],
      },
    });
    assert.equal(deck.isError, undefined, text(deck));
    const pptx = await JSZip.loadAsync(await fs.readFile(path.join(project, "deck.pptx")));
    assert.match(await pptx.file("ppt/slides/slide1.xml")!.async("string"), /Quarterly review/);
    // The mermaid slide carried a drawn picture, not the source text.
    const slide2 = await pptx.file("ppt/slides/slide2.xml")!.async("string");
    assert.match(slide2, /Flow/);
    assert.ok(
      Object.keys(pptx.files).some((name) => name.startsWith("ppt/media/") && /\.(svg|png)$/.test(name)),
      "slide 2 has a drawn diagram",
    );
    assert.doesNotMatch(slide2, /flowchart/);

    const check = await client.callTool({
      name: "drawio_check",
      arguments: { path: "diagram.drawio" },
    });
    assert.equal(check.isError, true);
    assert.match(text(check), /No such file/);

    const doc = await client.callTool({
      name: "docx_create",
      arguments: { output_path: "report.docx", markdown: "# Findings\n\nThe office server works.\n" },
    });
    assert.equal(doc.isError, undefined, text(doc));
    const read = await client.callTool({ name: "docx_extract", arguments: { path: "report.docx" } });
    assert.match(text(read), /The office server works\./);
  });

  test("a path outside the project is refused, and nothing is written there", async () => {
    const result = await client.callTool({
      name: "docx_create",
      arguments: { output_path: path.join(outside, "escape.docx"), markdown: "# Out\n" },
    });
    assert.equal(result.isError, true);
    assert.match(text(result), /outside|denied/i);
    assert.deepEqual(await fs.readdir(outside), []);

    const read = await client.callTool({ name: "pptx_extract", arguments: { path: path.join("..", path.basename(outside), "x.pptx") } });
    assert.equal(read.isError, true);
  });

  test("arguments the schema refuses come back as an error the agent can read", async () => {
    const result = await client.callTool({ name: "pptx_create", arguments: { slides: [] } });
    assert.equal(result.isError, true);
    assert.match(text(result), /output_path/);
  });

  test("the two skills are served, identical to the ones pi-outpost ships", async () => {
    const skills = new SkillsClient(client);
    assert.equal(skills.supported, true);
    const listing = await skills.list();
    const names = listing.skills.map((skill) => skill.frontmatter.name).sort();
    assert.deepEqual(names, [...OFFICE_SKILLS].sort());
    for (const skill of listing.skills) {
      const file = await skills.read(skill);
      assert.equal(file.verified, true);
      assert.equal(file.text, await fs.readFile(path.join(REPO_SKILLS, skill.frontmatter.name, "SKILL.md"), "utf8"));
    }
  });
});

// openlore: scenario=TheToolsStayWithoutTheSkills spec=office-mcp-server
test("without its skills the server still serves every tool, and says why on stderr", async () => {
  const project = await fs.mkdtemp(path.join(os.tmpdir(), "office-mcp-noskills-"));
  const warnings: string[] = [];
  const server = await createOfficeMcpServer({
    root: project,
    render: { renderer: "auto", timeoutMs: 1000 },
    skillsDir: path.join(project, "no-skills-here"),
    version: "0.0.0",
    platform: "linux",
    warn: (message) => void warnings.push(message),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "office-mcp-test", version: "0.0.0" });
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), [...OFFICE_TOOLS].sort());
    assert.equal(new SkillsClient(client).supported, false);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /pptx-from-template and docx-from-template are not served/);
  } finally {
    await client.close();
    await fs.rm(project, { recursive: true, force: true });
  }
});

describe("pi-outpost mcp office, the command", () => {
  function io(cwd: string) {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, io: { version: "0.0.0", cwd, skillsDir: REPO_SKILLS, out: (t: string) => void out.push(t), err: (t: string) => void err.push(t) } };
  }

  // openlore: scenario=TheSkillsCanBeCopied spec=office-mcp-server
  test("--write-skills copies both skills where opencode looks for them", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "office-mcp-skills-"));
    try {
      const run = io(dir);
      assert.equal(await runOfficeMcpCommand(["office", "--write-skills", ".opencode/skills"], run.io), 0);
      for (const skill of OFFICE_SKILLS) {
        const written = path.join(dir, ".opencode", "skills", skill, "SKILL.md");
        assert.equal(await fs.readFile(written, "utf8"), await fs.readFile(path.join(REPO_SKILLS, skill, "SKILL.md"), "utf8"));
        assert.ok(run.out.join("").includes(written));
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  test("options resolve against the folder the command runs in", () => {
    const cwd = path.resolve("somewhere");
    assert.deepEqual(parseOfficeMcpArgs(["office"], cwd), { kind: "serve", root: cwd, renderer: "auto" });
    assert.deepEqual(parseOfficeMcpArgs(["office", "--root", "proj", "--docx-template", "brand.dotx", "--pptx-template", "brand.potx", "--renderer", "libreoffice"], cwd), {
      kind: "serve",
      root: path.join(cwd, "proj"),
      renderer: "libreoffice",
      docxTemplate: path.join(cwd, "brand.dotx"),
      pptxTemplate: path.join(cwd, "brand.potx"),
    });
    assert.deepEqual(parseOfficeMcpArgs(["office", "--help"], cwd), { kind: "help" });
  });

  // openlore: scenario=MistakesStartNothing spec=office-mcp-server
  test("a mistake is named, exits 2, and starts nothing", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "office-mcp-mistakes-"));
    try {
      for (const argv of [[], ["excel"], ["office", "--renderer", "paint"], ["office", "--root"], ["office", "--colour", "red"]]) {
        const run = io(dir);
        assert.equal(await runOfficeMcpCommand(argv, run.io), 2, argv.join(" "));
        assert.match(run.err.join(""), /^pi-outpost: /);
        assert.deepEqual(run.out, []);
      }
      const run = io(dir);
      assert.equal(await runOfficeMcpCommand(["office", "--docx-template", "missing.dotx"], run.io), 2);
      assert.match(run.err.join(""), /--docx-template: no such file/);
      assert.deepEqual(await fs.readdir(dir), []);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
