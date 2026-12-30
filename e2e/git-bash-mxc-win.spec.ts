/**
 * Git Bash as the agent's confined shell, in the running app on Windows (`git-bash-under-mxc`): the
 * agent tests a small project, uses `/tmp` and commits past a shell hook; an extension that watches
 * `bash` still stops a command; then a pass that tries to break it.
 *
 * Nothing stands in for the shell or the runner: MXC itself, and the Git for Windows 2.98 or later
 * whose folder `MXC_GIT_BASH` names. Only the model is scripted.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";

const provider = fileURLToPath(new URL("../server/test/fixtures/bash-call-provider.mjs", import.meta.url));
const model = { provider: "bash-call-test", id: "bash-call-test" };
const GIT = process.env.MXC_GIT_BASH ?? "";
const GIT_BASH = path.join(GIT, "bin", "bash.exe");
const POWERSHELL = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

test.skip(process.platform !== "win32" || !GIT, "needs Windows 11 with MXC, and MXC_GIT_BASH naming a Git for Windows 2.98 or later");
test.describe.configure({ timeout: 240_000 });

type Step = { tool: string; args: Record<string, unknown> };
const bash = (command: string): Step => ({ tool: "bash", args: { command } });

async function start(steps: (root: string) => Step[], options: { shell?: string; root?: string; extensions?: string[]; files?: Record<string, string> } = {}) {
  const root = options.root ?? (await realpath(await makeWorkspace(options.files ?? {})));
  const log = path.join(root, "results.json");
  await rm(log, { force: true });
  const server = await startServer(
    root,
    {
      sandbox: { root, allowWrite: true, allowBash: true, bashRunner: "auto", bashShell: options.shell ?? GIT_BASH },
      extensionPaths: [provider, ...(options.extensions ?? [])],
      allowedModels: [model],
    },
    { env: { BASH_CALL_LOG: log, BASH_CALL_STEPS: JSON.stringify(steps(root)) } },
  );
  const client = connect(server.wsUrl());
  await client.waitFor("hello", 60_000);
  client.send({ type: "set_model", ...model });
  await client.waitFor("model_changed");
  return {
    root,
    server,
    client,
    go: async () => {
      await rm(log, { force: true });
      client.send({ type: "prompt", text: "Go." });
    },
    async results(): Promise<Array<{ text: string; isError: boolean }>> {
      for (let i = 0; i < 900; i++) {
        const text = await readFile(log, "utf8").catch(() => undefined);
        if (text) return (JSON.parse(text) as Array<{ content: Array<{ text?: string }>; isError: boolean }>).map((r) => ({ text: r.content.map((c) => c.text ?? "").join(""), isError: r.isError }));
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error("the agent never finished");
    },
    async stop() {
      client.close();
      await server.stop();
    },
  };
}
type App = Awaited<ReturnType<typeof start>>;
const open = async (page: import("@playwright/test").Page, app: App) => {
  await page.goto(`${app.server.base}/?token=${encodeURIComponent(app.server.token)}`);
  await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
};
/** What the session's own files say, every one of them. */
async function transcript(root: string): Promise<string> {
  const files = (await readdir(path.join(root, ".pi-agent"), { recursive: true })).filter((file) => file.endsWith(".jsonl"));
  return (await Promise.all(files.map((file) => readFile(path.join(root, ".pi-agent", file), "utf8")))).join("\n");
}

