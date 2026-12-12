import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { WorkPlan } from "@pi-outpost/shared";
import type { OutcomeState } from "../useAgent";
import { WorkPlanPanel } from "./WorkPlanPanel";

const plan: WorkPlan = {
  version: 1,
  id: "release",
  title: "Ship the feature",
  updatedAt: "2026-08-23T00:00:00.000Z",
  tasks: [
    { id: "analyse", title: "Analyse impact", status: "done", evidence: [], dependsOn: [], resources: [] },
    { id: "build", title: "Build UI", description: "Keep the plan readable.", status: "in_progress", evidence: [], dependsOn: ["analyse"], resources: [{ uri: "workspace:ui/src/App.tsx", label: "App" }] },
    { id: "review", title: "Review output", status: "needs_review", parentId: "build", evidence: [], dependsOn: ["build"], resources: [{ uri: "model:SYS-421", label: "SYS-421" }], statusReason: "Needs human acceptance" },
    { id: "blocked", title: "Publish", status: "blocked", evidence: [], dependsOn: ["review"], resources: [], statusReason: "Credentials unavailable" },
  ],
};

function loaded(): Extract<OutcomeState, { status: "loaded" }> {
  return {
    status: "loaded",
    requestId: "r",
    workspaceRoot: "/work",
    sessionId: "s",
    outcome: {
      workspaceRoot: "/work",
      sessionId: "s",
      sections: [
        { id: "work-plan", title: "Work Plan", order: 10, availability: "available", summary: "1 done", entries: [{ id: "build", source: "Work Plan", title: "Build UI", status: "in_progress", target: { kind: "work-plan-task", taskId: "build" } }] },
        { id: "verification", title: "Verification", order: 20, availability: "available", summary: "Verification inconclusive.", entries: [
          { id: "failed", source: "test", title: "Browser checks", status: "failed", target: { kind: "work-plan-task", taskId: "build" } },
          { id: "uncertain", source: "command", title: "Flaky check", status: "inconclusive" },
          { id: "info", source: "note", title: "Manual note", status: "informational", reference: "opaque:note" },
          { id: "url", source: "external-check", title: "CI", status: "passed", target: { kind: "external-url", url: "https://example.com/ci" } },
        ] },
        { id: "changed-files", title: "Changed files", order: 30, availability: "partial", summary: "1 repository is unavailable.", entries: [
          { id: "file", source: "Git working tree", title: "src/app.ts", status: "modified", group: "packages/api", target: { kind: "workspace-diff", path: "src/app.ts" } },
          { id: "new-file", source: "Git working tree", title: "src/new.ts", status: "untracked", group: ".", target: { kind: "workspace-file", path: "src/new.ts" } },
          { id: "missing", source: "Git working tree", title: "nested", status: "unavailable", detail: "repository vanished" },
        ] },
      ],
    },
  };
}

type Props = ComponentProps<typeof WorkPlanPanel>;

function show(overrides: Partial<Props>) {
  const props: Props = { plan: null, outcome: loaded(), onClose: () => {}, onRefresh: () => {}, onOpenWorkspace: () => {}, onOpenDiff: () => {}, ...overrides };
  const view = render(<WorkPlanPanel {...props} />);
  return { again: (next: Partial<Props>) => view.rerender(<WorkPlanPanel {...props} {...next} />) };
}

const details = () => screen.getByLabelText("Task details");

