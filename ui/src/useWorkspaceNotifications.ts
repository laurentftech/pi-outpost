/**
 * Raise a system notification when a project needs the user and they are not watching.
 *
 * Three levels, and the third is a prohibition (see the spec's
 * RaiseAttentionFromABackgroundWorkspace, and the design canvas):
 *
 *  - document in the foreground: the selector's badge alone. Nothing moves,
 *    nothing opens, the focus stays where it is.
 *  - document unattended: the badge plus one notification PER attention episode, the
 *    project in view included — with a single project open, it is the only one —
 *    each naming its own — a notification that does not say where to click cannot
 *    be acted on, so a coalesced "2 projects need you" would be worse than none.
 *  - never: a modal over the project the user is currently looking at. A question
 *    raised in one workspace must not seize the screen of another.
 */
import { useEffect, useRef } from "react";
import type { WorkspaceInfo } from "@pi-outpost/shared";
import { raiseSystemNotification } from "./util/systemNotification";
import { workspaceKey } from "./util/workspaceKey";

/** `activeKey` is the bound workspace's `workspaceKey`: a side session is its own workspace. */
export function useWorkspaceNotifications(workspaces: WorkspaceInfo[], activeKey: string | null): void {
  /** Last attention kind notified, or seen in view, per workspace; selecting one does not clear it. */
  const notified = useRef<Map<string, WorkspaceInfo["activity"]>>(new Map());

  useEffect(() => {
    if (typeof Notification === "undefined") return;

    const attention = workspaces.filter((workspace) => workspace.needsAttention);

    // Cleared only by an authoritative activity update that ends attention, never by
    // selecting the project.
    for (const key of [...notified.current.keys()]) {
      if (!attention.some((workspace) => workspaceKey(workspace) === key)) notified.current.delete(key);
    }

    // The badge already covers the foreground case, and interrupting someone who
    // is looking at the app is the level this design refuses.
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      // What the project in view shows has been seen: leaving the page must not announce it.
      const inView = attention.find((workspace) => workspaceKey(workspace) === activeKey);
      if (inView) notified.current.set(workspaceKey(inView), inView.activity);
      return;
    }
    // Asking is the user's call to make, in Settings; never prompt for permission on our own.
    if (Notification.permission !== "granted") return;

    for (const workspace of attention) {
      if (notified.current.get(workspaceKey(workspace)) === workspace.activity) continue;
      notified.current.set(workspaceKey(workspace), workspace.activity);
      const readyForReview = workspace.activity === "ready-for-review";
      // A browser that refuses to construct one is not a failure worth surfacing:
      // the badge is still there, and it is the level that always works.
      raiseSystemNotification(readyForReview ? `${workspace.name} is ready for review` : `${workspace.name} needs you`, {
        body: readyForReview ? "The agent's work is ready for review." : "The agent needs an answer to continue.",
        // One notification per project, replaced rather than stacked if that
        // project asks again.
        tag: `pi-outpost:${workspaceKey(workspace)}`,
      });
    }
  }, [workspaces, activeKey]);
}
