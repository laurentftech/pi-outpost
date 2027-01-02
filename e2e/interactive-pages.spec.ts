/**
 * Interactive pages in the running app: a scripted model calls `present_page`, and the page is
 * used by hand, then tries to reach out of its frame.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

/** A curve whose amplitude the reader sets, drawn with D3. */
const CURVE = `<h3>y = a · sin(x)</h3>
<label>a <input id="a" type="range" min="1" max="5" value="2"><output id="v">2</output></label>
<svg id="plot" viewBox="0 0 400 160" role="img" aria-label="Sine curve"></svg>
<script>
  const x = d3.scaleLinear([0, 12], [30, 390]), y = d3.scaleLinear([-5, 5], [150, 10]);
  const svg = d3.select("#plot");
  svg.append("g").attr("transform", "translate(0,80)").call(d3.axisBottom(x));
  const line = svg.append("path").attr("fill", "none").attr("stroke", "var(--c1)").attr("stroke-width", 2);
  function draw() {
    const a = +document.getElementById("a").value;
    document.getElementById("v").textContent = a;
    line.attr("d", d3.line(t => x(t), t => y(a * Math.sin(t)))(d3.range(0, 12, 0.1)));
  }
  document.getElementById("a").oninput = draw; draw();
</script>`;

/** Formulas in the text, an amount, and a script that writes with `${…}`. */
const FORMULA = `<p id="law">Law: $m \\ddot{x} + k x = 0$.</p><label id="mass">Mass ($m$): <output id="v"></output></label><p id="price">from $5 to $10</p>
<script>const m = 3; document.getElementById("v").textContent = \`${"$"}{m} kg\`;</script>`;

/** Tries each way out, writes what happened, then tries to take its frame elsewhere. */
const escape = (outside: string) => `<p id="said"></p><script>
  const said = [];
  for (const [name, target] of [["parent", () => parent.document.title], ["app", () => parent.parent.localStorage.length], ["top", () => top.document.title]]) {
    try { target(); said.push(name + " open"); } catch { said.push(name + " closed"); }
  }
  said.push(typeof RTCPeerConnection === "undefined" ? "no webrtc" : "webrtc");
  said.push(window.open(${JSON.stringify(outside)} + "/popup") ? "popup" : "no popup");
  new Image().src = ${JSON.stringify(outside)} + "/picture";
  navigator.sendBeacon(${JSON.stringify(outside)} + "/beacon", "x");
  fetch(${JSON.stringify(outside)} + "/fetch", { mode: "no-cors" }).then(() => said.push("network"), () => said.push("no network")).then(() => {
    document.getElementById("said").textContent = said.join(", ");
    setTimeout(() => { location.href = ${JSON.stringify(outside)} + "/left"; }, 300);
  });
</script>`;

let server: Awaited<ReturnType<typeof startServer>>;
let model: { close: () => unknown };
let outside: { url: string; asked: string[]; close: () => unknown };
const pages: Record<string, { title: string; html: string }> = {};

async function listen(handler: Parameters<typeof createServer>[1]) {
  const http = createServer(handler!);
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, close: () => http.close() };
}

test.beforeAll(async () => {
  test.setTimeout(120_000);
  const asked: string[] = [];
  outside = { ...(await listen((req, res) => { asked.push(req.url!); res.end("outside"); })), asked };
  Object.assign(pages, {
    curve: { title: "Amplitude", html: CURVE },
    escape: { title: "Escape", html: escape(outside.url) },
    links: { title: "Links", html: `<a id="in" href="#there">down</a> <a id="top" href="#">top</a> <a id="out" href="${outside.url}/link">out</a><form action="${outside.url}/form"><button>send</button></form><p id="there">still here</p>` },
    broken: { title: "Broken", html: `<p>half</p><script>missingFunction();</script>` },
    refused: { title: "Refused", html: `<script src="https://d3js.org/d3.v7.min.js"></script>` },
    formula: { title: "Formula", html: FORMULA },
    tall: { title: "Tall", html: `<div style="min-height:100vh">tall</div>` },
  });
  const scripted = await listen(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.method !== "POST") return void res.writeHead(404).end();
    const { messages } = JSON.parse(body) as { messages: { role: string; content: unknown }[] };
    const last = messages.at(-1)!;
    const text = typeof last.content === "string" ? last.content : (last.content as { text?: string }[]).map((part) => part.text ?? "").join("");
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta: unknown, finish: string | null = null) =>
      res.write(`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "scripted", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    const asks = last.role === "user" ? pages[text.trim()] : undefined;
    if (asks) {
      send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${messages.length}`, type: "function", function: { name: "present_page", arguments: JSON.stringify(asks) } }] });
      send({}, "tool_calls");
    } else {
      send({ role: "assistant", content: `REPLY ${text.slice(0, 200).replace(/[<>\n]/g, " ")}` });
      send({}, "stop");
    }
    res.end("data: [DONE]\n\n");
  });
  model = scripted;
  const root = await makeWorkspace({ "README.md": "# project\n" });
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  await writeFile(
    path.join(root, ".pi-agent", "models.json"),
    JSON.stringify({ providers: { scripted: { baseUrl: `${scripted.url}/v1`, api: "openai-completions", apiKey: "none", models: [{ id: "scripted", contextWindow: 32768, maxTokens: 4096 }] } } }),
  );
  await writeFile(path.join(root, ".pi-agent", "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted" }));
  server = await startServer(root, { terminal: { enabled: false }, server: { allowedOrigins: [new URL(process.env.PI_E2E_HOST_URL!).origin] } });
});

