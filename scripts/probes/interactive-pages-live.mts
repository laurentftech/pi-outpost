/**
 * interactive-pages with a real model: does it think of `present_page` when nobody names it, and
 * do its pages work? Each page is used as a reader would (every slider, select and button moved),
 * in the running app, then photographed on a wide and a phone-sized window.
 *
 * Build web first, then:
 *   OUT=/some/dir node --import tsx/esm scripts/probes/interactive-pages-live.mts [provider/model]
 *
 * ONLY=name,name plays those turns alone. KEEP=1 prints the address first and leaves the server
 * up after the turns, to watch them and to go on by hand.
 *
 * Takes only that provider's API key from ~/.pi/agent/auth.json, never an OAuth login, whose
 * refresh in a copy would spend the real one.
 */
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium, expect, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../../server/test/harness.mjs";

const [provider, id] = (process.argv[2] ?? "google/gemini-2.5-flash").split("/") as [string, string];
// A directory of its own: a fixed name in the shared temporary folder could be someone else's link
const OUT = process.env.OUT ?? (await mkdtemp(path.join(os.tmpdir(), "interactive-pages-live-")));
await mkdir(OUT, { recursive: true });
console.log(`screenshots and messages in ${OUT}`);

const CSV = ["mois,region,ventes_keur"];
for (const [r, region] of ["Nord", "Sud", "Est", "Ouest"].entries())
  for (let m = 1; m <= 12; m++) CSV.push(`2026-${String(m).padStart(2, "0")},${region},${Math.round(100 + 25 * r + 40 * Math.sin((m + 2 * r) / 2) + 3 * m)}`);

/** `fresh`: in a conversation of its own, so that one page does not suggest the next. */
const TURNS = [
  { name: "oscillateur", fresh: false, wants: true, text: "Explique-moi comment l'amortissement change le comportement d'un oscillateur masse-ressort." },
  { name: "oscillateur-demande", fresh: false, wants: true, text: "Je voudrais aussi pouvoir faire varier la masse, et voir la courbe réagir." },
  { name: "ventes", fresh: true, wants: true, text: "Regarde ventes.csv et aide-moi à explorer comment les ventes évoluent selon les régions." },
  { name: "let-const", fresh: true, wants: false, text: "Quelle est la différence entre let et const en JavaScript ?" },
];

const auth = JSON.parse(await readFile(path.join(os.homedir(), ".pi/agent/auth.json"), "utf8"));
if (auth[provider]?.type !== "api_key") throw new Error(`No API key for ${provider} in ~/.pi/agent/auth.json`);
const root = await makeWorkspace({ "README.md": "# Ventes\n", "ventes.csv": `${CSV.join("\n")}\n` });
const agentDir = path.join(root, ".pi-agent");
await mkdir(agentDir, { recursive: true });
await writeFile(path.join(agentDir, "auth.json"), JSON.stringify({ [provider]: auth[provider] }), { mode: 0o600 });
await writeFile(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: provider, defaultModel: id }));
const server = await startServer(root, { noSkills: false, terminal: { enabled: false } });
if (process.env.KEEP) console.log(`open ${server.base}/?token=${server.token}`);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 950 } });
const frames: any[] = [];
let socket: string | undefined;
page.on("pageerror", (error) => console.log(`  !! application error: ${error.message}`));
page.on("websocket", (ws) => {
  socket = ws.url();
  ws.on("framereceived", ({ payload }) => {
    try { frames.push(JSON.parse(String(payload))); } catch { /* not a message */ }
  });
});

/** Moves every control of the page; says which changed nothing that can be seen. */
async function handle(p: Page) {
  const view = p.getByTestId("interactive-page").last().contentFrame().locator("iframe").contentFrame();
  await view.locator("#page").waitFor({ timeout: 15_000 });
  await p.waitForTimeout(1_000);
  const shown = async () => (await p.getByTestId("interactive-page").last().screenshot()).toString("base64");
  const report: string[] = [];
  for (const control of await view.locator("input[type=range]:visible, select:visible, button:visible, input[type=checkbox]:visible").all()) {
    const kind = await control.evaluate((e) => `${e.tagName.toLowerCase()}${(e as HTMLInputElement).type ? `:${(e as HTMLInputElement).type}` : ""} #${e.id}`);
    // The control itself moves: what counts is the drawing and the text around it
    const drawing = () => view.locator("#page").evaluate((e) => [...e.querySelectorAll("svg, canvas, output, span, td, p")].map((n) => (n instanceof HTMLCanvasElement ? n.toDataURL() : n.outerHTML)).join("\n"));
    const before = await drawing();
    if (kind.startsWith("input:range")) await control.evaluate((e: any) => { const old = e.value; e.value = e.max; if (e.value === old) e.value = e.min; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); });
    else if (kind.startsWith("select")) await control.selectOption({ index: (await control.locator("option").count()) - 1 });
    else await control.click();
    await p.waitForTimeout(500);
    report.push(`${kind}: ${(await drawing()) === before ? "NO CHANGE" : "responds"}`);
  }
  const overflow = await view.locator("#page").evaluate((e) => e.scrollWidth - e.clientWidth);
  return { report, overflow, svg: await view.locator("svg").count(), canvas: await view.locator("canvas").count(), bytes: (await shown()).length };
}

