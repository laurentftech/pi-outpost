import assert from "node:assert/strict";
import { test } from "node:test";
import { TerminalManager } from "../src/terminalManager.ts";
import type { WebSocket } from "ws";

// In a file of its own, so in a process of its own: it counts every pipe the process holds, and
// terminals closed by earlier tests, still draining, would be counted at the start and not at the end.
test("a closed terminal leaves no pipe open, whether its shell was running, starting or had exited", { skip: process.platform !== "win32" && "ConPTY pipes are Windows'" }, async () => {
  const pipes = () => process.getActiveResourcesInfo().filter((name) => name === "PipeWrap").length;
  const manager = new TerminalManager();
  const socket = {} as WebSocket;
  const before = pipes();
  const node = (script: string) => ({ shell: process.execPath, shellArgs: ["-e", script] });
  let said = () => {};
  const ready = new Promise<void>((resolve) => (said = resolve));
  await manager.open(socket, "running", process.cwd(), 80, 24, () => said(), () => {}, node("console.log('up'); setInterval(() => {}, 1000)"));
  await ready;
  await manager.open(socket, "starting", process.cwd(), 80, 24, () => {}, () => {}, node("setInterval(() => {}, 1000)"));
  manager.write(socket, "starting", "typed before it was ready\r");
  await new Promise<void>((resolve) => void manager.open(socket, "exited", process.cwd(), 80, 24, () => {}, () => resolve(), node("process.exit(0)")));
  manager.closeAll();
  // node-pty drains a closed terminal for a second before it lets go of the rest
  for (const deadline = Date.now() + 15_000; pipes() > before && Date.now() < deadline; ) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(pipes(), before);
});
