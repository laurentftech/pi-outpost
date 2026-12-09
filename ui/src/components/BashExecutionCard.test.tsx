import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { BashExecutionCard } from "./BashExecutionCard";

describe("BashExecutionCard", () => {
  // openlore: scenario=ACommandSurvivesAReload spec=user-shell-commands
  it("ACommandSurvivesAReload: shows the command, its output and how it ended", () => {
    render(<BashExecutionCard item={{ kind: "bash", command: "echo hi", output: "hi\n", exitCode: 0 }} />);
    expect(screen.getByTestId("bash-command")).toHaveTextContent("echo hi");
    expect(screen.getByTestId("bash-output")).toHaveTextContent("hi");
    expect(screen.getByTestId("bash-status")).toHaveTextContent("exit 0");
    expect(screen.queryByText("not sent to the model")).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop the command" })).toBeNull();
  });

  it("ADoubleBangStaysOutOfTheContext: a !! command says it was not sent to the model", () => {
    render(<BashExecutionCard item={{ kind: "bash", command: "git status", output: "", exitCode: 0, excludeFromContext: true }} />);
    expect(screen.getByText("not sent to the model")).toBeInTheDocument();
    expect(screen.getByTestId("bash-execution").dataset.excluded).toBe("true");
  });

  // openlore: scenario=StopEndsTheCommand spec=user-shell-commands
  it("StopEndsTheCommand: a running command can be stopped, and a stopped one says so", () => {
    const onStop = vi.fn();
    const { rerender } = render(<BashExecutionCard item={{ kind: "bash", command: "sleep 30", output: "", running: true }} onStop={onStop} />);
    expect(screen.getByTestId("bash-status")).toHaveTextContent("running…");
    fireEvent.click(screen.getByRole("button", { name: "Stop the command" }));
    expect(onStop).toHaveBeenCalledTimes(1);
    rerender(<BashExecutionCard item={{ kind: "bash", command: "sleep 30", output: "", cancelled: true }} onStop={onStop} />);
    expect(screen.getByTestId("bash-status")).toHaveTextContent("stopped");
    expect(screen.queryByRole("button", { name: "Stop the command" })).toBeNull();
  });

  it("NoShellMeansNoCommand: a command that could not run says why", () => {
    render(<BashExecutionCard item={{ kind: "bash", command: "ls", output: "", error: "This session has no shell" }} />);
    expect(screen.getByTestId("bash-status")).toHaveTextContent("not run");
    expect(screen.getByRole("alert")).toHaveTextContent("This session has no shell");
  });

  it("a failing command shows its exit code, and a long one where the rest is", () => {
    render(<BashExecutionCard item={{ kind: "bash", command: "false", output: "x", exitCode: 1, truncated: true, fullOutputPath: "/tmp/out.log" }} />);
    expect(screen.getByTestId("bash-status")).toHaveTextContent("exit 1");
    expect(screen.getByText(/the whole is in \/tmp\/out\.log/)).toBeInTheDocument();
  });
});
