/**
 * The phone layout, driven in a phone-sized touch browser against a real server, a real terminal and
 * a scripted agent (`fixtures/phone-world.ts`).
 */
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
import { connect } from "../server/test/harness.mjs";
import { lowContrast } from "./fixtures/contrast";
import { startPhoneWorld, type PhoneWorld } from "./fixtures/phone-world";

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESKTOP: BrowserContextOptions = { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false };

let world: PhoneWorld;
let contexts: BrowserContext[] = [];
let errors: string[] = [];

test.beforeAll(async () => {
  world = await startPhoneWorld();
});
test.afterAll(async () => world?.stop());
test.beforeEach(() => {
  contexts = [];
  errors = [];
});
test.afterEach(async () => {
  for (const context of contexts) await context.close();
  expect(errors).toEqual([]);
});

const nav = (page: Page) => page.getByRole("navigation", { name: "Primary" });
const entry = (page: Page, name: string) => nav(page).getByRole("button", { name: new RegExp(`^${name}`) });
const composer = (page: Page) => page.locator("[data-composer-area] textarea").first();
const agent = (page: Page) => page.getByRole("status", { name: "Agent" });

/** How many sessions each page was told it moved to. */
const replacements = new WeakMap<Page, number>();

async function open(browser: Browser, options: BrowserContextOptions = PHONE, url = world.url): Promise<Page> {
  const context = await browser.newContext({ storageState: undefined, ...options });
  contexts.push(context);
  const page = await context.newPage();
  // The browser's notice that a size changed while it was being told of another: nothing is lost.
  page.on("pageerror", (error) => !error.message.startsWith("ResizeObserver loop") && errors.push(error.message));
  page.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => {
      if (String(payload).startsWith('{"type":"session_replaced"')) replacements.set(page, (replacements.get(page) ?? 0) + 1);
    }),
  );
  await page.goto(url);
  await expect(composer(page)).toBeEnabled();
  return page;
}

/** A phone on a conversation of its own, so no test reads another's. */
async function phone(browser: Browser, options: BrowserContextOptions = PHONE): Promise<Page> {
  const page = await open(browser, options);
  const before = replacements.get(page) ?? 0;
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Start a new session" }).click();
  // Not the empty conversation the page may already have been on: a file opened there would close.
  await expect.poll(() => replacements.get(page) ?? 0).toBeGreaterThan(before);
  await expect(page.getByText("Send a message to start the agent.")).toBeVisible();
  return page;
}

/** History follows what is shown a moment later, sooner than a hand can go back but not than a test. */
const depth = (page: Page, layers: number) =>
  expect.poll(() => page.evaluate(() => (history.state as { piOutpostLayer?: number } | null)?.piOutpostLayer ?? 0)).toBe(layers);

async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
}

const noOverflow = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

/** Every visible, uncovered control smaller than a thumb, links inside text excepted. */
const smallControls = (page: Page) =>
  page.evaluate(() => {
    const small: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>("button, select, summary, input, textarea, [role='button']")) {
      if (element.closest("[inert]") || element.matches("[type='checkbox'], .xterm-helper-textarea") || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const { width, height, bottom, top } = element.getBoundingClientRect();
      if (width === 0 || bottom < 0 || top > window.innerHeight) continue;
      if (width < 43.5 || height < 43.5) small.push(`${element.getAttribute("aria-label") ?? element.textContent} ${Math.round(width)}x${Math.round(height)}`);
    }
    return small;
  });

// openlore: scenario=ThePhoneShellFillsTheScreen spec=phone-layout
test("ThePhoneShellFillsTheScreen: one-row header, bar at the bottom, only the conversation scrolls, at 390 and 320 px", async ({ browser }) => {
  const page = await phone(browser);
  await send(page, "LINES");
  await expect(page.getByText("Paragraph 60")).toBeInViewport();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 664 });
    const header = (await page.locator("header").boundingBox())!;
    expect(header.y).toBe(0);
    expect(header.height).toBeLessThan(64);
    const bar = (await nav(page).boundingBox())!;
    expect(bar.y + bar.height).toBeCloseTo(664, 0);
    expect(await page.getByRole("main").evaluate((main) => main.scrollHeight > main.clientHeight)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(664);
    await noOverflow(page);
  }
});

// openlore: scenario=WiderLayoutsAreUnchanged spec=phone-layout
test("WiderLayoutsAreUnchanged: at 768 px, the usual header and no bottom navigation", async ({ browser }) => {
  const page = await open(browser, { ...DESKTOP, viewport: { width: 768, height: 900 } });
  await expect(page.getByTitle("connected", { exact: true })).toBeVisible();
  await expect(nav(page)).toHaveCount(0);
  for (const name of ["Sessions", "Files", "Plan", "More actions", "Settings"]) await expect(page.getByRole("banner").getByRole("button", { name })).toBeVisible();
});

// openlore: scenario=TheWidgetKeepsItsLayout spec=phone-layout
test("TheWidgetKeepsItsLayout: a widget on a narrow page has its usual header and no bottom navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(process.env.PI_E2E_HOST_URL!);
  await page.locator("#widget").evaluate((host) => (host.style.width = "390px"));
  for (const name of ["Sessions", "Plan", "More actions", "Settings"]) await expect(page.getByRole("banner").getByRole("button", { name })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Primary" })).toHaveCount(0);
});

// openlore: scenario=RotatingKeepsTheWork spec=phone-layout
test("RotatingKeepsTheWork: the draft, the open file and its edits survive both crossings", async ({ browser }) => {
  const page = await phone(browser);
  await composer(page).fill("a draft");
  await entry(page, "Files").click();
  await page.getByRole("button", { name: "readme.md", exact: true }).tap();
  await page.getByRole("button", { name: "✎ edit" }).click();
  await page.locator(".cm-content").click();
  await page.keyboard.type("EDITED ");
  for (const size of [{ width: 900, height: 700 }, { width: 390, height: 664 }]) {
    await page.setViewportSize(size);
    await expect(nav(page)).toHaveCount(size.width < 768 ? 1 : 0);
    await expect(page.locator(".cm-content")).toBeVisible();
    await expect(page.locator(".cm-content")).toContainText("EDITED ");
    await expect(composer(page)).toHaveValue("a draft");
  }
});

