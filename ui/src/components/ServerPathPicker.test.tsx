import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ServerBrowseState } from "../useAgent";
import { ServerPathPicker } from "./ServerPathPicker";

const listing = (over: Partial<ServerBrowseState> = {}): ServerBrowseState => ({
  status: "loaded",
  path: "/srv/share",
  parent: "/srv",
  entries: [
    { name: "docs", path: "/srv/share/docs" },
    { name: "C:", path: "C:\\" },
  ],
  requestId: "r1",
  ...over,
});

function picker(browse: ServerBrowseState | null) {
  const props = { onBrowse: vi.fn(), onSelect: vi.fn(), onCancel: vi.fn() };
  const view = render(<ServerPathPicker label="Default project folder" browse={browse} {...props} />);
  return { ...props, ...view, field: screen.getByTestId("picker-path") as HTMLInputElement };
}

describe("ServerPathPicker", () => {
  it("walks into a subdirectory, up to the parent, and takes the one shown; a drive is spelled C:\\", () => {
    const p = picker(listing());
    expect(screen.getByText("Default project folder")).toBeInTheDocument();
    expect(screen.getByTitle("C:\\").textContent).toBe("C:\\");
    fireEvent.click(screen.getByTitle("/srv/share/docs"));
    expect(p.onBrowse).toHaveBeenLastCalledWith("/srv/share/docs");
    fireEvent.click(screen.getByText("Up"));
    expect(p.onBrowse).toHaveBeenLastCalledWith("/srv");
    fireEvent.click(screen.getByText("Use this directory"));
    expect(p.onSelect).toHaveBeenCalledWith("/srv/share");
    fireEvent.click(screen.getByText("Cancel"));
    expect(p.onCancel).toHaveBeenCalled();
  });

  it("goes to a typed path, trimmed; a blank one goes nowhere; Escape puts the field back without closing the picker", () => {
    const p = picker(listing());
    fireEvent.change(p.field, { target: { value: "  /mnt/data  " } });
    fireEvent.submit(p.field.form!);
    expect(p.onBrowse).toHaveBeenCalledWith("/mnt/data");
    fireEvent.change(p.field, { target: { value: "   " } });
    expect(screen.getByText("Go")).toBeDisabled();
    fireEvent.submit(p.field.form!);
    expect(p.onBrowse).toHaveBeenCalledTimes(1);

    // Above React's root: a key the field stops never reaches it.
    const outer = vi.fn();
    document.body.addEventListener("keydown", outer);
    fireEvent.change(p.field, { target: { value: "/half/typ" } });
    fireEvent.keyDown(p.field, { key: "a" });
    expect(p.field.value).toBe("/half/typ");
    expect(outer).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(p.field, { key: "Escape" });
    expect(p.field.value).toBe("/srv/share");
    expect(outer).toHaveBeenCalledTimes(1);
    document.body.removeEventListener("keydown", outer);
  });

  it("the field follows the directory the server answers with", () => {
    const p = picker(listing());
    p.rerender(<ServerPathPicker label="x" browse={listing({ path: "/srv/share/docs", parent: "/srv/share", entries: [] })} onBrowse={p.onBrowse} onSelect={p.onSelect} onCancel={p.onCancel} />);
    expect(p.field.value).toBe("/srv/share/docs");
    expect(screen.getByText("No subdirectories")).toBeInTheDocument();
  });

  it("nothing yet, loading, a root with no parent, and a refusal", () => {
    const p = picker(null);
    expect(p.field.value).toBe("/");
    expect(screen.getByText("Up")).toBeDisabled();
    fireEvent.click(screen.getByText("Up"));
    expect(p.onBrowse).not.toHaveBeenCalled();
    p.rerender(<ServerPathPicker label="x" browse={listing({ status: "loading", entries: [] })} onBrowse={p.onBrowse} onSelect={p.onSelect} onCancel={p.onCancel} />);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    p.rerender(<ServerPathPicker label="x" browse={listing({ status: "error", entries: [], parent: null, error: "EACCES: permission denied" })} onBrowse={p.onBrowse} onSelect={p.onSelect} onCancel={p.onCancel} />);
    expect(screen.getByRole("alert")).toHaveTextContent("EACCES: permission denied");
    expect(screen.queryByText("No subdirectories")).toBeNull();
    expect(screen.getByText("Up")).toBeDisabled();
  });
});
