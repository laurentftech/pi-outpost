/**
 * `run_outside_sandbox`: one command run by the user's shell with no sandbox at all — the server's
 * own rights, environment and credentials — once the user has approved it (`run-outside-the-sandbox`).
 *
 * For what no sandbox gives: the user's credential manager behind `git push`, an SSH agent, a
 * desktop session. `run_with_grant` widens the sandbox; this leaves it, so the user is told so, and
 * asked every time unless a rule of theirs on the command's prefix answers (`sandboxOutsideCommand.ts`
 * decides what a rule may cover). Nothing lasts for the session. As Codex escalates: "Commands are
 * run outside the sandbox if they are approved by the user, or match an existing rule that allows it
 * to run unrestricted."
 */
import { Type } from "typebox";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { EMPTY_GRANT } from "./sandboxGrants.ts";
import { grantLogLine, type SandboxGrantBroker } from "./sandboxGrantBroker.ts";
import { rulePrefix } from "./sandboxOutsideCommand.ts";
import { commandDecision, type SandboxRule } from "./sandboxRules.ts";

export const RUN_OUTSIDE_SANDBOX_TOOL = "run_outside_sandbox";

const parameters = Type.Object({
  command: Type.String({ description: "The command to run, exactly as the shell tool would run it." }),
  reason: Type.String({ description: "Why it must run outside the sandbox: shown to the user, as your words." }),
  prefix: Type.Optional(
    Type.String({
      description:
        "The command's first words a rule could allow from now on, if the user agrees — `git push` for `git push origin main`. At least two words, never an interpreter alone.",
    }),
  ),
  timeout: Type.Optional(Type.Number({ description: "Timeout in seconds, as for the shell tool." })),
});

type Params = { command: string; reason: string; prefix?: string; timeout?: number };

const NOT_RUN = {
  refused: "The user refused to run it outside the sandbox. The command did not run. Do not ask again in this request: tell the user what it blocked.",
  "refused-always": "The user refused it, and always will for that prefix: do not ask again. The command did not run.",
  expired: "Nobody answered in time. The command did not run.",
  aborted: "The request was cancelled with the turn or the session. The command did not run.",
  unattended: "No one was connected to approve it. The command did not run.",
} as const;

type ExecuteRest = Parameters<ToolDefinition["execute"]> extends [unknown, unknown, ...infer Rest] ? [toolCallId: string, ...Rest] : never;

export interface RunOutsideSandboxOptions {
  broker: SandboxGrantBroker;
  /** The confined shell tool's name: `bash`, or `powershell`. */
  shellTool: string;
  /** The user's durable rules, read at each call. Absent: none, and every command is asked about. */
  rules?: () => Promise<SandboxRule[]>;
  /** Runs `command` as the shell tool does — output, truncation, exit status — with no sandbox. */
  run(params: { command: string; timeout?: number }, ...rest: ExecuteRest): ReturnType<ToolDefinition["execute"]>;
}

