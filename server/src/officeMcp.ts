/**
 * `pi-outpost mcp office`: pi-outpost's Word and PowerPoint tools as a local MCP server over
 * stdio, for an agent that is not pi-outpost (opencode, Claude Code, any MCP client).
 *
 * The tools are the very definitions the agent gets in pi-outpost — same names, schemas,
 * descriptions and confinement — so there is one implementation to keep right. What pi adds to
 * a tool around its description (`promptGuidelines`) goes into the server's `instructions`,
 * which clients put in the system prompt. The two skills that teach the render-and-fix loop
 * are served too, through the MCP skills extension (opencode lists them as `office:<skill>`),
 * and `--write-skills` copies them where a client without that extension looks for skills.
 *
 * SECURITY — every path is confined to one folder, `--root` or the folder the client starts
 * the server in, exactly as the tools confine paths to a pi-outpost workspace. A template
 * given on the command line is the operator's choice, as `docx.template` is in pi-outpost's
 * configuration, so it may lie outside.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { McpServer, fromJsonSchema, type CallToolResult, type JsonSchemaType, type ToolAnnotations } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { SkillCatalog, memorySkillFiles } from "@modelcontextprotocol/server/ext/skills";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { realRoot } from "./pathConfinement.ts";
import { DEFAULT_DOCX_MAX_BYTES, DEFAULT_PPTX_MAX_BYTES, DEFAULT_RENDER_TIMEOUT_MS, OFFICE_RENDERERS } from "./officeDefaults.ts";
import { createDocxCompareToolDefinition } from "./docxCompare.ts";
import { createDocxExtractToolDefinition } from "./docxTool.ts";
import { createDrawioCheckToolDefinition } from "./drawioTool.ts";
import { createBpmnCheckToolDefinition } from "./bpmnTool.ts";
import { createDiagramArrangeToolDefinition } from "./diagramArrangeTool.ts";
import { PRESENTATION_SKILL, WORD_SKILL } from "./documentTools.ts";
import type { RenderSettings } from "./presentationRender.ts";
import {
  createPptxCreateToolDefinition,
  createPptxLayoutsToolDefinition,
  createPptxRenderToolDefinition,
  createPptxUpdateToolDefinition,
} from "./presentationTools.ts";
import { createPptxExtractToolDefinition } from "./pptxTool.ts";
import {
  createDocxCreateToolDefinition,
  createDocxRenderToolDefinition,
  createDocxRestyleToolDefinition,
  createDocxStylesToolDefinition,
  createDocxUpdateToolDefinition,
} from "./wordTools.ts";

/** The skills the office server serves and `--write-skills` copies. */
export const OFFICE_SKILLS = [PRESENTATION_SKILL, WORD_SKILL] as const;

export const OFFICE_SERVER_NAME = "pi-outpost-office";

export interface OfficeMcpSettings {
  /** The one folder every path must resolve into; also what relative paths resolve against. */
  root: string;
  render: RenderSettings;
  /** `--docx-template`, absolute: what the Word tools use when no template is named. */
  docxTemplate?: string;
  /** `--pptx-template`, absolute: what the presentation tools use when no template is named. */
  pptxTemplate?: string;
  /** Where `pptx-from-template/` and `docx-from-template/` are. */
  skillsDir: string;
  version: string;
  platform?: NodeJS.Platform;
  /** Where a problem that does not stop the server is reported. */
  warn?: (message: string) => void;
}

