/**
 * What a session carries before the first word of conversation: the assembled system
 * prompt plus every tool's name, description, guidelines and parameter schema.
 *
 * Three configurations — pi's own defaults, what a pi-outpost session publishes at rest,
 * and what it publishes once a Work Plan is open — read from real `AgentSession`s rather
 * than from the sources, so the prompt guidelines a tool contributes are counted where
 * they actually land.
 *
 * Those are the two states a conversation actually sits in. "At rest" is most turns of
 * most conversations: no `work_plan_extended`, no document extractor. "A Work Plan open"
 * is what real work settles into, since a plan is opened once and kept for the session.
 *
 * There is deliberately no "everything published" row: an extractor is forgotten five
 * turns after its last call, so holding all four at once is a moment, not a state.
 *
 * Run it with `npx tsx server/scripts/probe-context-baseline.mts`. It is what the
 * figures in `docs/comparison.md` come from, and re-running it is how they are checked
 * after a tool or a prompt changes.
 *
 * Two things it deliberately does not count, because both depend on the deployment
 * rather than on the software: skills and extensions (discovery is off here) and the
 * project context files a real workspace carries. A sandboxed deployment swaps the
 * built-in tools for path-scoped equivalents of much the same size.
 *
 * Tokens are chars / 4 — an order of magnitude, not a bill.
 */
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createAgentSessionFromServices,
  createAgentSessionServices,
  createToolSearchExtension,
  SessionManager,
} from "@earendil-works/pi-coding-agent";
import { DEFERRED_TOOLS, deferOnDemandTools, TOOL_SEARCH_TOOL } from "../src/documentTools.ts";
import { createPdfExtractToolDefinition } from "../src/pdfTool.ts";
import { createDocxExtractToolDefinition } from "../src/docxTool.ts";
import { createXlsxExtractToolDefinition } from "../src/xlsxTool.ts";
import { createPptxExtractToolDefinition } from "../src/pptxTool.ts";
import { createWorkPlanExtendedToolDefinition, createWorkPlanToolDefinition } from "../src/workPlanTool.ts";
import { createStructuredExchangeToolDefinition } from "../src/structuredExchangeTool.ts";
import { createStructuredExchangeTableToolDefinition } from "../src/structuredExchangeTableTool.ts";
import { createStructuredExchangeFigureToolDefinition } from "../src/structuredExchangeFigureTool.ts";
import { createStructuredExchangeProjectModelToolDefinition } from "../src/structuredExchangeProjectModelTool.ts";
import { createTimelineComparisonToolDefinition } from "../src/timelineComparisonTool.ts";
import { createDrawioCheckToolDefinition } from "../src/drawioTool.ts";
import { createBpmnCheckToolDefinition } from "../src/bpmnTool.ts";
import { createDiagramArrangeToolDefinition } from "../src/diagramArrangeTool.ts";
import { createPosterCheckToolDefinition } from "../src/posterCheckTool.ts";
import { createPosterPicturesToolDefinition } from "../src/posterPicturesTool.ts";
import { composeAppendSystemPrompt } from "../src/systemPrompt.ts";

const chars = (s: string) => s.length;
const tok = (n: number) => `${(n / 4 / 1000).toFixed(1)}k`;
const DEFERRED_DIAGRAM_POSTER_STRUCTURE = [
  "drawio_check",
  "bpmn_check",
  "diagram_arrange",
  "poster_check",
  "poster_pictures",
  "compare_timelines",
  "write_structure_figure",
  "write_structure_table",
];

/** What a session withholds until something asks for it. */
const ON_DEMAND = ["work_plan_extended", "pdf_extract", "docx_extract", "xlsx_extract", "pptx_extract", "present_project_model"];
/** The transient ones — the document extractors and the project model tool — forgotten five turns after their last call. */
const EXTRACTORS = ["pdf_extract", "docx_extract", "xlsx_extract", "pptx_extract", "present_project_model"];