// openlore: scenario=TheStateFollowsTheAgent spec=phone-layout
test("TheStateFollowsTheAgent: working, waiting, working, ready, in words and announced", async ({ browser }) => {
  await rm(world.release, { force: true });
  const page = await phone(browser);
  await page.evaluate(() => {
    const status = document.querySelector('[role="status"][aria-label="Agent"]')!;
    const heard: string[] = ((window as unknown as { heard: string[] }).heard = []);
    new MutationObserver(() => heard.push(status.textContent!)).observe(status, { childList: true, characterData: true, subtree: true });
  });
  const header = page.getByRole("banner");
  await expect(header).toContainText("Ready");
  await send(page, "ASK then HOLD");
  await expect(header).toContainText("Waiting for you");
  await page.getByRole("button", { name: /Keep the file/ }).click();
  await expect(header).toContainText("Working…");
  await writeFile(world.release, "");
  await expect(header).toContainText("Ready");
  const heard = await page.evaluate(() => (window as unknown as { heard: string[] }).heard);
  // A question asked at once may reach the page together with the start of the turn.
  expect(heard[0] === "Working…" ? heard.slice(1) : heard).toEqual(["Waiting for you", "Working…", "Ready"]);
});

// openlore: scenario=ALostConnectionIsSaid spec=phone-layout
test("ALostConnectionIsSaid: instead of the agent's last state", async ({ browser }) => {
  const context = await browser.newContext(PHONE);
  contexts.push(context);
  const page = await context.newPage();
  let cut: (() => void) | undefined;
  let down = false;
  await page.routeWebSocket(/\/ws/, (socket) => {
    if (down) return void socket.close();
    const server = socket.connectToServer();
    cut = () => {
      void server.close();
      void socket.close();
    };
  });
  await page.goto(world.url);
  await expect(agent(page)).toHaveText("Ready");
  down = true;
  cut!();
  await expect(page.getByRole("banner")).toContainText("Not connected");
  await expect(page.getByRole("banner")).not.toContainText("Ready");
  down = false;
  await expect(page.getByRole("banner")).toContainText("Ready", { timeout: 20_000 });
});

// openlore: scenario=LongNamesLeaveTheStateReadable spec=phone-layout
test("LongNamesLeaveTheStateReadable: at 320 px both names are cut and the state is whole", async ({ browser }) => {
  const page = await phone(browser, { ...PHONE, viewport: { width: 320, height: 600 } });
  await send(page, "ASK a question whose session takes a very long name from its first message");
  const header = page.getByRole("banner");
  await expect(header).toContainText("Waiting for you");
  const cut = (text: string | RegExp) => header.getByText(text).evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(await cut("Waiting for you")).toBe(false);
  await expect(header.getByText("Waiting for you")).toBeInViewport({ ratio: 1 });
  expect(await cut(path.basename(world.root))).toBe(true);
  await page.getByRole("button", { name: /Keep the file/ }).click();
  await expect(agent(page)).toHaveText("Ready");
  expect(await header.locator(".truncate").first().evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
});

// openlore: scenario=SwitchProjectFromTheHeader spec=phone-layout
test("SwitchProjectFromTheHeader: the other project's conversation, files and sessions", async ({ browser }) => {
  const page = await phone(browser);
  await send(page, "LINES");
  await expect(page.getByText("Paragraph 60")).toBeVisible();
  await page.getByRole("banner").getByRole("button", { name: /Ready/ }).click();
  const projects = page.getByRole("dialog", { name: "Projects" });
  await projects.getByText(path.basename(world.second), { exact: true }).click();
  await expect(projects).toHaveCount(0);
  await expect(page.getByRole("banner")).toContainText(path.basename(world.second), { timeout: 20_000 });
  await expect(page.getByText("Paragraph 60")).toHaveCount(0);
  await entry(page, "Files").click();
  await expect(page.getByRole("button", { name: "only-in-the-second.md", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "readme.md", exact: true })).toHaveCount(0);
  await entry(page, "Sessions").click();
  await expect(page.getByRole("region", { name: "Sessions" })).not.toContainText("Paragraph 1:");
  await page.getByRole("banner").getByRole("button", { name: /Ready/ }).click();
  await projects.getByText(path.basename(world.root), { exact: true }).click();
  await expect(page.getByRole("banner")).toContainText(path.basename(world.root));
});

test("a menu or a surface opened before the server's first message stays open when it arrives", async ({ browser }) => {
  for (const what of ["menu", "surface"]) {
    const context = await browser.newContext({ storageState: undefined, ...PHONE });
    contexts.push(context);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    // Everything the server says is held until the page has been touched.
    const held: (() => void)[] = [];
    let holding = true;
    await page.routeWebSocket(/.*/, (socket) => {
      socket.connectToServer().onMessage((message) => {
        if (holding) held.push(() => socket.send(message));
        else socket.send(message);
      });
    });
    await page.goto(world.url);
    await expect(page.getByTitle("connected", { exact: true })).toBeVisible();
    await (what === "menu" ? page.getByRole("button", { name: "More actions" }) : entry(page, "Files")).click();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    holding = false;
    for (const deliver of held) deliver();
    // The project's name is in the header once the first message has been read.
    await expect(page.locator("header")).toContainText(path.basename(world.root));
    if (what === "menu") {
      await page.getByRole("button", { name: "Open settings" }).click();
      await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    } else {
      await expect(entry(page, "Files")).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("button", { name: "readme.md", exact: true })).toBeVisible();
    }
  }
});

// openlore: scenario=OpenAndReturn spec=phone-layout
test("OpenAndReturn: each surface replaces the last, and the conversation is where it was", async ({ browser }) => {
  const page = await phone(browser);
  await send(page, "LINES");
  await expect(page.getByText("Paragraph 60")).toBeInViewport();
  const main = page.getByRole("main");
  await main.evaluate((element) => (element.scrollTop = 900));
  await page.waitForTimeout(200);
  const before = await main.evaluate((element) => element.scrollTop);
  await entry(page, "Files").click();
  await expect(page.getByRole("heading", { name: "Files" })).toBeVisible();
  await expect(entry(page, "Files")).toHaveAttribute("aria-current", "page");
  await entry(page, "Sessions").click();
  await expect(page.getByRole("heading", { name: "Sessions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Files" })).toBeHidden();
  await expect(nav(page).locator("[aria-current]")).toHaveText("Sessions");
  await entry(page, "Chat").click();
  await expect(page.getByRole("heading", { name: "Sessions" })).toHaveCount(0);
  await expect(nav(page).locator("[aria-current]")).toHaveText("Chat");
  expect(await main.evaluate((element) => element.scrollTop)).toBe(before);
});

