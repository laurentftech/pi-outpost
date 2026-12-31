/** One row standing for the steps the agent took between two pieces of its answer. */
import type { ToolItem } from "../presentations/types";
import { elapsed } from "./SubAgents";

/** "read ×4, bash ×2, grep": each tool once, in the order it was first used. */
function toolCounts(steps: readonly ToolItem[]): string {
  const counts = new Map<string, number>();
  for (const { toolName } of steps) counts.set(toolName, (counts.get(toolName) ?? 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(", ");
}

/**
 * From the request that made the first call to the end of the last one, the agent's thinking
 * between them included. Nothing when a time is missing — a partial sum would look exact — or
 * under a second. A call still running is left out: the row then says how long the others took.
 */
function duration(steps: readonly ToolItem[]): string | undefined {
  let from = Infinity;
  let to = -Infinity;
  for (const { startedAt, endedAt, running } of steps) {
    if (running) continue;
    if (startedAt === undefined || endedAt === undefined) return undefined;
    from = Math.min(from, startedAt);
    to = Math.max(to, endedAt);
  }
  return to - from >= 1000 ? elapsed(to - from) : undefined;
}

export function StepsRow({ steps, open, onToggle }: { steps: readonly ToolItem[]; open: boolean; onToggle: () => void }) {
  const lasted = duration(steps);
  const failed = steps.filter((step) => step.isError).length;
  return (
    <button
      type="button"
      aria-expanded={open}
      data-testid="steps-row"
      onClick={onToggle}
      className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
    >
      <span className="shrink-0 font-medium">{steps.length} {steps.length === 1 ? "step" : "steps"}</span>
      {lasted && <span className="shrink-0">{lasted}</span>}
      <span className="min-w-0 truncate font-mono">{toolCounts(steps)}</span>
      {failed > 0 && <span className="shrink-0 text-red-700 dark:text-red-400">{failed} failed</span>}
      <span aria-hidden className="ml-auto">{open ? "▾" : "▸"}</span>
    </button>
  );
}
