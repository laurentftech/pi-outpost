/**
 * pi-outpost's own tools, packaged as a pi extension so an RPC child has them.
 *
 * The embedded runtime hands these seven tool definitions straight to the SDK
 * session (`customTools` in index.ts). A `pi --mode rpc` child is a separate
 * process and builds its own toolset from its own flags, so without this file the
 * agent would lose `present_structure`, `work_plan`, and the document extractors the moment
 * an operator switched runtimes — including the bundled structured-exchange skill,
 * which instructs the model to call a tool that would not exist.
 *
 * pi loads this through `--extension <path>`. Its configuration cannot travel on
 * the command line (the numbers are not the operator's to type, and the whole
 * point is that both runtimes read the same config), so it arrives as JSON in
 * PI_OUTPOST_TOOLS — set by the parent that spawned the child, never inherited
 * from an ambient environment: a missing or unreadable value is a hard error
 * rather than a silent default, because a tool confined to the wrong directory is
 * worse than a tool that is absent.
 *
 * There is no sandbox branch here on purpose. `sandbox` with `agentRuntime.mode:
 * "rpc"` is refused at config load (see config.ts): the sandbox is a *replacement
 * toolset* this server builds for its own in-process session, and nothing on pi's
 * command line confines a child's built-in read/write/bash to a directory. So the
 * only shape this file ever serves is the unsandboxed one: the workspace root is
 * both the readable and the writable zone.
 */
