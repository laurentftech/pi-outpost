/**
 * A real agent with the browser tools, through the interface: asks it something, accepts each address it
 * wants to open, and prints what the panel and the conversation say. Start a server first and build `web`.
 *
 *   tsx scripts/probes/agent-browser-real.mts <url with its token> <screenshots directory> <provider/model> "<prompt>" [seconds]
 */
import { chromium } from "@playwright/test";
const [, , url, out, model, prompt, seconds = "240"] = process.argv as string[];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
page.on("pageerror", (error) => console.log("INTERFACE ERROR", error.message));
await page.goto(url!);
const composer = page.locator("[data-composer-area] textarea");
await composer.waitFor();
await page.getByRole("button", { name: /^Model:/ }).click();
const row = page.getByRole("gridcell", { name: model!, exact: true }).first();
if (!(await row.waitFor({ timeout: 10_000 }).then(() => true, () => false))) {
  console.log("no such model; those that look like it:");
  const names = await page.getByRole("gridcell").evaluateAll((cells) => cells.map((cell) => cell.getAttribute("aria-label")));
  console.log(names.filter((name) => name?.toLowerCase().includes(model!.split("/").pop()!.toLowerCase())).join("\n"));
  await browser.close();
  process.exit(1);
}
await row.click();
await page.waitForTimeout(800);
console.log(await page.getByRole("button", { name: /^Model:/ }).getAttribute("aria-label"));
await composer.fill(prompt!);
await composer.press("Enter");
const start = Date.now();
let last = "", idle = 0;
while (Date.now() - start < Number(seconds) * 1000 && idle < 60) {
  const at = `${((Date.now() - start) / 1000).toFixed(0)}s`;
  const dialog = page.getByTestId("sandbox-grant-dialog");
  if (await dialog.isVisible()) {
    console.log(at, "ASKED:", (await dialog.innerText()).replace(/\n+/g, " | "));
    await dialog.getByRole("button", { name: "Allow for this session" }).click();
  }
  const status = page.getByTestId("browser-status");
  const now = (await status.isVisible()) ? await status.innerText().catch(() => "") : "";
  if (now && now !== last) console.log(at, "PANEL:", (last = now));
  const busy = await page.getByRole("button", { name: /^(Stop|Abort)/ }).count();
  idle = busy > ((await status.isVisible()) ? 1 : 0) ? 0 : idle + 1;
  await page.waitForTimeout(100);
}
await page.screenshot({ path: `${out}/end.png` });
console.log("END", `${((Date.now() - start) / 1000).toFixed(0)}s\n`, (await page.locator("main").innerText()).slice(-3500));
await browser.close();
