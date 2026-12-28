/**
 * The native canvas is an optional dependency: where it is missing, drawing is skipped
 * rather than the server failing to start.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { canvasFactory, loadCanvas } from "../src/canvas.ts";
import { rasterizePdf } from "../src/presentationRender.ts";
import { transparentPdf } from "./fixtures/transparent-pdf.mjs";

test("where @napi-rs/canvas cannot be loaded, there is no canvas rather than an error", () => {
  const asked: string[] = [];
  const canvas = loadCanvas((id) => {
    asked.push(id);
    throw Object.assign(new Error(`Cannot find module '${id}'`), { code: "MODULE_NOT_FOUND" });
  });
  assert.equal(canvas, null);
  assert.deepEqual(asked, ["@napi-rs/canvas"]);
});

test("where it is installed, the module is the one Node loads", () => {
  const canvas = loadCanvas();
  assert.ok(canvas, "@napi-rs/canvas is installed in this repository");
  assert.equal(typeof canvas.createCanvas, "function");
});

test("a transparency is drawn, on a canvas of the factory's", async () => {
  const module = loadCanvas();
  assert.ok(module);
  const [page] = (await rasterizePdf(transparentPdf(), [1], 100))!.images;
  const canvas = module.createCanvas(100, 100);
  const context = canvas.getContext("2d") as unknown as { drawImage(image: unknown, x: number, y: number): void; getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } };
  context.drawImage(await module.loadImage(page!.png), 0, 0);
  const [middle, corner] = [context.getImageData(50, 50, 1, 1).data[0]!, context.getImageData(5, 5, 1, 1).data[0]!];
  assert.ok(middle > 100 && middle < 155, `half black over white is grey, not ${middle}`);
  assert.equal(corner, 255);

  const Factory = canvasFactory(module);
  const factory = new Factory();
  const drawing = factory.create(4, 5);
  factory.reset(drawing, 7, 8);
  assert.deepEqual([drawing.canvas!.width, drawing.canvas!.height], [7, 8]);
  assert.ok(factory.getNoAlphaContext(drawing.canvas!));
  factory.destroy(drawing);
  assert.equal(drawing.canvas, null);
});
