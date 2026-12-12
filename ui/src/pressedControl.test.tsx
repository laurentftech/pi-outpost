import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { useLayerOf, type LayerStack } from "./phoneLayers";
import { usePressedControl } from "./pressedControl";

const stack = { open: vi.fn(), remove: vi.fn() } as unknown as LayerStack;

function Page() {
  const [open, setOpen] = useState(false);
  usePressedControl(true);
  useLayerOf(stack, open, () => setOpen(false));
  return (
    <>
      <button onClick={() => setOpen(true)}>
        <span>Open</span>
      </button>
      <button>Other</button>
      {open && <button onClick={() => setOpen(false)}>Close</button>}
    </>
  );
}

const opener = () => screen.getByRole("button", { name: "Open" });
/** A tap as Safari does it: no focus for the button. */
const tap = (element: HTMLElement) => {
  fireEvent.pointerDown(element, { pointerType: "touch" });
  fireEvent.click(element);
};

describe("returning the focus to what opened a surface", () => {
  it("knows it from the tap, where the browser gives a tapped button no focus", () => {
    render(<Page />);
    tap(screen.getByText("Open"));
    expect(document.body).toHaveFocus();
    tap(screen.getByRole("button", { name: "Close" }));
    expect(opener()).toHaveFocus();
  });

  it("knows it from the focus when the keyboard opened it", () => {
    render(<Page />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Other" }));
    opener().focus();
    fireEvent.keyDown(opener(), { key: "Enter" });
    fireEvent.click(opener());
    screen.getByRole("button", { name: "Close" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(opener()).toHaveFocus();
  });

  it("leaves the focus where something else has put it", () => {
    render(<Page />);
    tap(opener());
    screen.getByRole("button", { name: "Other" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Other" })).toHaveFocus();
  });
});
