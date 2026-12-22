/**
 * Probe: what Cmd/Ctrl+V and Cmd/Ctrl+C do in the posters extension's view, framed as Claude
 * Desktop frames it, with the browser's real clipboard (headless Chromium keeps its own, so the
 * Mac's is not touched). Counts the paste events reaching the canvas, and what the page gained.
 *
 * Needs the view built: `npm run build:viewer-poster --workspace @pi-outpost/mcp`.
 * Run: node --import tsx scripts/probes/poster-paste.mts
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Frame } from "playwright";
import { build } from "esbuild";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { POSTER_EXAMPLE } from "../../posters/src/guide.ts";
import { createPosterServer, viewUriFor } from "../../mcp/src/posters/server.ts";
import { LocalPosterStore } from "../../mcp/src/posters/store.ts";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const viewHtml = await fs.readFile(path.join(repo, "mcp/dist/viewer-poster/poster.html"), "utf8");
const hostScript = (await build({ entryPoints: [path.join(repo, "e2e/mcp-host/host.ts")], bundle: true, format: "iife", platform: "browser", write: false, logLevel: "silent" })).outputFiles[0]!.text;
const folder = await fs.mkdtemp(path.join(os.tmpdir(), "poster-insert-store-"));
const server = createPosterServer({ store: await LocalPosterStore.open(folder), viewHtml });
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await server.connect(serverSide);
const client = new Client({ name: "probe", version: "1" });
await client.connect(clientSide);
const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args }) as Promise<{ content: Array<{ text?: string }> }>;
const id = (JSON.parse((await call("create_poster", { title: "Insert", html: POSTER_EXAMPLE.html, css: POSTER_EXAMPLE.css, format: POSTER_EXAMPLE.format })).content[0]!.text!) as { id: string }).id;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
await page.exposeFunction("relayToolCall", (params: { name: string; arguments?: Record<string, unknown> }) => call(params.name, params.arguments ?? {}));
await page.setContent(`<!doctype html><body style="margin:0"><script>${hostScript}</script></body>`);
const { contents } = await client.readResource({ uri: viewUriFor(viewHtml) });
await page.evaluate(
  ({ html, toolResult }) => window.startHost({ html, toolInput: {}, toolResult: toolResult as never, theme: "light", downloadFile: true, sandbox: "allow-scripts allow-same-origin" }),
  { html: (contents[0] as { text: string }).text, toolResult: await call("show_poster", { id }) },
);
await page.evaluate(() => {
  (document.querySelector("#view") as HTMLIFrameElement).style.height = "900px";
});
const view = page.frameLocator("#view");
const gjs = view.frameLocator("iframe.gjs-frame");
await gjs.locator(".rule h2").first().waitFor({ timeout: 20_000 });
await page.waitForTimeout(800);
const frame = async (): Promise<Frame> => {
  for (const candidate of page.frames()) if (await candidate.$(".poster")) return candidate;
  throw new Error("no canvas frame");
};

// A page on a secure origin, to write to the clipboard as another application would.
const other = await browser.newPage();
await other.context().grantPermissions(["clipboard-read", "clipboard-write"]);
await other.route("http://127.0.0.1:9/", (route) => route.fulfill({ contentType: "text/html", body: "<body>other</body>" }));
await other.goto("http://127.0.0.1:9/");
async function onClipboard(kind: "text" | "html" | "image") {
  await other.bringToFront();
  await other.evaluate(async (wanted) => {
    if (wanted === "text") return navigator.clipboard.writeText("Pasted text");
    if (wanted === "html") return navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob(['<p style="font-size:90px;color:red" class="MsoNormal">Pasted <b>rich</b></p>'], { type: "text/html" }), "text/plain": new Blob(["Pasted rich"], { type: "text/plain" }) })]);
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
    canvas.getContext("2d")!.fillRect(0, 0, 300, 200);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!), "image/png"));
    return navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  }, kind);
  await page.bringToFront();
}
const canvas = await frame();
await canvas.evaluate(() => {
  (window as unknown as { pastes: string[] }).pastes = [];
  document.addEventListener("paste", (event) => (window as unknown as { pastes: string[] }).pastes.push([...event.clipboardData!.types].join("+")), true);
});
const state = () => canvas.evaluate(() => ({ elements: document.querySelectorAll('[data-gjs-type="wrapper"] *').length, images: document.querySelectorAll("img").length, pastes: (window as unknown as { pastes: string[] }).pastes.splice(0), heading: document.querySelector(".rule h2")!.innerHTML.slice(0, 200) }));
console.log("start", JSON.stringify(await state()));
for (const kind of ["text", "html", "image"] as const) {
  await onClipboard(kind);
  await gjs.locator(".rule h2").first().click();
  await page.keyboard.press("ControlOrMeta+V");
  await page.waitForTimeout(400);
  console.log(`paste ${kind}, element selected:`, JSON.stringify(await state()));
}
for (const kind of ["text", "html", "image"] as const) {
  await onClipboard(kind);
  await gjs.locator(".rule h2").first().dblclick();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("ControlOrMeta+V");
  await page.waitForTimeout(400);
  console.log(`paste ${kind}, text being corrected:`, JSON.stringify(await state()));
  await gjs.locator(".rule h2").nth(1).click();
}
await view.locator("button[data-action=insert]").click();
await view.locator('[data-insert]').nth(2).click({ timeout: 5000 });
await page.waitForTimeout(300);
await gjs.locator(".poster-shape").first().click();
await page.keyboard.press("ControlOrMeta+C");
await page.keyboard.press("ControlOrMeta+V");
await page.waitForTimeout(400);
console.log("shapes after copy + paste:", JSON.stringify(await canvas.evaluate(() => [...document.querySelectorAll(".poster-shape")].map((shape) => { const { x, y } = shape.getBoundingClientRect(); return [Math.round(x), Math.round(y)]; }))));
// tsx names the functions below through a helper the page does not have.
await canvas.evaluate("globalThis.__name = (made) => made");
// Is a font installed on this computer drawn by name, on screen and through the exports' picture (SVG foreignObject)?
console.log("OpenDyslexic:", JSON.stringify(await canvas.evaluate(async () => {
  const width = (font: string) => { const span = document.createElement("span"); span.style.cssText = `position:absolute;font:40px ${font}`; span.textContent = "Bonjour"; document.body.append(span); const { width } = span.getBoundingClientRect(); span.remove(); return Math.round(width); };
  const ink = async (font: string) => {
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="80"><foreignObject width="400" height="80"><div xmlns="http://www.w3.org/1999/xhtml" style="font:40px ${font}">Bonjour</div></foreignObject></svg>`)}`;
    await image.decode();
    const context = Object.assign(document.createElement("canvas"), { width: 400, height: 80 }).getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, 400, 80);
    let right = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 100) right = Math.max(right, ((i - 3) / 4) % 400);
    return right;
  };
  return { screen: { OpenDyslexic: width("OpenDyslexic,serif"), missing: width("NoSuchFont,serif") }, exported: { OpenDyslexic: await ink("OpenDyslexic,serif"), missing: await ink("NoSuchFont,serif") } };
})));
await browser.close();
await client.close();
await fs.rm(folder, { recursive: true, force: true });
