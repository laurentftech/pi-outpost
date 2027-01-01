/**
 * The agent's browser in the running application (openspec agent-browser): the question, the page seen
 * live, taken over and given back, Stop, another project, a phone. The browser, the page and the
 * server are real; only the model is scripted. What the session does with a page is in
 * `server/test/agentBrowser.test.ts`.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readdirSync, readFileSync } from "node:fs";
import { readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { devices, expect, test, type Page } from "@playwright/test";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";
import { installedBrowsers } from "../server/src/agentBrowserProcess.ts";

const provider = fileURLToPath(new URL("../server/test/fixtures/browser-agent-provider.mjs", import.meta.url));
const GAME = `<!doctype html><title>Game</title><style>body{margin:20px;font:16px sans-serif}button{width:80px;height:60px}#name{position:absolute;left:20px;top:200px;width:200px;height:40px}</style>
<div>${Array.from({ length: 9 }, (_, i) => `<button onclick="log.textContent+='${i + 1};'" oncontextmenu="log.textContent+='flag ${i + 1};';return false">case ${i + 1}</button>`).join("")}</div>
<p id=log>-</p><label>Name <input id=name oninput="echo.textContent=value.length"></label> <label>Secret <input id=secret type=password></label><p id=echo></p>
<div style="height:2000px"></div><p>the end</p>`;

test.describe.configure({ timeout: 90_000 });
test.skip(installedBrowsers().length === 0 && !process.env.CI, "no browser is installed");

/** The profiles there are, but for those of a server killed by an earlier test: see its last line. */
let left: string[] = [];
const profiles = () => readdirSync(tmpdir()).filter((name) => name.startsWith("pi-outpost-browser-") && !left.includes(name));
test.beforeEach(() => {
  left = [];
  left = profiles();
});

async function start(more: Record<string, unknown> = {}, model = "sees") {
  const root = await realpath(await makeWorkspace({ "game.html": GAME, "agent.html": "<title>x</title><p id=p></p><script>p.textContent=navigator.userAgent</script>" }));
  const second = await realpath(await makeWorkspace({ "second.md": "# second\n" }));
  const log = path.join(root, "model.json");
  const server = await startServer(
    root,
    { sandbox: { root, allowWrite: true, allowBash: false }, extensionPaths: [provider], allowedModels: [{ provider: "browser-agent", id: model }], openProjects: [second], ...more },
    { env: { BROWSER_AGENT_LOG: log } },
  );
  const client = connect(server.wsUrl());
  await client.waitFor("hello", 30_000);
  client.send({ type: "set_model", provider: "browser-agent", id: model });
  await client.waitFor("model_changed");
  client.close();
  return {
    root,
    second,
    server,
    url: `${server.base}/?token=${encodeURIComponent(server.token)}`,
    model: () => JSON.parse(readFileSync(log, "utf8")) as { texts: Array<{ role: string; text: string }>; tools: string[] },
    async stop() {
      await server.stop();
      await rm(second, { recursive: true, force: true });
    },
  };
}

const OPEN = ["browser_open", { target: "game.html", reason: "Check that the game works" }];
const composerOf = (page: Page) => page.getByRole("textbox", { name: /message pi/i });
async function say(page: Page, text: string) {
  await expect(composerOf(page)).toBeEnabled();
  await composerOf(page).fill(text);
  await composerOf(page).press("Enter");
}
const run = (page: Page, steps: unknown[]) => say(page, `DO ${JSON.stringify(steps)}`);
const panelOf = (page: Page) => page.getByTestId("browser-panel");
const dialogOf = (page: Page) => page.getByTestId("sandbox-grant-dialog");
const frameOf = (page: Page) => page.getByTestId("browser-frame").getAttribute("src");

/** Clicks where the page's own window (1000x700) has something, wherever the panel draws it. */
async function clickOnPage(page: Page, x: number, y: number, button: "left" | "right" = "left") {
  const box = (await page.getByTestId("browser-screen").boundingBox())!;
  await page.mouse.click(box.x + (x / 1000) * box.width, box.y + (y / 700) * box.height, { button });
}
/** The middle of the nth button of the game: 80 px each, after a margin of 20. */
const CASE = (n: number) => [20 + 40 + (n - 1) * 80, 20 + 30] as const;