// openlore: scenario=PlanShowsProgress spec=phone-layout
test("PlanShowsProgress: none, then two of four", async ({ browser }) => {
  const page = await phone(browser);
  await entry(page, "Plan").click();
  await expect(page.getByText(/No Work Plan is recorded/)).toBeVisible();
  await entry(page, "Chat").click();
  await send(page, "PLAN");
  await expect(nav(page).getByRole("button", { name: "Plan, 2 of 4 done" })).toContainText("2/4");
  await entry(page, "Plan").click();
  for (const task of ["Draw the shell", "Split the menus", "Wire the surfaces", "Try it on a phone"]) await expect(page.getByRole("treeitem", { name: new RegExp(task) })).toBeInViewport();
});

// openlore: scenario=SwitchSessionReturnsToTheConversation spec=phone-layout
test("SwitchSessionReturnsToTheConversation", async ({ browser }) => {
  const page = await phone(browser);
  await send(page, "the first session");
  await expect(page.getByText('heard: "the first session"')).toBeVisible();
  await entry(page, "Sessions").click();
  await page.getByRole("button", { name: "New session" }).click();
  await expect(page.getByText("Send a message to start the agent.")).toBeVisible();
  await entry(page, "Sessions").click();
  await page.getByRole("region", { name: "Sessions" }).getByRole("button", { name: /the first session/ }).first().click();
  await expect(page.getByText('heard: "the first session"')).toBeInViewport();
  await expect(nav(page).locator("[aria-current]")).toHaveText("Chat");
});

// openlore: scenario=AskedWhileReadingAFile spec=phone-layout
// openlore: scenario=TheMarkGoesWithTheAnswer spec=phone-layout
test("AskedWhileReadingAFile and TheMarkGoesWithTheAnswer: answered, or withdrawn", async ({ browser }) => {
  const page = await phone(browser);
  const other = connect(world.server.wsUrl());
  await other.waitFor("hello", 30_000);
  const mark = page.getByTestId("chat-mark");
  const question = page.getByRole("region", { name: "What about the old report?" });
  await entry(page, "Files").click();
  await page.getByRole("button", { name: "readme.md", exact: true }).tap();
  await expect(page.getByRole("heading", { name: "readme.md" })).toBeVisible();
  other.send({ type: "prompt", text: "ASK" });
  await expect(mark).toBeVisible();
  await expect(nav(page).getByRole("button", { name: "Chat, the agent is waiting for you" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "readme.md" })).toBeVisible();
  await entry(page, "Chat").click();
  await expect(question).toBeInViewport();
  await expect(mark).toHaveCount(0);
  await entry(page, "Plan").click();
  await expect(mark).toBeVisible();
  await entry(page, "Chat").click();
  await page.getByRole("button", { name: /Delete the file/ }).click();
  await expect(page.getByRole("paragraph").filter({ hasText: "tool said: 2. Delete the file" })).toBeVisible();
  await entry(page, "Files").click();
  await expect(mark).toHaveCount(0);
  // Answered on the computer while the phone shows something else.
  other.send({ type: "prompt", text: "ASK" });
  await expect(mark).toBeVisible();
  other.send({ type: "extension_ui_response", id: other.received.findLast((message) => message.type === "extension_ui_request" && message.method === "select")!.id, value: "1. Keep the file — Nothing changes on disk" });
  await expect(mark).toHaveCount(0);
  await expect(agent(page)).toHaveText("Ready");
  other.send({ type: "prompt", text: "WITHDRAW" });
  await expect(mark).toBeVisible();
  await expect(mark).toHaveCount(0, { timeout: 8_000 });
  other.close();
});

// openlore: scenario=BackPeelsOneLayer spec=phone-layout
test("BackPeelsOneLayer: the file, its list, the conversation, without leaving; Escape does the same", async ({ browser, browserName }) => {
  test.skip(browserName === "firefox", "Playwright has no phone emulation in Firefox");
  const page = await phone(browser);
  await page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true));
  const address = page.url();
  for (const back of [() => page.goBack(), () => page.keyboard.press("Escape")]) {
    await entry(page, "Files").click();
    await page.getByRole("button", { name: "readme.md", exact: true }).tap();
    await expect(page.getByRole("heading", { name: "readme.md" })).toBeVisible();
    await depth(page, 2);
    await back();
    await expect(page.getByRole("heading", { name: "readme.md" })).toBeHidden();
    await expect(page.getByRole("heading", { name: "Files" })).toBeVisible();
    await expect(page.getByRole("button", { name: "readme.md", exact: true })).toBeFocused();
    await back();
    await expect(page.getByRole("heading", { name: "Files" })).toBeHidden();
    await expect(nav(page).locator("[aria-current]")).toHaveText("Chat");
    await page.waitForTimeout(300);
  }
  // A sheet over a sheet, each closed on its own.
  await page.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("dialog", { name: "Actions" })).toBeVisible();
  await depth(page, 1);
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "More actions" })).toBeFocused();
  expect(page.url()).toBe(address);
  expect(await page.evaluate(() => (window as unknown as { kept: boolean }).kept)).toBe(true);
});

// openlore: scenario=GoingBackKeepsUnsavedEdits spec=phone-layout
test("GoingBackKeepsUnsavedEdits", async ({ browser }) => {
  const page = await phone(browser);
  await entry(page, "Files").click();
  await page.getByRole("button", { name: "readme.md", exact: true }).tap();
  await page.getByRole("button", { name: "✎ edit" }).click();
  await page.locator(".cm-content").click();
  await page.keyboard.type("KEPT ");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Files" })).toBeVisible();
  await page.getByRole("button", { name: "readme.md", exact: true }).tap();
  await expect(page.locator(".cm-content")).toBeVisible();
  await expect(page.locator(".cm-content")).toContainText("KEPT ");
});