test("the agent tests a small project, uses /tmp and commits past a shell hook, with the bash tool", async ({ page }) => {
  const app = await start(
    (root) => [
      bash(`set -e\nfor f in *.mjs; do echo "found $f"; done | sort\nnode sum.test.mjs | tee /tmp/report\ngrep -c passed /tmp/report`),
      { tool: "run_with_grant", args: { command: `git add sum.mjs sum.test.mjs && git -c user.name=T -c user.email=t@example.com -c commit.gpgsign=false commit -q -m tested && git log --oneline | wc -l`, reason: "commit the tested files", directories: [{ path: path.join(root, ".git"), access: "write" }] } },
      bash(`ls /tmp/report; echo "status=$?"`),
    ],
    { files: { "sum.mjs": "export const sum = (a, b) => a + b;\n", "sum.test.mjs": `import { sum } from "./sum.mjs";\nif (sum(2, 3) !== 5) throw new Error("wrong");\nconsole.log("1 test passed");\n` } },
  );
  try {
    if (!existsSync(path.join(app.root, ".git"))) execFileSync("git", ["init", "-q", app.root]);
    await writeFile(path.join(app.root, ".git", "hooks", "pre-commit"), "#!/bin/sh\necho hook-ran | tr a-z A-Z\n");
    await open(page, app);
    await app.go();
    const dialog = page.getByTestId("sandbox-grant-dialog");
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await dialog.getByRole("button", { name: "Allow once" }).click();

    const [tested, committed, later] = await app.results();
    expect(tested.text).toBe("found sum.mjs\nfound sum.test.mjs\n1 test passed\n1\n");
    expect(committed.text).toContain("HOOK-RAN");
    expect(later.text).toContain("status=2");
    expect(execFileSync("git", ["-C", app.root, "log", "-1", "--format=%s"], { encoding: "utf8" }).trim()).toBe("tested");
    // The page shows the tool as `bash`, and the session kept the runs without the runtime's warning.
    await expect(page.getByText("done", { exact: true })).toBeVisible();
    await expect(page.getByText(/^bash$/i).first()).toBeVisible();
    const saved = await transcript(app.root);
    expect(saved).toContain('"name":"bash"');
    expect(saved).toContain("1 test passed");
    expect(saved).not.toContain("could not find /tmp");
    await expect(page.getByText("could not find /tmp")).toHaveCount(0);
  } finally {
    await app.stop();
  }
});

test("an extension that watches bash stops a command before Git Bash runs it", async () => {
  const guard = path.join(await realpath(await makeWorkspace({ "guard.mjs": `export default (pi) => pi.on("tool_call", (event) => event.toolName === "bash" && event.input.command.includes("forbidden") ? { block: true, reason: "refused by the guard" } : undefined);\n` })), "guard.mjs");
  const app = await start(() => [bash("echo x > forbidden.txt"), bash("echo x > allowed.txt; cat allowed.txt")], { extensions: [guard] });
  try {
    await app.go();
    const [blocked, allowed] = await app.results();
    expect(blocked.isError).toBe(true);
    expect(blocked.text).toContain("refused by the guard");
    expect(allowed.text).toBe("x\n");
    expect(existsSync(path.join(app.root, "forbidden.txt"))).toBe(false);
    expect(existsSync(path.join(app.root, "allowed.txt"))).toBe(true);
    expect(await transcript(app.root)).toContain("refused by the guard");
  } finally {
    await app.stop();
  }
});

test("break it: from PowerShell to Git Bash and back on one project, each start offers its own shell", async () => {
  const shells = [
    { shell: POWERSHELL, step: { tool: "powershell", args: { command: "'ps ' + $PSVersionTable.PSVersion.Major" } }, says: /^ps \d/m },
    { shell: GIT_BASH, step: bash(`echo "bash \${BASH_VERSINFO[0]}"`), says: /^bash 5$/m },
    { shell: POWERSHELL, step: { tool: "powershell", args: { command: "'ps ' + $PSVersionTable.PSVersion.Major" } }, says: /^ps \d/m },
  ];
  // The harness removes a stopped server's workspace: it is set aside, sessions included, and put back.
  const aside = path.join(await realpath(await makeWorkspace({})), "project");
  let root: string | undefined;
  for (const { shell, step, says } of shells) {
    const app = await start(() => [step], { shell, ...(root ? { root } : {}) });
    root = app.root;
    try {
      await app.go();
      expect((await app.results())[0].text).toMatch(says);
      await rm(aside, { recursive: true, force: true });
      await cp(app.root, aside, { recursive: true });
    } finally {
      await app.stop();
    }
    await cp(aside, app.root, { recursive: true });
  }
});

