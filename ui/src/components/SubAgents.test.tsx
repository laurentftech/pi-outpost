import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { SubAgentInfo } from "@pi-outpost/shared";
import { describe, expect, test, vi } from "vitest";
import { elapsed, SubAgentPanel, SubAgentStrip } from "./SubAgents";

const agent = (over: Partial<SubAgentInfo> = {}): SubAgentInfo => ({
  id: "a",
  name: "Explore",
  task: "Survey the code",
  status: "running",
  startedAt: Date.now() - 65_000,
  toolCalls: 3,
  ...over,
});
const files = { onOpenFile: () => {}, onStop: () => {}, serverUrl: "", token: null };

describe("the strip", () => {
  test("SubAgentsAtWorkAreShown: each one's name, task, last call, count and time, without opening anything", () => {
    render(<SubAgentStrip agents={[agent({ lastCall: { tool: "bash", detail: "npm test" }, contextTokens: 12_400 })]} openId={null} onOpen={() => {}} onStop={() => {}} />);
    const row = screen.getByRole("button", { name: /running ?Explore/ });
    expect(row.textContent).toContain("Survey the code");
    expect(row.textContent).toContain("bash npm test");
    expect(row.textContent).toContain("3 tool calls · 12k tok · 1m 05s");
    expect(screen.getByRole("status").textContent).toBe("Sub-agents · 1 running");
  });

  test("one its extension did not name goes by what it was asked", () => {
    render(<SubAgentStrip agents={[agent({ name: "" })]} openId={null} onOpen={() => {}} onStop={() => {}} />);
    expect(screen.getByRole("button", { name: /running ?Survey the code/ }).textContent?.match(/Survey the code/g)).toHaveLength(1);
  });

  test("FinishedSubAgentsAreFolded: counted, shown on demand, put away, and back when there is something new", () => {
    const done = agent({ id: "d", name: "Plan", status: "done", endedAt: Date.now() });
    const failed = agent({ id: "f", name: "Review", status: "failed", endedAt: Date.now() });
    const view = render(<SubAgentStrip agents={[done, failed]} openId={null} onOpen={() => {}} onStop={() => {}} />);
    expect(screen.getByRole("status").textContent).toBe("Sub-agents · 1 finished, 1 failed");
    expect(screen.queryByRole("button", { name: /Plan/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show finished" }));
    expect(within(screen.getByRole("button", { name: /Review/ })).getByRole("img", { name: "failed" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put the sub-agents away" }));
    expect(screen.queryByRole("region", { name: "Sub-agents" })).toBeNull();
    view.rerender(<SubAgentStrip agents={[done, failed, agent()]} openId={null} onOpen={() => {}} onStop={() => {}} />);
    expect(screen.getByRole("status").textContent).toBe("Sub-agents · 1 running, 1 finished, 1 failed");
    expect(screen.queryByRole("button", { name: "Put the sub-agents away" })).toBeNull();
  });

  test("nothing is shown without a sub-agent", () => {
    const { container } = render(<SubAgentStrip agents={[]} openId={null} onOpen={() => {}} onStop={() => {}} />);
    expect(container.innerHTML).toBe("");
  });

  test("a click opens its conversation, and another closes it", () => {
    const onOpen = vi.fn();
    const view = render(<SubAgentStrip agents={[agent()]} openId={null} onOpen={onOpen} onStop={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /running ?Explore/ }));
    view.rerender(<SubAgentStrip agents={[agent()]} openId="a" onOpen={onOpen} onStop={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /running ?Explore/ }));
    expect(onOpen.mock.calls).toEqual([["a"], [null]]);
  });
});

describe("stopping one", () => {
  test("ASubAgentIsStopped: from its row, without opening it, and only while it works", () => {
    const onOpen = vi.fn();
    const onStop = vi.fn();
    const other = agent({ id: "b", name: "Plan" });
    const view = render(<SubAgentStrip agents={[agent(), other]} openId={null} onOpen={onOpen} onStop={onStop} />);
    const stop = screen.getByRole("button", { name: "Stop Plan" });
    fireEvent.click(stop);
    fireEvent.click(stop);
    expect(onStop.mock.calls).toEqual([["b"]]);
    expect(onOpen).not.toHaveBeenCalled();
    expect(stop.textContent).toBe("Stopping…");
    expect(screen.getByRole("button", { name: "Stop Explore" }).textContent).toBe("Stop");
    view.rerender(<SubAgentStrip agents={[agent(), { ...other, status: "stopped", endedAt: Date.now() }]} openId={null} onOpen={onOpen} onStop={onStop} />);
    fireEvent.click(screen.getByRole("button", { name: "Show finished" }));
    expect(screen.queryByRole("button", { name: "Stop Plan" })).toBeNull();
  });

  test("ASubAgentIsStopped: a click that came to nothing can be made again", () => {
    vi.useFakeTimers();
    try {
      const onStop = vi.fn();
      render(<SubAgentStrip agents={[agent()]} openId={null} onOpen={() => {}} onStop={onStop} />);
      fireEvent.click(screen.getByRole("button", { name: "Stop Explore" }));
      act(() => void vi.advanceTimersByTime(5_000));
      fireEvent.click(screen.getByRole("button", { name: "Stop Explore" }));
      expect(onStop).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test("ASubAgentIsStopped: from its conversation", () => {
    const onStop = vi.fn();
    const view = render(<SubAgentPanel {...files} agent={agent()} onClose={() => {}} onStop={onStop} conversation={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop Explore" }));
    expect(onStop.mock.calls).toEqual([["a"]]);
    view.rerender(<SubAgentPanel {...files} agent={agent({ status: "stopped", endedAt: Date.now() })} onClose={() => {}} onStop={onStop} conversation={null} />);
    expect(screen.queryByRole("button", { name: "Stop Explore" })).toBeNull();
  });
});

describe("the conversation", () => {
  test("ASubAgentsConversationIsReadLive: its prompt, calls and text, with nothing to change it by", () => {
    render(
      <SubAgentPanel
        {...files}
        agent={agent()}
        onClose={() => {}}
        conversation={{
          omitted: 4,
          items: [
            { kind: "user", text: "Survey the code", entryId: "e" },
            { kind: "tool", toolCallId: "t", toolName: "bash", args: { command: "ls" }, output: "", running: true },
            { kind: "assistant", blocks: [{ type: "text", text: "There are two modules." }], streaming: true },
          ],
        }}
      />,
    );
    const panel = screen.getByRole("complementary", { name: "Sub-agent: Explore" });
    expect(panel.textContent).toContain("4 earlier messages are not shown");
    expect(panel.textContent).toContain("ls");
    expect(panel.textContent).toContain("There are two modules.");
    expect(within(panel).queryByRole("textbox")).toBeNull();
    expect(within(panel).queryByRole("button", { name: /edit/i })).toBeNull();
  });

  test("it follows what is written, and stays where the reader scrolled", () => {
    const conversation = (text: string) => ({ omitted: 0, items: [{ kind: "assistant" as const, blocks: [{ type: "text" as const, text }] }] });
    const view = render(<SubAgentPanel {...files} agent={agent()} onClose={() => {}} conversation={conversation("one")} />);
    const region = screen.getByRole("region", { name: "Sub-agent's conversation" });
    Object.defineProperty(region, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(region, "clientHeight", { configurable: true, value: 200 });
    view.rerender(<SubAgentPanel {...files} agent={agent()} onClose={() => {}} conversation={conversation("two")} />);
    expect(region.scrollTop).toBe(1000);
    region.scrollTop = 100;
    fireEvent.scroll(region);
    view.rerender(<SubAgentPanel {...files} agent={agent()} onClose={() => {}} conversation={conversation("three")} />);
    expect(region.scrollTop).toBe(100);
  });
});

test("durations read at a glance", () => {
  expect([-5, 48_000, 185_000, 4_320_000].map(elapsed)).toEqual(["0s", "48s", "3m 05s", "1h 12m"]);
});
