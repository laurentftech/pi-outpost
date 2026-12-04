import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ConfinementVerdict, SandboxGrantSet } from "@pi-outpost/shared";
import { ModelBar } from "./ModelBar";

const bar = (shellConfinement?: ConfinementVerdict, shellGrants?: SandboxGrantSet) =>
  render(
    <ModelBar
      model="m/x"
      models={[]}
      thinkingLevel="off"
      thinkingLevels={[]}
      modelSupportsReasoning={false}
      isStreaming={false}
      contextUsage={null}
      sessionUsage={{ turns: 0, unpriced: 0, recorded: {} } as never}
      analysisOpen={false}
      onToggleAnalysis={() => {}}
      isCompacting={false}
      onSetModel={() => {}}
      onSetThinking={() => {}}
      onCompact={() => {}}
      {...(shellConfinement ? { shellConfinement } : {})}
      {...(shellGrants ? { shellGrants } : {})}
    />,
  );

describe("the session's grants on the shell's lock", () => {
  const verified: ConfinementVerdict = { state: "verified", runner: "C:\\mxc\\wxc-exec.exe", checkedAt: "2026-11-01T10:00:00Z", refused: ["agent-directory", "beside-root"], notChecked: [] };

  // openlore: scenario=TheLockNamesItsGrants spec=sandbox-approved-grants
  it("TheLockNamesItsGrants: confined with one grant, listed beside the canary's refusals, the verdict unchanged", () => {
    bar(verified, { hosts: ["example.com"], directories: [] });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent("🔒 shell confined · 1 grant");
    expect(lock.getAttribute("data-state")).toBe("verified");
    expect(lock.getAttribute("data-grants")).toBe("1");
    const title = lock.getAttribute("title")!;
    expect(title).toMatch(/A command could not:\n• read the agent directory/);
    expect(title).toMatch(/Granted by you for this session:\n• host example\.com$/);
  });

  it("counts every host and directory, and says how each directory is granted", () => {
    bar(verified, { hosts: ["example.com"], directories: [{ path: "/work/beside", access: "write" }, { path: "/work/notes", access: "read" }] });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent("· 3 grants");
    expect(lock.getAttribute("title")).toMatch(/• read and write \/work\/beside\n• read \/work\/notes/);
  });

  // openlore: scenario=TheLockReturnsWhenGrantsEnd spec=sandbox-approved-grants
  it("TheLockReturnsWhenGrantsEnd: with none, the plain lock", () => {
    bar(verified, { hosts: [], directories: [] });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent(/^🔒 shell confined$/);
    expect(lock.getAttribute("title")).not.toMatch(/Granted/);
  });
});

