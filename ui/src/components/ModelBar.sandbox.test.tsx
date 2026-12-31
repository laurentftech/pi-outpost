import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ConfinementVerdict, SandboxRulesState } from "@pi-outpost/shared";
import { ModelBar } from "./ModelBar";
import type { SessionUsage } from "../util/sessionUsage";

const NOTHING: SessionUsage = { cost: 0, unpriced: 0, turns: 0, recorded: {}, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 };
const VERIFIED: ConfinementVerdict = { state: "verified", runner: "landstrip", checkedAt: "2026-11-30T10:00:00Z", refused: [], notChecked: [] };
const UNAVAILABLE: ConfinementVerdict = { state: "unavailable", runner: "mxc", reason: "MXC is not installed" };
const RULES: SandboxRulesState = { enabled: true, files: "reported", rules: [], refusals: [] };

type Props = React.ComponentProps<typeof ModelBar>;
function bar(overrides: Partial<Props> = {}) {
  const props: Props = {
    model: "anthropic/claude-opus-5",
    models: [{ provider: "anthropic", id: "claude-opus-5", name: "Claude Opus 5", reasoning: true }],
    thinkingLevel: "off",
    modelSupportsReasoning: false,
    isStreaming: false,
    contextUsage: null,
    sessionUsage: NOTHING,
    isCompacting: false,
    onSetModel: vi.fn(),
    onSetThinking: vi.fn(),
    onCompact: vi.fn(),
    ...overrides,
  };
  const view = render(<ModelBar {...props} />);
  return { props, ...view, again: (more: Partial<Props>) => view.rerender(<ModelBar {...props} {...more} />) };
}

const outside = () => act(() => void document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true })));

describe("the shell's lock in the model bar", () => {
  it("opens the rules panel and asks for the rules once, again only when they are dropped while it is open", () => {
    const onGetSandboxRules = vi.fn();
    const b = bar({ shellConfinement: VERIFIED, onGetSandboxRules, sandboxRules: null });
    const toggle = screen.getByTestId("sandbox-rules-toggle");
    expect(toggle).toHaveAccessibleName("Sandbox rules and refusals");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(onGetSandboxRules).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sandbox-rules-panel")).toHaveAttribute("data-loading", "true");

    b.again({ shellConfinement: VERIFIED, onGetSandboxRules, sandboxRules: RULES });
    expect(screen.getByTestId("sandbox-rules-panel")).not.toHaveAttribute("data-loading");
    expect(onGetSandboxRules).toHaveBeenCalledTimes(1);
    // Another project switched in under the open panel: its rules are asked for.
    b.again({ shellConfinement: VERIFIED, onGetSandboxRules, sandboxRules: null });
    expect(onGetSandboxRules).toHaveBeenCalledTimes(2);
  });

  it("closes on a press outside it and on Escape, not on a press inside or another key", () => {
    bar({ shellConfinement: VERIFIED, onGetSandboxRules: vi.fn(), sandboxRules: RULES, sandboxRuleError: "could not save the rule" });
    const toggle = screen.getByTestId("sandbox-rules-toggle");
    fireEvent.click(toggle);
    expect(screen.getByTestId("sandbox-rules-error")).toHaveTextContent("could not save the rule");
    act(() => void screen.getByTestId("sandbox-rules-panel").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true })));
    fireEvent.keyDown(document, { key: "Enter" });
    expect(screen.getByTestId("sandbox-rules-panel")).toBeInTheDocument();
    outside();
    expect(screen.queryByTestId("sandbox-rules-panel")).toBeNull();
    fireEvent.click(toggle);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("sandbox-rules-panel")).toBeNull();
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(screen.queryByTestId("sandbox-rules-panel")).toBeNull();
  });

  it("a shell that cannot be confined opens the notice saying why, with or without the rules", () => {
    const onShellUnavailable = vi.fn();
    const b = bar({ shellConfinement: UNAVAILABLE, onShellUnavailable, onGetSandboxRules: vi.fn() });
    fireEvent.click(screen.getByRole("button", { name: "Why the agent has no shell" }));
    expect(onShellUnavailable).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("sandbox-rules-panel")).toBeNull();
    b.again({ shellConfinement: UNAVAILABLE, onShellUnavailable, onGetSandboxRules: undefined });
    fireEvent.click(screen.getByRole("button", { name: "Why the agent has no shell" }));
    expect(onShellUnavailable).toHaveBeenCalledTimes(2);
  });

  it("without the rules, the lock is a plain indicator", () => {
    bar({ shellConfinement: VERIFIED });
    expect(screen.queryByTestId("sandbox-rules-toggle")).toBeNull();
    expect(screen.queryByRole("button", { name: "Why the agent has no shell" })).toBeNull();
  });
});

describe("the model bar's figures", () => {
  it("colours the context ring by how full it is, and says when it is compacting", () => {
    // The ring's second circle is the filled arc, drawn only for a measured context.
    const ring = () => screen.getByTitle(/tokens — click to compact|compact the conversation/).querySelectorAll("circle")[1]?.getAttribute("class");
    const b = bar({ contextUsage: { tokens: 10_000, contextWindow: 100_000, percent: 10 } });
    expect(ring()).toContain("text-emerald-500");
    b.again({ contextUsage: { tokens: 70_000, contextWindow: 100_000, percent: 70 } });
    expect(ring()).toContain("text-amber-500");
    b.again({ contextUsage: { tokens: 90_000, contextWindow: 100_000, percent: 90 } });
    expect(ring()).toContain("text-red-500");
    b.again({ contextUsage: { tokens: null, contextWindow: 100_000, percent: null }, isCompacting: true });
    expect(ring()).toBeUndefined();
    expect(screen.getByText("compacting…")).toBeInTheDocument();
  });

  it("shows the figure as pressed while the analysis is open", () => {
    bar({ sessionUsage: { ...NOTHING, turns: 1, totalTokens: 1_000 }, analysisOpen: true, onToggleAnalysis: vi.fn() });
    expect(screen.getByRole("button", { name: /1k tok/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("an unlisted model is named by the bar and is not offered in its list", () => {
    const b = bar({ model: "local/llama" });
    fireEvent.click(screen.getByRole("button", { name: "Model: local/llama" }));
    expect(screen.queryByRole("gridcell", { name: "local/llama" })).toBeNull();
    expect(b.props.onSetModel).not.toHaveBeenCalled();
  });
});

describe("the thinking popover", () => {
  it("closes on a press outside it", () => {
    bar({ modelSupportsReasoning: true, thinkingLevel: "high" });
    fireEvent.click(screen.getByTitle("thinking level"));
    expect(screen.getByLabelText("Thinking level")).toBeInTheDocument();
    act(() => void screen.getByLabelText("Thinking level").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true })));
    fireEvent.keyDown(document, { key: "a" });
    expect(screen.getByLabelText("Thinking level")).toBeInTheDocument();
    outside();
    expect(screen.queryByLabelText("Thinking level")).toBeNull();
  });
});
