import type { ChatItem } from "@pi-outpost/shared";
import { AnsiText } from "./AnsiText";

type BashItem = Extract<ChatItem, { kind: "bash" }>;

/** How a command typed with `!` ended, in a few words. */
function statusOf(item: BashItem): { label: string; tone: "running" | "ok" | "failed" } {
  if (item.running) return { label: "running…", tone: "running" };
  if (item.error !== undefined) return { label: "not run", tone: "failed" };
  if (item.cancelled) return { label: "stopped", tone: "failed" };
  if (item.exitCode === undefined) return { label: "ended without an exit code", tone: "failed" };
  return item.exitCode === 0 ? { label: "exit 0", tone: "ok" } : { label: `exit ${item.exitCode}`, tone: "failed" };
}

/**
 * A shell command the user typed with `!` (or `!!`) and what it wrote, as pi's terminal shows one:
 * the command in the shell colour, its output below, how it ended.
 */
export function BashExecutionCard({ item, onStop }: { item: BashItem; onStop?: () => void }) {
  const status = statusOf(item);
  return (
    <div
      data-testid="bash-execution"
      data-excluded={item.excludeFromContext ? "true" : undefined}
      className="rounded-lg border border-emerald-300 bg-emerald-50/40 text-sm dark:border-emerald-800 dark:bg-emerald-950/20"
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <span aria-hidden className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
          {item.excludeFromContext ? "!!" : "!"}
        </span>
        <code className="min-w-0 flex-1 overflow-x-auto whitespace-pre font-mono text-emerald-800 dark:text-emerald-300" data-testid="bash-command">
          {item.command}
        </code>
        {item.excludeFromContext && (
          <span className="shrink-0 rounded bg-zinc-200 px-1.5 text-[10px] uppercase text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400" title="Typed with !!: the output was not sent to the model">
            not sent to the model
          </span>
        )}
        <span
          data-testid="bash-status"
          className={`shrink-0 text-xs ${
            status.tone === "running"
              ? "animate-pulse text-zinc-500 dark:text-zinc-400"
              : status.tone === "ok"
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-red-600 dark:text-red-400"
          }`}
        >
          {status.label}
        </span>
        {item.running && onStop && (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop the command"
            className="shrink-0 rounded bg-red-100 px-2 py-0.5 text-xs text-red-700 hover:bg-red-200 dark:bg-red-900/60 dark:text-red-200 dark:hover:bg-red-900"
          >
            stop
          </button>
        )}
      </div>
      {item.error !== undefined && (
        <div role="alert" className="border-t border-emerald-200 px-3 py-2 text-red-700 dark:border-emerald-900 dark:text-red-300">
          {item.error}
        </div>
      )}
      {item.output && (
        <pre data-testid="bash-output" className="max-h-96 overflow-auto border-t border-emerald-200 px-3 py-2 font-mono text-xs text-zinc-800 dark:border-emerald-900 dark:text-zinc-200">
          <AnsiText text={item.output} />
        </pre>
      )}
      {item.truncated && !item.running && (
        <div className="border-t border-emerald-200 px-3 py-1 text-xs text-zinc-500 dark:text-zinc-400 dark:border-emerald-900">
          Only the end of the output is shown{item.fullOutputPath ? `; the whole is in ${item.fullOutputPath}` : ""}.
        </div>
      )}
    </div>
  );
}
