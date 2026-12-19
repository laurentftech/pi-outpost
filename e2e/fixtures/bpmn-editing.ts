/** Driving the BPMN touch-up with the mouse, shared by its specs. */
import { expect, type Locator, type Page } from "@playwright/test";

export const shape = (scope: Locator, id: string) => scope.locator(`[data-element-id="${id}"]`).first();
export const action = (scope: Locator, name: string) => scope.getByRole("button", { name, exact: true });

export async function middle(scope: Locator, id: string) {
  const box = (await shape(scope, id).locator(".djs-hit").first().boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  // diagram-js swallows a click for 400 ms after a drag, as the drag's own
  await page.waitForTimeout(450);
}

export async function save(scope: Locator) {
  await action(scope, "✓ save").click();
  await expect(scope.getByTestId("bpmn-touchup-status")).toContainText("touching up");
}

/** Starts a server for one workspace, with no model key of this machine in its environment. */
export function bareEnvironment(token: string): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { PORT: undefined, PI_OUTPOST_PORT: undefined };
  for (const name of Object.keys(process.env)) {
    if (name.includes("API_KEY") || name.includes("AUTH_TOKEN") || name.endsWith("_TOKEN")) env[name] = undefined;
  }
  return { ...env, ANTHROPIC_API_KEY: "sk-ant-not-a-real-key", PI_OUTPOST_TOKEN: token };
}