// openlore: scenario=QuickTapsLeaveNoStaleSurface spec=phone-layout
test("QuickTapsLeaveNoStaleSurface: the surface shown is the one marked current", async ({ browser }) => {
  const page = await phone(browser);
  let seed = 7;
  const pick = (count: number) => (seed = (seed * 16_807) % 2_147_483_647) % count;
  const surfaces = ["Chat", "Files", "Sessions", "Plan", "Terminal"];
  // Something to go back to: with nothing open, one step too many leaves the page, as it should.
  await page.evaluate(() => {
    for (let i = 0; i < 40; i += 1) history.pushState(null, "");
  });
  for (let round = 0; round < 6; round += 1) {
    // Dispatched in the page, at once: no waiting for anything to be ready.
    await page.evaluate((taps) => {
      for (const tap of taps) {
        if (tap === "back") history.back();
        else [...document.querySelectorAll<HTMLElement>("nav[aria-label='Primary'] button")].find((button) => button.textContent!.includes(tap))?.click();
      }
    }, Array.from({ length: 9 }, () => ["back", ...surfaces][pick(6)]!));
    const last = surfaces[pick(5)]!;
    await page.waitForTimeout(pick(3) * 120);
    await entry(page, last).click();
    await expect(nav(page).locator("[aria-current]")).toHaveText(last);
    await page.waitForTimeout(700);
    await expect(nav(page).locator("[aria-current]")).toHaveText(last);
    const shown = { Files: page.getByRole("heading", { name: "Files" }), Sessions: page.getByRole("heading", { name: "Sessions" }), Plan: page.getByText(/No Work Plan is recorded/), Terminal: page.getByRole("toolbar", { name: "Terminal keys" }) };
    for (const [name, what] of Object.entries(shown)) await expect(what, `${name} with ${last} current`).toBeVisible({ visible: name === last });
    await expect(composer(page)).toBeVisible();
    expect(await composer(page).evaluate((element) => element.closest("[inert]") !== null)).toBe(last !== "Chat");
  }
  expect(page.url()).toContain(world.server.base);
});

// openlore: scenario=OpenAFileFromAReply spec=phone-layout
test("OpenAFileFromAReply: full screen, and back to the same place", async ({ browser }) => {
  const page = await phone(browser);
  await send(page, "LINES");
  await expect(page.getByText("Paragraph 60")).toBeInViewport();
  const link = page.getByRole("main").getByText("the guide");
  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const before = await page.getByRole("main").evaluate((element) => element.scrollTop);
  await link.click();
  await expect(page.getByRole("heading", { name: "guide.md" })).toBeVisible();
  await expect(page.getByRole("banner")).toHaveCount(0);
  await expect(page.getByText("Read this on a phone.")).toBeVisible();
  await noOverflow(page);
  await page.goBack();
  await expect(page.getByText("Read this on a phone.")).toBeHidden();
  expect(await page.getByRole("main").evaluate((element) => element.scrollTop)).toBe(before);
});

// openlore: scenario=EveryViewerControlIsReachable spec=phone-layout
test("EveryViewerControlIsReachable: at 320 px, the same controls as on a wide screen, each reached and the size of a thumb", async ({ browser }) => {
  const controls = (page: Page, scope: string) => page.locator(`${scope} button`).allTextContents();
  const wide = await open(browser, DESKTOP);
  await wide.getByRole("button", { name: "files", exact: false }).first().click();
  await wide.getByRole("button", { name: "readme.md", exact: true }).dblclick();
  // The last to come: it waits for git's answer.
  await expect(wide.getByRole("button", { name: "⎇ history" })).toBeVisible();
  const expected = (await wide.getByRole("button", { name: "✎ edit" }).locator("..").getByRole("button").allTextContents()).filter((name) => name !== "✕");
  expect(expected.length).toBeGreaterThan(5);

  const page = await phone(browser, { ...PHONE, viewport: { width: 320, height: 600 } });
  await entry(page, "Files").click();
  await page.getByRole("button", { name: "readme.md", exact: true }).tap();
  await expect(page.getByRole("button", { name: "⎇ history" })).toBeVisible();
  expect(await controls(page, "[data-testid='viewer-controls']")).toEqual(expected);
  for (const button of await page.getByTestId("viewer-controls").getByRole("button").all()) {
    await button.scrollIntoViewIfNeeded();
    // Not 1: the strip scrolls by fractions of a pixel.
    await expect(button).toBeInViewport({ ratio: 0.99 });
    await button.click({ trial: true });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  }
  await noOverflow(page);
  await page.getByRole("button", { name: "⌗ source" }).click();
  await expect(page.getByRole("button", { name: "⌗ source" })).toHaveAttribute("aria-pressed", "true");
});

// openlore: scenario=ADeletedFileSaysSo spec=phone-layout
test("ADeletedFileSaysSo: and back returns to Files", async ({ browser }) => {
  const doomed = path.join(world.root, "doomed.md");
  await writeFile(doomed, "# doomed\n");
  const page = await phone(browser);
  await entry(page, "Files").click();
  const row = page.getByRole("button", { name: "doomed.md", exact: true });
  await expect(row).toBeVisible();
  // Deleted between the moment the row is there and the tap: the tree watches the disk.
  await page.evaluate(() => {
    const button = [...document.querySelectorAll<HTMLElement>("button")].find((element) => element.textContent!.includes("doomed.md"))!;
    (window as unknown as { tap: () => void }).tap = () => button.click();
  });
  await rm(doomed);
  await page.evaluate(() => (window as unknown as { tap: () => void }).tap());
  await expect(page.getByRole("heading", { name: "doomed.md" })).toBeVisible();
  await expect(page.getByText(/no such file|not found|does not exist|no longer/i).first()).toBeVisible();
  await page.getByRole("button", { name: "Close file viewer" }).click();
  await expect(page.getByRole("heading", { name: "Files" })).toBeVisible();
});

