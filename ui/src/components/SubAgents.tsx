import { useEffect, useRef, useState } from "react";
import type { ChatItem, SubAgentInfo } from "@pi-outpost/shared";
import { AssistantMessage } from "./AssistantMessage";
import { BashExecutionCard } from "./BashExecutionCard";
import { CompactionBoundary } from "./CompactionBoundary";
import { CustomMessageCard } from "./CustomMessageCard";
import { Icon } from "./Icon";
import { ToolCard } from "./ToolCard";
import { UserMessage } from "./UserMessage";

const STATUS: Record<SubAgentInfo["status"], { label: string; dot: string }> = {
  running: { label: "running", dot: "bg-amber-500 animate-pulse motion-reduce:animate-none" },
  done: { label: "finished", dot: "bg-emerald-500" },
  failed: { label: "failed", dot: "bg-red-500" },
  stopped: { label: "stopped", dot: "bg-zinc-400 dark:bg-zinc-500" },
};

/** Not every extension names its sub-agents: what one was asked then stands for it. */
const nameOf = (agent: SubAgentInfo) => agent.name || agent.task || "Sub-agent";

/** "48s", "3m 05s", "1h 12m". */
export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** The time, each second while something runs. */
export function useNow(running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return now;
}

const lasted = (agent: SubAgentInfo, now: number) => elapsed((agent.endedAt ?? now) - agent.startedAt);

function facts(agent: SubAgentInfo, now: number): string {
  return [
    `${agent.toolCalls} ${agent.toolCalls === 1 ? "tool call" : "tool calls"}`,
    ...(agent.contextTokens ? [`${agent.contextTokens < 1000 ? agent.contextTokens : `${Math.round(agent.contextTokens / 1000)}k`} tok`] : []),
    lasted(agent, now),
  ].join(" · ");
}

/** How long a click is said to be under way: a command may take a moment to end, and a lost click is tried again. */
const STOPPING_MS = 5_000;

/** Stops a sub-agent at work. Nothing to show for one that has ended. */
function StopButton({ agent, onStop }: { agent: SubAgentInfo; onStop: (id: string) => void }) {
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!stopping) return;
    const timer = setTimeout(() => setStopping(false), STOPPING_MS);
    return () => clearTimeout(timer);
  }, [stopping]);
  return (
    <button
      type="button"
      disabled={stopping}
      onClick={() => {
        setStopping(true);
        onStop(agent.id);
      }}
      aria-label={`Stop ${nameOf(agent)}`}
      title="Stop this sub-agent"
      className="min-h-6 shrink-0 rounded bg-red-100 px-2 text-xs text-red-700 hover:bg-red-200 disabled:opacity-60 dark:bg-red-900/60 dark:text-red-200 dark:hover:bg-red-900"
    >
      {stopping ? "Stopping…" : "Stop"}
    </button>
  );
}

