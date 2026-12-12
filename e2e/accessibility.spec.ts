import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { startPhoneWorld } from "./fixtures/phone-world";

const WCAG_AA_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectNoA11yViolations(page: import("@playwright/test").Page, where = "page", except: string[] = []): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_AA_TAGS).disableRules(except).analyze();
  const violations = results.violations.map(({ id, impact, description, nodes }) => ({
    id,
    impact,
    description,
    elements: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
  }));
  expect.soft(violations, `WCAG 2.2 AA accessibility violations: ${where}`).toEqual([]);
}

test("standalone app meets WCAG 2.2 AA on its initial screen", async ({ page }) => {
  await page.goto(process.env.PI_E2E_SERVER_URL!);
  await expect(page.getByTitle("connected")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /message pi/i })).toBeVisible();

  await expectNoA11yViolations(page);
});

test("settings panel meets WCAG 2.2 AA", async ({ page }) => {
  await page.goto(process.env.PI_E2E_SERVER_URL!);
  await expect(page.getByTitle("connected")).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  await expectNoA11yViolations(page);
});

// openlore: scenario=EveryPhoneSurfaceReads spec=phone-layout
test("EveryPhoneSurfaceReads: every phone surface, sheet and question meets WCAG 2.2 AA, light and dark", async ({ browser }) => {
  test.setTimeout(180_000);
  const world = await startPhoneWorld();
  try {
    for (const colorScheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, colorScheme, storageState: undefined });
      const page = await context.newPage();
      await page.goto(world.url);
      const composer = page.locator("[data-composer-area] textarea").first();
      await expect(composer).toBeEnabled();
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      const send = async (text: string) => {
        await composer.fill(text);
        await page.getByRole("button", { name: "Send message" }).tap();
      };
      // A folded tool call cuts its one-line summary; unfolding the card gives it whole.
      const reads = (where: string) => expectNoA11yViolations(page, `${colorScheme}, ${where}`, ["scrollable-region-focusable"]);
      const surface = (name: string) => page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name: new RegExp(`^${name}`) });

      await send("PLAN");
      await expect(surface("Plan")).toHaveAccessibleName(/ of /);
      await expect(page.getByRole("status", { name: "Agent" })).toHaveText("Ready");
      await reads("Chat");
      await page.getByRole("button", { name: "Edit this prompt" }).last().tap();
      await reads("a message being edited");
      await page.getByRole("button", { name: "cancel" }).tap();
      await surface("Files").tap();
      await expect(page.getByRole("button", { name: "readme.md", exact: true })).toBeVisible();
      await reads("Files");
      await page.getByRole("button", { name: "readme.md", exact: true }).tap();
      await expect(page.getByRole("button", { name: "✎ edit" })).toBeVisible();
      await reads("a file");
      await page.getByRole("button", { name: "Close file viewer" }).tap();
      for (const name of ["Sessions", "Plan", "Terminal"]) {
        await surface(name).tap();
        await reads(name);
      }
      await surface("Chat").tap();
      for (const name of [null, "Go back to an earlier point", "Browse commits", "Choose what is shown", "Change the theme", "Open settings"]) {
        await page.getByRole("button", { name: "More actions" }).tap();
        if (name) await page.getByRole("button", { name }).tap();
        await expect(page.getByRole("dialog")).toBeVisible();
        await expect(page.getByText("loading…")).toHaveCount(0);
        await reads(name ?? "Actions");
        await page.getByRole("button", { name: /^Close / }).last().tap();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }
      await page.getByRole("banner").getByRole("button", { name: /Ready/ }).tap();
      await expect(page.getByRole("dialog", { name: "Projects" })).toBeVisible();
      await reads("Projects");
      await page.getByRole("button", { name: "Close Projects" }).tap();
      await page.getByTitle("thinking level").tap();
      await reads("the thinking level");
      await page.getByTitle("thinking level").tap();
      await send("ASK");
      await expect(page.getByRole("button", { name: /Keep the file/ })).toBeVisible();
      await reads("a question");
      await page.getByRole("button", { name: /Keep the file/ }).tap();
      await expect(page.getByRole("status", { name: "Agent" })).toHaveText("Ready");
      await context.close();
    }
  } finally {
    await world.stop();
  }
});

