import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { SandboxGrantRequest } from "@pi-outpost/shared";
import { SandboxGrantDialog } from "./SandboxGrantDialog";

const request = (overrides: Partial<SandboxGrantRequest> = {}): SandboxGrantRequest => ({
  id: "g1",
  kind: "command",
  command: "curl -sI https://example.com/ && cp out.txt ../beside/",
  grant: { hosts: ["example.com"], directories: [{ path: "/work/beside", access: "write" }, { path: "/work/notes", access: "read" }] },
  reason: "Check the release page, then copy the build output.",
  overridesReadOnly: false,
  expiresAt: Date.now() + 5 * 60_000,
  ...overrides,
});

describe("the grant dialog", () => {
  // openlore: scenario=AnAnswerIsNotLostWithTheConnection spec=sandbox-approved-grants
  it.each(["command", "connection", "outside", "browser"] as const)("takes no answer while disconnected, and one again once back: %s", (kind) => {
    const onRespond = vi.fn();
    const shown = request({ kind });
    const { rerender } = render(<SandboxGrantDialog request={shown} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
    expect(onRespond).toHaveBeenCalledTimes(1);
    // The connection goes before the server resolves it: that answer may be lost.
    rerender(<SandboxGrantDialog request={shown} onRespond={onRespond} connected={false} />);
    for (const button of screen.getAllByRole("button")) expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("sandbox-grant-deadline").textContent).toContain("Reconnecting");
    fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
    expect(onRespond).toHaveBeenCalledTimes(1);
    rerender(<SandboxGrantDialog request={shown} onRespond={onRespond} connected />);
    expect(screen.getByTestId("sandbox-grant-deadline").textContent).toContain("Refused if unanswered by");
    fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
    expect(onRespond).toHaveBeenCalledTimes(2);
  });

  // openlore: scenario=NothingLoadsBeforeTheAnswer spec=agent-browser
  it("asks for a page: its address, what it can reach, and no answer that lasts", () => {
    const onRespond = vi.fn();
    const { rerender } = render(<SandboxGrantDialog request={request({ kind: "browser", command: "docs/game.html", grant: { hosts: [], directories: [] } })} onRespond={onRespond} />);
    const text = () => screen.getByTestId("sandbox-grant-dialog").textContent;
    expect(screen.getByTestId("sandbox-grant-command").textContent).toBe("docs/game.html");
    expect(text()).toContain("read the project's files");
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Refuse", "Allow for this session", "Allow once"]);
    fireEvent.click(screen.getByRole("button", { name: "Allow for this session" }));
    expect(onRespond).toHaveBeenCalledWith("g1", "session");
    rerender(<SandboxGrantDialog request={request({ id: "g2", kind: "browser", command: "http://localhost:5173/" })} onRespond={onRespond} />);
    expect(text()).toContain("use this server, and whatever the server itself reaches");
  });

  it("shows the command verbatim, every target with its access, and the reason as the agent's words", () => {
    render(<SandboxGrantDialog request={request()} onRespond={() => {}} />);
    expect(screen.getByTestId("sandbox-grant-command").textContent).toBe("curl -sI https://example.com/ && cp out.txt ../beside/");
    const targets = screen.getByTestId("sandbox-grant-targets").textContent;
    expect(targets).toContain("host example.com");
    expect(targets).toContain("read and write /work/beside");
    expect(targets).toContain("read /work/notes");
    expect(screen.getByText("The agent says")).toBeTruthy();
    expect(screen.getByTestId("sandbox-grant-reason").textContent).toBe("Check the release page, then copy the build output.");
    expect(screen.queryByTestId("sandbox-grant-overrides")).toBeNull();
  });

  // openlore: scenario=ACommitAsksForAGrant spec=sandbox-approved-grants
  it("a write grant on the repository's .git says what it lets a command change — not for a read, nor elsewhere", () => {
    const { unmount } = render(
      <SandboxGrantDialog request={request({ command: "git commit -m x", grant: { hosts: [], directories: [{ path: "/work/app/.git", access: "write" }] } })} onRespond={() => {}} />,
    );
    expect(screen.getByTestId("sandbox-grant-git").textContent).toContain("can change what git runs");
    expect(screen.getByTestId("sandbox-grant-git").textContent).toContain("for this session is enough");
    unmount();
    const { unmount: second } = render(<SandboxGrantDialog request={request({ grant: { hosts: [], directories: [{ path: "C:\\work\\app\\.git\\hooks", access: "write" }] } })} onRespond={() => {}} />);
    expect(screen.getByTestId("sandbox-grant-git")).toBeTruthy();
    second();
    const { unmount: third } = render(<SandboxGrantDialog request={request({ grant: { hosts: [], directories: [{ path: "/work/app/.git", access: "read" }] } })} onRespond={() => {}} />);
    expect(screen.queryByTestId("sandbox-grant-git")).toBeNull();
    third();
    render(<SandboxGrantDialog request={request({ grant: { hosts: [], directories: [{ path: "/work/app/.github", access: "write" }] } })} onRespond={() => {}} />);
    expect(screen.queryByTestId("sandbox-grant-git")).toBeNull();
  });

  // openlore: scenario=PlumbingAsksForAGrant spec=sandbox-runner-bash
  it("PlumbingAsksForAGrant: a write grant on the project's automation says it changes what an editor or tool runs — not for a read, nor elsewhere", () => {
    const { unmount } = render(
      <SandboxGrantDialog request={request({ command: "Set-Content .vscode/tasks.json '{}'", grant: { hosts: [], directories: [{ path: "C:\\work\\app\\.vscode", access: "write" }] } })} onRespond={() => {}} />,
    );
    expect(screen.getByTestId("sandbox-grant-automation").textContent).toContain(".vscode");
    expect(screen.getByTestId("sandbox-grant-automation").textContent).toContain("can change what an editor or tool runs");
    expect(screen.queryByTestId("sandbox-grant-git")).toBeNull();
    unmount();
    const { unmount: second } = render(<SandboxGrantDialog request={request({ grant: { hosts: [], directories: [{ path: "/work/app/.claude", access: "read" }] } })} onRespond={() => {}} />);
    expect(screen.queryByTestId("sandbox-grant-automation")).toBeNull();
    second();
    render(<SandboxGrantDialog request={request({ grant: { hosts: [], directories: [{ path: "/work/app/.vscode-notes", access: "write" }] } })} onRespond={() => {}} />);
    expect(screen.queryByTestId("sandbox-grant-automation")).toBeNull();
  });

  it("a connection waiting on the answer says so: the running command, the host, and that the agent did not ask", () => {
    const onRespond = vi.fn();
    render(
      <SandboxGrantDialog
        request={request({ kind: "connection", command: "git clone https://github.com/o/r", grant: { hosts: ["github.com"], directories: [] }, reason: "server text" })}
        onRespond={onRespond}
      />,
    );
    expect(screen.getByRole("heading").textContent).toBe("A running command is connecting to github.com");
    expect(screen.getByText("The running command")).toBeTruthy();
    expect(screen.getByTestId("sandbox-grant-command").textContent).toBe("git clone https://github.com/o/r");
    expect(screen.getByTestId("sandbox-grant-reason").textContent).toMatch(/The agent did not ask for it/);
    expect(screen.queryByText("The agent says")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Allow for this command" }));
    expect(onRespond).toHaveBeenCalledWith("g1", "once");
  });

  it("says when a write grant overrides a sandbox with writing off", () => {
    render(<SandboxGrantDialog request={request({ overridesReadOnly: true })} onRespond={() => {}} />);
    expect(screen.getByTestId("sandbox-grant-overrides").textContent).toMatch(/Writing is off/);
  });

  it.each([
    ["Allow once", "once"],
    ["Allow for this session", "session"],
    ["Refuse", "refuse"],
  ] as const)("%s answers %s, once: a second click sends nothing", (label, decision) => {
    const onRespond = vi.fn();
    render(<SandboxGrantDialog request={request()} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    fireEvent.click(screen.getByRole("button", { name: label }));
    fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
    expect(onRespond.mock.calls).toEqual([["g1", decision]]);
    // Answered: it waits for the server to resolve the request, its buttons off.
    for (const button of screen.getAllByRole("button")) expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("is not the default for the session: nothing is focused, and reading outside answers nothing", () => {
    const onRespond = vi.fn();
    render(<SandboxGrantDialog request={request()} onRespond={onRespond} />);
    expect(document.activeElement?.tagName).not.toBe("BUTTON");
    fireEvent.click(screen.getByTestId("sandbox-grant-dialog").parentElement!);
    expect(onRespond).not.toHaveBeenCalled();
  });

  it("a new request in its place starts unanswered", () => {
    const onRespond = vi.fn();
    const { rerender } = render(<SandboxGrantDialog request={request()} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole("button", { name: "Allow once" }));
    rerender(<SandboxGrantDialog request={request({ id: "g2", command: "ls ../beside" })} onRespond={onRespond} />);
    expect((screen.getByRole("button", { name: "Allow once" }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Refuse" }));
    expect(onRespond.mock.calls).toEqual([["g1", "once"], ["g2", "refuse"]]);
  });
});

describe("the grant dialog's rules", () => {
  it("offers always allow and always refuse only where the project keeps rules", () => {
    const { rerender } = render(<SandboxGrantDialog request={request()} onRespond={() => {}} />);
    expect(screen.queryByRole("button", { name: "Always allow" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Always refuse" })).toBeNull();
    rerender(<SandboxGrantDialog request={request({ id: "g2", offersRules: true })} onRespond={() => {}} />);
    expect(screen.getByRole("button", { name: "Always allow" }).getAttribute("title")).toMatch(/across sessions and restarts/);
    expect(screen.getByRole("button", { name: "Always refuse" })).toBeTruthy();
  });

  it.each([
    ["Always allow", "always-allow"],
    ["Always refuse", "always-refuse"],
  ] as const)("%s answers %s, once, and disables every other answer", (label, decision) => {
    const onRespond = vi.fn();
    render(<SandboxGrantDialog request={request({ offersRules: true })} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole("button", { name: label }));
    fireEvent.click(screen.getByRole("button", { name: "Allow once" }));
    expect(onRespond).toHaveBeenCalledTimes(1);
    expect(onRespond).toHaveBeenCalledWith("g1", decision);
  });
});

describe("a command outside the sandbox", () => {
  const outside = (overrides: Partial<SandboxGrantRequest> = {}) =>
    request({ kind: "outside", command: "git push origin main", grant: { hosts: [], directories: [] }, reason: "The credential manager is outside the sandbox.", ...overrides });

  // openlore: scenario=ACommandRunsOutsideOnceApproved spec=sandbox-approved-grants
  it("says it runs with no sandbox, as the user; Run once is the answer, and no session-wide one is offered", () => {
    const onRespond = vi.fn();
    render(<SandboxGrantDialog request={outside()} onRespond={onRespond} />);
    expect(screen.getByRole("heading").textContent).toBe("The agent asks to run a command outside the sandbox");
    expect(screen.getByTestId("sandbox-grant-command").textContent).toBe("git push origin main");
    expect(screen.getByTestId("sandbox-grant-outside").textContent).toContain("It runs with no sandbox: as you");
    expect(screen.getByTestId("sandbox-grant-reason").textContent).toBe("The credential manager is outside the sandbox.");
    expect(screen.queryByText("Allow for this session")).toBeNull();
    expect(screen.queryByText(/^Always/)).toBeNull();
    fireEvent.click(screen.getByText("Run once"));
    fireEvent.click(screen.getByText("Refuse"));
    expect(onRespond.mock.calls).toEqual([["g1", "once"]]);
  });

  // openlore: scenario=ARuleRunsTheNextPushWithoutAsking spec=sandbox-approved-grants
  it("offers always for the prefix the server checked, naming it; refusing is one click", () => {
    const onRespond = vi.fn();
    const { unmount } = render(<SandboxGrantDialog request={outside({ prefix: "git push", offersRules: true })} onRespond={onRespond} />);
    fireEvent.click(screen.getByRole("button", { name: "Always for git push" }));
    expect(onRespond).toHaveBeenCalledWith("g1", "always-allow");
    unmount();
    render(<SandboxGrantDialog request={outside({ id: "g2", prefix: "git push", offersRules: true })} onRespond={onRespond} />);
    fireEvent.click(screen.getByText("Refuse"));
    expect(onRespond).toHaveBeenLastCalledWith("g2", "refuse");
  });

  // openlore: scenario=AChainedCommandIsAskedAbout spec=sandbox-approved-grants
  it("without a prefix, or where the project keeps no rules, offers no always", () => {
    const { unmount } = render(<SandboxGrantDialog request={outside({ offersRules: true })} onRespond={() => {}} />);
    expect(screen.queryByRole("button", { name: /^Always/ })).toBeNull();
    unmount();
    render(<SandboxGrantDialog request={outside({ prefix: "git push" })} onRespond={() => {}} />);
    expect(screen.queryByRole("button", { name: /^Always/ })).toBeNull();
  });
});
