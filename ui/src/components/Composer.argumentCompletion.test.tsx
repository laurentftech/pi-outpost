/**
 * The composer completing an extension command's arguments (openspec slash-argument-completions):
 * what it asks for, what it lists, what picking does, and when Enter sends instead.
 *
 * A stand-in for useAgent answers each request the way the `/mcp` of pi-mcp-adapter does —
 * subcommands, then servers — and holds the latest answer, as the hook does.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { useState } from "react";
import type { ArgumentCompletion, CommandInfo } from "@pi-outpost/shared";
import { Composer } from "./Composer";
import type { ArgumentCompletions } from "../useAgent";

const COMMANDS: CommandInfo[] = [
  { name: "mcp", description: "manage MCP servers", source: "extension", completesArguments: true },
  { name: "compact", description: "compact the session", source: "extension" },
];

/** What the command answers: subcommands, then servers after `reconnect`. */
function answer(argumentPrefix: string): ArgumentCompletion[] {
  if (!argumentPrefix.includes(" ")) {
    return [
      { value: "reconnect ", label: "reconnect — Reconnect a server" },
      { value: "enable ", label: "enable — Enable a server" },
    ].filter((item) => item.value.startsWith(argumentPrefix));
  }
  const server = argumentPrefix.slice("reconnect ".length);
  return [
    { value: "reconnect github", label: "github", description: "connected" },
    { value: "reconnect docs", label: "docs", description: "needs sign-in" },
  ].filter((item) => item.label.startsWith(server));
}

function setup({ autoAnswer = true } = {}) {
  let replaceCommands: (value: CommandInfo[]) => void = () => {};
  const onSend = vi.fn();
  const asked: Array<{ name: string; argumentPrefix: string }> = [];
  let deliver: (value: ArgumentCompletions | null) => void = () => {};
  function Host() {
    const [completions, setCompletions] = useState<ArgumentCompletions | null>(null);
    const [commands, setCommands] = useState(COMMANDS);
    deliver = setCompletions;
    replaceCommands = setCommands;
    return (
      <Composer
        isStreaming={false}
        connected
        commands={commands}
        fileSearch={null}
        argumentCompletions={completions}
        onCompleteArguments={(name, argumentPrefix) => {
          asked.push({ name, argumentPrefix });
          if (autoAnswer) {
            setCompletions({ status: "loaded", requestId: String(asked.length), name, argumentPrefix, items: answer(argumentPrefix) });
          }
        }}
        onClearArgumentCompletions={() => setCompletions(null)}
        prefill={null}
        attachments={[]}
        onAttach={vi.fn()}
        onMentionPaths={vi.fn()}
        onRemoveAttachment={vi.fn()}
        onSend={onSend}
        onAbort={vi.fn()}
        onSearchFiles={vi.fn()}
        onClearFileSearch={vi.fn()}
      />
    );
  }
  render(<Host />);
  return {
    onSend,
    asked,
    deliver: (value: ArgumentCompletions | null) => act(() => deliver(value)),
    replaceCommands: (value: CommandInfo[]) => act(() => replaceCommands(value)),
  };
}

const box = () => screen.getByRole("textbox");
const listed = () => Array.from(document.querySelectorAll("[data-completion]")).map((el) => el.getAttribute("data-completion"));

function type(value: string) {
  fireEvent.change(box(), { target: { value, selectionStart: value.length } });
}

/** Past the composer's debounce. */
async function settle() {
  await act(async () => {
    vi.advanceTimersByTime(150);
  });
}

describe("Composer: completing a command's arguments", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it("McpSubcommandsAreOffered", async () => {
    const { asked } = setup();
    type("/mcp ");
    await settle();
    expect(asked).toEqual([{ name: "mcp", argumentPrefix: "" }]);
    expect(listed()).toEqual(["reconnect ", "enable "]);
    expect(screen.getByText("reconnect — Reconnect a server")).toBeInTheDocument();
    expect(screen.getByText("enable — Enable a server")).toBeInTheDocument();
  });

  it("PickingACompletionFillsTheArguments, and a value ending in a space asks for the next", async () => {
    const { onSend, asked } = setup();
    type("/mcp ");
    await settle();
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(box()).toHaveValue("/mcp reconnect ");
    await settle();
    expect(asked.at(-1)).toEqual({ name: "mcp", argumentPrefix: "reconnect " });
    expect(listed()).toEqual(["reconnect github", "reconnect docs"]);

    type("/mcp reconnect g");
    await settle();
    expect(listed()).toEqual(["reconnect github"]);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(box()).toHaveValue("/mcp reconnect github");
    expect(onSend).not.toHaveBeenCalled();

    // A click picks as Enter does.
    type("/mcp reconnect ");
    await settle();
    fireEvent.click(screen.getByText("docs"));
    expect(box()).toHaveValue("/mcp reconnect docs");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("AFinishedCompletionLetsEnterSend", async () => {
    const { onSend } = setup();
    type("/mcp reconnect github");
    await settle();
    // The command answers only what is already typed: nothing is offered, so Enter sends.
    expect(listed()).toEqual([]);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("/mcp reconnect github", undefined);
  });

  it("ALateAnswerIsDropped: an answer to earlier text is not listed", async () => {
    const { deliver } = setup({ autoAnswer: false });
    type("/mcp r");
    await settle();
    type("/mcp e");
    await settle();
    deliver({ status: "loaded", requestId: "1", name: "mcp", argumentPrefix: "r", items: answer("r") });
    expect(listed()).toEqual([]);
    deliver({ status: "loaded", requestId: "2", name: "mcp", argumentPrefix: "e", items: answer("e") });
    expect(listed()).toEqual(["enable "]);
  });

  it("asks again when the command list is replaced — another project's runtime", async () => {
    const { asked, replaceCommands } = setup();
    type("/mcp reconnect ");
    await settle();
    expect(asked).toHaveLength(1);
    replaceCommands(COMMANDS.map((command) => ({ ...command })));
    await settle();
    expect(asked).toEqual([
      { name: "mcp", argumentPrefix: "reconnect " },
      { name: "mcp", argumentPrefix: "reconnect " },
    ]);
  });

  it("asks nothing for a command that does not complete, nor for the name alone", async () => {
    const { asked } = setup();
    type("/compact now");
    await settle();
    type("/mcp");
    await settle();
    expect(asked).toEqual([]);
    expect(listed()).toEqual([]);
  });

  it("Escape holds while the arguments are typed, and lifts once the text leaves the command", async () => {
    setup();
    type("/mcp ");
    await settle();
    expect(listed()).toHaveLength(2);
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(listed()).toEqual([]);
    type("/mcp e");
    await settle();
    expect(listed()).toEqual([]);
    type("");
    type("/mcp ");
    await settle();
    expect(listed()).toHaveLength(2);
  });
});