export function createRunOutsideSandboxToolDefinition(options: RunOutsideSandboxOptions): ToolDefinition {
  /** Commands the user refused, for the request they were refused in: not put to them again in it. */
  let refused: { request: string; commands: Set<string> } | undefined;
  return {
    name: RUN_OUTSIDE_SANDBOX_TOOL,
    label: "Run outside the sandbox",
    description:
      `Run one command outside the sandbox: by the user's own shell, with all of their rights, environment and credentials. ` +
      `The user approves or refuses it in the interface before anything runs, for this command only — or, for a simple command, ` +
      `always for the prefix you propose. Without an answer nothing runs. Use it only when ${options.shellTool} failed because of the sandbox ` +
      `and nothing the sandbox can grant would do: git push or pull to a remote whose credential lives in the user's credential manager ` +
      `(the MSYS2 note after a git failure), an SSH agent, the user's desktop. For a directory beyond the sandbox, or a file to read, use run_with_grant instead. ` +
      `A rule covers only a simple command — no ;, |, &, redirection, $, quotes, parentheses or line breaks — so keep the command simple ` +
      `and run one command per call.`,
    promptSnippet: "Run one command outside the sandbox, with the user's rights, once the user approves",
    promptGuidelines: [
      `Use ${RUN_OUTSIDE_SANDBOX_TOOL} only after ${options.shellTool} failed because of the sandbox and run_with_grant cannot help — never to avoid a refusal you could ask a grant for, never for a destructive command the user did not ask for.`,
      `Say in reason, in one sentence, why the sandbox cannot do it. Propose a prefix (two words or more, like "git push") when the user would want the same kind of command to run without asking next time.`,
      `If the user refuses, do not ask again for that command within the same request: tell the user what is blocked.`,
    ],
    parameters,
    async execute(toolCallId, raw, signal, onUpdate, ctx) {
      const params = raw as Params;
      const rules = (await options.rules?.().catch(() => [])) ?? [];
      const decision = commandDecision(rules, params.command);
      if (decision === "refuse") {
        options.broker.log(grantLogLine("refused", "outside the sandbox", params.command, `${params.reason} (a rule of the user's)`));
        throw new Error("Not asked: a rule of the user's always refuses this command outside the sandbox. The command did not run. Do not ask again: tell the user what it blocked.");
      }
      if (decision === "allow") {
        options.broker.log(grantLogLine("approved-always", "outside the sandbox", params.command, `${params.reason} (a rule of the user's)`));
        const result = await options.run({ command: params.command, timeout: params.timeout }, toolCallId, signal, onUpdate, ctx);
        return withLead(result, "Ran outside the sandbox under a rule of the user's.");
      }
      const request = requestOf(ctx);
      if (request !== undefined && refused?.request === request && refused.commands.has(params.command)) {
        options.broker.log(grantLogLine("refused", "outside the sandbox", params.command, `${params.reason} (refused earlier in this request)`));
        throw new Error("Not asked again: the user already refused this command in this request. The command did not run. Tell the user what it blocked.");
      }
      const prefix = rulePrefix(params.command, params.prefix);
      const outcome = await options.broker.ask({
        kind: "outside",
        command: params.command,
        grant: EMPTY_GRANT,
        reason: params.reason,
        overridesReadOnly: false,
        ...(prefix ? { prefix } : {}),
        ...(signal ? { signal } : {}),
      });
      if ((outcome === "refused" || outcome === "refused-always") && request !== undefined) {
        if (refused?.request !== request) refused = { request, commands: new Set() };
        refused.commands.add(params.command);
      }
      if (outcome === "refused" || outcome === "refused-always" || outcome === "expired" || outcome === "aborted" || outcome === "unattended") throw new Error(NOT_RUN[outcome]);
      const result = await options.run({ command: params.command, timeout: params.timeout }, toolCallId, signal, onUpdate, ctx);
      return withLead(
        result,
        outcome === "approved-always" ? `Ran outside the sandbox with the user's approval, and from now on for commands starting with "${prefix}".` : "Ran outside the sandbox with the user's approval, for this command only.",
      );
    },
  };
}

async function withLead(result: Awaited<ReturnType<ToolDefinition["execute"]>>, lead: string): ReturnType<ToolDefinition["execute"]> {
  return { ...result, content: [{ type: "text", text: lead }, ...result.content] };
}

/** The user's message the agent is answering: the request a refusal belongs to (as `run_with_grant` reads it). */
function requestOf(ctx: unknown): string | undefined {
  try {
    const branch = (ctx as { sessionManager?: { getBranch(): Array<{ id: string; type: string; message?: { role?: string } }> } } | undefined)?.sessionManager?.getBranch();
    if (!Array.isArray(branch)) return undefined;
    for (let at = branch.length - 1; at >= 0; at--) {
      const entry = branch[at];
      if (entry.type === "message" && entry.message?.role === "user") return entry.id;
    }
  } catch {
    // A context without a session: nothing remembered.
  }
  return undefined;
}
