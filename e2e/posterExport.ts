import type { FrameLocator, Page } from "@playwright/test";

/** Exports the poster open in `editor` as a person does: the Export menu, then the format. */
export async function exportPoster(editor: FrameLocator | Page, action: "pdf" | "word" | "powerpoint" | "html"): Promise<void> {
  await editor.locator('button[data-action="export"]').click();
  await editor.getByRole("menu", { name: "Export", exact: true }).locator(`button[data-action="${action}"]`).click();
}

/** What pdf.js, a reader that is not ours, finds in a poster's PDF: its paper, title and picture. */
export async function readPosterPdf(bytes: Uint8Array): Promise<{ pages: number; width: number; height: number; title: unknown; picture: { width: number; height: number; rgb: Uint8Array } }> {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), isOffscreenCanvasSupported: false, isImageDecoderSupported: false, verbosity: 0 });
  const document = await task.promise;
  try {
    const page = await document.getPage(1);
    const [, , width, height] = page.view as [number, number, number, number];
    const operators = await page.getOperatorList();
    const at = operators.fnArray.indexOf(OPS.paintImageXObject);
    if (at < 0) throw new Error("the PDF draws no picture");
    const name = (operators.argsArray[at] as [string])[0];
    const picture = await new Promise<{ width: number; height: number; data: Uint8Array }>((resolve) => page.objs.get(name, resolve));
    if (picture.data?.length !== picture.width * picture.height * 3) throw new Error("the picture is not three bytes a pixel");
    const info = (await document.getMetadata()).info as { Title?: string };
    return { pages: document.numPages, width, height, title: info.Title, picture: { width: picture.width, height: picture.height, rgb: picture.data } };
  } finally {
    await task.destroy();
  }
}
