/**
 * The optional native canvas, and the one thing every reader needs from it.
 *
 * Its own module because of a cycle: the PDF reader has to encode the bitmaps
 * pdf.js hands it, `presentationRender.ts` holds the drawing code, and it already
 * imports the PDF reader to rasterise pages. Whoever needs a canvas cannot reach it
 * through there, so it lives here, where nothing of ours is imported and nothing can
 * depend on this in a circle.
 *
 * `@napi-rs/canvas` is optional — absent from the single-file build and from installs
 * that skip optional dependencies — so every caller has an answer for `null`.
 */
import { createRequire } from "node:module";
import { requirePackage } from "@pi-outpost/office/beside.ts";

export interface NativeCanvas {
  getContext(kind: "2d"): {
    fillStyle: string;
    fillRect(x: number, y: number, w: number, h: number): void;
    drawImage(...args: unknown[]): void;
    putImageData(...args: unknown[]): void;
    createImageData(width: number, height: number): { data: Uint8ClampedArray; width: number; height: number };
  };
  encode(format: "png"): Promise<Buffer>;
  encode(format: "jpeg", quality: number): Promise<Buffer>;
}

export interface CanvasModule {
  createCanvas(width: number, height: number): NativeCanvas;
  loadImage(source: Buffer): Promise<{ width: number; height: number }>;
}

/**
 * The native canvas, or null where it is not installed (an optional dependency) and drawing
 * is to be skipped. `load` stands in for Node's require in a test.
 */
export function loadCanvas(load: (id: string) => unknown = createRequire(import.meta.url)): CanvasModule | null {
  try {
    return requirePackage("@napi-rs/canvas", load) as CanvasModule;
  } catch {
    return null;
  }
}

interface Drawing {
  canvas: (NativeCanvas & { width: number; height: number }) | null;
  context: unknown;
}

/**
 * The canvases pdf.js makes for itself while it draws a page, for a transparency or a pattern. Its own
 * factory loads `@napi-rs/canvas` from where pdf.js is, which in an executable has none near.
 */
export function canvasFactory({ createCanvas }: CanvasModule) {
  return class {
    create(width: number, height: number): Drawing {
      const canvas = createCanvas(width, height) as NonNullable<Drawing["canvas"]>;
      return { canvas, context: canvas.getContext("2d") };
    }
    reset({ canvas }: Drawing, width: number, height: number): void {
      Object.assign(canvas!, { width, height });
    }
    destroy(drawing: Drawing): void {
      Object.assign(drawing.canvas!, { width: 0, height: 0 });
      drawing.canvas = drawing.context = null;
    }
    getNoAlphaContext(canvas: NativeCanvas): unknown {
      return (canvas.getContext as (kind: "2d", options: object) => unknown)("2d", { alpha: false });
    }
  };
}