test("commits, a file's history and the analysis open full screen and go back one at a time", async ({ browser }) => {
  const page = await phone(browser);
  await send(page, "hello");
  await expect(agent(page)).toHaveText("Ready");
  const actions = page.getByRole("button", { name: "More actions" });
  const full = async (box: ReturnType<Page["locator"]>) => {
    await expect(box).toBeVisible();
    await expect(page.getByRole("banner")).toHaveCount(0);
    const { x, y, width, height } = (await box.boundingBox())!;
    expect([x, y, width]).toEqual([0, 0, 390]);
    expect(height).toBeGreaterThan(590);
    await page.goBack();
    await expect(box).toHaveCount(0);
    await expect(actions).toBeVisible();
  };
  await actions.click();
  await page.getByRole("button", { name: "Analyse the session" }).click();
  await full(page.getByRole("complementary", { name: "Session analysis" }));
  await actions.click();
  await page.getByRole("button", { name: "Browse commits" }).click();
  await page.getByText("Write the guide").click();
  await full(page.getByRole("button", { name: "Close commit diff" }).locator("../.."));

  await entry(page, "Files").click();
  await page.getByRole("button", { name: "readme.md", exact: true }).tap();
  await page.getByRole("button", { name: "⎇ history" }).click();
  await expect(page.getByRole("region", { name: "Commit history" })).toContainText("Write the guide");
  await page.goBack();
  await expect(page.getByRole("region", { name: "Commit history" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "readme.md" })).toBeVisible();
});

// openlore: scenario=EveryHeaderActionHasAPlace spec=phone-layout
test("EveryHeaderActionHasAPlace: what the wide header carries, the phone offers", async ({ browser }) => {
  const actions = (page: Page) => page.evaluate(() => [...new Set([...document.querySelectorAll<HTMLElement>("[data-header-action]")].map((element) => element.dataset.headerAction!))].sort());
  const wide = await open(browser, { ...DESKTOP, viewport: { width: 1600, height: 900 } });
  await expect(wide.getByRole("banner").getByRole("button", { name: "Terminal" })).toBeVisible();
  await wide.getByRole("button", { name: "More actions" }).click();
  await expect(wide.getByRole("menu")).toBeVisible();
  // The header's own controls, not a list kept here: one that names no action fails.
  const unnamed = await wide.getByRole("banner").evaluate((header) => [...header.querySelectorAll("button, select")].filter((control) => !control.closest("[data-header-action]")).map((control) => control.textContent));
  expect(unnamed).toEqual([]);
  const expected = (await actions(wide)).filter((action) => action !== "more");
  expect(expected.length).toBeGreaterThan(8);

  const page = await open(browser);
  await page.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("dialog", { name: "Actions" })).toBeVisible();
  const offered = await actions(page);
  expect(expected.filter((action) => !offered.includes(action))).toEqual([]);
});

// openlore: scenario=ExtensionStatusesAreReadable spec=phone-layout
test("ExtensionStatusesAreReadable: in full, and updated while the sheet is open", async ({ browser }) => {
  const page = await phone(browser);
  const other = connect(world.server.wsUrl());
  await other.waitFor("hello", 30_000);
  other.send({ type: "prompt", text: "/status Tests: 128 passed on the last run, 2 skipped because they need a Windows machine" });
  await page.getByRole("button", { name: "More actions" }).click();
  const statuses = page.getByRole("list", { name: "Extension statuses" });
  await expect(statuses).toHaveText("Tests: 128 passed on the last run, 2 skipped because they need a Windows machine");
  await statuses.scrollIntoViewIfNeeded();
  await expect(statuses).toBeInViewport({ ratio: 1 });
  expect(await statuses.evaluate((list) => [...list.querySelectorAll("*")].some((element) => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== "inline"))).toBe(false);
  other.send({ type: "prompt", text: "/status Tests: 3 failed" });
  await expect(statuses).toHaveText("Tests: 3 failed");
  other.close();
});