describe("WorkPlanPanel", () => {
  it("shows hierarchy, distinct states, focus, and aggregate progress", () => {
    show({ plan: plan });
    expect(screen.getByText("1 of 4 done, 1 in progress, 1 blocked, 1 to review")).toBeTruthy();
    expect(screen.getByLabelText("In progress").closest("button")?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByLabelText("Done")).toBeTruthy();
    expect(screen.getByLabelText("Needs review")).toBeTruthy();
    expect(screen.getByLabelText("Blocked")).toBeTruthy();
    expect(screen.getByRole("treeitem", { name: /Build UI/ })).toHaveAttribute("aria-level", "1");
    expect(screen.getByRole("treeitem", { name: /Review output/ })).toHaveAttribute("aria-level", "2");
  });

  it("inspects details and navigates known workspace resources", () => {
    const onOpenWorkspace = vi.fn();
    show({ plan: plan, onOpenWorkspace });
    fireEvent.click(screen.getByRole("treeitem", { name: /Build UI/ }));
    expect(screen.getByText("Keep the plan readable.")).toBeTruthy();
    expect(screen.getByLabelText("Task details").textContent).toContain("Depends on: Analyse impact");
    fireEvent.click(screen.getByRole("button", { name: "App" }));
    expect(onOpenWorkspace).toHaveBeenCalledWith("ui/src/App.tsx");
  });

  it("keeps an unresolved generic resource visible but not clickable", () => {
    show({ plan: plan });
    fireEvent.click(screen.getByRole("treeitem", { name: /Review output/ }));
    expect(within(details()).getByText("Needs human acceptance")).toBeTruthy();
    expect(screen.getByText("SYS-421").tagName).toBe("SPAN");
    fireEvent.click(screen.getByRole("treeitem", { name: /Publish/ }));
    expect(within(details()).getByText("Credentials unavailable")).toBeTruthy();
  });

  it("does not make a traversing workspace reference navigable", () => {
    const unsafe: WorkPlan = {
      ...plan,
      tasks: [{ ...plan.tasks[0], resources: [{ uri: "workspace:../../etc/passwd", label: "outside" }] }],
    };
    const onOpenWorkspace = vi.fn();
    show({ plan: unsafe, onOpenWorkspace });
    fireEvent.click(screen.getByRole("treeitem", { name: /Analyse impact/ }));
    expect(screen.getByText("outside").tagName).toBe("SPAN");
    expect(onOpenWorkspace).not.toHaveBeenCalled();
  });

  // openlore: scenario="See why a task stopped without opening it" spec=work-plan
  it("See why a task stopped without opening it: the reason is under its title", () => {
    show({ plan });
    expect(screen.getByRole("treeitem", { name: /Publish/ })).toHaveTextContent("Credentials unavailable");
    expect(screen.getByRole("treeitem", { name: /Review output/ })).toHaveTextContent("Needs human acceptance");
    expect(screen.queryByLabelText("Task details")).toBeNull();
  });

  it("keeps what the reader selected while the agent rewrites the plan, and drops a task that is gone", () => {
    const { again } = show({ plan });
    fireEvent.click(screen.getByRole("treeitem", { name: /Publish/ }));
    again({ plan: { ...plan, tasks: plan.tasks.map((task) => ({ ...task })) } });
    expect(screen.getByRole("treeitem", { name: /Publish/ })).toHaveAttribute("aria-selected", "true");
    again({ plan: { ...plan, tasks: plan.tasks.slice(0, 2) } });
    expect(screen.queryByLabelText("Task details")).toBeNull();
  });

  // openlore: scenario="Review without a plan" spec=workspace-outcome
  it("Review without a plan: says there is none, and still shows the checks and the changed files", () => {
    show({ plan: null });
    expect(screen.getByText(/No Work Plan is recorded/)).toBeInTheDocument();
    expect(screen.queryByRole("tree")).toBeNull();
    expect(screen.getByRole("region", { name: "Verification" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /src\/app.ts/ })).toBeInTheDocument();
  });
});

describe("WorkPlanPanel's checks and changed files", () => {
  it("shows adverse, partial and unavailable states without claiming success, and the tasks once", () => {
    show({ plan });
    expect(screen.getAllByText(/Build UI/)).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "Work Plan" })).toBeNull();
    const checks = within(screen.getByRole("region", { name: "Verification" }));
    expect(checks.getByText("Verification inconclusive.")).toBeInTheDocument();
    for (const status of ["Failed", "Inconclusive", "Informational", "Passed"]) expect(checks.getByText(status)).toBeInTheDocument();
    const files = within(screen.getByRole("region", { name: "Changed files" }));
    expect(files.getByText("Partial")).toBeInTheDocument();
    expect(files.getByText("repository vanished")).toBeInTheDocument();
    expect(files.getByText("Unavailable")).toBeInTheDocument();
    // The repository is named once: here its path does not say it.
    expect(files.getByText("packages/api")).toBeInTheDocument();
    expect(files.queryByText("Git working tree")).toBeNull();
    expect(screen.queryByText(/successfully completed/i)).toBeNull();
  });

  it("routes typed targets and leaves unsupported references as text", () => {
    const onOpenWorkspace = vi.fn();
    const onOpenDiff = vi.fn();
    show({ plan, onOpenWorkspace, onOpenDiff });
    fireEvent.click(screen.getByRole("button", { name: /src\/app.ts/ }));
    expect(onOpenDiff).toHaveBeenCalledWith("src/app.ts");
    fireEvent.click(screen.getByRole("button", { name: /src\/new.ts/ }));
    expect(onOpenWorkspace).toHaveBeenCalledWith("src/new.ts");
    expect(screen.getByRole("link", { name: /CI/ })).toHaveAttribute("href", "https://example.com/ci");
    expect(screen.getByText("opaque:note").closest("button, a")).toBeNull();
  });

  it("selects the task a check points at", () => {
    show({ plan });
    fireEvent.click(screen.getByRole("button", { name: /Browser checks/ }));
    expect(screen.getByRole("treeitem", { name: /Build UI/ })).toHaveAttribute("aria-selected", "true");
  });

  it("says it is loading, keeps what is being refreshed, and surfaces an error", () => {
    const onRefresh = vi.fn();
    const { again } = show({ plan, outcome: null, onRefresh });
    expect(screen.getByRole("status")).toHaveTextContent("Loading checks and changed files");
    const { outcome, ...request } = loaded();
    again({ outcome: { ...request, status: "loading", previous: outcome } });
    expect(screen.getByText("src/app.ts")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("complementary", { name: "Work Plan" })).toHaveAttribute("aria-busy", "true");
    again({ outcome: { ...request, status: "error", message: "Connection lost while loading Outcome." } });
    expect(screen.getByRole("alert")).toHaveTextContent("Connection lost while loading Outcome.");
    // The plan does not depend on it.
    expect(screen.getByRole("treeitem", { name: /Build UI/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh checks and changed files" }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });
});