describe("the agent shell's lock", () => {
  // openlore: scenario=AVerifiedRunnerEarnsTheLock spec=sandbox-runner-bash
  it("AVerifiedRunnerEarnsTheLock: closed, naming the runner, the time and each refusal", () => {
    bar({ state: "verified", runner: "/usr/bin/sandbox-exec", checkedAt: "2026-10-18T10:00:00Z", refused: ["agent-directory", "beside-root", "signal-process"], notChecked: [{ attempt: "server-environment", why: "no /proc" }] });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent("🔒 shell confined");
    const title = lock.getAttribute("title")!;
    expect(title).toContain("/usr/bin/sandbox-exec");
    expect(title).toContain("read the agent directory");
    expect(title).toContain("signal another process");
    expect(title).toMatch(/Not checked:[\s\S]*no \/proc/);
  });

  // openlore: scenario=ALeakOpensTheLockAndSaysWhat spec=sandbox-runner-bash
  it("ALeakOpensTheLockAndSaysWhat: open, red, naming the agent directory", () => {
    bar({ state: "leaking", runner: "/opt/landstrip", checkedAt: "2026-10-18T10:00:00Z", reached: ["agent-directory"], refused: [] });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent("🔓 shell not confined");
    expect(lock.className).toContain("red");
    expect(lock.getAttribute("title")).toMatch(/NOT confined[\s\S]*read the agent directory/);
  });

  // openlore: scenario=SecretsInAReadableEnvironmentAreNamed spec=sandbox-runner-bash
  it("SecretsInAReadableEnvironmentAreNamed: amber, partly confined, naming the variables and never a value", () => {
    bar({ state: "partial", runner: "/opt/landstrip", checkedAt: "2026-10-18T10:00:00Z", refused: ["agent-directory"], exposed: ["OPENAI_API_KEY"], notChecked: [] });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent("🔐 shell partly confined");
    expect(lock.className).toContain("amber");
    expect(lock.getAttribute("title")).toMatch(/server's process environment, which holds OPENAI_API_KEY[\s\S]*agent directory/);
  });

  // openlore: scenario=AReadableEnvironmentWithoutSecretsKeepsTheLock spec=sandbox-runner-bash
  it("AReadableEnvironmentWithoutSecretsKeepsTheLock: closed, saying the environment is readable and holds no secret", () => {
    bar({ state: "verified", runner: "/opt/landstrip", checkedAt: "2026-10-18T10:00:00Z", refused: ["agent-directory"], notChecked: [], environmentReadable: true });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent("🔒 shell confined");
    expect(lock.getAttribute("title")).toContain("readable, and holds no secret");
  });

  it("a canary that could not answer is a warning, never a lock", () => {
    bar({ state: "failed", runner: "/opt/r", checkedAt: "2026-10-18T10:00:00Z", reason: "the canary did not report" });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent("⚠ shell confinement unchecked");
    expect(lock).not.toHaveTextContent("🔒");
  });

  // openlore: scenario=NoRunnerNoLock spec=sandbox-runner-bash
  it("NoRunnerNoLock: no runner, no lock", () => {
    bar();
    expect(screen.queryByTestId("shell-confinement")).toBeNull();
  });
});

describe("the lock of a shell the server chose, or that runs unconfined", () => {
  // openlore: scenario=TheInterfaceShowsTheChoiceInProgress spec=sandbox-defaults
  it("TheInterfaceShowsTheChoiceInProgress: while \"auto\" is checked, it says so, and is not a closed lock", () => {
    bar({ state: "checking", runner: "C:\\mxc\\wxc-exec.exe" });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveAttribute("data-state", "checking");
    expect(lock).toHaveTextContent("checking confinement");
    expect(lock).not.toHaveTextContent("🔒");
  });

  // openlore: scenario=TheInterfaceShowsWhyTheShellIsUnavailable spec=sandbox-defaults
  it("TheInterfaceShowsWhyTheShellIsUnavailable: unavailable, with the tool's own reason", () => {
    const reason = 'The agent\'s shell is unavailable: wxc-exec.exe cannot confine it on this machine — This machine is Windows build 26100.8000. To run the shell unconfined instead, set "sandbox.bashRunner": "none" in the configuration file.';
    bar({ state: "unavailable", runner: "C:\\mxc\\wxc-exec.exe", reason });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveAttribute("data-state", "unavailable");
    expect(lock).toHaveTextContent("⛔ shell unavailable");
    expect(lock.getAttribute("title")).toContain(reason);
  });

  // openlore: scenario=AnUnconfinedShellIsMarked spec=sandbox-runner-bash
  // openlore: scenario=ACapableMachineIsNudged spec=sandbox-defaults
  // openlore: scenario=TheSuggestionNamesTheCommand spec=sandbox-defaults
  it("ACapableMachineIsNudged: an open, highlighted lock naming the runner and pi-outpost config --confine", () => {
    bar({ state: "unconfined", available: { runner: "C:\\mxc\\wxc-exec.exe", label: "MXC" } });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveAttribute("data-state", "unconfined");
    expect(lock).toHaveAttribute("data-nudge", "true");
    expect(lock).toHaveTextContent("🔓 shell not confined");
    const title = lock.getAttribute("title") ?? "";
    expect(title).toContain("MXC can confine it on this machine");
    expect(title).toContain("pi-outpost config --confine");
  });

  // openlore: scenario=AnIncapableMachineIsNotNudged spec=sandbox-defaults
  // openlore: scenario=NoneUnlocksTheShellOnAnOldBuild spec=sandbox-defaults
  it("AnIncapableMachineIsNotNudged: an open, neutral lock giving the reason, suggesting nothing", () => {
    bar({ state: "unconfined", reason: 'MXC would confine terminals with tier "appcontainer-dacl"' });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent("🔓 shell not confined");
    expect(lock).not.toHaveAttribute("data-nudge");
    const title = lock.getAttribute("title") ?? "";
    expect(title).toContain("appcontainer-dacl");
    expect(title).not.toContain("--confine");
  });

  // openlore: scenario=SandboxFalseRestoresTheOldBehaviour spec=sandbox-defaults
  it("TheSandboxOff: an open, neutral lock saying the sandbox is turned off, suggesting nothing", () => {
    bar({ state: "unconfined", sandboxOff: true });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveTextContent("🔓 shell not confined");
    expect(lock).toHaveAttribute("data-state", "unconfined");
    expect(lock).not.toHaveAttribute("data-nudge");
    expect(lock.className).not.toMatch(/ring-/);
    const title = lock.getAttribute("title") ?? "";
    expect(title).toContain('the sandbox is turned off ("sandbox": false)');
    expect(title).toContain("not confined by pi-outpost");
    expect(title).not.toContain("--confine");
  });

  // openlore: scenario=SandboxFalseIsNudgedWhereItCanBeConfined spec=sandbox-defaults
  it("TheSandboxOffOnACapableMachine: highlighted, offering config --confine and saying it scopes the file tools", () => {
    bar({ state: "unconfined", sandboxOff: true, available: { runner: "/usr/bin/sandbox-exec", label: "Seatbelt" } });
    const lock = screen.getByTestId("shell-confinement");
    expect(lock).toHaveAttribute("data-nudge", "true");
    expect(lock.className).toMatch(/ring-amber/);
    const title = lock.getAttribute("title") ?? "";
    expect(title).toContain("the sandbox is turned off");
    expect(title).toContain("Seatbelt can confine it on this machine");
    expect(title).toContain("pi-outpost config --confine");
    expect(title).toContain("also limits the agent's file tools to the project");
    expect(title).not.toContain("bashRunner");
  });
});
