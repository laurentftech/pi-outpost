import type { ChatItem } from "@pi-outpost/shared";
import { describe, expect, it } from "vitest";
import { treePath, turnFiles } from "./turnFiles";

const user: ChatItem = { kind: "user", text: "go" };
let id = 0;
const call = (toolName: string, args: unknown, extra: object = {}): ChatItem => ({ kind: "tool", toolCallId: `c${++id}`, toolName, args, output: "", ...extra });
const edit = (path: string, oldText: string, newText: string) => call("edit", { path, edits: [{ oldText, newText }] });

describe("turnFiles", () => {
  // openlore: scenario=TheFilesAreListed spec=conversation-turns
  it("TheFilesAreListed: each file once, with the lines of all its edits; a document has none to state", () => {
    const items = [user, call("read", { path: "a.md" }), edit("a.md", "x", "y\nz"), edit("./a.md", "q", ""), call("docx_create", { output_path: "out/r.docx" })];
    expect(turnFiles(items, false, "/p", "/p").get(5)).toEqual({
      files: [{ path: "a.md", outside: false, lines: { added: 3, removed: 2 } }, { path: "out/r.docx", outside: false }],
      commands: false,
    });
  });

  it("states no lines for a file written whole, before or after its edits", () => {
    const write = call("write", { path: "a.md", content: "new" });
    for (const items of [[write, edit("a.md", "n", "m")], [edit("a.md", "n", "m"), write]])
      expect(turnFiles(items, false, "/p", "/p").get(2)?.files).toEqual([{ path: "a.md", outside: false }]);
  });

  // openlore: scenario=AFailureWritesNothing spec=conversation-turns
  it("AFailureWritesNothing: a failed write, a read and a command alone give no row", () => {
    const items = [user, call("write", { path: "a", content: "" }, { isError: true }), call("read", { path: "b" }), call("bash", { command: "touch c" })];
    expect(turnFiles(items, false, "/p", "/p").size).toBe(0);
  });

  // openlore: scenario=ARunningTurnIsNotSummedUp spec=conversation-turns
  it("ARunningTurnIsNotSummedUp: the turns before it keep theirs", () => {
    const items = [user, edit("a", "1", "2"), user, edit("b", "1", "2")];
    expect([...turnFiles(items, true, "/p", "/p").keys()]).toEqual([2]);
    expect([...turnFiles(items, false, "/p", "/p").keys()]).toEqual([2, 4]);
  });

  // openlore: scenario=CommandsAreMentioned spec=conversation-turns
  it("CommandsAreMentioned: for the turn they ran in only", () => {
    const items = [user, edit("a", "1", "2"), call("bash", { command: "x" }), user, edit("b", "1", "2")];
    const turns = turnFiles(items, false, "/p", "/p");
    expect([turns.get(3)?.commands, turns.get(5)?.commands]).toEqual([true, false]);
  });
});

describe("treePath", () => {
  // openlore: scenario=AFileOutsideTheProject spec=conversation-turns
  it.each([
    ["a/b.md", "/p", "/p", "a/b.md", false],
    ["./a/../b.md", "/p", "/p", "b.md", false],
    ["/p/a.md", "/p", "/p", "a.md", false],
    ["/project2/a.md", "/p", "/p", "/project2/a.md", true],
    ["../a.md", "/p", "/p", "../a.md", true],
    ["a.md", "/p/sub", "/p", "sub/a.md", false],
    ["a.md", "/p", "/p/sub", "a.md", true],
    ["C:\\P\\x\\a.md", "c:\\p", "c:\\p", "x/a.md", false],
    ["x\\a.md", "c:\\p", "c:\\p", "x/a.md", false],
    ["/P/a.md", "/p", "/p", "/P/a.md", true],
    ["~/a.md", "/p", "/p", "~/a.md", true],
    ["/p/a.md", undefined, undefined, "/p/a.md", true],
    ["a.md", undefined, undefined, "a.md", false],
  ])("AFileOutsideTheProject: %s, from %s in %s", (named, cwd, root, path, outside) => {
    expect(treePath(named, cwd, root)).toEqual({ path, outside });
  });
});
