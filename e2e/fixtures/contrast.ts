import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The text of a panel whose contrast with what is painted behind it is under 4.5:1, as the browser
 * computed both colours. Disabled controls are left out, as WCAG does.
 */
export function lowContrast(panel: Locator): Promise<string[]> {
  return panel.evaluate((root) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const paint = canvas.getContext("2d", { willReadFrequently: true })!;
    // Painting each layer over the last resolves any colour syntax and any transparency.
    const pixel = (colours: string[]) => {
      paint.globalAlpha = 1;
      paint.fillStyle = "#fff";
      paint.fillRect(0, 0, 1, 1);
      for (const colour of colours) {
        paint.fillStyle = colour;
        paint.fillRect(0, 0, 1, 1);
      }
      return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((value) => (value / 255 <= 0.03928 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const behind = (element: Element | null): string[] => (element ? [...behind(element.parentElement), getComputedStyle(element).backgroundColor] : []);
    const failures: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement!;
      const text = node.textContent!.trim();
      if (!text || element.closest(":disabled") || !element.checkVisibility()) continue;
      const layers = behind(element);
      const [a, b] = [luminance(pixel(layers)), luminance(pixel([...layers, getComputedStyle(element).color]))];
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 4.5) failures.push(`${ratio.toFixed(2)} "${text.slice(0, 40)}"`);
    }
    return failures;
  });
}

/** A request stands apart from the conversation and reads well, in the light and the dark theme. */
export async function expectDistinctInBothThemes(page: Page, panel: Locator): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    const [its, conversation] = await Promise.all([panel.evaluate((element) => getComputedStyle(element).backgroundColor), page.evaluate(() => getComputedStyle(document.body).backgroundColor)]);
    expect(its, colorScheme).not.toBe(conversation);
    expect(await lowContrast(panel), colorScheme).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: null });
}
