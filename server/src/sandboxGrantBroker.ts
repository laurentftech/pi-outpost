/**
 * The approval of grants, per project: the requests waiting for the user, and what the session
 * holds once a request is approved for it.
 *
 * Only a client's `sandbox_grant_response` answers a request — never the model, never an
 * extension (theirs is `extension_ui_response`, a different message). No answer refuses: five
 * minutes without one, the turn aborted, the session replaced, or no client there to ask. The
 * first answer decides, and every client is told so its dialog closes.
 *
 * Session grants live here, in memory, and nowhere else: never in the configuration or the
 * project's settings. Replacing the session ends them (`endSession`), as does a restart.
 */
import { randomUUID } from "node:crypto";
import type { SandboxGrantDecision, SandboxGrantOutcome, SandboxGrantRequest, SandboxGrantState, ServerMessage } from "@pi-outpost/shared";
import { describeGrant, EMPTY_GRANT, isEmptyGrant, mergeGrants, type Grant } from "./sandboxGrants.ts";

/** How long a request waits for an answer. */
export const GRANT_REQUEST_TIMEOUT_MS = 5 * 60_000;

export interface GrantBrokerOptions {
  /** To every client of the project. */
  announce(message: ServerMessage): void;
  /** Whether any client is connected to the project, to ask. */
  hasClients(): boolean;
  /** One line per request. Default: the server's console. */
  log?(line: string): void;
  /** Told when the pending requests change: the project's attention follows them. */
  onPendingChanged?(): void;
  timeoutMs?: number;
  /**
   * Makes the user's durable rule from an "always" answer, on every target of the request
   * (`sandboxRules.ts`). Absent: the project keeps no rules, and no request offers them.
   */
  makeRule?(grant: Grant, decision: "allow" | "refuse"): Promise<void>;
  /**
   * Makes the user's durable rule on a command prefix, from an "always" answer to running a command
   * outside the sandbox (`run-outside-the-sandbox`). Absent: no such request offers "always".
   */
  makeCommandRule?(prefix: string, decision: "allow" | "refuse"): Promise<void>;
}

export interface GrantAsk {
  /** Who is asking: the agent, for a command, or the proxy, for a connection waiting on the answer. */
  kind: SandboxGrantRequest["kind"];
  command: string;
  grant: Grant;
  reason: string;
  overridesReadOnly: boolean;
  /** `outside` only: the prefix an "always" answer makes a rule on, already checked (`rulePrefix`). */
  prefix?: string;
  signal?: AbortSignal;
}

interface Pending {
  request: SandboxGrantRequest;
  grant: Grant;
  settle(outcome: SandboxGrantOutcome): void;
}

const LOGGED: Record<SandboxGrantOutcome, string> = {
  "approved-once": "approved once",
  "approved-session": "approved for the session",
  "approved-always": "approved, and always from now on",
  "refused-always": "refused, and always from now on",
  refused: "refused",
  expired: "expired",
  aborted: "aborted",
  unattended: "refused, no one to ask",
};

/** The server's line for a grant request: outcome, targets, command, reason. */
export function grantLogLine(outcome: SandboxGrantOutcome | "forbidden", targets: string, command: string, reason: string): string {
  const said = outcome === "forbidden" ? "forbidden" : LOGGED[outcome];
  return `[sandbox] grant ${said}: ${targets} for ${JSON.stringify(command)} — ${reason.replace(/[\r\n]+/g, " ")}`;
}

export class SandboxGrantBroker {
  private readonly pending = new Map<string, Pending>();
  private active: Grant = EMPTY_GRANT;

  constructor(private readonly options: GrantBrokerOptions) {}

  /** What every command of this session may reach beyond the sandbox. */
  sessionGrants(): Grant {
    return this.active;
  }

  state(): SandboxGrantState {
    return { pending: [...this.pending.values()].map((entry) => entry.request), active: this.active };
  }

  get hasPending(): boolean {
    return this.pending.size > 0;
  }

  log(line: string): void {
    (this.options.log ?? ((text: string) => console.log(text)))(line);
  }

