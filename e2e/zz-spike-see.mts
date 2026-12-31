/** SPIKE: the user plays, then asks "do you see what I played?" without naming a tool. */
import { chromium } from "@playwright/test";
const [, , url, model] = process.argv as string[];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
await page.goto(url!);
await page.getByRole("button", { name: /^Model:/ }).click();
await page.getByRole("gridcell", { name: model, exact: true }).click();
const say = async (text: string) => {
  const composer = page.locator("[data-composer-area] textarea");
  await composer.fill(text);
  await composer.press("Enter");
};
const done = async () => { await page.getByText(/working/).waitFor({ timeout: 6000 }).catch(() => {}); await page.getByText(/working/).waitFor({ state: "detached", timeout: 40_000 }); };
await say("Ouvre demineur.html dans ton navigateur, sans jouer.");
await page.getByTestId("sandbox-grant-dialog").getByRole("button", { name: "Allow once" }).click({ timeout: 30_000 });
await page.getByTestId("browser-panel").locator("img").waitFor();
await done();
const box = (await page.getByTestId("browser-screen").boundingBox())!;
const at = (x: number, y: number) => [box.x + (x / 1000) * box.width, box.y + (y / 700) * box.height] as const;
await page.mouse.click(...at(388, 115), { button: "right" });
await page.mouse.click(...at(612, 339));
await page.waitForTimeout(500);
await say("tu vois ce que j'ai joué ?");
await done();
const text = await page.locator("main").innerText();
console.log(text.slice(text.indexOf("tu vois ce que")));
console.log("the note is hidden from the conversation:", !text.includes("which the user has just used"));
await browser.close();
