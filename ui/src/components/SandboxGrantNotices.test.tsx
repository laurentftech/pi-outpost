import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { SandboxGrantNotice } from "@pi-outpost/shared";
import { SandboxGrantNotices } from "./SandboxGrantNotices";

const notice = (overrides: Partial<SandboxGrantNotice> = {}): SandboxGrantNotice => ({
  id: "n1",
  cause: "unattended",
  kind: "connection",
  command: "uv sync",
  grant: { hosts: ["pypi.org"], directories: [] },
  ...overrides,
});

describe("the unanswered questions", () => {
  it("shows nothing when there is none", () => {
    render(<SandboxGrantNotices notices={[]} onDismiss={() => {}} />);
    expect(screen.queryByTestId("sandbox-grant-notices")).toBeNull();
  });

  it("says a question was never shown, and why; dismissing names it and leaves it to the server", () => {
    const onDismiss = vi.fn();
    render(<SandboxGrantNotices notices={[notice()]} onDismiss={onDismiss} />);
    expect(screen.getByRole("status").textContent).toContain("A question about pypi.org was not shown: no browser was connected to this project.");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledWith("n1");
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("says an unanswered host is refused without asking until when, and offers to be asked again", () => {
    const onDismiss = vi.fn();
    const quietUntil = new Date(2026, 0, 1, 14, 5).getTime();
    render(<SandboxGrantNotices notices={[notice({ id: "n2", cause: "unanswered", quietUntil })]} onDismiss={onDismiss} />);
    const time = new Date(quietUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    expect(screen.getByRole("status").textContent).toContain(`Until ${time}, new connections to it are refused without asking`);
    fireEvent.click(screen.getByRole("button", { name: "Ask me again" }));
    expect(onDismiss).toHaveBeenCalledWith("n2");
  });

  it("names directories, and a command outside the sandbox", () => {
    render(
      <SandboxGrantNotices
        notices={[
          notice({ kind: "command", grant: { hosts: [], directories: [{ path: "/work/beside", access: "write" }] } }),
          notice({ id: "n2", kind: "outside", grant: { hosts: [], directories: [] } }),
        ]}
        onDismiss={() => {}}
      />,
    );
    expect(screen.getByText("/work/beside")).toBeTruthy();
    expect(screen.getByText("running a command outside the sandbox")).toBeTruthy();
  });
});
