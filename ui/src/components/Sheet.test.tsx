import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Sheet } from "./Sheet";

function Page() {
  const [sheet, setSheet] = useState<"first" | "second" | null>(null);
  return (
    <>
      <button onClick={() => setSheet("first")}>Open</button>
      <button>Elsewhere</button>
      {sheet === "first" && (
        <Sheet key="first" title="First" onClose={() => setSheet(null)}>
          <button onClick={() => setSheet("second")}>Next</button>
        </Sheet>
      )}
      {sheet === "second" && (
        <Sheet key="second" title="Second" onClose={() => setSheet(null)} onBack={() => setSheet("first")}>
          <button disabled>Not now</button>
          <input aria-label="Field" />
        </Sheet>
      )}
    </>
  );
}

const button = (name: string) => screen.getByRole("button", { name });
/** A click as a browser does it: the button takes the focus first. */
const press = (element: HTMLElement) => {
  element.focus();
  fireEvent.click(element);
};

describe("Sheet", () => {
  it("takes the focus, and gives it back to what opened it", () => {
    render(<Page />);
    press(button("Open"));
    expect(screen.getByRole("dialog", { name: "First" })).toHaveFocus();
    press(button("Close First"));
    expect(button("Open")).toHaveFocus();
  });

  it("gives it back to the first opener after one sheet replaced another", () => {
    render(<Page />);
    press(button("Open"));
    press(button("Next"));
    expect(screen.getByRole("dialog", { name: "Second" })).toHaveFocus();
    fireEvent.click(screen.getByTestId("sheet-backdrop"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button("Open")).toHaveFocus();
  });

  it("keeps Tab inside, both ways, past what cannot take the focus", () => {
    Object.defineProperty(HTMLElement.prototype, "getClientRects", { configurable: true, value: () => [{}] });
    try {
      render(<Page />);
      press(button("Open"));
      press(button("Next"));
      const dialog = screen.getByRole("dialog");
      screen.getByLabelText("Field").focus();
      fireEvent.keyDown(screen.getByLabelText("Field"), { key: "Tab" });
      expect(button("Back")).toHaveFocus();
      fireEvent.keyDown(button("Back"), { key: "Tab", shiftKey: true });
      expect(screen.getByLabelText("Field")).toHaveFocus();
      expect(dialog).toBeInTheDocument();
    } finally {
      delete (HTMLElement.prototype as { getClientRects?: unknown }).getClientRects;
    }
  });
});