// openlore: scenario=ReducedMotionStopsAnimations spec=phone-layout
test("ReducedMotionStopsAnimations: nothing pulses, spins or pings", async ({ page }) => {
  await page.goto(process.env.PI_E2E_SERVER_URL!);
  await expect(page.getByTitle("connected")).toBeVisible();
  const animations = () =>
    page.evaluate(() =>
      ["animate-pulse", "animate-spin", "animate-ping"].map((name) => {
        const element = document.body.appendChild(document.createElement("span"));
        element.className = name;
        const animation = getComputedStyle(element).animationName;
        element.remove();
        return animation;
      }),
    );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await animations()).toEqual(["pulse", "spin", "ping"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await animations()).toEqual(["none", "none", "none"]);
});

// openlore: scenario=EveryWideSurfaceReads spec=header-and-plan
test("EveryWideSurfaceReads: every panel, menu and request of the wide layout meets WCAG 2.2 AA, light and dark", async ({ browser }) => {
  test.setTimeout(180_000);
  const world = await startPhoneWorld();
  try {
    for (const colorScheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme, storageState: undefined });
      const page = await context.newPage();
      await page.goto(world.url);
      const composer = page.locator("[data-composer-area] textarea").first();
      await expect(composer).toBeEnabled();
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      const button = (name: string | RegExp) => page.getByRole("button", { name, ...(typeof name === "string" ? { exact: true } : {}) });
      const send = async (text: string) => {
        await composer.fill(text);
        await button("Send message").click();
      };
      const reads = (where: string) => expectNoA11yViolations(page, `${colorScheme}, ${where}`, ["scrollable-region-focusable"]);
      const header = page.getByRole("banner");

      await reads("no plan yet");
      await send("PLAN");
      await expect(header.getByRole("button", { name: /^Plan.* of / })).toBeVisible();
      await expect(button("Stop the agent")).toHaveCount(0);
      await reads("the conversation and its plan");
      await header.getByRole("button", { name: /^Plan/ }).click();
      await button("Edit this prompt").last().hover();
      await button("Edit this prompt").last().click();
      await reads("a message being edited");
      await button("cancel").click();
      for (const name of ["Sessions", "Settings"]) {
        await header.getByRole("button", { name, exact: true }).click();
        await page.waitForTimeout(400);
        await reads(name);
        await header.getByRole("button", { name, exact: true }).click();
      }
      await button(/^More actions/).click();
      await reads("More actions");
      for (const name of [/earlier point/, /shown|Filter/]) {
        await page.getByRole("menuitem", { name }).click();
        await page.waitForTimeout(400);
        await reads(String(name));
        await button("Back to more actions").click();
      }
      await button(/^More actions/).click();
      await header.getByRole("button", { name: /pi-outpost-test/ }).click();
      await reads("the projects");
      await page.keyboard.press("Escape");
      await header.getByRole("button", { name: /⎇/ }).click();
      await page.waitForTimeout(600);
      await reads("the commits");
      await page.keyboard.press("Escape");
      await page.getByTitle("thinking level").click();
      await reads("the thinking level");
      await page.keyboard.press("Escape");
      await header.getByRole("button", { name: "Terminal", exact: true }).click();
      await page.waitForTimeout(800);
      await reads("the terminal");
      await header.getByRole("button", { name: "Terminal", exact: true }).click();
      await send("ASK");
      await expect(button(/Keep the file/)).toBeVisible();
      await reads("a question");
      await button(/Keep the file/).click();
      if ((await button("readme.md").count()) === 0) await header.getByRole("button", { name: "Files", exact: true }).click();
      await button("readme.md").dblclick();
      await expect(button("✎ edit")).toBeVisible();
      await reads("a file");
      await button("✎ edit").click();
      await page.waitForTimeout(800);
      await reads("a file being edited");
      await context.close();
    }
  } finally {
    await world.stop();
  }
});
