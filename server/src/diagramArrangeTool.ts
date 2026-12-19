/**
 * The tool that arranges a draw.io or BPMN diagram the agent has written (diagram-arrange), so
 * that it need not compute coordinates it cannot see. It rewrites the file in place, its layout
 * only, and only when that leaves fewer defects.
 *
 * SECURITY: `path` is named exactly that so `scopeToRoot` in sandbox.ts confines it as it does
 * `edit`, and the resolved path is measured against the writable zone here too. Only a file
 * that already is a diagram is ever written, with what the arranging made of its own text.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { Type } from "typebox";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { arrangePage, type ArrangedPage, type ArrangeOptions } from "@pi-outpost/shared/drawio/arrange";
import { patchDrawio } from "@pi-outpost/shared/drawio/patch";
import { arrangeBpmn } from "./bpmnArrange.ts";
import { BpmnReadError, checkBpmn, describeBpmnReport } from "./bpmn.ts";
import { BPMN_MAX_BYTES } from "./bpmnTool.ts";
import { diagramPicture } from "./diagramPicture.ts";
import { checkDrawio, describeDrawioReport, DrawioReadError, inflatePage, readDrawio, type DrawioPage } from "./drawio.ts";
import { DRAWIO_MAX_BYTES } from "./drawioTool.ts";
import { assertWritableDestination } from "./extractionOutput.ts";
import { writesSettled } from "./pendingWrites.ts";
import { readFileSafely } from "./readFileSafely.ts";

export const DIAGRAM_ARRANGE_TOOL = "diagram_arrange";

export interface DiagramArrangeOptions {
  cwd: string;
  /** The zone the file must be in; null refuses every file. */
  writableRoot: string | null;
  maxBytes?: number;
  /** False where another program shows the reply (the MCP server). */
  drawnInReply?: boolean;
}

const oneOf = <T extends string>(values: readonly T[], description: string) => Type.Optional(Type.Union(values.map((value) => Type.Literal(value)), { description }));

const parameters = Type.Object({
  path: Type.String({ description: "Path to the .drawio or .bpmn file, relative to the workspace root or absolute." }),
  layout: oneOf(["auto", "keep", "flow"], "auto (default): repair the connectors, and place the shapes again only if serious defects remain. keep: never place them again. flow: place them again, for a file written with rough positions."),
  direction: oneOf(["auto", "right", "down"], "Reading direction when shapes are placed again; auto keeps the diagram's own."),
});

const DESCRIPTION = [
  "Arrange a draw.io (.drawio) or BPMN (.bpmn) diagram you have written: rewrites its layout in place, so you need not compute coordinates.",
  "Repairs where connectors meet shapes, places overlapping or badly placed shapes again as a flow, and draws a BPMN process that has no BPMNDiagram yet.",
  "Labels, styles, ids and the BPMN process are kept, and the file is written only if it ends up with fewer defects. Reports what remains to fix.",
].join(" ");

class NothingWritten extends Error {}

interface Arranged {
  text: string;
  pages: Array<Omit<ArrangedPage, "patch">>;
  report: () => Promise<string>;
}

const identity = (pages: DrawioPage[]) => JSON.stringify(pages.map(({ name, cells }) => [name, cells.map(({ id, parent, vertex, edge, source, target, label, style, geometry }) => [id, parent, vertex, edge, source, target, label, vertex ? style : "", geometry?.width, geometry?.height, geometry?.relative])]));

function arrangeDrawio(target: string, text: string, options: ArrangeOptions): Arranged {
  const pages = readDrawio(text);
  const arranged = pages.map((page) => arrangePage(page, options));
  const next = patchDrawio(text, new Map(arranged.map(({ patch }, index) => [index, patch])), inflatePage);
  // Read back: the patch may only have moved things
  if (next !== text) {
    const before = checkDrawio(text).issues.length;
    const after = checkDrawio(next).issues.length;
    if (identity(readDrawio(next)) !== identity(pages)) throw new NothingWritten("the arranged file did not read back as the same diagram");
    if (after > before && after > arranged.reduce((sum, page) => sum + page.after, 0)) throw new NothingWritten("the arranged file would have more defects");
  }
  return { text: next, pages: arranged, report: async () => describeDrawioReport(target, checkDrawio(next)) };
}

