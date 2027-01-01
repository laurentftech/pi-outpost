/**
 * The approval of grants, per project: the requests waiting for the user, and what the session
 * holds once a request is approved for it.
 *
 * Only a client's `sandbox_grant_response` answers a request — never the model, never an
 * extension (theirs is `extension_ui_response`, a different message). No answer refuses: five
 * minutes without one, the turn aborted, the session replaced, its command ended, or no client
 * there to ask. The first answer decides, and every client is told so its dialog closes.
 *
 * With no client there, a question waits a short grace: a browser whose connection dropped is back
 * within seconds, and finds it. The grace is given once per absence, so that a server nobody
 * watches does not wait it out for every host. A question nobody answered leaves a notice, and
 * about a host it quiets that host for a while: the agent running its command again would
 * otherwise wait the whole time out again.
 *
 * Session grants live here, in memory, and nowhere else: never in the configuration or the
 * project's settings. Replacing the session ends them (`endSession`), as does a restart.
 */
import { randomUUID } from "node:crypto";
import type { SandboxGrantDecision, SandboxGrantNotice, SandboxGrantOutcome, SandboxGrantRequest, SandboxGrantState, ServerMessage } from "@pi-outpost/shared";
import { COMMAND_ENDED } from "./commandEnded.ts";
import { describeGrant, EMPTY_GRANT, isEmptyGrant, mergeGrants, type Grant } from "./sandboxGrants.ts";

/** How long a request waits for an answer. */
export const GRANT_REQUEST_TIMEOUT_MS = 5 * 60_000;
/** How long a request waits for a client to come back when none is connected to the project. */
export const GRANT_ABSENCE_GRACE_MS = 15_000;
/** How long a host is refused without asking after nobody answered about it. */
export const GRANT_QUIET_MS = 5 * 60_000;
/**
 * A question its command ended under counts as unanswered past this long. A command's own limit is
 * five minutes by default, so it ends before the question expires: without this, nothing would.
 * Less, and the user had no fair chance to answer (`curl -m 5`).
 */
export const GRANT_UNANSWERED_MS = 60_000;
/** The most notices kept: the oldest goes first. */
const MAX_NOTICES = 20;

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
  graceMs?: number;
  quietMs?: number;
  unansweredMs?: number;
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
  /** Told, before the outcome, the `User-Agent` of the client whose answer decides. */
  answeredFrom?(userAgent: string | undefined): void;
}

interface Pending {
  request: SandboxGrantRequest;
  grant: Grant;
  /** Asked with no client there: nobody has seen it yet. */
  unseen: boolean;
  answeredFrom?: GrantAsk["answeredFrom"];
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
export function grantLogLine(outcome: SandboxGrantOutcome | "forbidden" | "quiet", targets: string, command: string, reason: string): string {
  const said = outcome === "forbidden" ? "forbidden" : outcome === "quiet" ? "refused without asking" : LOGGED[outcome];
  return `[sandbox] grant ${said}: ${targets} for ${JSON.stringify(command)} — ${reason.replace(/[\r\n]+/g, " ")}`;
}

export class SandboxGrantBroker {
  private readonly pending = new Map<string, Pending>();
  private active: Grant = EMPTY_GRANT;
  private notices: SandboxGrantNotice[] = [];
  /** Host, lower case, to when it is asked about again. */
  private readonly quiet = new Map<string, number>();
  private graceTimer: ReturnType<typeof setTimeout> | undefined;
  /** A whole grace passed with nobody there: until someone is, a question is refused at once. */
  private absent = false;

  constructor(private readonly options: GrantBrokerOptions) {}

  /** What every command of this session may reach beyond the sandbox. */
  sessionGrants(): Grant {
    return this.active;
  }

  state(): SandboxGrantState {
    return { pending: [...this.pending.values()].map((entry) => entry.request), active: this.active, notices: this.notices };
  }

  get hasPending(): boolean {
    return this.pending.size > 0;
  }

  /** Whether a question went unseen and the user has not dismissed its notice. */
  get hasUnseenNotice(): boolean {
    return this.notices.some((notice) => notice.cause === "unattended");
  }