  /** Asks the user, and resolves with what happened. Never throws. */
  ask(input: GrantAsk): Promise<SandboxGrantOutcome> {
    const targets = input.kind === "outside" ? "outside the sandbox" : describeGrant(input.grant);
    const record = (outcome: SandboxGrantOutcome) => this.log(grantLogLine(outcome, targets, input.command, input.reason));
    if (input.signal?.aborted) {
      record("aborted");
      return Promise.resolve("aborted");
    }
    if (!this.options.hasClients()) {
      record("unattended");
      return Promise.resolve("unattended");
    }
    const timeoutMs = this.options.timeoutMs ?? GRANT_REQUEST_TIMEOUT_MS;
    const request: SandboxGrantRequest = {
      id: randomUUID(),
      kind: input.kind,
      command: input.command,
      grant: input.grant,
      reason: input.reason,
      overridesReadOnly: input.overridesReadOnly,
      expiresAt: Date.now() + timeoutMs,
      // Outside the sandbox, a rule is on a prefix: offered only for one that qualifies.
      ...(input.kind === "outside"
        ? input.prefix !== undefined && this.options.makeCommandRule
          ? { prefix: input.prefix, offersRules: true }
          : {}
        : this.options.makeRule
          ? { offersRules: true }
          : {}),
    };
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle("expired"), timeoutMs);
      const onAbort = () => settle("aborted");
      const settle = (outcome: SandboxGrantOutcome) => {
        if (!this.pending.delete(request.id)) return;
        clearTimeout(timer);
        input.signal?.removeEventListener("abort", onAbort);
        if (outcome === "approved-session" && input.kind !== "outside") this.addSessionGrant(input.grant);
        record(outcome);
        this.options.announce({ type: "sandbox_grant_resolved", id: request.id, outcome });
        this.options.onPendingChanged?.();
        resolve(outcome);
      };
      input.signal?.addEventListener("abort", onAbort, { once: true });
      this.pending.set(request.id, { request, grant: input.grant, settle });
      this.options.announce({ type: "sandbox_grant_request", request });
      this.options.onPendingChanged?.();
    });
  }

  /**
   * A client's answer. The first one for a request decides; any later one, or an unknown id, is ignored.
   * `unattended`: the client answers for nobody (`pi-outpost -p`): its refusal is no one's, and is told so.
   */
  answer(id: string, decision: SandboxGrantDecision, options: { unattended?: boolean } = {}): boolean {
    const entry = this.pending.get(id);
    if (!entry) return false;
    const always = decision === "always-allow" || decision === "always-refuse";
    const outside = entry.request.kind === "outside";
    // An "always" answer where no rule may be made is no answer: the request waits. Outside the
    // sandbox, that is a request offering none — no qualifying prefix — whatever a client sends.
    if (always && (outside ? !entry.request.offersRules || !this.options.makeCommandRule : !this.options.makeRule)) return false;
    // Outside the sandbox nothing lasts for the session: such an answer is no answer either.
    if (outside && decision === "session") return false;
    // The answer decides now, so a second client's answer finds nothing; the rule follows, and the
    // store reads behind its own writes, so the next command already sees it.
    entry.settle(
      decision === "once" ? "approved-once" : decision === "session" ? "approved-session" : decision === "always-allow" ? "approved-always" : decision === "always-refuse" ? "refused-always" : options.unattended ? "unattended" : "refused",
    );
    if (always) {
      const made = outside
        ? this.options.makeCommandRule!(entry.request.prefix!, decision === "always-allow" ? "allow" : "refuse")
        : this.options.makeRule!(entry.grant, decision === "always-allow" ? "allow" : "refuse");
      made.catch((error: unknown) =>
        this.log(`[sandbox] could not keep the rule for ${outside ? entry.request.prefix : describeGrant(entry.grant)}: ${(error as Error).message}`),
      );
    }
    return true;
  }

  /** The session is replaced, or its sandbox changed: pending requests are aborted, its grants end. */
  endSession(): void {
    // Each settle removes its own entry, which a Map's iteration allows.
    for (const entry of this.pending.values()) entry.settle("aborted");
    if (!isEmptyGrant(this.active)) {
      this.active = EMPTY_GRANT;
      this.options.announce({ type: "sandbox_grants", active: this.active });
    }
  }

  private addSessionGrant(grant: Grant): void {
    this.active = mergeGrants(this.active, grant);
    this.options.announce({ type: "sandbox_grants", active: this.active });
  }
}
