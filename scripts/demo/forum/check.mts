/** What can be known before filming: whether this computer has what a film needs, and what the scenes' MCP servers answer. */
import { execFileSync, execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { InMemoryAuthStorageBackend } from "../../../node_modules/@earendil-works/pi-coding-agent/dist/core/auth-storage.js";
import { validateMcpServerConfig } from "../../../node_modules/@earendil-works/pi-coding-agent/dist/core/mcp-servers.js";
import { McpOAuthCredentialStore, McpServerConnection } from "../../../node_modules/@earendil-works/pi-coding-agent/dist/extensions/mcp/runtime.js";
import { confinedMcpTransport } from "../../../server/src/mcpServerEnvironment.ts";
import { HOME } from "../world.mts";

/**
 * The browser to film with: Playwright's Chromium, or the one `--browser` names, by its path or its channel (msedge, chrome).
 * A whole browser draws a sandboxed frame, as those of diagrams and interactive pages, in a process of its own, and its
 * elements are then placed as if the stage were not drawn at twice its size: drags and hovers miss. Hence the argument.
 */
export const launch = (browser?: string) => chromium.launch({
  args: ["--disable-site-isolation-trials"],
  ...(!browser ? {} : /[\\/]/.test(browser) ? { executablePath: path.resolve(browser) } : { channel: browser }),
});

/** Whether an element of a sandboxed frame is found where it is drawn: a policy of the organisation may keep those frames apart. */
async function placesFrames(browser: Browser): Promise<boolean> {
  const page = await browser.newPage();
  // As in the film: a drawing, in the application, in the stage.
  const frame = (html: string, attributes: string) => `<body style="margin:0"><iframe ${attributes} srcdoc="${html.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}"></iframe>`;
  const drawing = `<p style="position:absolute;margin:0;left:100px;top:50px">here</p>`;
  await page.setContent(frame(frame(drawing, `sandbox="allow-scripts" style="border:0"`), `style="border:0;transform:scale(2);transform-origin:0 0"`));
  return (await page.frameLocator("iframe").frameLocator("iframe").getByText("here").boundingBox())?.x === 200;
}

const SYSTEM = `${({ win32: "windows", darwin: "macos" } as Record<string, string>)[process.platform] ?? process.platform}-${process.arch}`;
/** The program of the native package that `npm install -g` put on this computer. */
export const installed = () => {
  const root = execSync("npm root -g", { encoding: "utf8", windowsHide: true }).trim();
  return path.join(root, "@pi-outpost", `native-${SYSTEM}`, `pi-outpost${process.platform === "win32" ? ".exe" : ""}`);
};

/** What is missing here, each with what to do about it. A film would only find out minutes later. */
export async function missing(browser?: string, program?: string): Promise<string[]> {
  const problems: string[] = [];
  for (const program of ["ffmpeg", "ffprobe"]) {
    try {
      execFileSync(program, ["-version"], { stdio: "ignore" });
    } catch {
      problems.push(`${program} does not start: install ffmpeg, and add its bin directory to the PATH`);
    }
  }
  if (program) {
    if (!existsSync(program)) problems.push(`no pi-outpost at ${program}: npm install -g @pi-outpost/native-${SYSTEM}, or --program with the path of its program`);
  } else if (!existsSync(path.resolve(import.meta.dirname, "../../../web/dist/index.html"))) problems.push("the interface is not built: npm run build --workspace web");
  if (existsSync(HOME)) problems.push(`${HOME} exists: another film is being recorded, or one was interrupted. Look at what it holds, then remove it`);
  try {
    const started = await launch(browser);
    if (!(await placesFrames(started))) problems.push("this browser keeps sandboxed frames apart, by a policy or a setting, and the film's gestures would miss in them: --browser with the path of a Chromium");
    await started.close();
  } catch (error) {
    problems.push(`the browser does not start: npx playwright-core install chromium, or --browser with the path of one you have, or msedge\n  ${String(error).split("\n")[0]}`);
  }
  return problems;
}

type Step = { tool?: [name: string, input: Record<string, unknown>]; say?: string | ((result: string) => string) };
interface Checked { id: string; mcpServers?: Record<string, object>; turns?: { steps: Step[] }[] }

const clean = (name: string) => name.replace(/[^A-Za-z0-9_]/g, "_");
const indent = (text: string) => text.split(/\r?\n/).map((line) => `      ${line}`).join("\n");

/**
 * Starts the MCP servers of a scene as the film would, names their tools, and makes the calls its turns make.
 * `project` holds the servers the scene's project brings. Returns what is wrong.
 */
export async function checkServers(scene: Checked, project: Record<string, object> = {}): Promise<string[]> {
  const problems: string[] = [];
  const servers = { ...project, ...scene.mcpServers };
  const steps = (scene.turns ?? []).map(({ steps }) => steps);
  const called = new Set(steps.flat().flatMap(({ tool }) => (tool?.[0].startsWith("mcp__") ? [tool[0]] : [])));
  const tools = new Map<string, { connection: McpServerConnection; name: string }>();
  const connections: McpServerConnection[] = [];
  const cwd = await mkdtemp(path.join(tmpdir(), "pi-outpost-check-"));
  try {
    for (const [name, raw] of Object.entries(servers)) {
      const config = validateMcpServerConfig(name, raw);
      if (typeof config === "string") {
        problems.push(`${scene.id}: ${config}`);
        continue;
      }
      const connection = new McpServerConnection({
        entry: { name, config, source: scene.id },
        cwd,
        createTransport: confinedMcpTransport,
        credentials: new McpOAuthCredentialStore(new InMemoryAuthStorageBackend()),
        onTools: () => {},
      });
      connections.push(connection);
      const from = Date.now();
      try {
        await connection.getClient();
      } catch (error) {
        problems.push(`${scene.id}: the MCP server "${name}" does not answer: ${connection.error ?? error}`);
        continue;
      }
      console.log(`  ${name}: ${connection.tools.length} tools, in ${((Date.now() - from) / 1000).toFixed(1)} s`);
      for (const tool of connection.tools) {
        const id = `mcp__${clean(name)}__${clean(tool.name)}`;
        tools.set(id, { connection, name: tool.name });
        const { properties = {}, required = [] } = tool.inputSchema as { properties?: Record<string, { type?: string }>; required?: string[] };
        const inputs = Object.entries(properties).map(([key, { type }]) => `${key}${required.includes(key) ? "" : "?"}: ${type ?? "any"}`);
        console.log(`    ${id} { ${inputs.join(", ")} }`);
        const exposure = config.toolExposure?.[tool.name] ?? config.exposure;
        if (called.has(id) && exposure !== "direct") problems.push(`${scene.id}: ${id} is called by name: give its server \`exposure: "direct"\``);
      }
    }
    for (const turn of steps) {
      for (const [index, { tool }] of turn.entries()) {
        if (!tool?.[0].startsWith("mcp__")) continue;
        const [id, input] = tool;
        const found = tools.get(id);
        if (!found) {
          problems.push(`${scene.id}: no server has the tool ${id}`);
          continue;
        }
        console.log(`  ${id} ${JSON.stringify(input)}`);
        try {
          const result = await found.connection.callTool(found.name, input, {});
          const text = (result.content ?? []).map((part) => (part.type === "text" ? part.text : `[${part.type}]`)).join(" ");
          console.log(indent(text.length > 2000 ? `${text.slice(0, 2000)}…` : text));
          if (result.isError) problems.push(`${scene.id}: ${id} answers with an error`);
          const say = turn[index + 1]?.say;
          if (typeof say === "function") console.log(`  the model then says:\n${indent(say(text))}`);
        } catch (error) {
          problems.push(`${scene.id}: ${id}: ${error instanceof Error ? error.message : error}`);
        }
      }
    }
  } finally {
    await Promise.all(connections.map((connection) => connection.close()));
    await rm(cwd, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
  return problems;
}