async function measure(label: string, options: { outpost: boolean; withheld?: string[] }) {
  const cwd = await realpath(await mkdtemp(path.join(tmpdir(), "baseline-")));
  const agentDir = path.join(cwd, "agent");
  const appendSystemPrompt = options.outpost
    ? composeAppendSystemPrompt({ webContext: true, appendSystemPrompt: [] } as never)
    : [];
  const services = await createAgentSessionServices({
    cwd,
    agentDir,
    resourceLoaderOptions: {
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      ...(appendSystemPrompt.length > 0 ? { appendSystemPrompt } : {}),
      // The way the agent loads a deferred tool, as the server registers it.
      ...(options.outpost ? { extensionFactories: [{ name: "tool-search", factory: createToolSearchExtension(), replaceable: true }] } : {}),
    },
  });
  const extras = options.outpost
    ? [
        createPdfExtractToolDefinition({ cwd, allowedRoots: [cwd], maxBytes: 26214400, writableRoot: cwd }),
        createDocxExtractToolDefinition({ cwd, allowedRoots: [cwd], maxBytes: 26214400, writableRoot: cwd }),
        createXlsxExtractToolDefinition({ cwd, allowedRoots: [cwd], maxBytes: 26214400, writableRoot: cwd }),
        createPptxExtractToolDefinition({ cwd, allowedRoots: [cwd], maxBytes: 26214400, writableRoot: cwd }),
        createWorkPlanToolDefinition(),
        createWorkPlanExtendedToolDefinition(),
        createStructuredExchangeToolDefinition({ projectRoot: cwd }),
        createStructuredExchangeProjectModelToolDefinition({ projectRoot: cwd }),
        createStructuredExchangeFigureToolDefinition({ cwd, allowedRoots: [cwd], writableRoot: cwd, projectRoot: cwd }),
        createStructuredExchangeTableToolDefinition({ cwd, allowedRoots: [cwd], maxBytes: 26214400, writableRoot: cwd, projectRoot: cwd }),
        createTimelineComparisonToolDefinition({ cwd, allowedRoots: [cwd], maxBytes: 26214400, writableRoot: cwd }),
        createDrawioCheckToolDefinition({ cwd, allowedRoots: [cwd] }),
        createBpmnCheckToolDefinition({ cwd, allowedRoots: [cwd] }),
        createDiagramArrangeToolDefinition({ cwd, writableRoot: cwd }),
        createPosterCheckToolDefinition({ cwd, allowedRoots: [cwd] }),
        createPosterPicturesToolDefinition({ cwd, allowedRoots: [cwd] }),
      ]
    : [];
  const session = await createAgentSessionFromServices({
    services,
    sessionManager: SessionManager.create(cwd, path.join(cwd, "sessions")),
    // Deferred as the server registers them: not declared until published or searched for.
    ...(extras.length > 0 ? { customTools: deferOnDemandTools(extras) } : {}),
  });
  const s = (session as { session?: unknown }).session ?? session;
  const withheld = new Set(options.withheld ?? []);
  if (options.outpost) {
    // The server switches tool_search on for the deferred tools.
    const active = (s as { getActiveToolNames: () => string[] }).getActiveToolNames();
    (s as { setActiveToolsByName: (names: string[]) => void }).setActiveToolsByName([...active, TOOL_SEARCH_TOOL]);
  }
  if (withheld.size > 0) {
    // Withhold them the way the server does. Filtering the list afterwards would count
    // the prompt of a session that still had them: pi rebuilds the system prompt around
    // the active set, and a withheld tool takes its guidelines with it.
    const active = (s as { getActiveToolNames: () => string[] }).getActiveToolNames();
    (s as { setActiveToolsByName: (names: string[]) => void })
      .setActiveToolsByName(active.filter((name) => !withheld.has(name)));
  }
  const prompt = (s as { systemPrompt: string }).systemPrompt;
  // A deferred tool is registered and costs nothing until it is declared.
  const declared = new Set((s as { getActiveToolNames: () => string[] }).getActiveToolNames());
  const definitions = (s as { getAllTools: () => { name?: string }[] }).getAllTools();
  const sized = definitions
    .filter((tool) => !withheld.has(tool.name ?? "") && (!DEFERRED_TOOLS.includes(tool.name ?? "") || declared.has(tool.name ?? "")))
    .map((tool) => ({ name: tool.name ?? "?", chars: chars(JSON.stringify(tool)) }))
    .sort((a, b) => b.chars - a.chars);
  const deferredFamily = definitions
    .filter((tool) => DEFERRED_DIAGRAM_POSTER_STRUCTURE.includes(tool.name ?? ""))
    .map((tool) => ({ name: tool.name ?? "?", chars: chars(JSON.stringify(tool)) }))
    .sort((a, b) => b.chars - a.chars);
  const toolChars = sized.reduce((n, tool) => n + tool.chars, 0);
  console.log(
    `\n${label} — prompt ${chars(prompt)} chars (~${tok(chars(prompt))}), ` +
      `${sized.length} tools ${toolChars} chars (~${tok(toolChars)}), total ~${tok(chars(prompt) + toolChars)} tok`,
  );
  // Per tool, largest first: which definitions are worth trimming is the whole point.
  for (const tool of sized) {
    console.log(`  ${tool.name.padEnd(28)} ${String(tool.chars).padStart(6)} chars  ~${tok(tool.chars)}`);
  }
  if (deferredFamily.length > 0) {
    console.log("  deferred diagram, poster and structured-exchange tools (loaded on demand):");
    for (const tool of deferredFamily) {
      console.log(`  ${tool.name.padEnd(28)} ${String(tool.chars).padStart(6)} chars  ~${tok(tool.chars)}`);
    }
  }
  return { prompt: chars(prompt), tools: toolChars, count: sized.length };
}

await measure("pi (defaults)", { outpost: false });
await measure("pi-outpost (at rest)", { outpost: true, withheld: ON_DEMAND });
// The state real work settles into: a plan is opened once and kept, where an extractor
// comes and goes with the document that called for it.
await measure("pi-outpost (a Work Plan open)", { outpost: true, withheld: EXTRACTORS });
