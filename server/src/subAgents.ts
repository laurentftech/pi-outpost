/**
 * What the sub-agents of a conversation are doing.
 *
 * An extension's sub-agent is a session of this process (childSessions.ts), or of one it started
 * (remoteChild.ts), and the extension tells the
 * parent as much or as little of it as it likes — often a count of tool calls. Its session tells
 * everything: the roster listens to it, whichever extension made it and whether the parent waits for
 * it or not. It only ever listens: steering and stopping a sub-agent stay the extension's.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { SubAgentInfo } from "@pi-outpost/shared";
import { sameSessionFile } from "./workPlanStore.ts";

/** What the roster needs of a child session. */
export interface ChildSession {
  subscribe(listener: (event: ChildEvent) => void): () => void;
  dispose(): void;
  /** Stops it, so that whoever started it is told that the user did. */
  stop(): Promise<void>;
  readonly messages: readonly unknown[];
  readonly agent: { readonly state: { readonly streamingMessage?: unknown } };
  readonly sessionManager: { getSessionName(): string | undefined; getSessionFile(): string | undefined; getHeader(): { parentSession?: string } | null };
  readonly model?: { provider: string; id: string } | undefined;
}

export interface ChildEvent {
  type: string;
  toolName?: string;
  args?: unknown;
  message?: unknown;
}

interface Entry {
  info: SubAgentInfo;
  session: ChildSession;
}

/** Finished sub-agents kept, with their conversation, for a reader who comes late. */
const KEPT_FINISHED = 20;

const MAX_DETAIL = 200;

/** The first line of `text`, short enough for a row. */
function line(text: string): string {
  const first = text.trim().split(/\r?\n/, 1)[0]!.trim();
  return first.length > MAX_DETAIL ? `${first.slice(0, MAX_DETAIL - 1)}…` : first;
}

/** What a tool call is about, as its card's header says it. */
function callDetail(args: unknown): string {
  if (args === null || typeof args !== "object") return "";
  const record = args as Record<string, unknown>;
  const key = ["command", "path", "file_path", "pattern", "query", "url", "description"].find((name) => typeof record[name] === "string");
  return key ? line(record[key] as string) : "";
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part: { type?: string; text?: string }) => (part?.type === "text" ? (part.text ?? "") : "")).join("\n");
}

type Message = { role?: string; content?: unknown; stopReason?: string; errorMessage?: string; usage?: { totalTokens?: number } };

