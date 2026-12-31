import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ViewerErrorBoundary } from "./ViewerErrorBoundary";

function Boom(): never {
  throw new Error("render exploded");
}

describe("ViewerErrorBoundary", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // React logs the caught error itself; the test asserts behaviour, not noise.
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => consoleError.mockRestore());

  it("shows its children when nothing goes wrong", () => {
    render(
      <ViewerErrorBoundary>
        <p>the document</p>
      </ViewerErrorBoundary>,
    );

    expect(screen.getByText("the document")).toBeInTheDocument();
  });

  // openlore: scenario=AMissingPartKeepsThePage spec=conversation-turns
  it.each(["Failed to fetch dynamically imported module: http://x/a.js", "error loading dynamically imported module: http://x/a.js", "Importing a module script failed."])(
    "AMissingPartKeepsThePage: %s offers to reload, and shows the content plainly",
    (message) => {
      const Missing = (): never => {
        throw new TypeError(message);
      };
      render(
        <ViewerErrorBoundary unloaded={<pre>the text</pre>}>
          <Missing />
        </ViewerErrorBoundary>,
      );
      expect(screen.getByRole("alert")).toHaveTextContent(/was updated while this page was open/);
      expect(screen.getByRole("button", { name: "Reload the page" })).toBeInTheDocument();
      expect(screen.getByText("the text")).toBeInTheDocument();
    },
  );

  it("keeps a crash inside the pane instead of unmounting the app", () => {
    render(
      <div>
        <span>the rest of the app</span>
        <ViewerErrorBoundary label="This PDF">
          <Boom />
        </ViewerErrorBoundary>
      </div>,
    );

    expect(screen.getByText(/This PDF could not be displayed/)).toBeInTheDocument();
    expect(screen.getByText("the rest of the app")).toBeInTheDocument();
  });

  it("names the file generically when no label is given", () => {
    render(
      <ViewerErrorBoundary>
        <Boom />
      </ViewerErrorBoundary>,
    );

    expect(screen.getByText(/This file could not be displayed/)).toBeInTheDocument();
  });
});
