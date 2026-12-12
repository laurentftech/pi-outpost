import { readFile, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { devices, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { makeWorkspace, startServer, type HarnessServer } from "../server/test/harness.mjs";

/**
 * "Connect a phone", from the Settings panel to a second browser signed in by the address the QR
 * code holds. The `tailscale` program is a stand-in; what it would do on the network - end TLS for
 * the tailnet name and pass the bytes on, Host header included - is done here by a small relay.
 */
const serverTests = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "server", "test");
const HOST = "machine.example-tailnet.ts.net";
const SHARED = `https://${HOST}`;

let server: HarnessServer;
let agentDir: string;
let fake: string;
let relay: tls.Server;
let browser: Browser;
const errors: string[] = [];

const tailscale = async () => JSON.parse(await readFile(fake, "utf8")) as { status: unknown; serve: { Web?: Record<string, unknown> }; calls: string[][]; fail?: string };
const change = async (patch: object) => writeFile(fake, JSON.stringify({ ...(await tailscale()), ...patch }));
const paired = async () => (JSON.parse(await readFile(path.join(agentDir, "outpost-devices.json"), "utf8")) as { devices: { name: string }[] }).devices;
const start = async (port?: number) =>
  startServer(
    await makeWorkspace({ "from-the-server.txt": "read on the phone" }),
    { agentDir, updateCheck: false, changelogNotice: false, ...(port ? { server: { port, host: "127.0.0.1" } } : {}) },
    { env: { ANTHROPIC_API_KEY: "sk-ant-not-a-real-key", PI_OUTPOST_TOKEN: undefined, PI_OUTPOST_TAILSCALE: path.join(serverTests, "fixtures", "tailscale", "fake-tailscale.mjs"), FAKE_TAILSCALE: fake } },
  );

test.beforeAll(async ({ playwright }) => {
  agentDir = await makeWorkspace();
  fake = path.join(agentDir, "fake-tailscale.json");
  const ready = JSON.parse(await readFile(path.join(serverTests, "fixtures", "tailscale", "status-ready.json"), "utf8")) as { stdout: string };
  await writeFile(fake, JSON.stringify({ status: JSON.parse(ready.stdout) as unknown, serve: {}, calls: [] }));
  server = await start();
  relay = tls.createServer(
    { cert: await readFile(path.join(serverTests, "fixtures", "tls", "test-cert.pem")), key: await readFile(path.join(serverTests, "fixtures", "tls", "test-key.pem")) },
    (incoming) => {
      const upstream = net.connect(server.port, "127.0.0.1");
      for (const socket of [incoming, upstream]) socket.on("error", () => { incoming.destroy(); upstream.destroy(); });
      incoming.pipe(upstream).pipe(incoming);
    },
  );
  await new Promise<void>((resolve) => relay.listen(0, "127.0.0.1", resolve));
  browser = await playwright.chromium.launch({ args: [`--host-resolver-rules=MAP ${HOST}:443 127.0.0.1:${(relay.address() as net.AddressInfo).port}`] });
});
test.afterAll(async () => {
  await browser?.close();
  relay?.close();
  await server?.stop();
});

function watch(page: Page): Page {
  page.on("pageerror", (error) => errors.push(error.message));
  return page;
}

async function computer(): Promise<{ context: BrowserContext; page: Page; panel: ReturnType<Page["getByTestId"]> }> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = watch(await context.newPage());
  await page.goto(`${server.base}/?token=${server.token}`);
  await expect(page.getByTitle("connected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Connect a phone" }).click();
  return { context, page, panel: page.getByTestId("connect-phone") };
}

const { defaultBrowserType: _, ...iPhone } = devices["iPhone 14"];
async function phone(): Promise<{ context: BrowserContext; page: Page }> {
  // The relay's certificate is the tests' own; a real tailnet's is publicly trusted.
  const context = await browser.newContext({ ...iPhone, ignoreHTTPSErrors: true });
  return { context, page: watch(await context.newPage()) };
}

async function openPhoneSettings(page: Page) {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("button", { name: "Open settings" }).click();
}

async function showCode(panel: ReturnType<Page["getByTestId"]>): Promise<string> {
  await panel.getByRole("button", { name: /QR code|another device|new code/ }).click();
  return (await panel.getByTestId("pairing-code").innerText()).trim();
}