test("the user is asked, sees the agent play, plays, and is told of by their next message", async ({ page }) => {
  const app = await start();
  try {
    await page.goto(app.url);
    await run(page, [OPEN, ["browser_act", { steps: [{ action: "click", ref: '@"case 3"' }, { action: "click", ref: '@"case 1"' }] }]]);
    const dialog = dialogOf(page);
    await expect(dialog).toHaveAttribute("data-kind", "browser", { timeout: 30_000 });
    await expect(dialog.getByTestId("sandbox-grant-command")).toHaveText("game.html");
    await expect(dialog).toContainText("read the project's files");
    await expect(dialog.getByTestId("sandbox-grant-reason")).toHaveText("Check that the game works");
    await expect(dialog.getByRole("button", { name: /^Always/ })).toHaveCount(0);
    await expect(panelOf(page)).toHaveCount(0);
    expect(profiles()).toEqual([]);
    // A double click answers once.
    await dialog.getByRole("button", { name: "Allow once" }).dblclick();

    const panel = panelOf(page);
    await expect(panel.getByTestId("browser-frame")).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByRole("heading")).toHaveText("Game");
    await expect(page.getByTestId("browser-pointer")).toBeVisible();
    await expect(page.getByText(/done:/)).toBeVisible({ timeout: 20_000 });
    expect(app.model().texts.at(-1)!.text).toContain('"-3;1;"');
    await expect(panel).toHaveAttribute("data-holder", "agent");

    // The user plays, at the place pointed at, though the panel is smaller than the page.
    const before = await frameOf(page);
    await clickOnPage(page, ...CASE(7));
    await expect(panel).toHaveAttribute("data-holder", "user");
    await clickOnPage(page, ...CASE(9), "right");
    await expect.poll(() => frameOf(page)).not.toBe(before);
    await expect(page.getByTestId("browser-status")).toContainText("You have the page");
    await expect(page.getByTestId("browser-pointer")).toHaveCount(0);

    // Their message gives the page back, and carries what they did, unseen in the conversation.
    await say(page, "Do you see what I played?");
    await expect(panel).toHaveAttribute("data-holder", "agent");
    await expect.poll(() => app.model().texts.some(({ text }) => text.includes("Do you see what I played?"))).toBe(true);
    const sent = app.model().texts.map(({ text }) => text).join("\n");
    expect(sent).toContain('- clicked button "case 7"\n- right-clicked button "case 9"');
    expect(sent).toContain('"-3;1;7;flag 9;"');
    await expect(page.locator("main")).not.toContainText("right-clicked");
    // Read again after a reload, which draws the session's file.
    await page.reload();
    await expect(page.getByTestId("browser-frame")).toBeVisible();
    await expect(page.locator("main")).not.toContainText("right-clicked");
  } finally {
    await app.stop();
  }
  // On Windows the server is killed, and the next one to open a browser removes it.
  if (process.platform !== "win32") await expect.poll(profiles, { message: "the server's end takes the profile" }).toEqual([]);
});

