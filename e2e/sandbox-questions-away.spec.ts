/**
 * Sandbox questions and a browser that comes and goes (#628), in the running app: the interface's
 * own sockets are cut, and its own reconnection is what brings it back. Then a pass that tries to
 * break it. Node plays the sandbox runner, as in `sandbox-question-context.spec.ts`.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";

const fixture = (name: string) => fileURLToPath(new URL(`../server/test/fixtures/${name}`, import.meta.url));
const model = { provider: "bash-call-test", id: "bash-call-test" };
const runner = `const { spawn } = require("node:child_process");
const args = process.argv.slice(2);
const [shell, script] = args.slice(args.indexOf("--") + 1);
spawn(shell, [script], {stdio:"inherit",env:process.env}).on("exit", code => process.exit(code ?? 1));`;

test.describe.configure({ timeout: 120_000 });

/** Keeps the page's sockets, so that a test can cut them, and hold back the ones that follow. */
async function cuttable(page: Page) {
  await page.addInitScript(() => {
    const state = { sockets: [] as WebSocket[], away: false };
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(url: string | URL, protocols?: string | string[]) {
        // A closed port while away: the connection fails as it does with no network.
        super(state.away ? "ws://127.0.0.1:9/" : url, protocols);
        state.sockets.push(this);
      }
    };
    Object.assign(window, { testSockets: state });
  });
  type Held = { testSockets: { sockets: WebSocket[]; away: boolean } };
  return {
    cut: (away: boolean) =>
      page.evaluate((stay) => {
        const { testSockets } = window as unknown as Held;
        testSockets.away = stay;
        for (const socket of testSockets.sockets) socket.close();
      }, away),
    back: () => page.evaluate(() => void ((window as unknown as Held).testSockets.away = false)),
  };
}

async function start() {
  const root = await realpath(await makeWorkspace());
  const beta = await realpath(await makeWorkspace({ run: runner }));
  const beside = `${beta}-beside`;
  await mkdir(beside);
  const gate = path.join(beta, "ask-now");
  const command = `console.log("ran")`;
  const server = await startServer(
    root,
    {
      openProjects: [beta],
      sandbox: { root, allowWrite: true, allowBash: true, bashRunner: process.execPath, bashShell: process.execPath },
      extensionPaths: [fixture("bash-call-provider.mjs")],
      allowedModels: [model],
    },
    {
      env: {
        BASH_CALL_LOG: path.join(root, "results.json"),
        BASH_CALL_STEPS: JSON.stringify([
          // Holds the turn until the test says so.
          { tool: "bash", args: { command: `const fs = require("node:fs"); const wait = () => fs.existsSync(${JSON.stringify(gate)}) ? console.log("go") : setTimeout(wait, 50); wait();` } },
          { tool: "run_with_grant", args: { command, reason: "Read the archive.", directories: [{ path: beside, access: "read" }] } },
        ]),
        NODE_OPTIONS: `--require "${fixture("fake-runner-doctor.cjs").replaceAll("\\", "/")}"`,
      },
    },
  );
  return {
    root,
    beta,
    beside,
    server,
    ask: () => writeFile(gate, ""),
    async stop() {
      await server.stop();
      for (const dir of [beta, beside]) await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    },
  };
}

const projectMenu = (page: Page, name: string) => page.locator(`button[aria-haspopup="menu"][title^="Project: ${name} "]`);

/** Opens the app on beta, and starts beta's held turn with the scripted model. */
async function openOnBeta(page: Page, app: Awaited<ReturnType<typeof start>>) {
  const driver = connect(app.server.wsUrl());
  await driver.waitFor("hello", 30_000);
  driver.send({ type: "switch_workspace", root: app.beta });
  await driver.waitFor("workspace_switched", 30_000);
  driver.send({ type: "set_model", ...model });
  await driver.waitFor("model_changed");
  await page.goto(`${app.server.base}/?token=${encodeURIComponent(app.server.token!)}`);
  await projectMenu(page, path.basename(app.root)).click();
  await page.getByRole("menuitem").filter({ hasText: path.basename(app.beta) }).click();
  await expect(projectMenu(page, path.basename(app.beta))).toBeVisible();
  await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
  driver.send({ type: "prompt", text: "Go." });
  await driver.waitFor("tool_start", 30_000);
  // The page is now beta's only client.
  driver.close();
  await driver.waitForClose();
}

