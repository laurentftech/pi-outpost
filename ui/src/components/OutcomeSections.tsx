import type { OutcomeEntry, OutcomeSection, OutcomeStatus, OutcomeTarget } from "@pi-outpost/shared";
import type { OutcomeState } from "../useAgent";
import { WORK_PLAN_STATUS } from "./workPlanStatus";

const STATUS: Partial<Record<OutcomeStatus, { label: string; className: string }>> = {
  ...WORK_PLAN_STATUS,
  passed: { label: "Passed", className: "text-emerald-700 dark:text-emerald-400" },
  failed: { label: "Failed", className: "text-red-600 dark:text-red-400" },
  inconclusive: { label: "Inconclusive", className: "text-amber-700 dark:text-amber-400" },
  informational: { label: "Informational", className: "text-zinc-500 dark:text-zinc-400" },
  modified: { label: "Modified", className: "text-blue-600 dark:text-blue-400" },
  added: { label: "Added", className: "text-emerald-700 dark:text-emerald-400" },
  deleted: { label: "Deleted", className: "text-red-600 dark:text-red-400" },
  untracked: { label: "Untracked", className: "text-zinc-600 dark:text-zinc-300" },
  conflicted: { label: "Conflicted", className: "text-red-600 dark:text-red-400" },
  unavailable: { label: "Unavailable", className: "text-red-600 dark:text-red-400" },
  "not-recorded": { label: "Not recorded", className: "text-zinc-500 dark:text-zinc-400" },
};

function Entry({ section, entry, onTarget }: { section: string; entry: OutcomeEntry; onTarget(target: OutcomeTarget): void }) {
  const status = STATUS[entry.status] ?? { label: entry.status, className: "text-zinc-500 dark:text-zinc-400" };
  // A file's section says where it comes from, and its path usually names its repository.
  const group = entry.group && entry.group !== "." && !entry.title.startsWith(`${entry.group}/`) ? entry.group : undefined;
  // A check's detail is the short id it was recorded under, not a sentence.
  const check = section === "verification";
  const about = (section === "changed-files" ? [group] : [entry.source, group, check ? entry.detail : undefined]).filter((part) => part !== undefined);
  const content = (
    <>
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 break-words text-zinc-900 [overflow-wrap:anywhere] dark:text-zinc-100">{entry.title}</span>
        <span className={`shrink-0 text-xs font-medium ${status.className}`}>{status.label}</span>
      </span>
      {entry.detail && !check && <span className="mt-0.5 block whitespace-pre-wrap text-xs text-zinc-600 dark:text-zinc-300">{entry.detail}</span>}
      {entry.reference && <span className="mt-0.5 block truncate text-xs text-zinc-500 dark:text-zinc-400">{entry.reference}</span>}
      {about.length > 0 && (
        <span className="mt-0.5 flex min-w-0 gap-2 text-xs text-zinc-500 dark:text-zinc-400">
          {about.map((part, index) => (
            <span key={index} className="truncate">
              {part}
            </span>
          ))}
        </span>
      )}
    </>
  );
  const row = "block w-full rounded px-2 py-1.5 text-left text-sm";
  const actionable = `${row} hover:bg-zinc-100 dark:hover:bg-zinc-800`;
  const target = entry.target;
  if (target?.kind === "external-url")
    return (
      <a href={target.url} target="_blank" rel="noreferrer" className={actionable}>
        {content}
      </a>
    );
  if (target)
    return (
      <button type="button" onClick={() => onTarget(target)} className={actionable}>
        {content}
      </button>
    );
  return <div className={row}>{content}</div>;
}

/** The tasks are the plan itself, shown above these as the agent edits them. */
const PLAN_SECTION = "work-plan";

/** What the server recorded beside the plan: its checks, then the changed files. */
export function OutcomeSections({ state, onTarget }: { state: OutcomeState | null; onTarget(target: OutcomeTarget): void }) {
  const outcome = state?.status === "loaded" ? state.outcome : state?.status === "loading" ? state.previous : undefined;
  if (state?.status === "error")
    return (
      <div role="alert" className="m-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
        {state.message}
      </div>
    );
  if (outcome === undefined)
    return (
      <p role="status" className="border-t border-zinc-200 px-4 py-3 text-sm text-zinc-500 dark:text-zinc-400 dark:border-zinc-800">
        Loading checks and changed files…
      </p>
    );
  return outcome.sections.filter((section: OutcomeSection) => section.id !== PLAN_SECTION).map((section) => (
    <section key={section.id} aria-labelledby={`outcome-${section.id}`} className="border-t border-zinc-200 px-2 py-3 dark:border-zinc-800">
      <div className="flex items-baseline justify-between gap-3 px-2">
        <h3 id={`outcome-${section.id}`} className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {section.title}
        </h3>
        {(section.availability === "partial" || section.availability === "unavailable") && <span className="shrink-0 text-xs font-medium text-red-600 dark:text-red-400">{section.availability === "partial" ? "Partial" : "Unavailable"}</span>}
      </div>
      {section.summary && <p className="px-2 text-xs text-zinc-600 dark:text-zinc-300">{section.summary}</p>}
      {section.entries.length > 0 && (
        <div className="mt-1">
          {section.entries.map((entry) => (
            <Entry key={entry.id} section={section.id} entry={entry} onTarget={onTarget} />
          ))}
        </div>
      )}
    </section>
  ));
}