test.afterAll(async () => {
  await server?.stop();
  model?.close();
  outside?.close();
});

const composer = (page: Page) => page.getByRole("textbox").last();
/** The agent's page: the frame in the application's frame. */
const drawn = (page: Page, testId = "interactive-page") => page.getByTestId(testId).last().contentFrame().locator("iframe").contentFrame();
async function open(page: Page) {
  await page.goto(`${server.base}/?token=${server.token}`);
  await expect(composer(page)).toBeEditable({ timeout: 60_000 });
}
async function say(page: Page, text: string) {
  const replies = page.getByText(/^REPLY /);
  const before = await replies.count();
  await composer(page).fill(text);
  await composer(page).press("Enter");
  await expect(replies).toHaveCount(before + 1, { timeout: 30_000 });
}

// openlore: scenario=TheAgentDrawsAPage spec=interactive-pages
// openlore: scenario=AReopenedConversationDrawsThePageAgain spec=interactive-pages
// openlore: scenario=TheReaderEnlargesAndKeepsThePage spec=interactive-pages
test("the reader handles the page, enlarges it, keeps it, and finds it again", async ({ page }) => {
  await open(page);
  await say(page, "curve");
  const view = drawn(page);
  const curve = view.locator("#plot > path");
  await expect(curve).toHaveAttribute("d", /^M30,80/);
  const before = await curve.getAttribute("d");
  await view.locator("#a").fill("5");
  await expect(view.locator("#v")).toHaveText("5");
  expect(await curve.getAttribute("d")).not.toBe(before);
  // Its height follows its content: nothing to scroll.
  const box = (await page.getByTestId("interactive-page").boundingBox())!;
  const content = (await view.locator("#page").boundingBox())!;
  expect(Math.abs(box.height - content.height)).toBeLessThan(4);

  await page.getByRole("button", { name: "⤢ enlarge" }).click();
  const large = drawn(page, "interactive-page-large");
  await expect(large.locator("#plot > path")).toBeVisible();
  // Escape pressed inside the page closes the view around it.
  await large.locator("#a").focus();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("interactive-page-large")).toHaveCount(0);

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "⤓ download .html" }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe("Amplitude.html");
  const kept = await readFile(await file.path(), "utf8");
  const alone = await page.context().newPage();
  const requests: string[] = [];
  alone.on("request", (request) => requests.push(request.url()));
  await alone.setContent(kept);
  await expect(alone.locator("#plot > path")).toHaveAttribute("d", /^M30,80/);
  expect(requests.filter((url) => url.startsWith("http"))).toEqual([]);
  await alone.close();

  await page.reload();
  await expect(drawn(page).locator("#plot > path")).toHaveAttribute("d", before!, { timeout: 60_000 });
});

// openlore: scenario=ThePageWorksInTheWidget spec=interactive-pages
test("in the widget on another site, a page loads D3 from the server, works and is kept", async ({ page }) => {
  const host = new URL(process.env.PI_E2E_HOST_URL!);
  host.searchParams.set("server", server.base);
  host.searchParams.set("token", server.token);
  await page.goto(host.toString());
  await expect(composer(page)).toBeEditable({ timeout: 60_000 });
  await say(page, "curve");
  const view = drawn(page);
  const curve = view.locator("#plot > path");
  await expect(curve).toHaveAttribute("d", /^M30,80/);
  const before = await curve.getAttribute("d");
  await view.locator("#a").fill("5");
  await expect(curve).not.toHaveAttribute("d", before!);
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "⤓ download .html" }).last().click();
  expect(await readFile(await (await downloading).path(), "utf8")).toContain("d3js.org v7");
});