import fs from "node:fs/promises";
import type { ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { realRoot } from "./pathConfinement.ts";
import { DEFERRED_TOOLS, deferOnDemandTools, TOOL_SEARCH_TOOL } from "./documentTools.ts";
import { createToolSearchLoadedExtension } from "./toolSearchLoaded.ts";
import { registerPendingWriteHooks } from "./pendingWrites.ts";
import { FileVersions, type VersionsConfig } from "./fileVersions.ts";
import { createFileVersionHooks } from "./fileVersionHooks.ts";
import { registerPosterPictureHooks } from "./posterPictureHooks.ts";
import { createBtwExtension } from "./btwExtension.ts";
import { createImageLimitExtension } from "./modelImageLimit.ts";
import { createDocxExtractToolDefinition } from "./docxTool.ts";
import { createDrawioCheckToolDefinition } from "./drawioTool.ts";
import { createBpmnCheckToolDefinition } from "./bpmnTool.ts";
import { createDiagramArrangeToolDefinition } from "./diagramArrangeTool.ts";
import { createPosterCheckToolDefinition } from "./posterCheckTool.ts";
import { createPosterPicturesToolDefinition } from "./posterPicturesTool.ts";
import { createAttachedPicturesToolDefinition } from "./attachedPicturesTool.ts";
import { createMailExtractToolDefinition } from "./mailTool.ts";
import { createPdfExtractToolDefinition } from "./pdfTool.ts";
import { createPptxExtractToolDefinition } from "./pptxTool.ts";
import { DEFAULT_RENDER_TIMEOUT_MS, OFFICE_RENDERERS, PDF_OCR_MODES, type PdfOcrMode } from "./config.ts";
import type { RenderSettings } from "./presentationRender.ts";
import {
  createPptxCreateToolDefinition,
  createPptxLayoutsToolDefinition,
  createPptxRenderToolDefinition,
  createPptxUpdateToolDefinition,
} from "./presentationTools.ts";
import {
  createDocxCreateToolDefinition,
  createDocxRenderToolDefinition,
  createDocxStylesToolDefinition,
  createDocxRestyleToolDefinition,
  createDocxUpdateToolDefinition,
} from "./wordTools.ts";
import { createDocxCompareToolDefinition } from "./docxCompare.ts";
import { createStructuredExchangeFigureToolDefinition } from "./structuredExchangeFigureTool.ts";
import { createTimelineComparisonToolDefinition } from "./timelineComparisonTool.ts";
import { createStructuredExchangeTableToolDefinition } from "./structuredExchangeTableTool.ts";
import { createFindTool } from "./findFiles.ts";
import { createInteractivePageToolDefinition } from "./interactivePageTool.ts";
import { createStructuredExchangeToolDefinition } from "./structuredExchangeTool.ts";
import { createStructuredExchangeProjectModelToolDefinition } from "./structuredExchangeProjectModelTool.ts";
import { createXlsxExtractToolDefinition } from "./xlsxTool.ts";
import { createWorkPlanExtendedToolDefinition, createWorkPlanToolDefinition, WORK_PLAN_EXTENDED_TOOL } from "./workPlanTool.ts";

/** What the parent must tell the child. Mirrors the fields index.ts uses embedded. */
export interface PiOutpostToolsSettings {
  /** The agent's working directory — paths the model gives resolve against it. */
  cwd: string;
  maxBytes: { pdf: number; docx: number; xlsx: number; pptx: number; structuredExchange: number; mail: number };
  /** How the render tools find and run an office application. Defaults when absent. */
  officeRender?: RenderSettings;
  /** `pdf.ocr`: OCR of textless PDF pages with the Windows engine. Defaults when absent. */
  ocr?: PdfOcrMode;
  /** Where the server keeps earlier contents, and its limits. Absent: none are kept. */
  versions?: VersionsConfig & { root: string };
  /** `docx.template`, absolute: what the Word tools use when no template is named. */
  docxTemplate?: string;
  /** `pptx.template`, absolute: what the presentation tools use when no template is named. */
  pptxTemplate?: string;
}

export const TOOLS_ENV_VAR = "PI_OUTPOST_TOOLS";

/** Parse the settings the parent passed, refusing anything that is not complete. */
export function parseToolsSettings(raw: string | undefined): PiOutpostToolsSettings {
  if (raw === undefined || raw.trim() === "") {
    throw new Error(`${TOOLS_ENV_VAR} is not set — this extension is loaded by pi-outpost, not discovered`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${TOOLS_ENV_VAR} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const settings = parsed as Partial<PiOutpostToolsSettings>;
  if (typeof settings?.cwd !== "string" || settings.cwd === "") {
    throw new Error(`${TOOLS_ENV_VAR} has no "cwd"`);
  }
  const sizes = settings.maxBytes;
  for (const key of ["pdf", "docx", "xlsx", "pptx", "structuredExchange", "mail"] as const) {
    if (typeof sizes?.[key] !== "number" || !Number.isFinite(sizes[key]) || sizes[key] <= 0) {
      throw new Error(`${TOOLS_ENV_VAR} has no positive "maxBytes.${key}"`);
    }
  }
  const render = settings.officeRender;
  if (render !== undefined) {
    if (typeof render !== "object" || render === null || !(OFFICE_RENDERERS as readonly string[]).includes(render.renderer)) {
      throw new Error(`${TOOLS_ENV_VAR} has an invalid "officeRender.renderer"`);
    }
    if (typeof render.timeoutMs !== "number" || !Number.isFinite(render.timeoutMs) || render.timeoutMs <= 0) {
      throw new Error(`${TOOLS_ENV_VAR} has no positive "officeRender.timeoutMs"`);
    }
    for (const key of ["libreofficePath", "onlyofficePath"] as const) {
      if (render[key] !== undefined && typeof render[key] !== "string") throw new Error(`${TOOLS_ENV_VAR} has an invalid "officeRender.${key}"`);
    }
  }
  const ocr = settings.ocr;
  if (ocr !== undefined && !(PDF_OCR_MODES as readonly string[]).includes(ocr)) {
    throw new Error(`${TOOLS_ENV_VAR} has an invalid "ocr" (must be one of ${PDF_OCR_MODES.join(", ")})`);
  }
  const versions = settings.versions;
  if (
    versions !== undefined &&
    (typeof versions !== "object" || versions === null || typeof versions.root !== "string" || typeof versions.enabled !== "boolean" ||
      ![versions.maxAgeDays, versions.maxPerFile, versions.maxFileBytes, versions.maxTotalBytes].every((value) => Number.isFinite(value) && value > 0))
  ) {
    throw new Error(`${TOOLS_ENV_VAR} has an invalid "versions"`);
  }
  for (const key of ["docxTemplate", "pptxTemplate"] as const) {
    const value = settings[key];
    if (value !== undefined && (typeof value !== "string" || value === "")) throw new Error(`${TOOLS_ENV_VAR} has an invalid "${key}"`);
  }
  return {
    cwd: settings.cwd,
    maxBytes: sizes as PiOutpostToolsSettings["maxBytes"],
    ...(render !== undefined ? { officeRender: render } : {}),
    ...(ocr !== undefined ? { ocr } : {}),
    ...(versions !== undefined ? { versions } : {}),
    ...(settings.docxTemplate !== undefined ? { docxTemplate: settings.docxTemplate } : {}),
    ...(settings.pptxTemplate !== undefined ? { pptxTemplate: settings.pptxTemplate } : {}),
  };
}

/**
 * The same tools, built the same way as the unsandboxed branch of index.ts.
 * `realpath` matters: the confinement checks compare resolved paths, and on macOS
 * a workspace under /tmp is reached through a symlink.
 */
export async function createPiOutpostTools(settings: PiOutpostToolsSettings): Promise<ToolDefinition[]> {
  const cwd = settings.cwd;
  const root = await realRoot(cwd);
  const common = { cwd, allowedRoots: [root], writableRoot: root };
  const render: RenderSettings = settings.officeRender ?? { renderer: "auto", timeoutMs: DEFAULT_RENDER_TIMEOUT_MS };
  const presentation = {
    ...common,
    maxBytes: settings.maxBytes.pptx,
    render,
    ...(settings.pptxTemplate !== undefined ? { defaultTemplate: { path: settings.pptxTemplate, setting: "pptx.template" as const } } : {}),
  };
  const word = {
    ...common,
    maxBytes: settings.maxBytes.docx,
    render,
    ...(settings.docxTemplate !== undefined ? { defaultTemplate: { path: settings.docxTemplate, setting: "docx.template" as const } } : {}),
  };
  return [
    createPdfExtractToolDefinition({ ...common, maxBytes: settings.maxBytes.pdf, ...(settings.ocr !== undefined ? { ocr: settings.ocr } : {}) }),
    createDocxExtractToolDefinition({ ...common, maxBytes: settings.maxBytes.docx }),
    createXlsxExtractToolDefinition({ ...common, maxBytes: settings.maxBytes.xlsx }),
    createPptxExtractToolDefinition({ ...common, maxBytes: settings.maxBytes.pptx }),
    createMailExtractToolDefinition({ ...common, maxBytes: settings.maxBytes.mail }),
    createPptxLayoutsToolDefinition(presentation),
    createPptxCreateToolDefinition(presentation),
    createPptxUpdateToolDefinition(presentation),
    createPptxRenderToolDefinition(presentation),
    createDocxStylesToolDefinition(word),
    createDocxCreateToolDefinition(word),
    createDocxUpdateToolDefinition(word),
    createDocxRestyleToolDefinition(word),
    createDocxRenderToolDefinition(word),
    // Comparing two versions drives Word itself: Windows only.
    ...(process.platform === "win32" ? [createDocxCompareToolDefinition(word)] : []),
    createStructuredExchangeFigureToolDefinition({ ...common, maxBytes: settings.maxBytes.structuredExchange, projectRoot: root }),
    createStructuredExchangeTableToolDefinition({ ...common, maxBytes: settings.maxBytes.structuredExchange, projectRoot: root }),
    createTimelineComparisonToolDefinition({ ...common, maxBytes: settings.maxBytes.structuredExchange }),
    // Always published, unlike the extractors: a diagram is asked for before any .drawio exists
    createDrawioCheckToolDefinition({ cwd, allowedRoots: common.allowedRoots }),
    createBpmnCheckToolDefinition({ cwd, allowedRoots: common.allowedRoots }),
    createDiagramArrangeToolDefinition({ cwd, writableRoot: root }),
    createPosterCheckToolDefinition({ cwd, allowedRoots: common.allowedRoots }),
    createPosterPicturesToolDefinition({ cwd, allowedRoots: common.allowedRoots }),
    createAttachedPicturesToolDefinition({ cwd, writableRoot: root }),
    createStructuredExchangeToolDefinition({ projectRoot: root }),
    createInteractivePageToolDefinition(),
    createStructuredExchangeProjectModelToolDefinition({ projectRoot: root }),
    createWorkPlanToolDefinition(),
    // Both, always. The server withholds the extended half from a session with no
    // plan through the SDK's active-tool set; the RPC dialect has no command for
    // that, so a child registers the pair and publishes them both. The cost of the
    // gating being embedded-only is one extra tool in a child's prompt, stated here
    // rather than discovered.
    createWorkPlanExtendedToolDefinition(),
  ];
}

const CHILD_DEFERRED_TOOLS = DEFERRED_TOOLS.filter((name) => name !== WORK_PLAN_EXTENDED_TOOL);

export default async function (pi: ExtensionAPI): Promise<void> {
  const settings = parseToolsSettings(process.env[TOOLS_ENV_VAR]);
  const tools = await createPiOutpostTools(settings);
  // Deferred, as the embedded runtime registers them. The parent cannot publish or
  // withdraw anything here, so they stay undeclared until the agent loads one with
  // tool_search — rather than every one of them declared on every request.
  // Except the extended Work Plan tool: the server publishes it when a plan appears, and
  // here nothing can, so deferring it would leave a child with a plan and no way to act on
  // it short of a search. Declared always, the documented cost of this dialect.
  for (const tool of deferOnDemandTools(tools, CHILD_DEFERRED_TOOLS)) pi.registerTool(tool);
  // Pi registers its tool search inactive and only switches it on for MCP servers. Absent
  // under --no-extensions or an allowlist leaving it out, and then there is nothing to do.
  pi.on("session_start", () => {
    const active = pi.getActiveTools();
    if (active.includes(TOOL_SEARCH_TOOL) || !pi.getAllTools().some((tool) => tool.name === TOOL_SEARCH_TOOL)) return;
    pi.setActiveTools([...active, TOOL_SEARCH_TOOL]);
  });
  // pi's own `find` needs fd; this one does without. Registered once the session says whose `find` it has, so
  // that an extension's own stays, and inactive, so that it is active only where pi's was.
  pi.on("session_start", () => {
    if (!pi.getAllTools().some((tool) => tool.name === "find" && tool.sourceInfo.source === "builtin")) return;
    pi.registerTool({ ...createFindTool(process.cwd()), defaultActive: false });
  });
  // As the embedded runtime does through its extension factories (index.ts).
  registerPosterPictureHooks(pi);
  registerPendingWriteHooks(pi);
  if (settings.versions) createFileVersionHooks(new FileVersions(settings.versions.root, settings.versions))(pi);
  createBtwExtension()(pi);
  createImageLimitExtension()(pi);
  createToolSearchLoadedExtension()(pi);
}