try {
  await page.goto(`${server.base}/?token=${server.token}`);
  const composer = page.getByRole("textbox").last();
  await expect(composer).toBeEditable({ timeout: 60_000 });
  for (const turn of TURNS) {
    if (process.env.ONLY && !process.env.ONLY.split(",").includes(turn.name)) continue;
    if (turn.fresh) {
      await page.evaluate((url) => new Promise<void>((resolve) => { const ws = new WebSocket(url); ws.onopen = () => { ws.send(JSON.stringify({ type: "new_session" })); setTimeout(() => { ws.close(); resolve(); }, 2_000); }; }), socket!);
      await expect(page.getByTestId("interactive-page-card")).toHaveCount(0);
    }
    const from = frames.length;
    const started = Date.now();
    console.log(`\n=== ${turn.name}: ${turn.text}`);
    await composer.fill(turn.text);
    await composer.press("Enter");
    // pi tries again by itself after a provider's error, seconds after the turn said it ended
    const ended = () => {
      const turns = frames.slice(from).filter((m) => ["agent_start", "agent_end", "assistant_end"].includes(m.type));
      return turns.at(-1)?.type === "agent_end" && !turns.findLast((m) => m.type === "assistant_end")?.item?.errorMessage;
    };
    const failed = () => frames.slice(from).filter((m) => m.type === "agent_start" || m.type === "agent_end").at(-1)?.type === "agent_end";
    for (let waited = 0, quiet = 0; !ended() && waited < 150 && quiet < 20; waited++) {
      await page.waitForTimeout(1_000);
      quiet = failed() ? quiet + 1 : 0;
    }
    const seen = frames.slice(from);
    console.log(`  ${ended() ? "ended" : "STILL RUNNING"} after ${Math.round((Date.now() - started) / 1000)}s`);
    await writeFile(path.join(OUT, `${turn.name}.frames.json`), JSON.stringify(seen, null, 1));
    const starts = seen.filter((m) => m.type === "tool_start");
    for (const call of starts) {
      const end = seen.find((m) => m.type === "tool_end" && m.toolCallId === call.toolCallId);
      console.log(`  tool ${call.toolName} ${end?.isError ? "FAILED" : "ok"}`);
    }
    for (const m of seen) if (m.type === "assistant_end" && m.item?.errorMessage) console.log(`  model error: ${m.item.errorMessage}`);
    const pages = starts.filter((m) => m.toolName === "present_page").length;
    console.log(`  present_page called ${pages} time(s), ${turn.wants ? "wanted" : "not wanted"}`);
    if (pages > 0 && (await page.getByTestId("interactive-page").count()) > 0) {
      const card = page.getByTestId("interactive-page-card").last();
      await card.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1_000);
      await card.screenshot({ path: path.join(OUT, `${turn.name}-first.png`) });
      console.log("  page:", JSON.stringify(await handle(page), null, 1).replace(/\n/g, "\n  "));
      const error = card.getByTestId("interactive-page-error");
      console.log(`  error line: ${(await error.count()) ? (await error.innerText()).split("\n")[0] : "none"}`);
      await card.screenshot({ path: path.join(OUT, `${turn.name}-handled.png`) });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(800);
      await card.screenshot({ path: path.join(OUT, `${turn.name}-phone.png`) });
      await page.setViewportSize({ width: 1280, height: 950 });
    }
    await page.screenshot({ path: path.join(OUT, `${turn.name}-window.png`) });
  }
} finally {
  await browser.close();
  if (process.env.KEEP) {
    console.log("\nturns done, server left up: Ctrl-C stops it");
    await new Promise<void>((resolve) => { process.once("SIGINT", resolve); process.once("SIGTERM", resolve); });
  }
  await server.stop();
}
