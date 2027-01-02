/** Which files a tool call names, by the arguments of the tools of Pi and of this application. */

/** Tools whose `path` is the file they write. */
const WRITES_PATH = new Set(["write", "edit", "diagram_arrange"]);
/** Tools that only read, unless they are given an `output_path`. */
const READS = /^(read|ls|grep|find|tool_search|attached_pictures|work_plan|work_plan_extended|present_structure|present_page|present_project_model|compare_timelines|docx_compare|pptx_layouts|docx_styles|poster_pictures|\w+_(extract|check|render))$/;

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
