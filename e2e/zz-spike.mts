/** SPIKE: a real agent, through the interface. Usage: tsx zz-spike.mts <url> <out> <model> <prompt> [seconds] */
import { chromium } from "@playwright/test";
const [, , url, out, model, prompt, seconds = "150"] = process.argv as string[];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
page.on("pageerror", (error) => console.log("INTERFACE ERROR", error.message));
await page.goto(url!);
await page.getByPlaceholder(/./).last().waitFor();
if (model) {
  await page.getByRole("button", { name: /^Model:/ }).click();
  await page.getByRole("gridcell", { name: model, exact: true }).click();
  await page.waitForTimeout(800);
  console.log("model", await page.getByRole("button", { name: /^Model:/ }).getAttribute("aria-label"));
}
const composer = page.locator("[data-composer-area] textarea");
await composer.fill(prompt!);
await composer.press("Enter");
const start = Date.now();
let last = "", shots = 0, idle = 0;
while (Date.now() - start < Number(seconds) * 1000) {
  const at = `${((Date.now() - start) / 1000).toFixed(1)}s`;
  const dialog = page.getByTestId("sandbox-grant-dialog");
  if (await dialog.isVisible()) {
    console.log(at, "ASKED:", (await dialog.innerText()).replace(/\n+/g, " | "));
    await page.screenshot({ path: `${out}/ask.png` });
    await dialog.getByRole("button", { name: "Allow for this session" }).click();
  }
  const status = page.getByTestId("browser-status");
  const now = (await status.isVisible()) ? await status.innerText().catch(() => "") : "";
  if (now && now !== last) {
    last = now;
    console.log(at, "PANEL:", now);
    if (/Click/.test(now) && shots < 4) await page.screenshot({ path: `${out}/panel-${++shots}.png` });
  }
  const busy = await page.getByRole("button", { name: /^(Stop|Abort)/ }).count();
  const working = await page.evaluate(() => /working|thinking|running/i.test(document.querySelector("[data-composer-area]")?.parentElement?.innerText ?? ""));
  idle = busy > ((await status.isVisible()) ? 1 : 0) || working ? 0 : idle + 1;
  if (idle > 60) break;
  await page.waitForTimeout(100);
}
await page.screenshot({ path: `${out}/end.png` });
console.log("END", `${((Date.now() - start) / 1000).toFixed(0)}s`, "\n", (await page.locator("main").innerText()).slice(-2500));
await browser.close();
