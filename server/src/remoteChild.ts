/**
 * A session of another process, followed here: what `childGuard.mjs` tells of it, under the shape of the
 * sessions of this process, so that the roster (`subAgents.ts`) lists both alike.
 */
import type { ChildEvent, ChildSession } from "./subAgents.ts";

/** What that process says each time, `event` aside: who the session is, as it is at that moment. */
export interface ChildNotice {
  child: string;
  cwd: string;
  parentSession?: string;
  name?: string;
  file?: string;
  model?: { provider: string; id: string };
  event: ChildEvent & { messages?: unknown[] };
}

export class RemoteChild implements ChildSession {
  messages: unknown[] = [];
  readonly agent: { state: { streamingMessage?: unknown } } = { state: {} };
  private readonly listeners = new Set<(event: ChildEvent) => void>();

  constructor(
    private said: ChildNotice,
    /** Has its process stop it. */
    readonly stop: () => Promise<void>,
  ) {}

  get model() {
    return this.said.model;
  }

  readonly sessionManager = {
    getSessionName: () => this.said.name,
    getSessionFile: () => this.said.file,
    getHeader: () => ({ parentSession: this.said.parentSession }),
  };

  subscribe(listener: (event: ChildEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** It is over there that it ends; here, nobody hears of it any more. */
  dispose(): void {
    this.listeners.clear();
  }

  hear(notice: ChildNotice): void {
    this.said = notice;
    const { event } = notice;
    if (event.type === "disposed") return this.dispose();
    if (event.type === "agent_start") this.messages = [...(event.messages ?? [])];
    if (event.type === "message_end") this.messages.push(event.message);
    this.agent.state.streamingMessage = event.type === "message_update" ? event.message : undefined;
    this.emit(event);
  }

  /** Its process is gone. Its last word may have been lost with it: a reply that was whole is an end all the same. */
  gone(): void {
    const last = this.messages.at(-1) as { role?: string; stopReason?: string } | undefined;
    this.agent.state.streamingMessage = undefined;
    if (last?.role === "assistant" && last.stopReason !== "toolUse") this.emit({ type: "agent_end" });
    this.dispose();
  }

  private emit(event: ChildEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}