test("what is typed reaches the page, and a password reaches nothing else", async ({ page }) => {
  const app = await start();
  try {
    const sockets: string[] = [];
    page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => sockets.push(String(payload))));
    await page.goto(app.url);
    await run(page, [OPEN]);
    await dialogOf(page).getByRole("button", { name: "Allow for this session" }).click();
    await expect(page.getByText(/done:/)).toBeVisible({ timeout: 30_000 });
    // By keyboard alone: Tab goes past the page while the agent has it, and through it afterwards.
    await clickOnPage(page, ...CASE(9));
    for (const key of ["Tab", "Z", "o"]) await page.keyboard.press(key);
    // A key Playwright has no name for, as a French keyboard sends it.
    await page.getByTestId("browser-screen").dispatchEvent("keydown", { key: "é" });
    await page.keyboard.press("Tab");
    await page.keyboard.type("hunter2");
    await run(page, [["browser_look", { screenshot: true }]]);
    await expect(page.getByText(/not shown/)).toBeVisible({ timeout: 20_000 });
    const sent = app.model().texts.map(({ text }) => text).join("\n");
    expect(sent).toContain('textbox "Name" value="Zoé"');
    expect(sent).toContain('used the keyboard in textbox "Secret"');
    expect(sent).toContain("[image]");
    await expect(page.locator("main").getByRole("img").first()).toBeVisible();

    const files = (await readdir(path.join(app.root, ".pi-agent"), { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
    expect(files.length).toBeGreaterThan(0);
    const written = await Promise.all(files.map((entry) => readFile(path.join(entry.parentPath, entry.name), "utf8")));
    for (const [where, text] of Object.entries({ model: sent, files: written.join("\n"), server: app.server.log(), interface: sockets.join("\n") })) expect(text.includes("hunter2"), where).toBe(false);
  } finally {
    await app.stop();
  }
});

test("Stop ends it during a step, the page is asked for again, and a refusal reaches the agent", async ({ page }) => {
  const app = await start({}, "reads");
  try {
    await page.goto(app.url);
    await run(page, [OPEN, ["browser_act", { steps: [{ action: "wait", amount: 9000 }, { action: "click", ref: '@"case 1"' }] }], OPEN]);
    await dialogOf(page).getByRole("button", { name: "Allow for this session" }).click();
    const panel = panelOf(page);
    await expect(page.getByTestId("browser-status")).toHaveText("Waiting", { timeout: 30_000 });
    await panel.getByRole("button", { name: "Stop" }).click();
    await expect(panel).toHaveCount(0);
    // The agent tries again at once: refused without a question.
    await expect(page.getByText(/done: .*refused or stopped/)).toBeVisible({ timeout: 10_000 });
    expect(app.model().texts.some(({ text }) => /The user stopped the browser/.test(text))).toBe(true);
    await expect.poll(profiles).toEqual([]);

    await run(page, [OPEN]);
    await dialogOf(page).getByRole("button", { name: "Refuse" }).click();
    await expect(page.getByText(/done: The user refused/)).toBeVisible();
    await expect(panel).toHaveCount(0);

    await run(page, [["browser_open", { target: "game.html", reason: "again", screenshot: true }]]);
    await dialogOf(page).getByRole("button", { name: "Allow once" }).click();
    await expect(page.getByText(/reads no pictures/)).toBeVisible({ timeout: 20_000 });
  } finally {
    await app.stop();
  }
});

test("another project does not show the page, which is there on return; a new session asks again", async ({ page }) => {
  const app = await start();
  try {
    await page.goto(app.url);
    await run(page, [OPEN]);
    await dialogOf(page).getByRole("button", { name: "Allow for this session" }).click();
    await expect(page.getByTestId("browser-frame")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/done:/)).toBeVisible();
    await expect(page.getByTestId("browser-status")).toContainText("The agent has the page");
    const project = page.getByTitle(/^Project:/);
    const go = async (name: string) => {
      await project.click();
      await page.getByRole("menuitem", { name: new RegExp(path.basename(name)) }).first().click();
      await expect(project).toHaveAttribute("title", new RegExp(path.basename(name)));
    };
    await go(app.second);
    await expect(panelOf(page)).toHaveCount(0);
    await go(app.root);
    await expect(page.getByTestId("browser-frame")).toBeVisible();
    // Hidden, it stays open and says so.
    await panelOf(page).getByRole("button", { name: "Hide" }).click();
    await expect(page.getByTestId("browser-strip")).toContainText("game.html");
    await page.getByRole("button", { name: "Show the page" }).click();
    await expect(page.getByTestId("browser-frame")).toBeVisible();

    await page.getByRole("button", { name: "New session", exact: true }).click();
    await expect(panelOf(page)).toHaveCount(0);
    await expect.poll(profiles).toEqual([]);
    await run(page, [OPEN]);
    await expect(dialogOf(page)).toBeVisible({ timeout: 20_000 });
  } finally {
    await app.stop();
  }
});

test("a burst of clicks, keys and reloads leaves the page usable", async ({ page }) => {
  const app = await start();
  try {
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await page.goto(app.url);
    await run(page, [OPEN]);
    await dialogOf(page).getByRole("button", { name: "Allow for this session" }).click();
    await expect(page.getByText(/done:/)).toBeVisible({ timeout: 30_000 });
    for (let i = 0; i < 12; i++) await clickOnPage(page, ...CASE((i % 9) + 1));
    await page.keyboard.type("abc", { delay: 0 });
    await page.reload();
    await expect(page.getByTestId("browser-frame")).toBeVisible();
    await expect(panelOf(page)).toHaveAttribute("data-holder", "user");
    for (let i = 0; i < 4; i++) await panelOf(page).getByRole("button", { name: "Give back to the agent" }).click({ timeout: 500 }).catch(() => {});
    await expect(panelOf(page)).toHaveAttribute("data-holder", "agent");
    await rm(path.join(app.root, "game.html"));
    await run(page, [["browser_act", { steps: [{ action: "reload" }] }]]);
    await expect(page.getByText(/game\.html was not found in the project/)).toBeVisible({ timeout: 20_000 });
    expect(app.model().texts.map(({ text }) => text).join("\n")).toContain('"-1;2;3;4;5;6;7;8;9;1;2;3;"');
    expect(failures).toEqual([]);
  } finally {
    await app.stop();
  }
});

