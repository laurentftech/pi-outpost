import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CompactionBoundary } from "./CompactionBoundary";

describe("CompactionBoundary", () => {
  it("is a folded marker that says how much was summarised, rounded, and opens on what the agent kept", () => {
    render(<CompactionBoundary item={{ kind: "compaction", summary: "We set up the repo.", tokensBefore: 48_211 }} />);
    const toggle = screen.getByRole("button", { name: /Conversation compacted here — 48k tokens summarised/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("We set up the repo.")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/What the agent kept of everything above/).parentElement).toHaveTextContent("We set up the repo.");
    fireEvent.click(toggle);
    expect(screen.queryByText("We set up the repo.")).toBeNull();
  });

  it("counts millions with one decimal and small counts as they are; no count, no figure", () => {
    const { rerender } = render(<CompactionBoundary item={{ kind: "compaction", summary: "s", tokensBefore: 1_250_000 }} />);
    expect(screen.getByRole("button")).toHaveTextContent("1.3M tokens summarised");
    rerender(<CompactionBoundary item={{ kind: "compaction", summary: "s", tokensBefore: 900 }} />);
    expect(screen.getByRole("button")).toHaveTextContent("900 tokens summarised");
    rerender(<CompactionBoundary item={{ kind: "compaction", summary: "s" }} />);
    expect(screen.getByRole("button").textContent).toBe("Conversation compacted here ▸");
  });

  it("says so when the runtime recorded no summary", () => {
    render(<CompactionBoundary item={{ kind: "compaction", summary: "" }} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("(the runtime recorded no summary)")).toBeInTheDocument();
  });
});
