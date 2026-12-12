import { useEffect, useMemo, useState } from "react";
import type { OutcomeTarget, WorkPlan, WorkPlanResource, WorkPlanStatus } from "@pi-outpost/shared";
import type { OutcomeState } from "../useAgent";
import { Icon } from "./Icon";
import { OutcomeSections } from "./OutcomeSections";
import { orderedTasks, WORK_PLAN_STATUS as STATUS } from "./workPlanStatus";

interface WorkPlanPanelProps {
  /** Null when the session has none: what it changed is still worth reading. */
  plan: WorkPlan | null;
  outcome: OutcomeState | null;
  onClose(): void;
  onRefresh(): void;
  onOpenWorkspace(path: string): void;
  onOpenDiff(path: string): void;
}

function workspacePath(resource: WorkPlanResource): string | null {
  const candidate = resource.uri.startsWith("workspace:")
    ? resource.uri.slice("workspace:".length)
    : !/^[a-z][a-z0-9+.-]*:/i.test(resource.uri)
      ? resource.uri
      : null;
  if (candidate === null || candidate === "" || /^(?:[\\/]|[a-z]:[\\/])/i.test(candidate)) return null;
  if (candidate.replaceAll("\\", "/").split("/").includes("..")) return null;
  return candidate;
}

/** Every state but the two a reader can work out: what is done, and what is simply left. */
const SAID: [WorkPlanStatus, string][] = [
  ["in_progress", "in progress"],
  ["blocked", "blocked"],
  ["needs_review", "to review"],
];

const BAR_CONTROL = "rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";
const LINK = "block max-w-full truncate text-left text-blue-600 hover:underline dark:text-blue-400";

/**
 * What the agent set out to do and what came of it, in one place: the tasks, the checks it
 * recorded, then the files it changed.
 */
export function WorkPlanPanel({ plan, outcome, onClose, onRefresh, onOpenWorkspace, onOpenDiff }: WorkPlanPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const tasks = useMemo(() => (plan ? orderedTasks(plan) : []), [plan]);
  const byId = useMemo(() => new Map(tasks.map(({ task }) => [task.id, task])), [tasks]);
  useEffect(() => {
    if (selectedId !== null && !byId.has(selectedId)) setSelectedId(null);
  }, [byId, selectedId]);

  const selected = selectedId ? byId.get(selectedId) : undefined;
  const count = (status: WorkPlanStatus) => tasks.filter(({ task }) => task.status === status).length;
  const done = count("done");
  const progress = [`${done} of ${tasks.length} done`, ...SAID.flatMap(([status, words]) => (count(status) > 0 ? [`${count(status)} ${words}`] : []))].join(", ");

  function follow(target: OutcomeTarget) {
    if (target.kind === "work-plan-task") setSelectedId(target.taskId);
    else if (target.kind === "workspace-file") onOpenWorkspace(target.path);
    else if (target.kind === "workspace-diff") onOpenDiff(target.path);
  }

  return (
    <aside aria-label="Work Plan" aria-busy={outcome === null || outcome.status === "loading"} className="absolute inset-y-0 right-0 z-10 flex w-full max-w-full flex-col border-l border-zinc-200 bg-white/95 shadow-lg backdrop-blur md:w-[min(26rem,100%)] dark:border-zinc-800 dark:bg-zinc-950/95">
      <header className="border-b border-zinc-200 py-2 pl-4 pr-2 dark:border-zinc-800">
        <div className="flex items-center gap-1">
          <h2 title={plan?.title} className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {plan?.title ?? "Plan"}
          </h2>
          <button type="button" onClick={onRefresh} aria-label="Refresh checks and changed files" title="Refresh checks and changed files" className={BAR_CONTROL}>
            <Icon name="refresh" className="h-4 w-4" />
          </button>
          <button type="button" onClick={onClose} aria-label="Close Work Plan" title="Close" className={BAR_CONTROL}>
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
        {plan && (
          <>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">{progress}</p>
            <div className="mb-1 mr-2 mt-2 h-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" aria-hidden>
              <div className="h-full bg-emerald-500" style={{ width: `${tasks.length === 0 ? 0 : (done / tasks.length) * 100}%` }} />
            </div>
          </>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {plan ? (
          <div role="tree" aria-label="Work Plan tasks" className="p-2">
            {tasks.map(({ task, depth }) => {
              const status = STATUS[task.status];
              return (
                <button
                  key={task.id}
                  type="button"
                  role="treeitem"
                  aria-level={depth + 1}
                  aria-selected={selectedId === task.id}
                  aria-current={task.status === "in_progress" ? "step" : undefined}
                  onClick={() => setSelectedId((current) => (current === task.id ? null : task.id))}
                  className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 ${selectedId === task.id ? "bg-zinc-100 dark:bg-zinc-800" : ""}`}
                  style={{ paddingLeft: `${0.5 + depth * 0.85}rem` }}
                >
                  <span role="img" className={`mt-px w-4 shrink-0 text-center font-semibold ${status.className}`} aria-label={status.label}>
                    {status.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={task.status === "done" ? "text-zinc-500 dark:text-zinc-400 line-through" : "text-zinc-800 dark:text-zinc-200"}>{task.title}</span>
                    {/* Why it stopped is for the reader to see, not to look for. */}
                    {task.statusReason && task.status !== "done" && <span className={`block text-xs ${status.className}`}>{task.statusReason}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="px-4 py-3 text-sm text-zinc-600 dark:text-zinc-400">No Work Plan is recorded for this session. One appears here when the agent makes it.</p>
        )}
        <OutcomeSections state={outcome} onTarget={follow} />
      </div>
      {selected && (
        <section aria-label="Task details" className="max-h-[45%] shrink-0 overflow-y-auto border-t border-zinc-200 p-4 text-xs dark:border-zinc-800">
          <div className={`font-semibold ${STATUS[selected.status].className}`}>{STATUS[selected.status].label}</div>
          <h3 className="mt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">{selected.title}</h3>
          {selected.description && <p className="mt-2 whitespace-pre-wrap text-zinc-600 dark:text-zinc-300">{selected.description}</p>}
          {selected.statusReason && <p className="mt-2 rounded bg-zinc-100 p-2 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">{selected.statusReason}</p>}
          {selected.dependsOn.length > 0 && (
            <div className="mt-3">
              <span className="font-semibold">Depends on:</span> {selected.dependsOn.map((id) => byId.get(id)?.title ?? id).join(", ")}
            </div>
          )}
          {selected.resources.length > 0 && (
            <div className="mt-3 space-y-1">
              <div className="font-semibold">Resources</div>
              {selected.resources.map((resource) => {
                const target = workspacePath(resource);
                const label = resource.label ?? resource.uri;
                if (target !== null)
                  return (
                    <button key={resource.uri} type="button" className={LINK} onClick={() => onOpenWorkspace(target)}>
                      {label}
                    </button>
                  );
                if (/^https?:/i.test(resource.uri))
                  return (
                    <a key={resource.uri} href={resource.uri} target="_blank" rel="noreferrer" className={LINK}>
                      {label}
                    </a>
                  );
                return (
                  <span key={resource.uri} className="block truncate text-zinc-500 dark:text-zinc-400" title="No navigator is available for this resource">
                    {label}
                  </span>
                );
              })}
            </div>
          )}
        </section>
      )}
    </aside>
  );
}