/** The office tools, built as pi-outpost builds them for a workspace confined to `root`. */
export async function createOfficeTools(settings: Pick<OfficeMcpSettings, "root" | "render" | "docxTemplate" | "pptxTemplate" | "platform">): Promise<ToolDefinition[]> {
  // Resolved: the confinement checks compare real paths (on macOS /tmp is a symlink).
  const root = await realRoot(settings.root);
  const common = { cwd: root, allowedRoots: [root], writableRoot: root };
  const presentation = {
    ...common,
    maxBytes: DEFAULT_PPTX_MAX_BYTES,
    render: settings.render,
    ...(settings.pptxTemplate !== undefined ? { defaultTemplate: { path: settings.pptxTemplate, setting: "pptx.template" as const } } : {}),
  };
  const word = {
    ...common,
    maxBytes: DEFAULT_DOCX_MAX_BYTES,
    render: settings.render,
    ...(settings.docxTemplate !== undefined ? { defaultTemplate: { path: settings.docxTemplate, setting: "docx.template" as const } } : {}),
  };
  return [
    createPptxExtractToolDefinition({ ...common, maxBytes: DEFAULT_PPTX_MAX_BYTES }),
    createPptxLayoutsToolDefinition(presentation),
    createPptxCreateToolDefinition(presentation),
    createPptxUpdateToolDefinition(presentation),
    createPptxRenderToolDefinition(presentation),
    createDocxExtractToolDefinition({ ...common, maxBytes: DEFAULT_DOCX_MAX_BYTES }),
    createDocxStylesToolDefinition(word),
    createDocxCreateToolDefinition(word),
    createDocxUpdateToolDefinition(word),
    createDocxRestyleToolDefinition(word),
    createDocxRenderToolDefinition(word),
    // Comparing two versions drives Word itself: Windows only, as in pi-outpost.
    ...((settings.platform ?? process.platform) === "win32" ? [createDocxCompareToolDefinition(word)] : []),
    // A draw.io diagram is written as XML with the ordinary file tools, then checked before handover.
    createDrawioCheckToolDefinition({ cwd: root, allowedRoots: [root] }),
    createBpmnCheckToolDefinition({ cwd: root, allowedRoots: [root], drawnInReply: false }),
    createDiagramArrangeToolDefinition({ cwd: root, writableRoot: root, drawnInReply: false }),
  ];
}

/** Tools that only read: a client may run them without asking. */
const READ_ONLY = new Set(["pptx_layouts", "docx_styles"]);

/**
 * What the server tells the client to put in the system prompt: how its tools fit together,
 * and each tool's own guidelines, which pi would have added beside the tool.
 */
export function officeInstructions(tools: readonly ToolDefinition[]): string {
  const guidelines = [...new Set(tools.flatMap((tool) => tool.promptGuidelines ?? []))];
  return [
    "Word (.docx) and PowerPoint (.pptx) documents, built into a template's styles and checked by rendering them.",
    `For a deck, read the skill ${PRESENTATION_SKILL} first when you have it; for a Word document, ${WORD_SKILL}. They name the tools as pptx_create, docx_create and so on: these are this server's tools, whatever prefix the client puts before them.`,
    "Paths are relative to the project folder, and every file read or written must be inside it.",
    "",
    ...guidelines.map((line) => `- ${line}`),
  ].join("\n");
}

function toolResult(result: Awaited<ReturnType<ToolDefinition["execute"]>>): CallToolResult {
  const content: CallToolResult["content"] = [];
  for (const part of result.content) {
    if (part.type === "text") content.push({ type: "text", text: part.text });
    else if (part.type === "image") content.push({ type: "image", data: part.data, mimeType: part.mimeType });
  }
  // A refusal the tool returned (rather than threw) must reach the client as an error too.
  return { content, ...(result.isError === true ? { isError: true } : {}) };
}

/** A JSON Schema with TypeBox's symbol-keyed markers taken off: what goes over the wire. */
function plainSchema(schema: unknown): JsonSchemaType {
  return JSON.parse(JSON.stringify(schema)) as JsonSchemaType;
}

/** Read the office skills' files, keyed as the skills extension wants them: `<skill>/<path>`. */
export async function readOfficeSkills(skillsDir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const skill of OFFICE_SKILLS) {
    files[`${skill}/SKILL.md`] = await fs.readFile(path.join(skillsDir, skill, "SKILL.md"), "utf8");
  }
  return files;
}

