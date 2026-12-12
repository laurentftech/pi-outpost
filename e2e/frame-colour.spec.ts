import { expect, test, type Page } from "@playwright/test";

/** What the page declares to the browser, reduced to pixels so that `#fff` and `oklch(1 0 0)` compare. */
const frame = (page: Page) =>
  page.evaluate(() => {
    const pixel = (colour: string) => {
      const context = document.createElement("canvas").getContext("2d")!;
      context.fillStyle = colour;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data].join(",");
    };
    const declared = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((meta) => pixel(meta.content));
    return { theme: document.documentElement.dataset.theme, page: pixel(getComputedStyle(document.body).backgroundColor), declared };
  });

// openlore: scenario=TheFrameFollowsTheChosenTheme spec=web-app-installation
test("TheFrameFollowsTheChosenTheme: the declared colour is the page's background, in either system theme and after a switch", async ({ browser }) => {
  const white = "255,255,255,255";
  for (const colorScheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    const matches = async (theme: "light" | "dark") => {
      await expect.poll(async () => (await frame(page)).theme).toBe(theme);
      const { page: background, declared } = await frame(page);
      expect(background === white).toBe(theme === "light");
      expect(declared).toEqual([background, background]);
    };
    await page.goto(process.env.PI_E2E_SERVER_URL!);
    await expect(page.getByTitle("connected")).toBeVisible();
    await matches(colorScheme);
    const other = colorScheme === "light" ? "dark" : "light";
    await page.getByRole("button", { name: /^More actions/ }).click();
    await page.getByRole("menuitem", { name: /theme/i }).click();
    await page.getByRole("menuitemradio", { name: other === "dark" ? "Dark" : "Light" }).click();
    await matches(other);
    await context.close();
  }
});
