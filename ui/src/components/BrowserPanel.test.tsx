/** The panel of the agent's browser: where an event lands on the page, and what a finger means. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { BrowserInput, BrowserView } from "@pi-outpost/shared";
import { BrowserFrames } from "../browserFrames";
import { BrowserPanel, BrowserStrip } from "./BrowserPanel";

const view = (more: Partial<BrowserView> = {}): BrowserView => ({ address: "game.html", title: "Game", holder: "agent", width: 1000, height: 700, ...more });

function show(more: Partial<BrowserView> = {}, phone = false) {
  const sent: BrowserInput[] = [];
  const frames = new BrowserFrames();
  const onGiveBack = vi.fn();
  const props = { frames, phone, onInput: (event: BrowserInput) => sent.push(event), onGiveBack, onStop: vi.fn(), onHide: vi.fn() };
  const { rerender } = render(<BrowserPanel view={view(more)} {...props} />);
  const page = screen.getByTestId("browser-screen");
  // Drawn at half its size, away from the corner.
  page.getBoundingClientRect = () => ({ left: 100, top: 50, width: 500, height: 350, right: 600, bottom: 400, x: 100, y: 50, toJSON: () => ({}) });
  page.setPointerCapture = () => {};
  return { sent, frames, page, onGiveBack, again: (next: Partial<BrowserView>) => rerender(<BrowserPanel view={view(next)} {...props} />) };
}
const finger = (clientX: number, clientY: number, pointerId = 1) => ({ pointerType: "touch", pointerId, clientX, clientY });

describe("the browser's panel", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("AClickInThePanelReachesThePage: at the place pointed at, whatever the size it is drawn at", () => {
    const { sent, page } = show();
    fireEvent.pointerDown(page, { clientX: 350, clientY: 225, button: 0 });
    fireEvent.pointerUp(page, { clientX: 350, clientY: 225, button: 0 });
    fireEvent.pointerDown(page, { clientX: 100, clientY: 50, button: 2 });
    expect(sent).toEqual([
      { kind: "mouse", type: "mousePressed", x: 500, y: 350, button: "left" },
      { kind: "mouse", type: "mouseReleased", x: 500, y: 350, button: "left" },
      { kind: "mouse", type: "mousePressed", x: 0, y: 0, button: "right" },
    ]);
  });

  it("ThePageIsSeenLive: each picture replaces the last, and the agent's pointer is where it acts", () => {
    const { frames, again } = show();
    expect(screen.queryByTestId("browser-frame")).toBeNull();
    act(() => frames.set("AAA"));
    expect(screen.getByTestId("browser-frame").getAttribute("src")).toBe("data:image/jpeg;base64,AAA");
    act(() => frames.set("BBB"));
    expect(screen.getByTestId("browser-frame").getAttribute("src")).toBe("data:image/jpeg;base64,BBB");
    again({ pointer: { x: 250, y: 350 }, action: 'Click on button "case 5"' });
    expect(screen.getByTestId("browser-pointer").style.left).toBe("25%");
    expect(screen.getByTestId("browser-pointer").style.top).toBe("50%");
    expect(screen.getByTestId("browser-status").textContent).toContain('Click on button "case 5"');
  });

  it("passes the pointer's moves and Tab only while the user has the page", () => {
    const { sent, page, again } = show();
    fireEvent.pointerMove(page, { clientX: 200, clientY: 100 });
    fireEvent.keyDown(page, { key: "Tab" });
    expect(sent).toEqual([]);
    again({ holder: "user" });
    fireEvent.pointerMove(page, { clientX: 200, clientY: 100 });
    fireEvent.keyDown(page, { key: "Tab", shiftKey: true });
    fireEvent.keyDown(page, { key: "Shift" });
    expect(sent.map((event) => event.kind)).toEqual(["mouse", "key"]);
    expect(sent[1]).toEqual({ kind: "key", key: "Tab", modifiers: 8 });
  });

  it("pastes text, not the keys that asked for it", () => {
    const { sent, page } = show({ holder: "user" });
    fireEvent.keyDown(page, { key: "v", ctrlKey: true });
    fireEvent.paste(page, { clipboardData: { getData: () => "some text" } });
    expect(sent).toEqual([{ kind: "text", text: "some text" }]);
  });

  it("gives the page back only when the user has it", () => {
    const { onGiveBack, again } = show();
    const button = screen.getByText("Give back to the agent");
    fireEvent.click(button);
    expect(onGiveBack).not.toHaveBeenCalled();
    again({ holder: "user" });
    fireEvent.click(button);
    expect(onGiveBack).toHaveBeenCalledTimes(1);
  });

  it("a finger taps to click, moves to scroll, stays for a right click, and a second one is no click", () => {
    const { sent, page } = show({}, true);
    fireEvent.pointerDown(page, finger(200, 100));
    expect(sent, "nothing before it is known what the finger does").toEqual([]);
    fireEvent.pointerUp(page, finger(202, 101));
    expect(sent.splice(0).map((event) => event.kind === "mouse" && `${event.type} ${event.button}`)).toEqual(["mousePressed left", "mouseReleased left"]);

    fireEvent.pointerDown(page, finger(200, 300));
    fireEvent.pointerMove(page, finger(200, 260));
    fireEvent.pointerUp(page, finger(200, 260));
    act(() => void vi.advanceTimersByTime(600));
    expect(sent.splice(0)).toEqual([{ kind: "wheel", x: 200, y: 420, dx: 0, dy: 80 }]);

    fireEvent.pointerDown(page, finger(200, 100));
    act(() => void vi.advanceTimersByTime(600));
    fireEvent.pointerUp(page, finger(200, 100));
    expect(sent.splice(0).map((event) => event.kind === "mouse" && event.button)).toEqual(["right", "right"]);

    fireEvent.pointerDown(page, finger(200, 100));
    fireEvent.pointerDown(page, finger(300, 100, 2));
    fireEvent.pointerUp(page, finger(300, 100, 2));
    fireEvent.pointerUp(page, finger(200, 100));
    act(() => void vi.advanceTimersByTime(600));
    expect(sent).toEqual([]);
  });

  it("turns the wheel on the page and not on the panel, in the page's pixels", () => {
    const { sent, page } = show();
    // False when the panel kept the event from scrolling it.
    expect(fireEvent.wheel(page, { clientX: 350, clientY: 225, deltaX: 0, deltaY: 30 })).toBe(false);
    fireEvent.wheel(page, { clientX: 350, clientY: 225, deltaX: 1, deltaY: 3, deltaMode: 1 });
    expect(sent).toEqual([
      { kind: "wheel", x: 500, y: 350, dx: 0, dy: 30 },
      { kind: "wheel", x: 500, y: 350, dx: 16, dy: 48 },
    ]);
  });

  it("a finger the system takes away clicks nothing, then or later, and the next one does", () => {
    const { sent, page } = show({}, true);
    fireEvent.pointerDown(page, finger(200, 100));
    fireEvent.pointerCancel(page, finger(200, 100));
    act(() => void vi.advanceTimersByTime(600));
    expect(sent).toEqual([]);
    fireEvent.pointerDown(page, finger(200, 100));
    fireEvent.pointerUp(page, finger(200, 100));
    expect(sent).toHaveLength(2);
  });

  it("keeps the user's own browser's menu off the page", () => {
    const { page } = show();
    expect(fireEvent.contextMenu(page)).toBe(false);
  });

  it("types with a phone's keyboard: each text once, a composed word when it ends, Enter and Backspace as keys", () => {
    const { sent } = show({ holder: "user" }, true);
    const keyboard = screen.getByTestId<HTMLTextAreaElement>("browser-keyboard");
    fireEvent.click(screen.getByLabelText("Type on the page"));
    expect(document.activeElement).toBe(keyboard);
    fireEvent.input(keyboard, { target: { value: "a" } });
    expect(keyboard.value, "what was sent is not sent again").toBe("");
    fireEvent.input(keyboard, { target: { value: "é" }, isComposing: true });
    expect(sent).toEqual([{ kind: "text", text: "a" }]);
    fireEvent.compositionEnd(keyboard);
    fireEvent.keyDown(keyboard, { key: "x" });
    fireEvent.keyDown(keyboard, { key: "Backspace" });
    fireEvent.keyDown(keyboard, { key: "Enter" });
    expect(sent.slice(1)).toEqual([
      { kind: "text", text: "é" },
      { kind: "key", key: "Backspace", modifiers: 0 },
      { kind: "key", key: "Enter", modifiers: 0 },
    ]);
  });

  it("stands as a line while hidden, saying who has the page", () => {
    const [onShow, onStop] = [vi.fn(), vi.fn()];
    render(<BrowserStrip view={view({ holder: "user" })} onShow={onShow} onStop={onStop} />);
    expect(screen.getByTestId("browser-strip").textContent).toContain("You have game.html open");
    fireEvent.click(screen.getByText("Show the page"));
    fireEvent.click(screen.getByText("Stop"));
    expect([onShow.mock.calls.length, onStop.mock.calls.length]).toEqual([1, 1]);
  });
});
