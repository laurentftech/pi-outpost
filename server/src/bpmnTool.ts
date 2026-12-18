import path from "node:path";
import { Type } from "typebox";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { checkBpmn, describeBpmnReport, BpmnReadError } from "./bpmn.ts";
import { writesSettled } from "./pendingWrites.ts";
import { isWithinAny, realResolve } from "./pathConfinement.ts";
import { readFileSafely } from "./readFileSafely.ts";

export const BPMN_MAX_BYTES = 4 * 1024 * 1024;

export interface BpmnToolOptions {
  cwd: string;
  allowedRoots: string[];
  maxBytes?: number;
  /** False where another program shows the reply (the MCP server): a picture of a `.bpmn` is not drawn there. */
  drawnInReply?: boolean;
}

const parameters = Type.Object({
  path: Type.String({ description: "Path to the .bpmn file, relative to the workspace root or absolute." }),
});

const DESCRIPTION = [
  "Check a BPMN 2.0 diagram (.bpmn) you have written, since you cannot see it rendered.",
  "Reports malformed XML, duplicate ids, unresolved semantic or diagram-interchange references, a missing BPMNDiagram or BPMNPlane, flow elements without DI shapes or edges, invalid bounds and missing waypoints, shapes that overlap or touch, arrows with no length or detached from their shapes, undeclared XML prefixes. Warns about constant conditions and unnamed gateway branches.",
  "Run it after every write or edit of a .bpmn file, fix every error, then show the checked file in your reply as a picture.",
].join(" ");

const refused = (text: string) => ({ content: [{ type: "text" as const, text }], details: undefined, isError: true });

/** The Markdown that draws the file in a reply, whose paths start at the workspace root; nothing for a file outside it. */
function pictureOf(cwd: string, target: string): string | undefined {
  const relative = path.relative(cwd, path.resolve(cwd, target));
  if (relative === "" || relative.split(path.sep)[0] === ".." || path.isAbsolute(relative)) return undefined;
  const encoded = relative.split(path.sep).map((part) => encodeURIComponent(part).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29")));
  const name = path.basename(relative, path.extname(relative)).replace(/[[\]\\]/g, " ").trim() || "diagram";
  return `![${name}](./${encoded.join("/")})`;
}

export function createBpmnCheckToolDefinition(options: BpmnToolOptions): ToolDefinition {
  const maxBytes = options.maxBytes ?? BPMN_MAX_BYTES;
  return {
    name: "bpmn_check",
    label: "BPMN check",
    description: DESCRIPTION,
    promptSnippet: "Check a .bpmn diagram for semantic and display-layout errors",
    promptGuidelines: [
      "When the user wants a BPMN business process, write a .bpmn file with both BPMN semantics and BPMNDiagram layout, then check it with bpmn_check.",
      "After every write or edit of a .bpmn file, run bpmn_check and fix every error before saying the diagram is done.",
      "Once bpmn_check reports a valid diagram, show it in your reply as a picture of the file — ![name](./path/to/file.bpmn) — written as text, not through present_structure.",
    ],
    parameters,
    async execute(_toolCallId, params) {
      const { path: target } = params as { path: string };
      await writesSettled(path.resolve(options.cwd, target));
      const resolved = await realResolve(path.resolve(options.cwd, target));
      if (!isWithinAny(options.allowedRoots, resolved)) {
        throw new Error(`Access denied: "${target}" is outside the sandbox (${options.allowedRoots[0]})`);
      }
      const file = await readFileSafely(resolved, maxBytes);
      if (file.kind === "missing" || file.kind === "not-file") return refused(`No such file: ${target}`);
      if (file.kind === "too-large") return refused(`"${target}" is larger than the ${Math.round(maxBytes / (1024 * 1024))} MB a diagram may be`);
      if (file.kind === "error") throw file.error;
      try {
        const report = await checkBpmn(file.bytes.toString("utf8"));
        return { content: [{ type: "text", text: describeBpmnReport(target, report, options.drawnInReply === false ? undefined : pictureOf(options.cwd, target)) }], details: undefined };
      } catch (error) {
        if (error instanceof BpmnReadError) return refused(`\`${target}\` cannot be opened as BPMN: ${error.message}.`);
        throw error;
      }
    },
  };
}