function Row({ agent, now, open, onOpen, onStop }: { agent: SubAgentInfo; now: number; open: boolean; onOpen: () => void; onStop: (id: string) => void }) {
  const status = STATUS[agent.status];
  const call = agent.lastCall;
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-1">
      <button
        type="button"
        data-sub-agent={agent.id}
        data-status={agent.status}
        aria-pressed={open}
        onClick={onOpen}
        title={open ? "Close its conversation" : "Open its conversation"}
        className={`flex min-w-0 flex-1 items-start gap-2 rounded px-2 py-1 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800 ${open ? "bg-zinc-100 dark:bg-zinc-800" : ""}`}
      >
        <span role="img" aria-label={status.label} className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${status.dot}`} />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 truncate">
              <span className="font-medium text-zinc-800 dark:text-zinc-200">{nameOf(agent)}</span>
              {agent.name && agent.task && <span className="ml-2 text-zinc-500 dark:text-zinc-400">{agent.task}</span>}
            </span>
            <span className="ml-auto shrink-0 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
              <span className="max-sm:hidden">{facts(agent, now)}</span>
              <span className="sm:hidden">{lasted(agent, now)}</span>
            </span>
          </span>
          {agent.status === "running" && (
            <span className="block truncate font-mono text-xs text-zinc-600 dark:text-zinc-400">{call ? `${call.tool}${call.detail ? ` ${call.detail}` : ""}` : "thinking…"}</span>
          )}
        </span>
      </button>
      {agent.status === "running" && <StopButton agent={agent} onStop={onStop} />}
    </div>
  );
}

/**
 * Above the composer: the sub-agents at work, what each is on, and the way into its conversation.
 * Finished ones fold into the header, and it can be put away once none runs; a new one brings it back.
 */
export function SubAgentStrip({ agents, openId, onOpen, onStop }: { agents: SubAgentInfo[]; openId: string | null; onOpen: (id: string | null) => void; onStop: (id: string) => void }) {
  const [showFinished, setShowFinished] = useState(false);
  const [putAway, setPutAway] = useState<string | null>(null);
  const running = agents.filter((agent) => agent.status === "running");
  const finished = agents.filter((agent) => agent.status !== "running");
  const now = useNow(running.length > 0);
  // What was put away is this very list, all of it finished: anything new or running shows again.
  const key = finished.map((agent) => `${agent.id}:${agent.endedAt}`).join(" ");
  if (agents.length === 0 || (running.length === 0 && putAway === key)) return null;
  const failed = finished.filter((agent) => agent.status === "failed").length;
  const summary = [
    ...(running.length > 0 ? [`${running.length} running`] : []),
    ...(finished.length > failed ? [`${finished.length - failed} finished`] : []),
    ...(failed > 0 ? [`${failed} failed`] : []),
  ].join(", ");
  const shown = showFinished ? [...running, ...finished.toReversed()] : running;
  return (
    <section
      aria-label="Sub-agents"
      className="mx-auto mb-2 max-w-3xl rounded-md border border-zinc-200 bg-zinc-50 px-1 py-1 text-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex items-center gap-2 px-2 text-xs text-zinc-600 dark:text-zinc-400">
        {/* Only the counts are a live region: what each one is on changes many times a second. */}
        <span role="status" className="min-w-0 truncate">
          <span className="font-medium">Sub-agents</span> · {summary}
        </span>
        {finished.length > 0 && (
          <button type="button" aria-expanded={showFinished} onClick={() => setShowFinished((shownNow) => !shownNow)} className="ml-auto min-h-6 shrink-0 rounded px-1.5 underline hover:text-zinc-800 dark:hover:text-zinc-200">
            {showFinished ? "Hide finished" : "Show finished"}
          </button>
        )}
        {running.length === 0 && (
          <button type="button" aria-label="Put the sub-agents away" title="Put away" onClick={() => setPutAway(key)} className="min-h-6 shrink-0 rounded px-1.5 hover:text-zinc-800 dark:hover:text-zinc-200">
            ×
          </button>
        )}
      </div>
      {shown.length > 0 && (
        <div className="flex max-h-[24vh] flex-col gap-1 overflow-y-auto">
          {shown.map((agent) => (
            <Row key={agent.id} agent={agent} now={now} open={agent.id === openId} onOpen={() => onOpen(agent.id === openId ? null : agent.id)} onStop={onStop} />
          ))}
        </div>
      )}
    </section>
  );
}

const noEdit = () => {};
/** How close to its end a reader counts as following the conversation. */
const FOLLOWING_PX = 48;

/** A turn that only called tools has nothing to show of its own. */
const hasSomethingToShow = (item: ChatItem) => item.kind !== "assistant" || item.blocks.length > 0 || item.errorMessage !== undefined;

function Item({ item, onOpenFile, serverUrl, token, workspace }: { item: ChatItem; onOpenFile: (path: string) => void; serverUrl: string; token: string | null; workspace?: string }) {
  switch (item.kind) {
    case "user":
      return <UserMessage item={item} canEdit={false} onEdit={noEdit} />;
    case "assistant":
      return <AssistantMessage item={item} serverUrl={serverUrl} token={token} workspace={workspace} onOpenFile={onOpenFile} />;
    case "tool":
      return <ToolCard item={item} />;
    case "bash":
      return <BashExecutionCard item={item} onStop={noEdit} />;
    case "custom":
      return <CustomMessageCard item={item} />;
    case "compaction":
      return <CompactionBoundary item={item} />;
  }
}

/** One sub-agent's conversation, as it goes: to read, not to take part in, except to stop it. */
export function SubAgentPanel({
  agent,
  conversation,
  onClose,
  onStop,
  ...files
}: {
  agent: SubAgentInfo;
  /** Null until the server has sent it. */
  conversation: { items: ChatItem[]; omitted: number } | null;
  onClose: () => void;
  onStop: (id: string) => void;
  onOpenFile: (path: string) => void;
  serverUrl: string;
  token: string | null;
  workspace?: string;
}) {
  const now = useNow(agent.status === "running");
  const region = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  // Follows what is being written, unless the reader has scrolled up to read.
  useEffect(() => {
    const element = region.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [conversation]);

  const status = STATUS[agent.status];
  return (
    <aside
      aria-label={`Sub-agent: ${nameOf(agent)}`}
      className="absolute inset-y-0 right-0 z-10 flex w-full max-w-full flex-col border-l border-zinc-200 bg-white shadow-lg md:w-[min(34rem,100%)] dark:border-zinc-800 dark:bg-zinc-950"
    >
      <header className="border-b border-zinc-200 py-2 pl-4 pr-2 dark:border-zinc-800">
        <div className="flex items-center gap-2">
          <span role="img" aria-label={status.label} className={`h-2 w-2 shrink-0 rounded-full ${status.dot}`} />
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{nameOf(agent)}</h2>
          {agent.status === "running" && <StopButton agent={agent} onStop={onStop} />}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the sub-agent's conversation"
            title="Close"
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
        {agent.name && agent.task && <p title={agent.task} className="truncate pr-2 text-xs text-zinc-600 dark:text-zinc-400">{agent.task}</p>}
        <p className="truncate pr-2 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{[status.label, facts(agent, now), ...(agent.model ? [agent.model] : [])].join(" · ")}</p>
      </header>
      <div
        ref={region}
        tabIndex={0}
        role="region"
        aria-label="Sub-agent's conversation"
        onScroll={(event) => {
          const element = event.currentTarget;
          following.current = element.scrollHeight - element.scrollTop - element.clientHeight < FOLLOWING_PX;
        }}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4 [overflow-wrap:anywhere] focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-zinc-400"
      >
        {conversation === null && <p className="text-sm text-zinc-500 dark:text-zinc-400">Loading its conversation…</p>}
        {conversation !== null && conversation.omitted > 0 && (
          <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">{conversation.omitted} earlier messages are not shown</p>
        )}
        {conversation?.items.map((item, index) => !hasSomethingToShow(item) ? null : (
          <div key={item.kind === "tool" ? item.toolCallId : `${conversation.omitted}:${index}`} className="shrink-0">
            <Item item={item} {...files} />
          </div>
        ))}
      </div>
    </aside>
  );
}
