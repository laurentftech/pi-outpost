import type { WorkPlan, WorkPlanStatus, WorkPlanTask } from "@pi-outpost/shared";

export const WORK_PLAN_STATUS: Record<WorkPlanStatus, { icon: string; label: string; className: string }> = {
  todo: { icon: "○", label: "To do", className: "text-zinc-500 dark:text-zinc-400" },
  in_progress: { icon: "●", label: "In progress", className: "text-blue-600 dark:text-blue-400" },
  done: { icon: "✓", label: "Done", className: "text-emerald-700 dark:text-emerald-400" },
  blocked: { icon: "!", label: "Blocked", className: "text-red-600 dark:text-red-400" },
  needs_review: { icon: "?", label: "Needs review", className: "text-amber-700 dark:text-amber-400" },
};

/** Parents before their children, with how deep each one is. */
export function orderedTasks(plan: WorkPlan): { task: WorkPlanTask; depth: number }[] {
  const children = new Map<string | undefined, WorkPlanTask[]>();
  for (const task of plan.tasks) children.set(task.parentId, [...(children.get(task.parentId) ?? []), task]);
  const result: { task: WorkPlanTask; depth: number }[] = [];
  const visit = (parentId: string | undefined, depth: number) => {
    for (const task of children.get(parentId) ?? []) {
      result.push({ task, depth });
      visit(task.id, depth + 1);
    }
  };
  visit(undefined, 0);
  return result;
}