test("break it: two sessions at once, one of them stopped in the middle of a pipe", async ({ page }) => {
  const [stopped, other] = await Promise.all([start(() => [bash("yes working | tee big.txt | (sleep 60; cat)")]), start(() => [bash("for i in 1 2 3 4 5; do echo $i > /tmp/n; cat /tmp/n; sleep 1; done | tail -1"), bash("echo after")])]);
  try {
    await open(page, stopped);
    await Promise.all([stopped.go(), other.go()]);
    await expect.poll(() => existsSync(path.join(stopped.root, "big.txt")), { timeout: 60_000 }).toBe(true);
    await page.getByRole("button", { name: /^(stop|abort)/i }).first().click();
    await stopped.client.waitFor("agent_end", 20_000).catch(() => undefined);
    await expect(page.getByRole("textbox", { name: /message pi/i })).toBeEnabled();
    const results = await other.results();
    expect(results.map((r) => r.text)).toEqual(["5\n", "after\n"]);
    // Nothing goes on writing after the stop.
    await expect.poll(async () => { const size = (await readFile(path.join(stopped.root, "big.txt"))).length; await new Promise((r) => setTimeout(r, 1500)); return (await readFile(path.join(stopped.root, "big.txt"))).length - size; }, { timeout: 30_000 }).toBe(0);
  } finally {
    await Promise.all([stopped.stop(), other.stop()]);
  }
});

test("break it: Git removed while the server runs, then put back", async () => {
  // A copy, small enough to make: the shell, its runtime and what the check needs.
  const holder = await realpath(await makeWorkspace({}));
  const copy = path.join(holder, "Git");
  const usrBin = path.join(copy, "usr", "bin");
  await mkdir(usrBin, { recursive: true });
  await cp(path.join(GIT, "etc"), path.join(copy, "etc"), { recursive: true });
  for (const file of await readdir(path.join(GIT, "usr", "bin"))) if (/^(?:msys-.*\.dll|(?:bash|cat|env|grep|head|mkdir)\.exe)$/i.test(file)) await cp(path.join(GIT, "usr", "bin", file), path.join(usrBin, file));
  const app = await start(() => [bash("echo here")], { shell: path.join(usrBin, "bash.exe") });
  try {
    await app.go();
    expect((await app.results())[0].text).toBe("here\n");
    await rename(copy, `${copy}-gone`);
    await app.go();
    const [gone] = await app.results();
    expect(gone.isError).toBe(true);
    expect(gone.text).not.toMatch(/^here$/m);
    expect(gone.text).toContain(usrBin);
    await rename(`${copy}-gone`, copy);
    await app.go();
    expect((await app.results())[0].text).toBe("here\n");
  } finally {
    await app.stop();
  }
});

test("break it: an older Git Bash runs nothing, and the page says which version to install", async ({ page }) => {
  const old = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Git");
  const runtime = await readFile(path.join(old, "usr", "bin", "msys-2.0.dll")).catch(() => undefined);
  test.skip(!runtime || runtime.includes("cannot reserve the cygheap"), "the Git installed here is not older than 2.98");
  const app = await start(() => [bash("echo x > ran.txt")], { shell: path.join(old, "bin", "bash.exe") });
  try {
    await open(page, app);
    await expect(page.getByText(/too old for this sandbox.*Git for Windows 2\.98 or later/).first()).toBeVisible({ timeout: 60_000 });
    await app.go();
    const [refused] = await app.results();
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/too old for this sandbox.*Git for Windows 2\.98 or later.*powershell\.exe/);
    expect(existsSync(path.join(app.root, "ran.txt"))).toBe(false);
  } finally {
    await app.stop();
  }
});
