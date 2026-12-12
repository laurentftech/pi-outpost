import { useEffect, useId, useState } from "react";
import type { WorkPlan } from "@pi-outpost/shared";
import { HEADER_CONTROL } from "./headerControl";
import { Icon } from "./Icon";
import { orderedTasks, WORK_PLAN_STATUS } from "./workPlanStatus";

const PREVIEW_TASK_LIMIT = 8;

/** Opens the panel that holds the plan, its checks and the changed files; its tasks show on hover. */
export function PlanButton({ plan, open, readyForReview, onToggle }: { plan: WorkPlan | null; open: boolean; readyForReview: boolean; onToggle: () => void }) {
  const previewId = useId();
  const [preview, setPreview] = useState(false);
  const shown = preview && !open && plan !== null && plan.tasks.length > 0;
  useEffect(() => {
    if (!shown) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setPreview(false);
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [shown]);

  const done = plan?.tasks.filter((task) => task.status === "done").length ?? 0;
  const total = plan?.tasks.length ?? 0;
  const tasks = shown ? orderedTasks(plan) : [];
  const review = readyForReview ? ", ready for review" : "";
  return (
    <div data-header-action="plan" className="relative" onMouseEnter={() => setPreview(true)} onMouseLeave={() => setPreview(false)} onFocusCapture={(event) => setPreview(event.target.matches(":focus-visible"))} onBlurCapture={() => setPreview(false)}>
      <button
        type="button"
        onClick={() => {
          setPreview(false);
          onToggle();
        }}
        aria-pressed={open}
        aria-describedby={shown ? previewId : undefined}
        title={shown ? undefined : "Plan, checks and changed files"}
        className={`${HEADER_CONTROL} ${
          open
            ? "border-zinc-400 bg-zinc-100 text-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-200"
            : readyForReview
              ? "border-amber-400 text-amber-700 dark:text-amber-300"
              : "border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200"
        }`}
      >
        <Icon name="plan" className="h-4 w-4" />
        <span>
          Plan{plan && <span aria-hidden="true">{` ${done}/${total}`}</span>}
          <span className="sr-only">{`${plan ? `, ${done} of ${total} done` : ""}${review}`}</span>
        </span>
        {readyForReview && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
      </button>
      {shown && (
        <div id={previewId} role="tooltip" className="absolute right-0 top-full z-40 w-max max-w-72 pt-1">
          <div className="rounded-lg border border-zinc-200 bg-white p-2 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
            <ul className="space-y-1">
              {tasks.slice(0, PREVIEW_TASK_LIMIT).map(({ task, depth }) => (
                <li key={task.id} className="flex min-w-0 items-start gap-1.5 text-xs" style={{ paddingLeft: `${depth * 0.75}rem` }}>
                  <span role="img" aria-label={WORK_PLAN_STATUS[task.status].label} className={`shrink-0 font-semibold ${WORK_PLAN_STATUS[task.status].className}`}>
                    {task.status === "done" ? "☑" : "☐"}
                  </span>
                  <span className={`truncate ${task.status === "done" ? "text-zinc-500 line-through" : "text-zinc-800 dark:text-zinc-200"}`}>{task.title}</span>
                </li>
              ))}
            </ul>
            {tasks.length > PREVIEW_TASK_LIMIT && <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">+{tasks.length - PREVIEW_TASK_LIMIT} more</div>}
          </div>
        </div>
      )}
    </div>
  );
}