  /** Whether `host` is refused without asking, nobody having answered about it a moment ago. */
  isQuiet(host: string): boolean {
    const name = host.toLowerCase();
    const until = this.quiet.get(name);
    if (until === undefined) return false;
    if (Date.now() < until) return true;
    this.quiet.delete(name);
    return false;
  }

  /** A client is there: what waited for one now waits for its answer, the usual time. */
  clientArrived(): void {
    this.absent = false;
    this.endGrace();
    for (const entry of this.pending.values()) entry.unseen = false;
  }

  /** The user has read a notice. Someone is there: its host is asked about again. */
  dismissNotice(id: string): void {
    const notice = this.notices.find((entry) => entry.id === id);
    if (!notice) return;
    if (notice.cause === "unanswered") for (const host of notice.grant.hosts) this.quiet.delete(host.toLowerCase());
    this.setNotices(this.notices.filter((entry) => entry !== notice));
  }

  log(line: string): void {
    (this.options.log ?? ((text: string) => console.log(text)))(line);
  }

  /** Asks the user, and resolves with what happened. Never throws. */
  ask(input: GrantAsk): Promise<SandboxGrantOutcome> {
    const targets = input.kind === "outside" ? "outside the sandbox" : input.kind === "browser" ? "a page in the agent's browser" : describeGrant(input.grant);
    const record = (outcome: SandboxGrantOutcome) => this.log(grantLogLine(outcome, targets, input.command, input.reason));
    if (input.signal?.aborted) {
      record("aborted");
      return Promise.resolve("aborted");
    }
    const unseen = !this.options.hasClients();
    if (!unseen) this.clientArrived();
    else if (this.absent) {
      record("unattended");
      this.addNotice("unattended", input);
      return Promise.resolve("unattended");
    }
    const asked = Date.now();
    const timeoutMs = this.options.timeoutMs ?? GRANT_REQUEST_TIMEOUT_MS;
    const request: SandboxGrantRequest = {
      id: randomUUID(),
      kind: input.kind,
      command: input.command,
      grant: input.grant,
      reason: input.reason,
      overridesReadOnly: input.overridesReadOnly,
      expiresAt: asked + timeoutMs,
      // Outside the sandbox, a rule is on a prefix: offered only for one that qualifies.
      ...(input.kind === "outside"
        ? input.prefix !== undefined && this.options.makeCommandRule
          ? { prefix: input.prefix, offersRules: true }
          : {}
        : this.options.makeRule && input.kind !== "browser"
          ? { offersRules: true }
          : {}),
    };
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle("expired"), timeoutMs);
      const onAbort = () => settle("aborted");
      const settle = (outcome: SandboxGrantOutcome) => {
        const entry = this.pending.get(request.id);
        if (!entry) return;
        this.pending.delete(request.id);
        clearTimeout(timer);
        const ended = outcome === "aborted" && input.signal?.reason === COMMAND_ENDED;
        if (entry.unseen) {
          // Never shown: the grace ran out, or the command ended within it.
          if (outcome === "unattended" || ended) this.addNotice("unattended", input);
        } else if (input.kind === "connection" && (outcome === "expired" || (ended && Date.now() - asked >= (this.options.unansweredMs ?? GRANT_UNANSWERED_MS)))) {
          this.addNotice("unanswered", input);
        }
        input.signal?.removeEventListener("abort", onAbort);
        if (outcome === "approved-session" && input.kind !== "outside" && input.kind !== "browser") this.addSessionGrant(input.grant);
        record(outcome);
        this.options.announce({ type: "sandbox_grant_resolved", id: request.id, outcome });
        this.options.onPendingChanged?.();
        resolve(outcome);
      };
      input.signal?.addEventListener("abort", onAbort, { once: true });
      this.pending.set(request.id, { request, grant: input.grant, unseen, settle, ...(input.answeredFrom ? { answeredFrom: input.answeredFrom } : {}) });
      // Shown to nobody yet: a client arriving finds it in its snapshot.
      if (unseen) this.startGrace();
      else this.options.announce({ type: "sandbox_grant_request", request });
      this.options.onPendingChanged?.();
    });
  }

  /**
   * A client's answer. The first one for a request decides; any later one, or an unknown id, is ignored.
   * `unattended`: the client answers for nobody (`pi-outpost -p`): its refusal is no one's, and is told so.
   */
  answer(id: string, decision: SandboxGrantDecision, options: { unattended?: boolean; userAgent?: string } = {}): boolean {
    const entry = this.pending.get(id);
    if (!entry) return false;
    const always = decision === "always-allow" || decision === "always-refuse";
    const outside = entry.request.kind === "outside";
    // An "always" answer where no rule may be made is no answer: the request waits. Outside the
    // sandbox, that is a request offering none — no qualifying prefix — whatever a client sends.
    if (always && (outside ? !entry.request.offersRules || !this.options.makeCommandRule : !this.options.makeRule)) return false;
    // Outside the sandbox nothing lasts for the session: such an answer is no answer either.
    if (outside && decision === "session") return false;
    // A page is accepted for the session at most: no rule is kept about it.
    if (always && entry.request.kind === "browser") return false;
    entry.answeredFrom?.(options.userAgent);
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

  /**
   * The session is replaced, or its sandbox changed: pending requests are aborted, its grants end,
   * and so do its quiet hosts with their notices. A question nobody saw is still to be told.
   */
  endSession(): void {
    // Each settle removes its own entry, which a Map's iteration allows.
    for (const entry of this.pending.values()) entry.settle("aborted");
    this.quiet.clear();
    if (this.notices.some((notice) => notice.cause === "unanswered")) this.setNotices(this.notices.filter((notice) => notice.cause !== "unanswered"));
    if (!isEmptyGrant(this.active)) {
      this.active = EMPTY_GRANT;
      this.options.announce({ type: "sandbox_grants", active: this.active });
    }
  }

  /**
   * Runs from an absence's first question until it is over or a client arrives, whatever becomes of
   * the question: ended with it, each short command would be given a grace of its own.
   */
  private startGrace(): void {
    if (this.graceTimer !== undefined) return;
    this.graceTimer = setTimeout(() => this.graceOver(), this.options.graceMs ?? GRANT_ABSENCE_GRACE_MS);
    // It may outlast its questions, and is no reason to keep the process alive.
    this.graceTimer.unref();
  }

  private endGrace(): void {
    clearTimeout(this.graceTimer);
    this.graceTimer = undefined;
  }

  private graceOver(): void {
    this.graceTimer = undefined;
    if (this.options.hasClients()) return this.clientArrived();
    this.absent = true;
    for (const entry of this.pending.values()) if (entry.unseen) entry.settle("unattended");
  }

  /** One notice per question, however often it is asked: the latest replaces the one before. */
  private addNotice(cause: SandboxGrantNotice["cause"], { kind, command, grant }: GrantAsk): void {
    const quietUntil = cause === "unanswered" ? Date.now() + (this.options.quietMs ?? GRANT_QUIET_MS) : undefined;
    if (quietUntil !== undefined) for (const host of grant.hosts) this.quiet.set(host.toLowerCase(), quietUntil);
    const same = (notice: SandboxGrantNotice) =>
      notice.cause === cause && notice.kind === kind && describeGrant(notice.grant) === describeGrant(grant) && (kind === "connection" || notice.command === command);
    const notice: SandboxGrantNotice = { id: randomUUID(), cause, kind, command, grant, ...(quietUntil === undefined ? {} : { quietUntil }) };
    this.setNotices([...this.notices.filter((entry) => !same(entry)), notice].slice(-MAX_NOTICES));
  }

  private setNotices(notices: SandboxGrantNotice[]): void {
    this.notices = notices;
    this.options.announce({ type: "sandbox_grant_notices", notices });
    this.options.onPendingChanged?.();
  }

  private addSessionGrant(grant: Grant): void {
    this.active = mergeGrants(this.active, grant);
    this.options.announce({ type: "sandbox_grants", active: this.active });
  }
}
