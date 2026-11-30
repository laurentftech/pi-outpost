import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pageOf } from "@pi-outpost/posters/format";
import { PosterBlock } from "./PosterBlock";

const poster = pageOf("Spring fair", { html: "<h1>Spring fair</h1>", css: "h1 { color: teal; }", format: "slide-16:9" });

/** A fetch answering each call with the next response; the URLs asked are kept. */
function stubFetch(...responses: (() => Response | Promise<Response>)[]) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (asked.push(url), responses.shift()!())));
  return asked;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("PosterBlock", () => {
  it("loads the file through /files/raw and shows it in a script-less frame, scaled to the reply's width and to max-h-96", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1280);
    let resized: (() => void) | undefined;
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const asked = stubFetch(() => new Response(poster));
    const { unmount } = render(<PosterBlock path="out/fair.poster.html" serverUrl="https://s.example" token="tk" workspace="proj" />);
    expect(screen.getByTestId("poster-block-loading")).toBeInTheDocument();
    const frame = await screen.findByTitle("Spring fair");
    expect(asked[0]).toContain("/files/raw?");
    expect(asked[0]).toContain("token=tk");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame.getAttribute("srcdoc")).toContain("<h1>Spring fair</h1>");
    // 1280×720 in a reply 1280 wide: max-h-96 (384 / 720) binds, not the width.
    const wrap = screen.getByTestId("poster-block-reply");
    await waitFor(() => expect(wrap.style.height).toBe("384px"));
    expect(wrap).toHaveAttribute("data-poster-path", "out/fair.poster.html");
    // Narrower: the width binds.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(320);
    act(() => resized!());
    expect(wrap.style.height).toBe("180px");
    expect(frame.style.transform).toBe("scale(0.25)");
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it("a file the server refuses, or one that is not a poster, offers to open it in the viewer", async () => {
    stubFetch(() => new Response("gone", { status: 404 }));
    const onOpenFile = vi.fn();
    const { rerender } = render(<PosterBlock path="a.poster.html" serverUrl="" token={null} onOpenFile={onOpenFile} />);
    const failed = await screen.findByTestId("poster-block-failed");
    fireEvent.click(failed.querySelector("a")!);
    expect(onOpenFile).toHaveBeenCalledWith("a.poster.html");

    stubFetch(() => new Response("<html>not a poster</html>"));
    rerender(<PosterBlock path="b.poster.html" serverUrl="" token={null} />);
    await waitFor(() => expect(screen.getByTestId("poster-block-failed")).toHaveTextContent("open b.poster.html in the viewer"));
    // No handler: the link does nothing, and does not navigate.
    fireEvent.click(screen.getByTestId("poster-block-failed").querySelector("a")!);
  });

  it("an answer for a path the block no longer shows is dropped", async () => {
    let late!: (response: Response) => void;
    stubFetch(
      () => new Promise<Response>((resolve) => (late = resolve)),
      () => new Response("nope", { status: 500 }),
    );
    const { rerender } = render(<PosterBlock path="first.poster.html" serverUrl="" token={null} />);
    rerender(<PosterBlock path="second.poster.html" serverUrl="" token={null} />);
    await screen.findByTestId("poster-block-failed");
    await act(async () => late(new Response(poster)));
    expect(screen.queryByTitle("Spring fair")).toBeNull();
    expect(screen.getByTestId("poster-block-failed")).toHaveTextContent("second.poster.html");
  });
});
