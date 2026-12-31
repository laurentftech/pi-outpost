import type { Page } from "@playwright/test";

/** Picks a model (`provider/id`) from the composer's list. */
export async function chooseModel(page: Page, model: string): Promise<void> {
  await page.getByRole("button", { name: /^Model: / }).click();
  await page.getByRole("gridcell", { name: model, exact: true }).click();
}