/** `Explore#ab12cd34`, `worker-cdc751cc-2bef-4f95-8fae-d294313ca9cb-1`: the id an extension put after a name. */
const ADDED_ID = /(?:#[0-9a-f-]{6,}|[-#][0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:-\d+)?)$/i;

/** The sub-agents of one workspace's conversation. `changed` hears of each change, `id` naming whose. */
export class SubAgentRoster {
  private readonly entries = new Map<string, Entry>();
  private readonly known = new WeakSet<object>();

  constructor(private readonly changed: (id: string) => void) {}

  /** Listen to `session`. It is listed from its first run: an extension may make one it never starts. */
  add(session: ChildSession): void {
    if (this.known.has(session)) return;
    this.known.add(session);
    const id = randomUUID();
    let entry: Entry | undefined;
    const settle = (status: SubAgentInfo["status"]) => {
      if (entry?.info.status !== "running") return;
      entry.info = { ...entry.info, status, endedAt: Date.now() };
      this.prune();
      this.told(id);
    };
    session.subscribe((event) => {
      if (event.type === "agent_start") {
        if (entry === undefined) entry = { session, info: { id, name: "", task: "", status: "running", startedAt: Date.now(), toolCalls: 0 } };
        // Given more to do after it had finished: running again, from when it first started.
        const { endedAt: _ended, ...info } = entry.info;
        entry.info = { ...info, status: "running", ...this.identity(session) };
        this.entries.set(id, entry);
        this.told(id);
        return;
      }
      if (entry === undefined) return;
      switch (event.type) {
        case "tool_execution_start": {
          const detail = callDetail(event.args);
          entry.info = {
            ...entry.info,
            ...this.identity(session),
            toolCalls: entry.info.toolCalls + 1,
            lastCall: { tool: event.toolName ?? "tool", ...(detail ? { detail } : {}) },
          };
          break;
        }
        case "message_end": {
          const tokens = (event.message as Message | undefined)?.usage?.totalTokens;
          entry.info = { ...entry.info, ...this.identity(session), ...(typeof tokens === "number" && tokens > 0 ? { contextTokens: tokens } : {}) };
          break;
        }
        case "message_update":
        case "tool_execution_end":
          break;
        case "agent_end": {
          const last = session.messages.at(-1) as Message | undefined;
          settle(last?.stopReason === "aborted" ? "stopped" : last?.stopReason === "error" ? "failed" : "done");
          return;
        }
        default:
          return;
      }
      this.told(id);
    });
    // A session disposed of while it ran says nothing more to its listeners.
    const dispose = session.dispose.bind(session);
    session.dispose = () => {
      settle("stopped");
      dispose();
    };
  }

  private told(id: string): void {
    if (this.entries.has(id)) this.changed(id);
  }

  /** Its name, task and model: an extension may name a session after making it. */
  private identity(session: ChildSession): Pick<SubAgentInfo, "name" | "task" | "model"> {
    const asked = session.messages.find((message) => (message as Message).role === "user") as Message | undefined;
    const task = line(textOf(asked?.content));
    return {
      // Extensions add an id to tell two of a kind apart; the rows are apart already.
      name: (session.sessionManager.getSessionName() ?? "").replace(ADDED_ID, "").trim(),
      task,
      ...(session.model ? { model: `${session.model.provider}/${session.model.id}` } : {}),
    };
  }

  private prune(): void {
    const finished = [...this.entries.values()].filter((entry) => entry.info.status !== "running").sort((a, b) => (a.info.endedAt ?? 0) - (b.info.endedAt ?? 0));
    for (const entry of finished.slice(0, Math.max(0, finished.length - KEPT_FINISHED))) this.entries.delete(entry.info.id);
  }

  list(): SubAgentInfo[] {
    return [...this.entries.values()].map((entry) => entry.info).sort((a, b) => a.startedAt - b.startedAt);
  }

  /** False when there is none by that id at work. */
  stop(id: string): boolean {
    const entry = this.entries.get(id);
    if (entry?.info.status !== "running") return false;
    entry.session.stop().catch((error: unknown) => console.error("[sub-agents] stopping one failed:", error));
    return true;
  }

  /** Its conversation so far, the message being written included; undefined when the roster has no such sub-agent. */
  conversation(id: string): { messages: unknown[]; running: boolean } | undefined {
    const entry = this.entries.get(id);
    if (entry === undefined) return undefined;
    const writing = entry.session.agent.state.streamingMessage;
    return { messages: writing ? [...entry.session.messages, writing] : [...entry.session.messages], running: entry.info.status === "running" };
  }

  /**
   * The sub-agent a message is about, where one of its `details` is the path of that one's transcript,
   * and the details without it: a reader who can open the conversation has no use for its path.
   */
  namedIn(details: unknown): { id: string; details: Record<string, unknown> } | undefined {
    if (this.entries.size === 0 || details === null || typeof details !== "object" || Array.isArray(details)) return undefined;
    for (const [field, value] of Object.entries(details)) {
      if (typeof value !== "string" || !value.endsWith(".jsonl") || !path.isAbsolute(value)) continue;
      for (const { info, session } of this.entries.values()) {
        const file = session.sessionManager.getSessionFile();
        if (file === undefined || !sameSessionFile(file, value)) continue;
        const { [field]: _transcript, ...rest } = details as Record<string, unknown>;
        return { id: info.id, details: rest };
      }
    }
    return undefined;
  }

  /** The conversation they belonged to is over. One still running is heard of no more. */
  clear(): void {
    this.entries.clear();
  }
}