// openlore: scenario=KeysReachTheShell spec=phone-layout
// openlore: scenario=LeavingKeepsTheProcess spec=phone-layout
test("KeysReachTheShell and LeavingKeepsTheProcess: the bytes a program reads, and the program still there", async ({ browser }) => {
  await writeFile(path.join(world.root, "keys.mjs"), 'process.stdin.setRawMode(true);process.stdin.on("data",d=>{console.log("<"+d.toString("hex")+">");if(d[0]===0x71)process.exit()});console.log("reading")');
  const page = await phone(browser);
  await entry(page, "Terminal").click();
  const rows = page.locator(".xterm-rows");
  await expect(rows).toContainText(/[$#>%]/);
  const box = (await page.locator(".xterm").boundingBox())!;
  expect(box.width).toBeGreaterThan(360);
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.type("node keys.mjs");
  await page.keyboard.press("Enter");
  await expect(rows).toContainText("reading");
  const keys = page.getByRole("toolbar", { name: "Terminal keys" });
  const control = keys.getByRole("button", { name: /^Ctrl/ });
  await control.click();
  await expect(control).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.type("c");
  await expect(rows).toContainText("<03>");
  await expect(control).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.type("c");
  await expect(rows).toContainText("<63>");
  for (const [name, bytes] of [["Esc", "1b"], ["Tab", "09"], ["Up", "1b5b41"], ["Down", "1b5b42"], ["Right", "1b5b43"], ["Left", "1b5b44"]] as const) {
    await keys.getByRole("button", { name, exact: true }).click();
    await expect(rows).toContainText(`<${bytes}>`);
  }
  // The terminal kept the focus, and with it the on-screen keyboard.
  await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
  await entry(page, "Chat").click();
  await expect(keys).toBeHidden();
  await entry(page, "Terminal").click();
  await expect(rows).toContainText("<1b5b44>");
  await page.locator(".xterm-helper-textarea").focus();
  await page.keyboard.type("z");
  await expect(rows).toContainText("<7a>");
  await page.keyboard.type("q");
});

/** A repository of skills, as the server reports one: enrolling a real one needs a Git remote. */
const TEAM_SKILLS = {
  id: "team",
  name: "team-resources-with-a-rather-long-name",
  path: "/srv/resource-repositories/team-resources-with-a-rather-long-name-ab12cd",
  resourceIds: [],
  containsExtensions: true,
  assessment: { repositoryId: "team", status: "updateable", branch: "main", upstream: "origin/main", localRevision: "1".repeat(40), upstreamRevision: "2".repeat(40), token: "t" },
  collection: {
    groups: [{ path: "engineering/reviews", label: "engineering/reviews" }, { path: "writing", label: "writing" }],
    skills: Array.from({ length: 24 }, (_, at) => ({
      relativePath: `${at % 2 ? "writing" : "engineering/reviews"}/skill-${at}`,
      name: `skill-${at}`,
      description: "Reads the change and says what would break, with the line it looked at.",
      group: at % 2 ? "writing" : "engineering/reviews",
      state: at < 3 ? "on-loaded" : "off",
    })),
  },
  removal: { allowed: true, deletesFiles: true, path: "/srv/resource-repositories/team-resources-with-a-rather-long-name-ab12cd" },
};

// openlore: scenario=ResourcesOpenOneAtATime spec=phone-layout
test("ResourcesOpenOneAtATime: a repository of many skills, the list, Settings, the conversation", async ({ browser }) => {
  for (const width of [390, 320]) {
    const context = await browser.newContext({ ...PHONE, viewport: { width, height: 664 } });
    contexts.push(context);
    const page = await context.newPage();
    page.on("pageerror", (error) => !error.message.startsWith("ResizeObserver loop") && errors.push(error.message));
    await page.routeWebSocket(/./, (socket) => {
      const server = socket.connectToServer();
      server.onMessage((payload) => {
        const message = JSON.parse(String(payload));
        const inventory = message.agentResources ?? message.inventory;
        if (!inventory?.repositories) return socket.send(payload);
        inventory.repositories.push(TEAM_SKILLS);
        socket.send(JSON.stringify(message));
      });
    });
    await page.goto(world.url);
    await expect(composer(page)).toBeEnabled();

    const fits = async (where: string) => {
      expect(await smallControls(page), `${where} at ${width}`).toEqual([]);
      const cut = await page.evaluate(() => {
        const dialog = [...document.querySelectorAll("[role=dialog]")].at(-1)!;
        return [...dialog.querySelectorAll<HTMLElement>("*")]
          .filter((element) => element.checkVisibility() && element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().right > window.innerWidth + 0.5)
          .map((element) => element.outerHTML.slice(0, 80));
      });
      expect(cut, `${where} at ${width}`).toEqual([]);
    };
    const settings = page.getByRole("dialog", { name: "Settings" });
    const resources = page.getByRole("dialog", { name: "Agent resources" });
    const search = resources.getByRole("textbox", { name: "Search resources" });
    const skills = resources.getByRole("region", { name: "Collection skills" });
    const row = resources.getByRole("button", { name: /^team-resources/ });

    for (const back of [() => page.goBack(), () => page.keyboard.press("Escape")]) {
      await page.getByRole("button", { name: "More actions" }).tap();
      await page.getByRole("button", { name: "Open settings" }).tap();
      await fits("Settings");
      await settings.getByRole("button", { name: "Manage agent resources" }).tap();
      await expect(row).toBeVisible();
      await fits("the list");
      await row.tap();
      await expect(skills).toBeVisible();
      await expect(search).toBeHidden();
      await skills.getByRole("button", { name: /^writing/ }).tap();
      await fits("a repository");
      await depth(page, 3);

      await back();
      await expect(search).toBeVisible();
      await expect(skills).toBeHidden();
      await depth(page, 2);
      await back();
      await expect(resources).toBeHidden();
      await expect(settings).toBeVisible();
      await depth(page, 1);
      await back();
      await expect(settings).toBeHidden();
      await expect(composer(page)).toBeVisible();
      await depth(page, 0);
    }

    // Removing asks first, and going back from the question answers no.
    await page.getByRole("button", { name: "More actions" }).tap();
    await page.getByRole("button", { name: "Open settings" }).tap();
    await settings.getByRole("button", { name: "Manage agent resources" }).tap();
    await row.tap();
    await resources.getByRole("button", { name: "Remove repository" }).tap();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect(skills).toBeVisible();
    for (const add of ["Add local folder", "Add Git repository"]) {
      await resources.getByRole("button", { name: "Back to agent resources" }).tap();
      await resources.getByRole("button", { name: add }).tap();
      await expect(resources.getByRole("heading", { name: add })).toBeVisible();
      await fits(add);
    }
  }
});

// openlore: scenario=ControlsFitAThumb spec=phone-layout
test("ControlsFitAThumb: every surface, sheet and question", async ({ browser }) => {
  const page = await phone(browser);
  await send(page, "LINES");
  await expect(page.getByText("Paragraph 60")).toBeInViewport();
  const fits = async (where: string) => expect(await smallControls(page), where).toEqual([]);
  await fits("Chat");
  for (const name of ["Files", "Sessions", "Plan", "Terminal"]) {
    await entry(page, name).click();
    await page.waitForTimeout(400);
    await fits(name);
  }
  await entry(page, "Files").click();
  await page.getByRole("button", { name: "readme.md", exact: true }).tap();
  await expect(page.getByRole("button", { name: "✎ edit" })).toBeVisible();
  await fits("a file");
  await entry(page, "Chat").click();
  for (const name of ["Go back to an earlier point", "Browse commits", "Choose what is shown", "Change the theme", "Open settings"]) {
    await page.getByRole("button", { name: "More actions" }).click();
    await fits("Actions");
    await page.getByRole("button", { name }).click();
    await expect(page.getByRole("dialog", { name: "Actions" })).toHaveCount(0);
    await page.waitForTimeout(300);
    await fits(name);
    await page.getByRole("button", { name: /^Close / }).last().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.getByRole("banner").getByRole("button", { name: /Ready/ }).click();
  await fits("Projects");
  // The entry of the dialog closed just before is taken away when the browser gets to it.
  await depth(page, 1);
  await page.goBack();
  await send(page, "ASK");
  await expect(page.getByRole("button", { name: /Keep the file/ })).toBeVisible();
  await fits("a question");
  await page.getByRole("button", { name: /Keep the file/ }).click();
  await expect(agent(page)).toHaveText("Ready");
});

// openlore: scenario=FocusingAFieldDoesNotZoom spec=phone-layout
test("FocusingAFieldDoesNotZoom: 16 px in every field, sign-in included, and zooming stays allowed", async ({ browser }) => {
  const fields = (page: Page) =>
    page.evaluate(() =>
      [...document.querySelectorAll("input:not([type='checkbox'], [type='radio'], [type='range'], [type='file']), textarea, select, .cm-content")].map((field) => Number.parseFloat(getComputedStyle(field).fontSize)),
    );
  const page = await phone(browser);
  expect(await page.locator("meta[name='viewport']").getAttribute("content")).not.toMatch(/user-scalable|maximum-scale/);
  await entry(page, "Sessions").click();
  await page.getByRole("searchbox", { name: /search/i }).waitFor();
  expect(Math.min(...(await fields(page)))).toBeGreaterThanOrEqual(16);
  await entry(page, "Files").click();
  await page.getByRole("button", { name: "readme.md", exact: true }).tap();
  await page.getByRole("button", { name: "✎ edit" }).click();
  await page.locator(".cm-content").waitFor();
  expect(Math.min(...(await fields(page)))).toBeGreaterThanOrEqual(16);

  const context = await browser.newContext({ ...PHONE, storageState: { cookies: [], origins: [] } });
  contexts.push(context);
  const stranger = await context.newPage();
  await stranger.goto(world.server.base);
  await expect(stranger.locator("input").first()).toBeVisible();
  expect(Math.min(...(await fields(stranger)))).toBeGreaterThanOrEqual(16);
  expect(await smallControls(stranger)).toEqual([]);
});

// openlore: scenario=TheHeaderHoldsStill spec=phone-layout
// No engine here pans the page as iOS does with its keyboard open; what is checked is what stops it:
// the drag is refused where nothing scrolls, and only there.
test("TheHeaderHoldsStill: a drag on the header or the composer is refused, one in the conversation scrolls it", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "the drag is dispatched through Chromium's protocol");
  const page = await phone(browser);
  await send(page, "LINES");
  await expect(page.getByText("Paragraph 60")).toBeInViewport();
  const client = await page.context().newCDPSession(page);
  await page.evaluate(() => {
    const moves: boolean[] = ((window as unknown as { moves: boolean[] }).moves = []);
    window.addEventListener("touchmove", (event) => moves.push(event.defaultPrevented), { passive: true });
  });
  const drag = async (locator: ReturnType<Page["locator"]>, dy: number) => {
    await page.evaluate(() => ((window as unknown as { moves: boolean[] }).moves.length = 0));
    const box = (await locator.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let step = 1; step <= 6; step += 1) await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (dy * step) / 6 }] });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return page.evaluate(() => [...new Set((window as unknown as { moves: boolean[] }).moves)]);
  };
  const header = page.getByRole("banner");
  for (const what of [header, composer(page)]) for (const dy of [90, -90]) expect(await drag(what, dy)).toEqual([true]);
  expect((await header.boundingBox())!.y).toBe(0);
  const main = page.getByRole("main");
  const before = await main.evaluate((element) => element.scrollTop);
  expect(await drag(main, 120)).not.toContain(true);
  await expect.poll(() => main.evaluate((element) => element.scrollTop)).toBeLessThan(before);
});

