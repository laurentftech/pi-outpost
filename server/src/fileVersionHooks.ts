/**
 * The agent's side of file versions: keep what each of its calls is about to replace.
 *
 * Pi waits for a `tool_call` handler before it runs the tool, so the earlier content is read while
 * it is still there. Loaded by both runtimes, as `pendingWrites.ts` is. Nothing here stops a call:
 * a content that cannot be kept is said in the log, and the work goes on.
 */
import { randomBytes } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type CommandWatch, type FileVersions, realPathFrom } from "./fileVersions.ts";
import { isWithin, realResolve } from "./pathConfinement.ts";

/** Tools whose `path` is the file they write. */
const WRITES_PATH = new Set(["write", "edit", "diagram_arrange"]);
/** Tools that only read, unless they are given an `output_path`. */
const READS = /^(read|ls|grep|find|tool_search|attached_pictures|work_plan|work_plan_extended|present_structure|present_project_model|compare_timelines|docx_compare|pptx_layouts|docx_styles|poster_pictures|\w+_(extract|check|render))$/;

const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

/** What a call says of the files it touches. Neither: it may change any file, as a command does. */
export function filesOfCall(tool: string, input: unknown): { writes?: string; reads?: string } | undefined {
  const { path, output_path, overwrite } = (input ?? {}) as Record<string, unknown>;
  const named = text(path);
  const output = text(output_path);
  if (output !== undefined) return { writes: output, ...(named === undefined ? {} : { reads: named }) };
  if (named !== undefined && (WRITES_PATH.has(tool) || overwrite === true)) return { writes: named };
  if (READS.test(tool)) return named === undefined ? {} : { reads: named };
  return undefined;
}

/** `rootOf`: the project's files as the viewer shows them, when that is not the session's directory. */
export function createFileVersionHooks(versions: FileVersions, rootOf: () => string | undefined = () => undefined): (pi: ExtensionAPI) => void {
  return (pi) => {
    if (!versions.config.enabled) return;
    const session = randomBytes(6).toString("hex");
    let turn = 0;
    const actor = () => `${session}:${turn}`;
    const ending = new Map<string, () => Promise<void>>();
    const failed = (error: unknown) => console.warn(`[versions] an earlier content could not be kept: ${error instanceof Error ? error.message : String(error)}`);

    pi.on("agent_start", () => {
      turn += 1;
    });
    pi.on("tool_call", async (event, ctx) => {
      const touched = filesOfCall(event.toolName, event.input);
      // It touches no file: nothing to look up, and the call is not held.
      if (touched !== undefined && touched.reads === undefined && touched.writes === undefined) return;
      try {
        const project = await realResolve(rootOf() ?? ctx.cwd);
        const by = actor();
        if (touched === undefined) {
          const watch: CommandWatch = await versions.commandStarts(project, by, event.toolName);
          ending.set(event.toolCallId, () => versions.commandEnded(watch));
          return;
        }
        if (touched.reads !== undefined) {
          const file = await realPathFrom(ctx.cwd, touched.reads);
          if (isWithin(project, file)) await versions.follow(project, file);
        }
        if (touched.writes !== undefined) {
          const file = await realPathFrom(ctx.cwd, touched.writes);
          if (!isWithin(project, file)) return;
          await versions.keep(file, by, "agent", event.toolName);
          await versions.follow(project, file);
          ending.set(event.toolCallId, () => versions.settled(file, by));
        }
      } catch (error) {
        failed(error);
      }
    });
    pi.on("tool_execution_end", async (event) => {
      const end = ending.get(event.toolCallId);
      ending.delete(event.toolCallId);
      await end?.().catch(failed);
    });
  };
}
