/**
 * Tool names as plain strings, standalone: the deferred tool names the document-tool lists
 * mention in their text.
 *
 * Kept apart from the tool modules that define them (projectModelTool.ts, workPlanTool.ts, agentBrowserTools.ts) so
 * consumers that only need the names — the standalone MCP servers' skill texts — get them
 * without the tool implementations and the agent runtime those modules pull in. The tool
 * modules re-export these, so their own imports do not change.
 */

export const PROJECT_MODEL_TOOL = "present_project_model";
export const WORK_PLAN_EXTENDED_TOOL = "work_plan_extended";
export const BROWSER_OPEN_TOOL = "browser_open";
export const BROWSER_ACT_TOOL = "browser_act";
export const BROWSER_LOOK_TOOL = "browser_look";