// openlore: scenario=TheShellLockOpensASheet spec=phone-layout
test("TheShellLockOpensASheet: what was checked and the rules, within the screen", async ({ browser }) => {
  // Node stands in for the sandbox runner, as in sandbox-rules.spec.ts: no command is run here.
  const doctor = path.join(import.meta.dirname, "../server/test/fixtures/fake-runner-doctor.cjs").replaceAll("\\", "/");
  const confined = await startPhoneWorld({ sandbox: { allowWrite: true, allowBash: true, bashRunner: process.execPath, bashShell: process.execPath } }, { NODE_OPTIONS: `--require "${doctor}"` });
  try {
    const page = await open(browser, { ...PHONE, viewport: { width: 320, height: 600 } }, confined.url);
    await page.getByRole("button", { name: "Sandbox rules and refusals" }).click();
    const sheet = page.getByRole("dialog", { name: "The agent's shell" });
    await expect(sheet.getByText("Your rules")).toBeVisible();
    await expect(sheet.getByTestId("confinement-details")).not.toBeEmpty();
    expect(await sheet.evaluate((dialog) => [...dialog.querySelectorAll("*")].filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1 || element.getBoundingClientRect().left < -1).length)).toBe(0);
    expect(await smallControls(page)).toEqual([]);
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    await expect(composer(page)).toBeVisible();
  } finally {
    await confined.stop();
  }
});

// openlore: scenario=EnterStartsALineOnTouch spec=phone-layout
test("EnterStartsALineOnTouch: one message, two lines; Control with Enter sends", async ({ browser }) => {
  const page = await phone(browser);
  await expect(composer(page)).not.toHaveAttribute("placeholder", /Enter/);
  await composer(page).click();
  await page.keyboard.type("one");
  await page.keyboard.press("Enter");
  await page.keyboard.type("two");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText(String.raw`heard: "one\ntwo"`)).toBeVisible();
  await composer(page).click();
  await page.keyboard.type("three");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText('heard: "three"')).toBeVisible();
});

// openlore: scenario=EditingASentMessageFits spec=phone-layout
test("EditingASentMessageFits: the editor and its buttons stay whole on screen, with a keyboard too, and Enter starts a line", async ({ browser }) => {
  const page = await phone(browser);
  await send(page, "LINES");
  await expect(page.getByText("Paragraph 60")).toBeInViewport();
  await send(page, "Hi");
  await expect(page.getByText('"Hi"')).toBeInViewport();
  await expect(agent(page)).toHaveText("Ready");
  const editor = page.locator("[data-prompt-editor]");
  /** The editor inside the part of the conversation that shows, and every label inside its button. */
  const whole = () =>
    expect
      .poll(() =>
        editor.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const main = element.closest("main")!.getBoundingClientRect();
          const cut = [...element.querySelectorAll("button")].filter((button) => button.scrollWidth > button.clientWidth).map((button) => button.textContent);
          const covered = [...element.querySelectorAll("button")].filter((button) => {
            const { left, right, top, bottom } = button.getBoundingClientRect();
            return [left + 8, (left + right) / 2, right - 8].some((x) => !button.contains(document.elementFromPoint(x, (top + bottom) / 2)));
          }).map((button) => button.textContent);
          return { above: box.top < main.top - 1, below: box.bottom > main.bottom + 1, wide: box.right > main.right || box.left < main.left, cut, covered };
        }),
      )
      .toEqual({ above: false, below: false, wide: false, cut: [], covered: [] });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 664 });
    const pencil = page.getByRole("button", { name: "Edit this prompt" }).last();
    expect(await pencil.locator("svg").evaluate((icon) => icon.getBoundingClientRect().width)).toBeGreaterThanOrEqual(20);
    await pencil.tap();
    await whole();
    expect(await smallControls(page)).toEqual([]);
    // A keyboard that takes the bottom of the page.
    await page.setViewportSize({ width, height: 400 });
    await whole();
    await page.setViewportSize({ width, height: 664 });
    await editor.getByRole("button", { name: "cancel" }).tap();
    await expect(editor).toHaveCount(0);
    await noOverflow(page);
  }
  await page.getByRole("button", { name: "Edit this prompt" }).last().tap();
  const field = page.getByRole("textbox", { name: "Edit prompt" });
  await field.fill("one");
  await field.press("End");
  await field.press("Enter");
  await field.pressSequentially("two");
  await expect(field).toHaveValue("one\ntwo");
  await editor.getByRole("button", { name: "send" }).tap();
  await expect(page.getByText('"one\\ntwo"')).toBeInViewport();
  await expect(page.getByText('"Hi"')).toHaveCount(0);
});

