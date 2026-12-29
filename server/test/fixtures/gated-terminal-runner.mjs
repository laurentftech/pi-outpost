/**
 * Preloaded into a server: the check of the terminal's runner waits for a gate file, then finds no runner.
 *
 * What a slow runner does at startup, made certain on every platform: the test opens the gate once
 * the server is up, so the answer always lands after startup, never before by luck.
 */
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";

const runner = process.env.GATED_RUNNER;
const gate = process.env.GATED_RUNNER_GATE;
const { access } = fsPromises;

fsPromises.access = async (file, mode) => {
  if (file !== runner) return access(file, mode);
  for (;;) {
    try {
      await access(gate);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  return access(file, mode);
};
syncBuiltinESMExports();