test("a phone is connected by the code on screen, uses the server, and is cut off when removed", async () => {
  const { context, panel } = await computer();
  await panel.getByRole("button", { name: "Share with Tailscale…" }).click();
  expect((await tailscale()).serve).toEqual({});
  // A double click is one intention.
  await panel.getByRole("button", { name: "Share", exact: true }).dblclick();
  await expect(panel.getByRole("button", { name: "Show a QR code" })).toBeVisible();
  expect((await tailscale()).calls.filter((args) => args.includes("--bg"))).toHaveLength(1);

  const code = await showCode(panel);
  const mobile = await phone();
  await mobile.page.goto(`${SHARED}/#pair=${code}`);
  await expect(mobile.page.getByTitle("connected", { exact: true })).toBeVisible();
  expect(new URL(mobile.page.url()).hash).toBe("");
  await expect(panel.getByRole("status")).toHaveText("iPhone, Safari is connected.");
  expect((await paired()).map((device) => device.name)).toEqual(["iPhone, Safari"]);

  // It really works there: the workspace's files, over the shared address.
  const text = await mobile.page.evaluate(async () => (await fetch(`/files/raw?path=from-the-server.txt&token=${encodeURIComponent(localStorage.getItem("pi-outpost:token")!)}`)).text());
  expect(text).toBe("read on the phone");
  await mobile.page.reload();
  await expect(mobile.page.getByTitle("connected", { exact: true })).toBeVisible();

  // On the phone, the same section only lets it leave.
  await openPhoneSettings(mobile.page);
  await mobile.page.getByRole("button", { name: "Connect a phone" }).click();
  await expect(mobile.page.getByRole("button", { name: "Disconnect this device" })).toBeVisible();
  await expect(mobile.page.getByRole("button", { name: /QR code/ })).toHaveCount(0);

  // The code is spent: a second phone gets the reason.
  const second = await phone();
  await second.page.goto(`${SHARED}/#pair=${code}`);
  await expect(second.page.getByRole("alert")).toContainText("expired or was already used");
  // And types the next one, untidily.
  const next = await showCode(panel);
  await second.page.getByLabel("Access token or pairing code", { exact: true }).fill(next.toLowerCase().replace("-", " "));
  await second.page.getByRole("button", { name: "Connect", exact: true }).dblclick();
  await expect(second.page.getByTitle("connected", { exact: true })).toBeVisible();
  expect(await paired()).toHaveLength(2);

  await panel.getByRole("button", { name: "Remove iPhone, Safari" }).first().click();
  await expect(mobile.page.getByLabel("Access token or pairing code", { exact: true })).toBeVisible();
  await expect(second.page.getByTitle("connected", { exact: true })).toBeVisible();
  await mobile.page.reload();
  await expect(mobile.page.getByLabel("Access token or pairing code", { exact: true })).toBeVisible();

  // The second leaves by itself.
  await openPhoneSettings(second.page);
  await second.page.getByRole("button", { name: "Connect a phone" }).click();
  await second.page.getByRole("button", { name: "Disconnect this device" }).click();
  await expect(second.page.getByLabel("Access token or pairing code", { exact: true })).toBeVisible();
  expect(await second.page.evaluate(() => localStorage.getItem("pi-outpost:token"))).toBeNull();
  expect(await paired()).toEqual([]);
  for (const each of [context, mobile.context, second.context]) await each.close();
  expect(errors).toEqual([]);
});

test("the panel tells the truth when things change under it", async () => {
  const { context, page, panel } = await computer();
  await expect(panel.getByRole("button", { name: "Show a QR code" })).toBeVisible();

  // Opened and closed in a hurry, with a code on its way.
  const toggle = panel.getByRole("button", { name: "Connect a phone" });
  for (let i = 0; i < 7; i++) await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(panel.getByRole("button", { name: "Show a QR code" })).toBeEnabled();

  // Tailscale turned off from its own menu, after the panel read it as shared.
  const before = await tailscale();
  await change({ status: null });
  await panel.getByRole("button", { name: "Show a QR code" }).click();
  await expect(panel).toContainText("not running");
  await expect(panel.getByTestId("pairing-code")).toHaveCount(0);
  await change({ status: before.status });
  await panel.getByRole("button", { name: "Check again" }).click();
  await expect(panel.getByRole("button", { name: "Show a QR code" })).toBeVisible();

  // The server dies with a code on screen: the phone is told, and the code dies with it.
  const code = await showCode(panel);
  const port = server.port;
  await server.stop();
  server = await start(port);
  const mobile = await phone();
  await mobile.page.goto(`${SHARED}/#pair=${code}`);
  await expect(mobile.page.getByRole("alert")).toContainText("expired or was already used");

  // Sharing stopped while a phone is connected.
  await page.reload();
  await expect(page.getByTitle("connected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Connect a phone" }).click();
  const fresh = await showCode(panel);
  await mobile.page.goto("about:blank");
  await mobile.page.goto(`${SHARED}/#pair=${fresh}`);
  await expect(mobile.page.getByTitle("connected", { exact: true })).toBeVisible();
  await expect(panel.getByRole("status")).toBeVisible();
  await panel.getByRole("button", { name: "Stop sharing" }).click();
  await expect(panel.getByRole("button", { name: "Share with Tailscale…" })).toBeVisible();
  await expect(mobile.page.getByTitle("connected", { exact: true })).toHaveCount(0);
  expect((await tailscale()).serve.Web).toEqual({});
  for (const each of [context, mobile.context]) await each.close();
  expect(errors).toEqual([]);
});
