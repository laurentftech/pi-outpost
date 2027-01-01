import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AGENT_BROWSER_GUIDANCE, composeAppendSystemPrompt, DEFERRED_TOOLS_GUIDANCE, userShellGuidance, WEB_UI_CONTEXT, WORK_PLAN_SYSTEM_GUIDANCE } from "../src/systemPrompt.ts";

describe("product system-prompt composition", () => {
  it("places default web context before capability guidance and operator entries", () => {
    assert.deepEqual(composeAppendSystemPrompt({
      webContext: true,
      appendSystemPrompt: ["Only discuss this project."],
      tools: undefined,
      sandbox: undefined,
    }), [WEB_UI_CONTEXT, userShellGuidance("in your own shell, with the same sandbox", false), WORK_PLAN_SYSTEM_GUIDANCE, DEFERRED_TOOLS_GUIDANCE, "Only discuss this project."]);
  });

  // openlore: scenario=TheAgentKnowsTheUserCanRunACommand spec=user-shell-commands
  it("tells the agent the user can type a command with !, where it runs, and when to hand one over that way", () => {
    const userShell = (config: object, platform: NodeJS.Platform = "linux") =>
      composeAppendSystemPrompt({ webContext: true, appendSystemPrompt: [], ...config }, platform).find((entry) => entry.includes("starts with !"));
    // The terminal on and unconfined: the shell it opens, and the commands the agent's own shell refuses.
    const windows = userShell({ terminal: { enabled: true }, sandbox: { root: "/w", allowBash: true } }, "win32");
    assert.match(windows ?? "", /runs it in PowerShell, unconfined, in the project folder/);
    assert.match(windows ?? "", /one your own shell refuses or cannot reach/);
    assert.match(windows ?? "", /on one line starting with !, ready to paste, written for that shell/);
    assert.match(userShell({ terminal: { enabled: true, shell: "C:\\Program Files\\Git\\bin\\bash.exe" } }, "win32") ?? "", /in bash, unconfined/);
    assert.match(userShell({ terminal: { enabled: true } }, "linux") ?? "", /in bash, unconfined/);
    // Confined, or off: no promise of reaching further than the agent's shell.
    assert.match(userShell({ terminal: { enabled: true, sandbox: "mxc" } }) ?? "", /in the terminal's sandbox/);
    const off = userShell({ terminal: { enabled: false }, sandbox: { root: "/w", allowBash: true } });
    assert.match(off ?? "", /in your own shell, with the same sandbox/);
    assert.doesNotMatch(off ?? "", /refuses or cannot reach/);
    // Nowhere for it to run, or no web interface to type it in: not a word.
    assert.equal(userShell({ terminal: { enabled: false }, sandbox: { root: "/w", allowBash: false } }), undefined);
    assert.equal(userShell({ terminal: { enabled: false }, agentRuntime: { mode: "rpc" } }), undefined);
    // Under rpc the agent process's own bash runs it, unconfined only, on Windows too.
    assert.match(userShell({ terminal: { enabled: true }, agentRuntime: { mode: "rpc" } }, "win32") ?? "", /in bash, unconfined/);
    assert.equal(userShell({ terminal: { enabled: true, sandbox: "mxc" }, agentRuntime: { mode: "rpc" } }), undefined);
    assert.ok(!composeAppendSystemPrompt({ webContext: false, appendSystemPrompt: [], terminal: { enabled: true } }).some((entry) => entry.includes("starts with !")));
  });

  it("web-context opt-out leaves unrelated product and operator guidance intact", () => {
    assert.deepEqual(composeAppendSystemPrompt({
      webContext: false,
      appendSystemPrompt: ["Only discuss this project."],
      tools: undefined,
      sandbox: undefined,
    }), [WORK_PLAN_SYSTEM_GUIDANCE, DEFERRED_TOOLS_GUIDANCE, "Only discuss this project."]);
  });

  it("adds Work Plan behavior once before unchanged operator entries when the tool is available", () => {
    const operator = ["Operator line one.\nKeep spacing.", "Operator line two."];
    const composed = composeAppendSystemPrompt({
      webContext: false,
      appendSystemPrompt: operator,
      tools: undefined,
      sandbox: undefined,
    });
    assert.deepEqual(composed, [WORK_PLAN_SYSTEM_GUIDANCE, DEFERRED_TOOLS_GUIDANCE, ...operator]);
    assert.equal(composed.filter((entry) => entry === WORK_PLAN_SYSTEM_GUIDANCE).length, 1);
    assert.match(WORK_PLAN_SYSTEM_GUIDANCE, /needs_review/);
    assert.match(WORK_PLAN_SYSTEM_GUIDANCE, /every other task to done or needs_review/);
    assert.match(WORK_PLAN_SYSTEM_GUIDANCE, /acknowledge review.*tasks to done/);
    assert.match(WORK_PLAN_SYSTEM_GUIDANCE, /meaningful work resumes/);
  });

  it("omits Work Plan guidance when an unsandboxed allowlist excludes the tool", () => {
    assert.deepEqual(composeAppendSystemPrompt({
      webContext: false,
      appendSystemPrompt: ["Operator entry."],
      tools: ["read"],
      sandbox: undefined,
    }), ["Operator entry."]);
  });

  it("keeps guidance for the sandbox replacement toolset", () => {
    const composed = composeAppendSystemPrompt({
      webContext: false,
      appendSystemPrompt: [],
      tools: ["read"],
      sandbox: { root: "/workspace" },
    });
    assert.deepEqual(composed, [WORK_PLAN_SYSTEM_GUIDANCE, DEFERRED_TOOLS_GUIDANCE]);
  });

  // openlore: scenario=NoBrowserNoTools spec=agent-browser
  it("speaks of the browser only to an agent that has one and can load it", () => {
    const composed = (config: object) => composeAppendSystemPrompt({ webContext: false, appendSystemPrompt: [], ...config });
    assert.ok(composed({ agentBrowser: true }).includes(AGENT_BROWSER_GUIDANCE));
    for (const config of [{}, { agentBrowser: false }, { agentBrowser: true, noExtensions: true }]) assert.ok(!composed(config).includes(AGENT_BROWSER_GUIDANCE));
  });

  it("says where the deferred tools are only where tool_search can load them", () => {
    // Under noExtensions the tool-search extension is not loaded at all.
    assert.ok(!composeAppendSystemPrompt({ webContext: false, appendSystemPrompt: [], noExtensions: true }).includes(DEFERRED_TOOLS_GUIDANCE));
    assert.ok(!composeAppendSystemPrompt({ webContext: false, appendSystemPrompt: [], tools: ["read"] }).includes(DEFERRED_TOOLS_GUIDANCE));
    // An allowlist that names tool_search keeps the guidance.
    assert.ok(composeAppendSystemPrompt({ webContext: false, appendSystemPrompt: [], tools: ["read", "tool_search"] }).includes(DEFERRED_TOOLS_GUIDANCE));
    assert.match(DEFERRED_TOOLS_GUIDANCE, /tool_search/);
    for (const kind of ["Word", "Excel", "PowerPoint", "PDF", "email", "project model", "draw.io diagrams", "BPMN diagrams", "posters", "structured-exchange documents"]) {
      assert.ok(DEFERRED_TOOLS_GUIDANCE.includes(kind), kind);
    }
  });
});