for (const kind of ["edge", "chrome"] as const) {
  test(`the browser is the one in which the user accepts: ${kind}`, async ({ browser }) => {
    test.skip(!["edge", "chrome"].every((name) => installedBrowsers().some((found) => found.kind === name)), "both Edge and Chrome are needed");
    test.setTimeout(120_000);
    const app = await start();
    try {
      const chrome = devices["Desktop Chrome"].userAgent.replace(/HeadlessChrome/, "Chrome");
      const agents = { chrome, edge: `${chrome} Edg/159.0.0.0` };
      const accepts = await (await browser.newContext({ userAgent: agents[kind] })).newPage();
      await accepts.goto(app.url);
      await expect(composerOf(accepts)).toBeEnabled();
      // Opened since, in the other one: as the tab the server opens at its start.
      const other = await (await browser.newContext({ userAgent: agents[kind === "edge" ? "chrome" : "edge"] })).newPage();
      await other.goto(app.url);
      await expect(composerOf(other)).toBeEnabled();
      await run(accepts, [["browser_open", { target: "agent.html", reason: "x" }]]);
      await dialogOf(accepts).getByRole("button", { name: "Allow once" }).click();
      // The first start of a browser on a machine is slow.
      await expect(accepts.getByText(/done:/)).toBeVisible({ timeout: 70_000 });
      const said = app.model().texts.at(-1)!.text;
      expect(said, said).not.toContain("could not be started");
      expect(said).toContain("AppleWebKit");
      expect(/ Edg\//.test(said)).toBe(kind === "edge");
      await expect(dialogOf(other), "answered in one, closed in the other").toHaveCount(0);
    } finally {
      await app.stop();
    }
  });
}

test("on a phone the page waits behind a line, and a finger clicks, scrolls, types and holds", async ({ browser }) => {
  const app = await start();
  try {
    const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
    const page = await (await browser.newContext(phone)).newPage();
    await page.goto(app.url);
    await run(page, [["browser_open", { target: "game.html", reason: "x", width: 760, height: 700 }]]).catch(() => {});
    const send = page.getByRole("button", { name: /^send/i });
    if (await send.isVisible().catch(() => false)) await send.click();
    await dialogOf(page).getByRole("button", { name: "Allow once" }).tap();
    const strip = page.getByTestId("browser-strip");
    await expect(strip).toBeVisible({ timeout: 30_000 });
    await expect(panelOf(page)).toHaveCount(0);
    await strip.getByRole("button", { name: "Show the page" }).tap();
    await expect(page.getByTestId("browser-frame")).toBeVisible();
    const screen = page.getByTestId("browser-screen");
    const box = (await screen.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    const on = (x: number, y: number) => ({ x: box.x + (x / 760) * box.width, y: box.y + (y / 700) * box.height });
    await page.touchscreen.tap(on(...CASE(2)).x, on(...CASE(2)).y);
    await expect(panelOf(page)).toHaveAttribute("data-holder", "user");
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, points: Array<{ x: number; y: number }>) => cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
    // Held: a right click.
    await touch("touchStart", [on(...CASE(4))]);
    await page.waitForTimeout(700);
    await touch("touchEnd", []);
    // A field, then the phone's keyboard.
    await page.touchscreen.tap(on(120, 220).x, on(120, 220).y);
    await panelOf(page).getByRole("button", { name: "Type on the page" }).tap();
    await expect(page.getByTestId("browser-keyboard")).toBeFocused();
    await page.keyboard.insertText("Zoé");
    await page.keyboard.press("Backspace");
    // Dragged up: the page scrolls.
    await touch("touchStart", [on(380, 600)]);
    for (const y of [500, 400, 300, 200]) await touch("touchMove", [on(380, y)]);
    await touch("touchEnd", []);
    await panelOf(page).getByRole("button", { name: "Give back to the agent" }).tap();
    await panelOf(page).getByRole("button", { name: "Hide" }).tap();
    await run(page, [["browser_look", {}]]);
    if (await send.isVisible().catch(() => false)) await send.click();
    await expect.poll(() => app.model().texts.filter(({ role }) => role === "toolResult").length, { timeout: 20_000 }).toBe(2);
    const told = app.model().texts.map(({ text }) => text).join("\n");
    expect(told).toContain('"-2;flag 4;"');
    expect(told).toContain('value="Zo"');
    expect(Number(/scrolled to (\d+)(?![\s\S]*scrolled to)/.exec(told)?.[1])).toBeGreaterThan(200);
  } finally {
    await app.stop();
  }
});