// openlore: scenario=ThePageFollowsTheTheme spec=interactive-pages
test("the page follows the theme without losing what the reader did in it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await open(page);
  await say(page, "curve");
  const view = drawn(page);
  await view.locator("#a").fill("4");
  const root = view.locator("html");
  const first = await root.getAttribute("data-theme");
  const colour = () => view.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor);
  const before = await colour();
  await page.getByRole("button", { name: /^More actions/ }).click();
  await page.getByRole("menuitem", { name: /theme/i }).click();
  await page.getByRole("menuitemradio", { name: first === "dark" ? "Light" : "Dark" }).click();
  await expect(root).toHaveAttribute("data-theme", first === "dark" ? "light" : "dark");
  expect(await colour()).not.toBe(before);
  await expect(view.locator("#v")).toHaveText("4");
});

// openlore: scenario=ThePageReachesNothing spec=interactive-pages
test("a page reaches neither the network, nor the application, and cannot leave its frame", async ({ page }) => {
  await open(page);
  await say(page, "escape");
  const view = drawn(page);
  await expect(view.locator("#said")).toHaveText("parent closed, app closed, top closed, no webrtc, no popup, no network");
  await expect(page.getByTestId("interactive-page-error").last()).toContainText("Blocked, the page has no network");
  await page.waitForTimeout(1_500);
  expect(outside.asked).toEqual([]);
  expect(page.context().pages()).toHaveLength(1);
});

// openlore: scenario=ALinkDoesNotReplaceThePage spec=interactive-pages
test("a link or a form of the page sends nothing, and leaves the page in place", async ({ page }) => {
  await open(page);
  await say(page, "links");
  const view = drawn(page);
  const asked = outside.asked.length;
  for (const id of ["#in", "#top", "button"]) await view.locator(id).click();
  await expect(page.getByTestId("interactive-page-card").last().getByTestId("interactive-page-error")).toHaveCount(0);
  await view.locator("#out").click();
  await expect(page.getByTestId("interactive-page-error").last()).toContainText(`Link not opened, the page has no network: ${outside.url}/link`);
  await page.waitForTimeout(500);
  await expect(view.locator("#there")).toHaveText("still here");
  expect(outside.asked.length).toBe(asked);
});

// openlore: scenario=AFormulaInTheTextIsDrawn spec=interactive-pages
// openlore: scenario=AnAmountIsNotAFormula spec=interactive-pages
test("a formula of the page's text is drawn, here and in the downloaded file", async ({ page }) => {
  await open(page);
  await say(page, "formula");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "⤓ download .html" }).last().click();
  const alone = await page.context().newPage();
  await alone.setContent(await readFile(await (await downloading).path(), "utf8"));
  for (const view of [drawn(page), alone]) {
    await expect(view.locator("#v")).toHaveText("3 kg");
    await expect(view.locator("#price")).toHaveText("from $5 to $10");
    await expect(view.locator("math")).toHaveCount(2);
    const law = view.locator("#law");
    expect(await law.evaluate((e) => (e as HTMLElement).innerText)).not.toMatch(/[$\\]/);
    expect((await law.locator("math").boundingBox())!.width).toBeGreaterThan(40);
    // The label is a flex row: its sentence stays in one piece, "(" against the formula.
    const gap = await view.locator("#mass").evaluate((label) => {
      const before = document.createRange();
      before.selectNodeContents(label.querySelector("page-text")!.firstChild!);
      return label.querySelector("math")!.getBoundingClientRect().left - before.getBoundingClientRect().right;
    });
    expect(Math.abs(gap)).toBeLessThan(3);
  }
  await alone.close();
});

// openlore: scenario=AnErrorOfThePageIsShown spec=interactive-pages
test("a page that fails says so, and the reader can ask for a correction", async ({ page }) => {
  await open(page);
  await say(page, "broken");
  const said = page.getByTestId("interactive-page-error").last();
  await expect(said).toContainText("missingFunction is not defined");
  await said.getByRole("button").click();
  await expect(composer(page)).toHaveValue(/The interactive page "Broken" met this error: .*missingFunction/);
});

// openlore: scenario=APageThatCannotWorkIsRefused spec=interactive-pages
test("a refused page is not drawn, and the agent reads why", async ({ page }) => {
  await open(page);
  const before = await page.getByTestId("interactive-page").count();
  await say(page, "refused");
  await expect(page.getByText(/^REPLY /).last()).toContainText("D3 7 is already there");
  await expect(page.getByTestId("interactive-page")).toHaveCount(before);
});

// openlore: scenario=ThePageIsAsHighAsItsContent spec=interactive-pages
test("a page as high as its window does not grow without end", async ({ page }) => {
  await open(page);
  await say(page, "tall");
  await page.waitForTimeout(500);
  const first = (await page.getByTestId("interactive-page").last().boundingBox())!.height;
  await page.waitForTimeout(700);
  expect((await page.getByTestId("interactive-page").last().boundingBox())!.height).toBe(first);
});
