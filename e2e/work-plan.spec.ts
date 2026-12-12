import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

async function prompt(page: import("@playwright/test").Page, text: string) {
  const composer = page.getByRole("textbox", { name: /message pi/i });
  await expect(composer).toBeEnabled();
  await composer.fill(text);
  await composer.press("Enter");
}

test("agent-owned Work Plan survives reload, switches with sessions, and isolates a fork", async ({ page }) => {
  await page.goto(process.env.PI_E2E_PLANS_URL!);
  await expect(page.getByTitle("connected")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Work Plan" })).toHaveCount(0);

  // The scripted offline agent executes the real work_plan wire contract and
  // persists the same sidecar the extension writes in production.
  await prompt(page, "Create a plan for this release");
  const panel = page.getByRole("complementary", { name: "Work Plan" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Release plan" })).toBeVisible();
  await expect(panel.getByLabel("In progress")).toBeVisible();

  await panel.getByRole("button", { name: "Close Work Plan" }).click();
  const collapsedPlan = page.getByRole("button", { name: /^Plan,/ });
  await collapsedPlan.hover();
  const preview = page.getByRole("tooltip");
  await expect(preview).toBeVisible();
  await expect(preview.getByText("Publish release")).toBeVisible();
  await preview.hover();
  await expect(preview).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await collapsedPlan.hover();
  await expect(preview).toBeVisible();
  await collapsedPlan.click();
  await expect(panel).toBeVisible();

  await panel.getByRole("treeitem", { name: /Publish release/ }).click();
  await panel.getByRole("button", { name: "Release notes" }).click();
  await expect(page.getByRole("button", { name: "Close file viewer" })).toBeVisible();
  await page.getByRole("button", { name: "Close file viewer" }).click();

  await prompt(page, "Mark the release task done");
  await expect(panel.getByLabel("Done")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Work Plan" }).getByLabel("Done")).toBeVisible();

  await page.getByRole("button", { name: "Sessions" }).click();
  await page.getByRole("button", { name: /Other work/ }).click();
  await expect(page.getByRole("heading", { name: "Other plan" })).toBeVisible();
  await expect(page.getByRole("treeitem", { name: "Wait" })).toBeVisible();

  await page.getByRole("button", { name: "Sessions" }).click();
  await page.getByRole("button", { name: /Release source/ }).click();
  await expect(page.getByRole("heading", { name: "Release plan" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Work Plan" }).getByLabel("Done")).toBeVisible();

  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Go back to an earlier point" }).click();
  await page.getByRole("button", { name: /fork/i }).last().click();
  // The fork has landed once its message is back in the composer. The plan's heading says
  // nothing: the source session shows the same one, so a prompt sent on it alone can reach
  // the agent before the fork, whose copy of the source plan then overwrites the reopening.
  await expect(page.getByRole("textbox", { name: /message pi/i })).toHaveValue("Ship the release");
  await expect(page.getByRole("heading", { name: "Release plan" })).toBeVisible();

  await prompt(page, "Reopen the task only in this fork");
  await expect(page.getByRole("complementary", { name: "Work Plan" }).getByLabel("In progress")).toBeVisible();

  const source = JSON.parse(await readFile(`${process.env.PI_E2E_PLAN_SOURCE}.work-plan.json`, "utf8"));
  const fork = JSON.parse(await readFile(`${process.env.PI_E2E_PLAN_FORK}.work-plan.json`, "utf8"));
  expect(source.tasks[0].status).toBe("done");
  expect(fork.tasks[0].status).toBe("in_progress");
});

test("a phone-width screen keeps the Work Plan off the conversation, and a wider one brings it back", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 640, height: 800 });
  await page.goto(process.env.PI_E2E_PLANS_URL!);
  await expect(page.getByTitle("connected")).toBeVisible();
  await prompt(page, "Create a plan for this release");

  const bar = page.getByRole("navigation", { name: "Primary" });
  const plan = bar.getByRole("button", { name: /^Plan/ });
  const panel = page.getByRole("complementary", { name: "Work Plan" });
  await expect(plan).toContainText(/\d\/\d/);
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("main").getByText("Create a plan for this release", { exact: true })).toBeVisible();

  await plan.click();
  await expect(panel).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(bar).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.setViewportSize({ width: 640, height: 800 });
  await expect(bar).toBeVisible();
  await expect(panel).toHaveCount(0);
  if (testInfo.project.name === "chromium") await page.screenshot({ path: testInfo.outputPath("workplan-narrow-compact.png"), fullPage: true });

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(panel).toBeVisible();
});

// openlore: scenario="Reach the plan behind an open file" spec=work-plan
test("Reach the plan behind an open file: the header's button brings the conversation and its panel forward", async ({ page }) => {
  await page.goto(process.env.PI_E2E_PLANS_URL!);
  await expect(page.getByTitle("connected")).toBeVisible();
  await prompt(page, "Create a plan for this release");
  const panel = page.getByRole("complementary", { name: "Work Plan" });
  const button = page.getByRole("button", { name: /^Plan,/ });
  await expect(panel).toBeVisible();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await panel.getByRole("treeitem", { name: /Publish release/ }).click();
  await panel.getByRole("button", { name: "Release notes" }).click();
  const edit = page.getByRole("button", { name: "✎ edit" });
  await expect(edit).toBeVisible();
  // Covered by the file, the panel is not what the button says is open.
  await expect(button).toHaveAttribute("aria-pressed", "false");

  await button.click();
  await expect(edit).toBeHidden();
  const back = page.getByRole("button", { name: /^← back to / });
  const forget = page.getByRole("button", { name: "Close the file and stay in the conversation" });
  await expect(back).toBeVisible();
  await expect(panel).toBeVisible();
  await expect(button).toHaveAttribute("aria-pressed", "true");

  // The panel lies over the conversation, below the strip that leads back to the file.
  const strip = (await forget.locator("xpath=..").boundingBox())!;
  expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(strip.y + strip.height - 1);

  await button.click();
  await expect(panel).toHaveCount(0);
  await forget.dblclick();
  await expect(back).toHaveCount(0);
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: /message pi/i })).toBeVisible();
});
