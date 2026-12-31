import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatItem } from "@pi-outpost/shared";
import { ConversationMap, mapMarks, type MapMark } from "./ConversationMap";

/** A scroller with the geometry jsdom lacks: each mark's message starts at its `tops` entry. */
function conversation(tops: number[], { height = 600, scrollHeight = 4000, margin = 200 } = {}) {
  const scroller = document.createElement("main");
  const text = scroller.appendChild(document.createElement("div"));
  let scrollTop = 0;
  const geometry = { height, scrollHeight, margin };
  const rect = (values: Partial<DOMRect>) => () => values as DOMRect;
  scroller.getBoundingClientRect = rect({ top: 100, left: 0 });
  Object.defineProperty(scroller, "clientHeight", { get: () => geometry.height });
  Object.defineProperty(scroller, "scrollHeight", { get: () => geometry.scrollHeight });
  text.getBoundingClientRect = () => ({ left: geometry.margin }) as DOMRect;
  tops.forEach((top, i) => {
    const item = text.appendChild(document.createElement("div"));
    item.dataset.itemIndex = String(i * 2);
    item.getBoundingClientRect = () => ({ top: 100 + top - scrollTop }) as DOMRect;
  });
  const marks: MapMark[] = tops.map((_, i) => ({ index: i * 2, title: `question ${i}` }));
  return {
    scroller,
    marks,
    geometry,
    scrollTo: (top: number) => {
      scrollTop = top;
      act(() => void scroller.dispatchEvent(new Event("scroll")));
    },
  };
}

const map = () => screen.queryByTestId("conversation-map");
const highlighted = () => screen.getAllByRole("button").filter((button) => button.getAttribute("aria-current")).map((button) => button.getAttribute("aria-label"));

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => (run(0), 0));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(made: ReturnType<typeof conversation>, more: Partial<Parameters<typeof ConversationMap>[0]> = {}) {
  const onJump = vi.fn();
  const onLoadOlder = vi.fn();
  const view = render(<ConversationMap marks={made.marks} scroller={made.scroller} onJump={onJump} onLoadOlder={onLoadOlder} {...more} />);
  return { onJump, onLoadOlder, ...view };
}

describe("ConversationMap", () => {
  it("OneMarkPerMessage: the user's messages only, by their place in the conversation", () => {
    const items = [
      { kind: "user", text: "first\n  question" },
      { kind: "assistant", blocks: [] },
      { kind: "tool", toolCallId: "t" },
      { kind: "user", text: "", images: [{}] },
      { kind: "user", text: "x".repeat(1000) },
    ] as unknown as ChatItem[];
    const marks = mapMarks(items);
    expect(marks.map(({ index }) => index)).toEqual([0, 3, 4]);
    expect(marks[0]!.title).toBe("first question");
    expect(marks[1]!.title).toBe("Picture");
    expect(marks[2]!.title).toHaveLength(240);
  });

  it("TheExchangesOnScreenAreHighlighted: they follow the scroll, an exchange longer than the screen included", () => {
    const made = conversation([0, 300, 1000, 3000]);
    show(made);
    expect(highlighted()).toEqual(["question 0", "question 1"]);
    made.scrollTo(1500);
    expect(highlighted()).toEqual(["question 2"]);
    made.scrollTo(2984);
    expect(highlighted()).toEqual(["question 3"]);
    made.scrollTo(2500);
    expect(highlighted()).toEqual(["question 2", "question 3"]);
  });

  it("NothingToNavigate: one message, or a conversation that fits on screen", () => {
    show(conversation([0]));
    expect(map()).toBeNull();
    cleanup();
    show(conversation([0, 100], { scrollHeight: 600 }));
    expect(map()).toBeNull();
  });

  it("NoRoomNoMap: absent in a narrow margin, back when it widens", () => {
    const made = conversation([0, 1000], { margin: 0 });
    show(made);
    expect(map()).toBeNull();
    made.geometry.margin = 200;
    made.scrollTo(1);
    expect(map()).not.toBeNull();
  });

  it("APreviewOfTheMessage: shown beside the pointed mark, gone with the pointer", () => {
    show(conversation([0, 1000]));
    fireEvent.mouseEnter(screen.getByRole("button", { name: "question 1" }));
    expect(screen.getByTestId("conversation-map-preview").textContent).toBe("question 1");
    fireEvent.mouseLeave(map()!);
    expect(screen.queryByTestId("conversation-map-preview")).toBeNull();
  });

  it("a preview does not outlive the conversation it was about", () => {
    const made = conversation([0, 1000]);
    const { rerender, onJump, onLoadOlder } = show(made);
    fireEvent.mouseEnter(screen.getByRole("button", { name: "question 1" }));
    rerender(<ConversationMap marks={made.marks.map(({ index }) => ({ index, title: `other ${index}` }))} scroller={made.scroller} onJump={onJump} onLoadOlder={onLoadOlder} />);
    expect(screen.queryByTestId("conversation-map-preview")).toBeNull();
  });

  it("KeyboardOnTheMap: one Tab stop, arrows, Home and End between the marks", () => {
    const made = conversation([0, 1000, 2000]);
    const { onJump } = show(made);
    made.scrollTo(1000);
    const button = (i: number) => screen.getByRole("button", { name: `question ${i}` });
    const stops = () => screen.getAllByRole("button").filter((each) => each.tabIndex === 0);
    expect(stops()).toEqual([button(1)]);
    act(() => button(1).focus());
    for (const [key, at] of [["ArrowDown", 2], ["ArrowDown", 2], ["Home", 0], ["ArrowUp", 0], ["End", 2]] as const) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(document.activeElement, key).toBe(button(at));
      expect(stops()).toEqual([button(at)]);
    }
    fireEvent.click(document.activeElement!);
    expect(onJump).toHaveBeenCalledExactlyOnceWith(4);
  });

  it("EarlierMessagesAreLoadedFromTheMap: said above the first mark, loaded once at a time", () => {
    const made = conversation([0, 1000]);
    const { onLoadOlder, rerender, onJump } = show(made, { older: { remaining: 120, loading: false } });
    const [first] = screen.getAllByRole("button");
    expect(first!.getAttribute("aria-label")).toMatch(/^Load earlier messages \(120 not loaded\)/);
    fireEvent.click(first!);
    rerender(<ConversationMap marks={made.marks} scroller={made.scroller} older={{ remaining: 120, loading: true }} onJump={onJump} onLoadOlder={onLoadOlder} />);
    fireEvent.click(screen.getAllByRole("button")[0]!);
    expect(onLoadOlder).toHaveBeenCalledOnce();
    rerender(<ConversationMap marks={made.marks} scroller={made.scroller} older={{ remaining: 0, loading: false }} onJump={onJump} onLoadOlder={onLoadOlder} />);
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });
});
