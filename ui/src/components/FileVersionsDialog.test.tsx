import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileVersion } from "@pi-outpost/shared";
import { FileIoError, type FileVersionList, type FileVersionsIo } from "../fileIo";
import { FileVersionsDialog } from "./FileVersionsDialog";

const version = (id: string, more: Partial<FileVersion> = {}): FileVersion => ({ id, keptAt: Date.UTC(2026, 11, 31, 10), size: 2048, cause: "agent", tool: "write", ...more });
const listOf = (versions: FileVersion[], more: Partial<FileVersionList> = {}): FileVersionList => ({ path: "a.txt", versions, mtimeMs: 5, writable: true, enabled: true, ...more });

function show(list: FileVersionList, io: Partial<FileVersionsIo> = {}) {
  const full: FileVersionsIo = {
    list: vi.fn(async () => list),
    compare: vi.fn(async () => ({ version: "old line", current: "new line" })),
    restore: vi.fn(async () => list),
    erase: vi.fn(async () => listOf([])),
    ...io,
  };
  const onClose = vi.fn();
  render(<FileVersionsDialog path="a.txt" io={full} downloadUrl={(id) => `/files/version?id=${id}`} onClose={onClose} />);
  return { io: full, onClose };
}
const button = (name: string) => screen.findByRole("button", { name });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FileVersionsDialog", () => {
  it("says what changed the file next, for each cause, with its size", async () => {
    show(listOf([version("1"), version("2", { cause: "command", tool: "bash" }), version("3", { cause: "user", tool: undefined }), version("4", { cause: "restore", tool: undefined }), version("5", { cause: "other", tool: undefined })]));
    const items = await screen.findAllByRole("listitem");
    const said = ["before the agent changed it (write)", "before the agent ran a command (bash)", "before you saved it", "before a version was restored", "before it was changed outside pi-outpost"];
    said.forEach((text, i) => expect(items[i]!.textContent).toContain(`${text} · 2 KB`));
  });

  it("ATooLargeFileIsExplained: listed, with nothing to open or restore", async () => {
    show(listOf([version("1", { missing: "too-large" })]));
    expect(await screen.findByText("Too large to be kept.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Download" })).toBeNull();
  });

  it("RestoringNeedsWriteAccess: compared and downloaded, restoring not offered", async () => {
    show(listOf([version("1")], { writable: false }));
    expect((await screen.findByRole("link", { name: "Download" })).getAttribute("href")).toBe("/files/version?id=1");
    expect(await button("Compare")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  });

  it("CompareAndRestore: the two texts side by side, then the restore with the listed time", async () => {
    const { io } = show(listOf([version("1")]));
    fireEvent.click(await button("Compare"));
    const comparison = await screen.findByTestId("version-comparison");
    expect(comparison.textContent).toContain("old line");
    expect(comparison.textContent).toContain("new line");
    fireEvent.click(await button("Restore"));
    expect((await screen.findByRole("status")).textContent).toMatch(/^Restored\./);
    expect(io.restore).toHaveBeenCalledExactlyOnceWith("a.txt", "1", 5, false);
  });

  it("AConcurrentChangeIsNotOverwritten: refused, said, and done only when confirmed", async () => {
    const restore = vi.fn(async (_path: string, _id: string, _mtime: number | null, force: boolean) => {
      if (!force) throw new FileIoError("changed", "conflict");
      return listOf([version("1")]);
    });
    show(listOf([version("1")]), { restore });
    fireEvent.click(await button("Restore"));
    expect((await screen.findByRole("alert")).textContent).toContain("The file changed since this list was shown.");
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(await button("Restore anyway"));
    await screen.findByRole("status");
    expect(restore.mock.calls.map((call) => call[3])).toEqual([false, true]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why a request failed, and can be tried again", async () => {
    const compare = vi.fn<FileVersionsIo["compare"]>().mockRejectedValueOnce(new FileIoError("Not a text file: download it", "binary")).mockResolvedValue({ version: "a", current: null });
    show(listOf([version("1")]), { compare });
    fireEvent.click(await button("Compare"));
    expect((await screen.findByRole("alert")).textContent).toBe("Not a text file: download it");
    fireEvent.click(await button("Compare"));
    expect(await screen.findByText("The file no longer exists")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("EraseAndTurnOff: erased once confirmed only; an empty list says whether versions are kept", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    const { io } = show(listOf([version("1")]));
    fireEvent.click(await button("Erase all…"));
    expect(io.erase).not.toHaveBeenCalled();
    fireEvent.click(await button("Erase all…"));
    expect(await screen.findByText(/No earlier content is kept/)).toBeTruthy();
    expect(confirm).toHaveBeenCalledTimes(2);
    cleanup();
    show(listOf([], { enabled: false }));
    expect(await screen.findByText(/keeps no versions/)).toBeTruthy();
  });

  it("takes Escape before what is behind it, wherever the focus is", async () => {
    const behind = vi.fn();
    document.addEventListener("keydown", behind);
    const { onClose } = show(listOf([version("1")]));
    await button("Restore");
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    document.removeEventListener("keydown", behind);
    expect(onClose).toHaveBeenCalledOnce();
    expect(behind).not.toHaveBeenCalled();
  });

  it("closes on Escape, and an answer that comes after changes nothing", async () => {
    let answer!: (list: FileVersionList) => void;
    const { onClose } = show(listOf([]), { list: () => new Promise((resolve) => (answer = resolve)) });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
    cleanup();
    await act(async () => answer(listOf([version("1")])));
    expect(screen.queryByTestId("file-versions")).toBeNull();
  });
});
