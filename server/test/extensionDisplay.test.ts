import assert from "node:assert/strict";
import { test } from "node:test";
import { HeldExtensionDisplay } from "../src/extensionDisplay.ts";

const status = (statusKey: string, statusText?: string) =>
  ({ type: "extension_ui_request", id: "s", method: "setStatus", statusKey, statusText }) as const;
const widget = (widgetKey: string, widgetLines?: string[], widgetPlacement?: "aboveEditor" | "belowEditor") =>
  ({ type: "extension_ui_request", id: "w", method: "setWidget", widgetKey, widgetLines, widgetPlacement }) as const;
const title = (text: string) => ({ type: "extension_ui_request", id: "t", method: "setTitle", title: text }) as const;

test("holds the last word of each status and widget, and forgets a cleared one", () => {
  const display = new HeldExtensionDisplay();
  assert.equal(display.view(), undefined);
  display.record(status("lint", "running"));
  display.record(status("lint", "done"));
  display.record(widget("jobs", ["one"]));
  display.record(widget("below", ["two"], "belowEditor"));
  display.record(title("Busy"));
  assert.deepEqual(display.view(), {
    statuses: [{ key: "lint", text: "done" }],
    widgets: [
      { key: "jobs", lines: ["one"], placement: "aboveEditor" },
      { key: "below", lines: ["two"], placement: "belowEditor" },
    ],
    title: "Busy",
  });
  display.record(status("lint"));
  display.record(widget("jobs"));
  display.record(widget("below"));
  assert.deepEqual(display.view(), { statuses: [], widgets: [], title: "Busy" });
  display.clear();
  assert.equal(display.view(), undefined);
});

test("a toast or a question is not something an extension keeps showing", () => {
  const display = new HeldExtensionDisplay();
  display.record({ type: "extension_ui_request", id: "n", method: "notify", message: "hello" });
  display.record({ type: "extension_ui_request", id: "q", method: "confirm", title: "Sure?", message: "" });
  assert.equal(display.view(), undefined);
});

test("a replacement drops what the old session showed and keeps what the new one said before it was announced", () => {
  const display = new HeldExtensionDisplay();
  display.record(status("old", "left over"));
  display.record(status("shared", "old value"));
  display.record(widget("old", ["left over"]));
  display.record(title("Old"));
  display.replacementStarted();
  display.record(status("shared", "new value"));
  display.record(widget("new", ["fresh"]));
  display.replacementDone();
  assert.deepEqual(display.view(), {
    statuses: [{ key: "shared", text: "new value" }],
    widgets: [{ key: "new", lines: ["fresh"], placement: "aboveEditor" }],
  });
});

test("a refused replacement loses nothing, and a replacement nobody announced drops nothing", () => {
  const display = new HeldExtensionDisplay();
  display.record(status("lint", "running"));
  display.replacementStarted(); // refused: the session, and what it shows, go on
  assert.deepEqual(display.view()?.statuses, [{ key: "lint", text: "running" }]);
  const other = new HeldExtensionDisplay();
  other.record(status("lint", "running"));
  other.replacementDone();
  assert.deepEqual(other.view()?.statuses, [{ key: "lint", text: "running" }]);
});