// openlore: scenario=AReconnectingClientKeepsItsWorkspace spec=multi-project-workspaces
// openlore: scenario=AClientBackInTimeIsAsked spec=sandbox-approved-grants
test("a dropped tab comes back to its project and answers the question asked while it was away", async ({ page }) => {
  const app = await start();
  try {
    const network = await cuttable(page);
    await openOnBeta(page, app);
    await network.cut(true);
    await app.ask();
    // Past the interface's first attempts to reconnect, well within the grace.
    await page.waitForTimeout(4_000);
    await expect(page.getByTestId("sandbox-grant-dialog")).toHaveCount(0);
    await network.back();
    const dialog = page.getByTestId("sandbox-grant-dialog");
    await expect(dialog).toBeVisible();
    await expect(projectMenu(page, path.basename(app.beta))).toBeVisible();
    await expect(dialog.getByTestId("sandbox-grant-command")).toHaveText(`console.log("ran")`);
    // Nobody is away any more: cut again, it outlives the grace, and is still the same question.
    const id = await dialog.getAttribute("data-request-id");
    await network.cut(true);
    // An answer now would reach nobody: it cannot be given, rather than look given.
    const allow = dialog.getByRole("button", { name: "Allow once" });
    await expect(allow).toBeDisabled();
    await expect(dialog).toContainText("Reconnecting");
    await page.waitForTimeout(17_000);
    await network.back();
    await expect(allow).toBeEnabled();
    await expect(dialog).toHaveAttribute("data-request-id", id!);
    await allow.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("sandbox-grant-notices")).toHaveCount(0);
  } finally {
    await app.stop();
  }
});

// openlore: scenario=AQuestionNobodySawIsTold spec=sandbox-approved-grants
test("a question missed while away is told until dismissed; break it: drops, reloads, switches and double clicks", async ({ page }) => {
  const app = await start();
  try {
    const network = await cuttable(page);
    await openOnBeta(page, app);
    await network.cut(true);
    await app.ask();
    // The grace, and a margin for the command before the question.
    await page.waitForTimeout(19_000);
    await network.back();
    const notices = page.getByTestId("sandbox-grant-notices");
    await expect(notices).toContainText(`A question about ${app.beside} was not shown: no browser was connected to this project. It was refused.`);
    await expect(page.getByTestId("sandbox-grant-dialog")).toHaveCount(0);

    // Cut in bursts, the last one mid-reconnection: still beta, its notice once.
    for (let i = 0; i < 5; i++) {
      await network.cut(false);
      await page.waitForTimeout(i * 400);
    }
    await expect(projectMenu(page, path.basename(app.beta))).toBeVisible();
    await expect(notices.getByRole("listitem")).toHaveCount(1);

    // Another project's view never shows it; coming back does.
    await projectMenu(page, path.basename(app.beta)).click();
    await page.getByRole("menuitem").filter({ hasText: path.basename(app.root) }).click();
    await expect(projectMenu(page, path.basename(app.root))).toBeVisible();
    await expect(notices).toHaveCount(0);
    // A drop here comes back here, not to the project shown before.
    await network.cut(false);
    await page.waitForTimeout(2_500);
    await expect(projectMenu(page, path.basename(app.root))).toBeVisible();
    await expect(notices).toHaveCount(0);

    // A reload is a new client, on the default project; beta is still one click away, marked.
    await page.reload();
    await projectMenu(page, path.basename(app.root)).click();
    const row = page.getByTestId("project-row").filter({ hasText: path.basename(app.beta) });
    await expect(row).toContainText("waiting for you");
    await row.getByRole("menuitem").first().click();
    await expect(notices.getByRole("listitem")).toHaveCount(1);

    await notices.getByRole("button", { name: "Dismiss" }).dblclick({ noWaitAfter: true });
    await expect(notices).toHaveCount(0);
    // Dismissed for good, not for this connection.
    await network.cut(false);
    await page.waitForTimeout(2_500);
    await expect(projectMenu(page, path.basename(app.beta))).toBeVisible();
    await expect(notices).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
  } finally {
    await app.stop();
  }
});
