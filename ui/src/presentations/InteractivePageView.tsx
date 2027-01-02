import { INTERACTIVE_PAGE_TOOL } from "@pi-outpost/shared/interactive-page";
import { InteractivePageCard } from "../components/InteractivePageFrame";
import { RawBody } from "./builtin";
import type { PresentationProps, ToolItem } from "./types";

function asked(item: ToolItem): { title: string; html: string } | undefined {
  const { title, html } = (item.args ?? {}) as Record<string, unknown>;
  return typeof html === "string" ? { title: typeof title === "string" && title !== "" ? title : "Interactive page", html } : undefined;
}

function Body({ item }: PresentationProps) {
  const page = asked(item);
  // A page is drawn once the server has accepted it: a refused one never is.
  if (page === undefined || item.isError) return <RawBody item={item} />;
  if (item.running) return <p className="text-xs text-zinc-500 dark:text-zinc-400">Preparing “{page.title}”…</p>;
  return <InteractivePageCard {...page} />;
}

export const interactivePagePresentation = {
  id: "interactive-page",
  match: (item: ToolItem) => item.toolName === INTERACTIVE_PAGE_TOOL && asked(item) !== undefined,
  stable: true,
  startsExpanded: true,
  keptWhenFolded: true,
  compactHeader: true,
  Expanded: Body,
} as const;