async function arrangeProcess(target: string, text: string, options: ArrangeOptions): Promise<Arranged> {
  const { xml, ...page } = await arrangeBpmn(text, options);
  return { text: xml, pages: [{ name: "", ...page }], report: async () => describeBpmnReport(target, await checkBpmn(xml)) };
}

function whatWasDone({ name, stage, direction, before, after, refused }: Omit<ArrangedPage, "patch">): string {
  const where = name === "" ? "" : `page "${name}": `;
  const defects = `${before} defect${before === 1 ? "" : "s"} before, ${after} now`;
  const done = stage === "flow"
    ? `shapes placed again as a flow ${direction === "down" ? "downwards" : "to the right"} (${defects})`
    : stage === "connectors"
      ? `connectors repaired, shapes kept in their arrangement (${defects})`
      : before === 0 && refused === undefined
        ? "nothing to arrange"
        : `left as it was (${before} defect${before === 1 ? "" : "s"})`;
  return `- ${where}${done}${refused === undefined ? "" : `; shapes not placed again: ${refused}`}`;
}

const refused = (text: string) => ({ content: [{ type: "text" as const, text }], details: undefined, isError: true });

export function createDiagramArrangeToolDefinition(options: DiagramArrangeOptions): ToolDefinition {
  return {
    name: DIAGRAM_ARRANGE_TOOL,
    label: "Arrange diagram",
    description: DESCRIPTION,
    promptSnippet: "Arrange a .drawio or .bpmn diagram: repair its connectors, place its shapes",
    promptGuidelines: [
      "When a .drawio or .bpmn diagram has layout defects, run diagram_arrange on it instead of computing coordinates again; fix by hand only what it reports as remaining.",
    ],
    parameters,
    async execute(toolCallId, params) {
      const { path: target, layout, direction } = params as { path: string } & ArrangeOptions;
      const bpmn = /\.bpmn$/i.test(target);
      if (!bpmn && !/\.(?:drawio|dio)$/i.test(target)) return refused(`diagram_arrange takes a .drawio or .bpmn file, not "${target}"`);
      // A write sent before this call, in the same message, lands first
      await writesSettled(path.resolve(options.cwd, target), undefined, toolCallId);
      const resolved = await assertWritableDestination(target, options);
      // A link of the right name may lead to another kind of file
      if (path.extname(resolved).toLowerCase() !== path.extname(target).toLowerCase()) return refused(`"${target}" is a link to a file of another kind`);
      const maxBytes = options.maxBytes ?? (bpmn ? BPMN_MAX_BYTES : DRAWIO_MAX_BYTES);
      const file = await readFileSafely(resolved, maxBytes);
      if (file.kind === "missing" || file.kind === "not-file") return refused(`No such file: ${target}`);
      if (file.kind === "too-large") return refused(`"${target}" is larger than the ${Math.round(maxBytes / (1024 * 1024))} MB a diagram may be`);
      if (file.kind === "error") throw file.error;
      const text = file.bytes.toString("utf8");
      if (!Buffer.from(text, "utf8").equals(file.bytes)) return refused(`"${target}" is not UTF-8 text, so it cannot be rewritten safely`);

      let arranged: Arranged;
      try {
        const wanted = { ...(layout === undefined ? {} : { layout }), ...(direction === undefined ? {} : { direction }) };
        arranged = bpmn ? await arrangeProcess(target, text, wanted) : arrangeDrawio(target, text, wanted);
      } catch (error) {
        if (error instanceof DrawioReadError || error instanceof BpmnReadError) return refused(`\`${target}\` cannot be opened: ${error.message}.`);
        if (error instanceof NothingWritten) return refused(`\`${target}\` was not changed: ${error.message}.`);
        throw error;
      }
      if (arranged.text !== text) {
        const now = await readFileSafely(resolved, maxBytes);
        if (now.kind !== "ok" || !now.bytes.equals(file.bytes)) return refused(`"${target}" changed while it was being arranged; nothing was written. Run diagram_arrange again.`);
        await fs.writeFile(resolved, arranged.text);
      }
      const picture = options.drawnInReply === false ? undefined : diagramPicture(options.cwd, target);
      const report = [
        `\`${target}\` ${arranged.text === text ? "was not changed" : "was arranged"}:`,
        ...arranged.pages.map(whatWasDone),
        await arranged.report(),
        ...(picture === undefined ? [] : [`To show it, write this line in your reply, as text: ${picture}`]),
      ];
      return { content: [{ type: "text", text: report.join("\n") }], details: undefined };
    },
  };
}
