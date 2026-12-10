import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * The live-agent suite: a real model (Mistral Large 4) driving the real app.
 *
 * Kept apart from `playwright.config.ts` on purpose. That suite's global setup removes
 * every provider key so no test can reach a paid model by accident; this one exists to
 * reach one. Its files end in `.live.ts`, which the default `*.spec.ts` match of the main
 * suite never picks up, and each test skips itself, saying why, without MISTRAL_API_KEY.
 *
 * It checks what unit tests cannot: that the model, reading the tools' descriptions and
 * the skills, does the right thing. Not run in CI: every test is a paid call chain.
 */
export default defineConfig({
  testDir: path.join(HERE, "live"),
  testMatch: "**/*.live.ts",
  outputDir: path.join(HERE, "test-results-live"),
  workers: 1,
  fullyParallel: false,
  retries: 0,
  // A turn is a chain of model calls: reading the skill, the styles, writing, rendering.
  timeout: 600_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
