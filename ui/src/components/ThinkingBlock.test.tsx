import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ThinkingBlock } from "./ThinkingBlock";

const FENCE = "```";
const show = (text: string, times: { receivedFrom?: number; receivedTo?: number } = {}, writing = false) =>
  render(<ThinkingBlock block={{ type: "thinking", text, ...times }} writing={writing} />);
const line = () => screen.getByTestId("thinking");

describe("ThinkingBlock", () => {
  // openlore: scenario=TheReasoningIsFollowed spec=conversation-turns
  it("TheReasoningIsFollowed: the latest finished sentence, and for how long", () => {
    const { rerender } = show("The grid first. Then the wid", { receivedFrom: 1_000, receivedTo: 13_400 }, true);
    expect(screen.getByTestId("thinking-text")).toHaveTextContent("The grid first. Then the wid");
    fireEvent.click(line());
    expect(line()).toHaveTextContent(/^thinking for 12s\s*The grid first\./);
    rerender(<ThinkingBlock block={{ type: "thinking", text: "The grid first. Then the width. N", receivedFrom: 1_000, receivedTo: 14_400 }} writing />);
    expect(line()).toHaveTextContent(/^thinking for 13s\s*Then the width\./);
  });

  // openlore: scenario=ItFoldsOnceWritten spec=conversation-turns
  it("ItFoldsOnceWritten: in sight while it lasts, folded after; a short one never opens; a choice holds", () => {
    const at = (receivedTo: number, writing: boolean, key = "a") => <ThinkingBlock key={key} block={{ type: "thinking", text: "One. Two.", receivedFrom: 0, receivedTo }} writing={writing} />;
    const text = () => screen.queryByTestId("thinking-text");
    const { rerender } = render(at(900, true));
    expect(text()).toBeNull();
    rerender(at(1_100, true));
    expect(text()).toBeInTheDocument();
    rerender(at(1_100, false));
    expect(text()).toBeNull();
    expect(line()).toHaveTextContent(/^thought for 1s\s*Two\./);

    // Folded by its reader while it is written, it stays so; opened by them, it stays open.
    rerender(at(5_000, true, "b"));
    fireEvent.click(line());
    rerender(at(6_000, true, "b"));
    expect(text()).toBeNull();
    fireEvent.click(line());
    rerender(at(6_000, false, "b"));
    expect(text()).toBeInTheDocument();
  });

  // openlore: scenario=AReasoningReceivedAtOnceIsInSight spec=conversation-turns
  it("AReasoningReceivedAtOnceIsInSight: after a second without another piece, until it is written, unless folded", () => {
    vi.useFakeTimers({ now: 50_000 });
    try {
      const at = (writing: boolean, key = "a", receivedFrom = 50_000) => <ThinkingBlock key={key} block={{ type: "thinking", text: "One. Two.", receivedFrom, receivedTo: receivedFrom }} writing={writing} />;
      const text = () => screen.queryByTestId("thinking-text");
      const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
      const { rerender } = render(at(true));
      wait(900);
      expect(text()).toBeNull();
      wait(200);
      expect(text()).toHaveTextContent("One. Two.");
      // Silence may be a long call being written: no time is claimed for it.
      wait(8_000);
      expect(line()).toHaveTextContent(/^thinking\s*▾$/);
      rerender(at(false));
      expect(text()).toBeNull();

      // Written within the second: never opened, then or later.
      rerender(at(true, "b", Date.now()));
      wait(500);
      rerender(at(false, "b", Date.now() - 500));
      wait(5_000);
      expect(text()).toBeNull();

      // Its reader's choice, made before the second is over, holds.
      const from = Date.now();
      rerender(at(true, "c", from));
      fireEvent.click(line());
      fireEvent.click(line());
      wait(5_000);
      expect(text()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  // openlore: scenario=TheReasoningIsTimed spec=conversation-turns
  it("TheReasoningIsTimed: once done; no duration when the beginning was not seen, or under a second", () => {
    const { rerender } = show("Done.", { receivedFrom: 0, receivedTo: 53_000 });
    expect(line()).toHaveTextContent(/^thought for 53s/);
    for (const times of [{}, { receivedTo: 53_000 }, { receivedFrom: 0, receivedTo: 900 }]) {
      rerender(<ThinkingBlock block={{ type: "thinking", text: "Done.", ...times }} writing={false} />);
      expect(line()).toHaveTextContent(/^thinkingDone\./);
    }
  });

  // openlore: scenario=TheReasoningIsReadable spec=conversation-turns
  it("TheReasoningIsReadable: unfolds into a list and coloured code, and folds back", async () => {
    show(`Steps:\n\n- read\n- edit\n\n${FENCE}js\nconst a = 1;\n${FENCE}`);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    fireEvent.click(line());
    expect(line()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("listitem").map((each) => each.textContent)).toEqual(["read", "edit"]);
    const code = screen.getByTestId("code-block").querySelector("code")!;
    expect(code.textContent).toBe("const a = 1;\n");
    await waitFor(() => expect(screen.getByTestId("code-block").querySelector(".hljs-keyword")).toHaveTextContent("const"), { timeout: 5_000 });
    fireEvent.click(line());
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  // openlore: scenario=ADraftIsNotDrawn spec=conversation-turns
  it("ADraftIsNotDrawn: a diagram stays source, a picture is not fetched, HTML is not interpreted", () => {
    const { container } = show(`${FENCE}mermaid\ngraph TD; A-->B\n${FENCE}\n\n![the plan](plan.png) ![d](x.drawio)\n\n<img src="x"><b id="raw">bold</b>`);
    fireEvent.click(line());
    expect(screen.getByTestId("code-block")).toHaveTextContent("graph TD; A-->B");
    expect(screen.getByText(/the plan/)).toBeInTheDocument();
    expect(container.querySelector("img, svg, iframe, b")).toBeNull();
  });
});
