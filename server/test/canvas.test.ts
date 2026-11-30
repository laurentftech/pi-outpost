/**
 * The native canvas is an optional dependency: where it is missing, drawing is skipped
 * rather than the server failing to start.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCanvas } from "../src/canvas.ts";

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