// openlore: scenario=ANarrowWindowWithAMouseStillSends spec=phone-layout
test("ANarrowWindowWithAMouseStillSends", async ({ browser }) => {
  const page = await phone(browser, { ...DESKTOP, viewport: { width: 390, height: 664 } });
  await composer(page).click();
  await page.keyboard.type("from a mouse");
  await page.keyboard.press("Enter");
  await expect(page.getByText('heard: "from a mouse"')).toBeVisible();
});

// openlore: scenario=CompletionsStillTakeEnter spec=phone-layout
test("CompletionsStillTakeEnter", async ({ browser }) => {
  const page = await phone(browser);
  await composer(page).click();
  await page.keyboard.type("/stat");
  await expect(page.getByText("Change the published status")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(composer(page)).toHaveValue(/^\/status ?$/);
});

// openlore: scenario=TypingKeepsTheComposerVisible spec=phone-layout
test("TypingKeepsTheComposerVisible: a keyboard that resizes the page, and one that only covers it", async ({ browser }) => {
  const page = await phone(browser);
  const bottom = async () => {
    const box = (await composer(page).boundingBox())!;
    return box.y + box.height;
  };
  const atRest = await bottom();
  // Android: the page itself gets shorter.
  await page.setViewportSize({ width: 390, height: 380 });
  expect(await bottom()).toBeLessThan(380);
  await page.setViewportSize({ width: 390, height: 664 });
  expect(await bottom()).toBeCloseTo(atRest, 0);
  // iOS: only the visual viewport shrinks, and may be panned.
  const keyboard = (height: number | null, offsetTop = 0) =>
    page.evaluate(
      ([height, offsetTop]) => {
        const viewport = window.visualViewport!;
        for (const [name, value] of [["height", height], ["offsetTop", offsetTop]] as const) {
          if (height === null) delete (viewport as unknown as Record<string, unknown>)[name];
          else Object.defineProperty(viewport, name, { configurable: true, value });
        }
        viewport.dispatchEvent(new Event("resize"));
      },
      [height, offsetTop] as const,
    );
  await keyboard(330, 40);
  await expect(nav(page)).toHaveCount(0);
  const box = (await composer(page).boundingBox())!;
  expect(box.y).toBeGreaterThan(40);
  expect(box.y + box.height).toBeLessThanOrEqual(370);
  await keyboard(null);
  await expect(nav(page)).toBeVisible();
  expect(await bottom()).toBeCloseTo(atRest, 0);
});

// openlore: scenario=SafeAreasAreRespected spec=phone-layout
test("SafeAreasAreRespected: header, bar, surfaces and sheets stay inside the insets", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium emulates insets");
  const page = await phone(browser);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: { top: 47, bottom: 34, left: 20, right: 20 } } as never);
  await page.waitForTimeout(200);
  const outside = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("button, select, input, textarea, h2")]
        .filter((element) => !element.closest("[inert]") && element.checkVisibility() && !element.matches(".xterm-helper-textarea"))
        .map((element) => [element.getAttribute("aria-label") ?? element.textContent, element.getBoundingClientRect()] as const)
        .filter(([, box]) => box.width > 1 && box.top < window.innerHeight && (box.top < 47 || box.left < 20 || box.right > window.innerWidth - 20))
        .map(([name]) => name),
    );
  expect(await outside()).toEqual([]);
  const bar = (await nav(page).boundingBox())!;
  expect(bar.y + bar.height).toBeLessThanOrEqual(664 - 34);
  for (const name of ["Files", "Sessions"]) {
    await entry(page, name).click();
    await page.waitForTimeout(300);
    expect(await outside(), name).toEqual([]);
  }
  await entry(page, "Chat").click();
  await page.getByRole("button", { name: "More actions" }).click();
  expect(await outside()).toEqual([]);
  await page.getByRole("button", { name: "Open settings" }).click();
  await page.waitForTimeout(300);
  expect(await outside()).toEqual([]);
  expect(await page.getByRole("dialog").evaluate((panel) => Number.parseFloat(getComputedStyle(panel).paddingBottom))).toBe(34);
});

// openlore: scenario=ARequestIsDistinctInBothThemes spec=extension-question-context
test("ARequestIsDistinctInBothThemes: a question, on a phone and on a wide screen", async ({ browser }) => {
  for (const options of [PHONE, DESKTOP]) {
    for (const colorScheme of ["light", "dark"] as const) {
      const page = await open(browser, { ...options, colorScheme });
      await send(page, "ASK");
      const question = page.getByRole("region", { name: "What about the old report?" });
      await expect(question).toBeVisible();
      const [its, page_] = await Promise.all([question.evaluate((element) => getComputedStyle(element).backgroundColor), page.evaluate(() => getComputedStyle(document.body).backgroundColor)]);
      expect(its).not.toBe(page_);
      expect(await lowContrast(question), `${colorScheme}`).toEqual([]);
      await question.getByRole("button", { name: /Keep the file/ }).click();
      await expect(question).toHaveCount(0);
    }
  }
});
