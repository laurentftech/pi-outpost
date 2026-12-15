/**
 * Tool names as plain strings, standalone: the two deferred tool names the document-tool lists
 * mention in their text.
 *
 * Kept apart from the tool modules that define them (projectModelTool.ts, workPlanTool.ts) so
 * consumers that only need the names — the standalone MCP servers' skill texts — get them
 * without the tool implementations and the agent runtime those modules pull in. The tool
 * modules re-export these, so their own imports do not change.
 */

export const PROJECT_MODEL_TOOL = "present_project_model";
export const WORK_PLAN_EXTENDED_TOOL = "work_plan_extended";
