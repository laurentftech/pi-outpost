import { terminalShellFor } from "./userShell.ts";

/** Rendering context owned by the product, never by operator configuration. */
export const WEB_UI_CONTEXT = [
  "You are running inside pi-outpost, a web chat UI — not a terminal.",
  "Replies render as markdown with syntax-highlighted code, LaTeX math and mermaid diagrams.",
  "When a user message contains @some/path, the user picked that file or directory in the UI's file browser: it exists, relative to your working directory. Use it directly — never search for it.",
  "Workspace files can be referenced with relative markdown links, e.g. [report](./report.md) — clicking one opens the file in the UI's viewer/editor.",
  "Images in the workspace (including ones you create) display inline in the conversation when referenced with a relative path: ![plot](./plot.png). Prefer showing an image that way over describing it.",
  "BPMN 2.0 diagrams (.bpmn) also display inline when referenced as pictures: ![process](./process.bpmn). Use the bpmn skill and bpmn_check to write and validate them.",
  "Avoid terminal-only affordances: no 'open this file in your editor' or 'run this command to view' phrasing, no ASCII art where a mermaid diagram or an image file works better.",
].join("\n");

export const WORK_PLAN_SYSTEM_GUIDANCE = [
  "Use work_plan as explicit working state for non-trivial multi-step work: create and maintain it as understanding or execution changes.",
  "Record verification evidence deliberately, including failed or inconclusive checks; tool activity does not record evidence automatically.",
  "Evidence and task status are independent: reconcile both explicitly, because evidence does not complete a task and completion does not fabricate evidence.",
  "Before resuming substantial work, read the current plan; reconcile it before declaring the work complete.",
  "When completed work needs human review, leave at least one task as needs_review and reconcile every other task to done or needs_review; acknowledge review by moving the applicable tasks to done, and move them back to an active state when meaningful work resumes.",
  "Skip a Work Plan for trivial interactions.",
].join(" ");

/**
 * Where the deferred tools are. `tool_search`'s own description lists nothing it can load,
 * so without this a model never learns that reading a spreadsheet is one search away.
 */
export const DEFERRED_TOOLS_GUIDANCE =
  "Tools for Word, Excel, PowerPoint, PDF and email files (.msg, .eml), the project model, draw.io diagrams, BPMN diagrams, posters and structured-exchange documents are not listed until needed. When you need one, load it with tool_search, e.g. tool_search \"read an Excel spreadsheet\".";

/** The same for the agent's browser, where it has one. */
export const AGENT_BROWSER_GUIDANCE =
  "You also have a browser for the web pages you make here: browser_open shows a page of the project, or of a development server on this machine, to you and the user; you can click, type, read it, see its errors and take a screenshot. Load it with tool_search \"open a web page in the browser\", and check your pages with it rather than ask the user to.";

/**
 * What the agent is told of `!`: that the user can run a command themselves, where it runs, and when to
 * hand one over that way. Without it a model writes a bare command for the user to retype in a terminal
 * of their own, as if the conversation could not run it.
 */
export function userShellGuidance(where: string, outsideYourShell: boolean): string {
  return [
    `The user can run a shell command themselves: a message that starts with ! runs it ${where}, shows its output in the conversation, and gives you the command and its output with their next message; !! does the same but keeps the output from you.`,
    `When a command is for the user to run — ${outsideYourShell ? "one your own shell refuses or cannot reach, " : ""}one that needs their own hand, or one they ask how to run — give it on one line starting with !, ready to paste, written for that shell.`,
  ].join(" ");
}

/** Where a typed command runs, said for the agent; undefined where none can run. Mirrors index.ts' userShellChoice. */
export function userShellWhere(config: Pick<SystemPromptConfig, "terminal" | "sandbox" | "agentRuntime">, platform: NodeJS.Platform): { where: string; outsideYourShell: boolean } | undefined {
  const terminal = config.terminal;
  const rpc = config.agentRuntime?.mode === "rpc";
  if (terminal?.enabled) {
    // Under rpc a typed command runs only unconfined, through the agent process's own bash.
    if (terminal.sandbox) return rpc ? undefined : { where: "in the terminal's sandbox, in the project folder", outsideYourShell: false };
    if (rpc) return { where: "in bash, unconfined, in the project folder", outsideYourShell: true };
    const local = terminalShellFor(platform, terminal.shell);
    const shell = local.shell === "powershell" ? "PowerShell" : "bash";
    return { where: `in ${shell}, unconfined, in the project folder`, outsideYourShell: true };
  }
  if (rpc) return undefined;
  const sandbox = config.sandbox as { allowBash?: boolean } | undefined;
  if (sandbox && !sandbox.allowBash) return undefined;
  return { where: "in your own shell, with the same sandbox", outsideYourShell: false };
}

export interface SystemPromptConfig {
  webContext: boolean;
  appendSystemPrompt: readonly string[];
  tools?: readonly string[];
  /** No extensions: Pi's tool search is not loaded, so the deferred tools cannot be searched for. */
  noExtensions?: boolean;
  /** Sandboxed sessions use Pi Outpost's replacement toolset, which includes work_plan. */
  sandbox?: unknown;
  /** Where a command the user types with `!` runs follows the terminal's settings. */
  terminal?: { enabled: boolean; sandbox?: string; shell?: string };
  agentRuntime?: { mode: string };
  /** The project's agent has a browser: see `agentBrowserTools.ts`. */
  agentBrowser?: boolean;
}

export function workPlanIsAvailable(config: Pick<SystemPromptConfig, "tools" | "sandbox">): boolean {
  return config.sandbox !== undefined || config.tools === undefined || config.tools.includes("work_plan");
}

/**
 * Whether the agent can load a deferred tool with `tool_search`: the extension is loaded,
 * and no tool allowlist leaves it out. A sandboxed session ignores the allowlist.
 */
export function toolSearchIsAvailable(config: Pick<SystemPromptConfig, "tools" | "sandbox" | "noExtensions">): boolean {
  if (config.noExtensions) return false;
  return config.sandbox !== undefined || config.tools === undefined || config.tools.includes("tool_search");
}

/** One composition path for both in-process resource loading and RPC argv. */
export function composeAppendSystemPrompt(config: SystemPromptConfig, platform: NodeJS.Platform = process.platform): string[] {
  const userShell = config.webContext ? userShellWhere(config, platform) : undefined;
  return [
    ...(config.webContext ? [WEB_UI_CONTEXT] : []),
    ...(userShell ? [userShellGuidance(userShell.where, userShell.outsideYourShell)] : []),
    ...(workPlanIsAvailable(config) ? [WORK_PLAN_SYSTEM_GUIDANCE] : []),
    ...(toolSearchIsAvailable(config) ? [DEFERRED_TOOLS_GUIDANCE, ...(config.agentBrowser ? [AGENT_BROWSER_GUIDANCE] : [])] : []),
    ...config.appendSystemPrompt,
  ];
}