/** The MCP server, tools and skills registered, not yet connected. */
export async function createOfficeMcpServer(settings: OfficeMcpSettings): Promise<McpServer> {
  const tools = await createOfficeTools(settings);
  const server = new McpServer(
    { name: OFFICE_SERVER_NAME, version: settings.version },
    { instructions: officeInstructions(tools) },
  );
  for (const tool of tools) {
    const annotations: ToolAnnotations = READ_ONLY.has(tool.name) ? { readOnlyHint: true } : { readOnlyHint: false, destructiveHint: false };
    server.registerTool(
      tool.name,
      { title: tool.label, description: tool.description, inputSchema: fromJsonSchema<Record<string, unknown>>(plainSchema(tool.parameters)), annotations },
      async (args, ctx) => {
        try {
          const params = tool.prepareArguments ? tool.prepareArguments(args) : args;
          // No pi context here: the tools that read it (the extractors' picture budget) fall back to their default.
          const result = await tool.execute(randomUUID(), params, ctx.mcpReq.signal, undefined, undefined as never);
          return toolResult(result);
        } catch (error) {
          return { content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }], isError: true };
        }
      },
    );
  }
  // Without its skills (an installation that does not carry them) the server still serves the
  // tools, whose descriptions stand on their own; it says so where the client logs stderr.
  const skills = await readOfficeSkills(settings.skillsDir).catch((error: unknown) => {
    settings.warn?.(`the skills ${OFFICE_SKILLS.join(" and ")} are not served: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  });
  if (skills !== undefined) (await SkillCatalog.load(memorySkillFiles(skills))).attach(server);
  return server;
}

/** Copy the office skills into `target/<skill>/`, where opencode, Claude Code or pi find skills. */
export async function writeOfficeSkills(skillsDir: string, target: string): Promise<string[]> {
  const written: string[] = [];
  for (const [file, text] of Object.entries(await readOfficeSkills(skillsDir))) {
    const destination = path.join(target, ...file.split("/"));
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, text);
    written.push(destination);
  }
  return written;
}

/**
 * The `--help` text. `program` is the command as the user types it ("pi-outpost mcp" inside
 * pi-outpost, "pi-outpost-mcp" for the standalone @pi-outpost/mcp package); `npx` is what
 * installs it for an MCP client's config.
 */
export function officeMcpHelp(program: string, npx: string): string {
  return `Usage
  ${program} office [options]
      Serve pi-outpost's Word and PowerPoint tools to another agent (opencode, Claude Code, any
      MCP client) as a local MCP server over stdio. The client starts it; it is not run by hand.
  ${program} office --write-skills <folder>
      Copy the two skills that go with the tools, ${OFFICE_SKILLS.join(" and ")}, into
      <folder> (for opencode: .opencode/skills or ~/.config/opencode/skills), and exit.

Options
  --root <folder>          the only folder the tools read and write (default: the folder the
                           client starts the server in, normally the project)
  --docx-template <file>   the Word template (.dotx or .docx) used when none is named
  --pptx-template <file>   the PowerPoint template (.potx or .pptx) used when none is named
  --renderer <name>        what draws documents for docx_render and pptx_render:
                           ${OFFICE_RENDERERS.join(", ")} (default: auto)
  -h, --help               show this help

opencode
  opencode mcp add office -- npx -y ${npx} office
`;
}

/** The help text of `pi-outpost mcp office`. */
export const OFFICE_MCP_HELP = officeMcpHelp("pi-outpost mcp", "pi-outpost mcp");

export class OfficeMcpUsageError extends Error {}

export type OfficeMcpCommand =
  | { kind: "help" }
  | { kind: "write-skills"; target: string }
  | { kind: "serve"; root: string; renderer: RenderSettings["renderer"]; docxTemplate?: string; pptxTemplate?: string };

/** Parse what follows the program (`pi-outpost mcp` in pi-outpost, `pi-outpost-mcp` standalone). Paths come back absolute, resolved against `cwd`. */
export function parseOfficeMcpArgs(argv: readonly string[], cwd: string, program = "pi-outpost mcp"): OfficeMcpCommand {
  const [server, ...rest] = argv;
  if (server === "-h" || server === "--help" || server === undefined) {
    if (server === undefined) throw new OfficeMcpUsageError(`"${program}" takes the server to start: "${program} office" — see "${program} --help"`);
    return { kind: "help" };
  }
  if (server !== "office") throw new OfficeMcpUsageError(`no MCP server named "${server}": the one there is is "office"`);
  let root = cwd;
  let renderer: RenderSettings["renderer"] = "auto";
  let docxTemplate: string | undefined;
  let pptxTemplate: string | undefined;
  let writeSkills: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    if (flag === "-h" || flag === "--help") return { kind: "help" };
    const value = rest[i + 1];
    if (value === undefined || value.startsWith("--")) throw new OfficeMcpUsageError(`${flag} needs a value`);
    i++;
    switch (flag) {
      case "--root": root = path.resolve(cwd, value); break;
      case "--docx-template": docxTemplate = path.resolve(cwd, value); break;
      case "--pptx-template": pptxTemplate = path.resolve(cwd, value); break;
      case "--write-skills": writeSkills = path.resolve(cwd, value); break;
      case "--renderer":
        if (!(OFFICE_RENDERERS as readonly string[]).includes(value)) throw new OfficeMcpUsageError(`--renderer must be one of ${OFFICE_RENDERERS.join(", ")}`);
        renderer = value as RenderSettings["renderer"];
        break;
      default: throw new OfficeMcpUsageError(`unknown option "${flag}" — see "${program} office --help"`);
    }
  }
  if (writeSkills !== undefined) return { kind: "write-skills", target: writeSkills };
  return { kind: "serve", root, renderer, ...(docxTemplate !== undefined ? { docxTemplate } : {}), ...(pptxTemplate !== undefined ? { pptxTemplate } : {}) };
}

export interface OfficeMcpIo {
  version: string;
  cwd: string;
  skillsDir: string;
  out: (text: string) => void;
  err: (text: string) => void;
  /** The command as the user types it: "pi-outpost mcp" in pi-outpost, "pi-outpost-mcp" for the standalone @pi-outpost/mcp package. */
  program?: string;
  /** What an MCP client's config puts after `npx -y` to start this server. */
  npx?: string;
}

/**
 * Run `pi-outpost mcp …`. Serving resolves only when the client closes stdin; every other
 * form returns its exit code. Nothing but MCP messages goes to stdout while serving.
 */
export async function runOfficeMcpCommand(argv: readonly string[], io: OfficeMcpIo): Promise<number> {
  const program = io.program ?? "pi-outpost mcp";
  const label = program.split(" ")[0]!;
  let command: OfficeMcpCommand;
  try {
    command = parseOfficeMcpArgs(argv, io.cwd, program);
  } catch (error) {
    if (!(error instanceof OfficeMcpUsageError)) throw error;
    io.err(`${label}: ${error.message}\n`);
    return 2;
  }
  if (command.kind === "help") {
    io.out(officeMcpHelp(program, io.npx ?? "pi-outpost mcp"));
    return 0;
  }
  if (command.kind === "write-skills") {
    for (const file of await writeOfficeSkills(io.skillsDir, command.target)) io.out(`wrote ${file}\n`);
    return 0;
  }
  for (const [flag, file] of [["--docx-template", command.docxTemplate], ["--pptx-template", command.pptxTemplate]] as const) {
    if (file !== undefined && !(await fs.stat(file).then((stat) => stat.isFile(), () => false))) {
      io.err(`${label}: ${flag}: no such file: ${file}\n`);
      return 2;
    }
  }
  const server = await createOfficeMcpServer({
    root: command.root,
    render: { renderer: command.renderer, timeoutMs: DEFAULT_RENDER_TIMEOUT_MS },
    ...(command.docxTemplate !== undefined ? { docxTemplate: command.docxTemplate } : {}),
    ...(command.pptxTemplate !== undefined ? { pptxTemplate: command.pptxTemplate } : {}),
    skillsDir: io.skillsDir,
    version: io.version,
    warn: (message) => io.err(`${label}: ${message}\n`),
  });
  const transport = new StdioServerTransport();
  const closed = new Promise<void>((resolve) => {
    transport.onclose = () => resolve();
    process.stdin.once("end", () => resolve());
  });
  await server.connect(transport);
  await closed;
  return 0;
}
