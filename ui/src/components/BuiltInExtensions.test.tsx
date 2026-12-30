import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { BuiltInExtensionInfo } from "@pi-outpost/shared";
import { BuiltInExtensions } from "./BuiltInExtensions";
import { PiPackages } from "./PiPackages";

const statuses = (extensions: BuiltInExtensionInfo[]) => {
  render(<BuiltInExtensions extensions={extensions} />);
  return screen.getAllByTestId("built-in-extension-status").map((element) => element.textContent);
};

describe("the extensions built into the program", () => {
  // openlore: scenario=TheTwoKindsAreApart spec=built-in-extensions
  it("TheTwoKindsAreApart: each kind is under its own heading, and only the installed one can be updated or removed", () => {
    const edits = { lookup: null, change: null, projectName: "p", onLookup: vi.fn(), onCloseLookup: vi.fn(), onInstall: vi.fn(), onRemove: vi.fn(), onRestore: vi.fn() };
    render(
      <>
        <BuiltInExtensions extensions={[{ name: "inside", version: "1.0.0", state: "loaded" }]} />
        <PiPackages
          packages={[{ source: "npm:outside", name: "outside", scope: "user", installed: "2.0.0", check: { state: "newer", latest: "2.1.0" } }]}
          update={null}
          locked={false}
          onCheck={vi.fn()}
          onUpdate={vi.fn()}
          edits={edits}
        />
      </>,
    );
    const inside = screen.getByTestId("built-in-extensions");
    const outside = screen.getByTestId("pi-packages");
    expect(inside).toHaveTextContent(/Built into this program.*inside.*1\.0\.0.*change with the program/);
    expect(inside).not.toHaveTextContent("outside");
    expect(within(inside).queryAllByRole("button")).toEqual([]);
    expect(within(outside).queryByText("inside")).toBeNull();
    expect(within(outside).getByRole("button", { name: "Update" })).toBeEnabled();
    expect(within(outside).getByRole("button", { name: "Remove outside" })).toBeEnabled();
  });

  // openlore: scenario=AReplacedOneSaysByWhat spec=built-in-extensions
  it("AReplacedOneSaysByWhat: one whose package is installed names the version that runs", () => {
    expect(
      statuses([
        { name: "a", version: "1.0.0", state: "replaced", installed: "1.2.0" },
        { name: "b", state: "replaced" },
      ]),
    ).toEqual(["1.0.0, not used: the installed version, 1.2.0, runs instead", "not used: the installed copy runs instead"]);
  });

  it("one turned off, and one that did not load, say so", () => {
    expect(
      statuses([
        { name: "a", version: "1.0.0", state: "off" },
        { name: "b", version: "1.0.0", state: "failed", reason: "its files are missing" },
      ]),
    ).toEqual(["1.0.0, turned off", "1.0.0, did not load: its files are missing"]);
  });

  // openlore: scenario=NothingBuiltInShowsNothing spec=built-in-extensions
  it("NothingBuiltInShowsNothing: a program without any shows no heading", () => {
    const { container } = render(<BuiltInExtensions extensions={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
