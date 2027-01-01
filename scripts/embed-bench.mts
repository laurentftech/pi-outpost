/**
 * A live embed, for pressing the buttons by hand.
 *
 * The browser suite boots this same shape and tears it down in the same second;
 * what a person needs is the shape left running. So: the built host page on its
 * own origin, and two servers behind it — a plain one (sandbox configured, so
 * Settings has something to show) and one whose session already holds the
 * seeded transcript (diagrams and the table).
 *
 *   npm run bench
 *
 * Serves `dist/`, so build first: web, then @pi-outpost/embed, then
 * `npm run build:e2e-host` — an unbuilt fix is invisible here.
 */
import { createServer } from "node:http";
import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import {
  SEEDED_MESSAGES,
  SEEDED_PLAN_FIGURE,
  SEEDED_PLAN_FIGURE_PATH,
  SEEDED_TIMELINE,
  SEEDED_TIMELINE_PREVIOUS,
  VERIFICATION_REPORT,
} from "../e2e/fixtures/seeded-transcript";
import { pageOf } from "../posters/src/format.ts";
import { POSTER_EXAMPLE } from "../posters/src/guide.ts";
import { createTimelineComparisonToolDefinition } from "../server/src/timelineComparisonTool.ts";
import { createStructuredExchangeFigureToolDefinition } from "../server/src/structuredExchangeFigureTool.ts";
// @ts-expect-error -- .mjs harness, no types
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, "..");
const HOST_DIST = path.join(REPO, "e2e/dist-host");
const HOST_PORT = Number(process.env.BENCH_PORT ?? 4321);

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json",
};

function serveHostPage(port: number): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((request, response) => {
    const requested = new URL(request.url ?? "/", "http://localhost").pathname;
    const relative = requested === "/" ? "index.html" : requested.replace(/^\/+/, "");
    const file = path.join(HOST_DIST, relative);
    if (!file.startsWith(HOST_DIST + path.sep) && file !== path.join(HOST_DIST, "index.html")) {
      response.writeHead(403).end();
      return;
    }
    readFile(file).then(
      (bytes) => {
        response.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
        response.end(bytes);
      },
      () => response.writeHead(404).end(),
    );
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

/**
 * Whether this bench may talk to a real model.
 *
 * Off by default and deliberately opt-in: a bench that spends tokens every time
 * someone opens it is a bench nobody leaves running. `BENCH_LIVE=1 npm run bench`
 * turns it on, and then the agent in the widget is the real one — which is the only
 * way to see whether it reaches for a tool, as opposed to whether the tool works.
 */
const LIVE = process.env.BENCH_LIVE === "1";

/** No real provider key: nothing here talks to a model, and PI_OFFLINE keeps it that way. */
function onlyOneFakeProvider(): Record<string, string | undefined> {
  if (LIVE) return {};
  const env: Record<string, string | undefined> = {};
  for (const name of Object.keys(process.env)) {
    if (name.includes("API_KEY") || name.includes("AUTH_TOKEN") || name.endsWith("_TOKEN")) env[name] = undefined;
  }
  env.ANTHROPIC_API_KEY = "sk-ant-not-a-real-key";
  return env;
}

const host = await serveHostPage(HOST_PORT);

/**
 * Four JSON files that differ only in what they declare.
 *
 * The viewer decides by content, so a bench that carries one document proves
 * nothing: what has to be visible side by side is the document that draws, the
 * JSON that does not, the version we do not implement, and the one that claims
 * the contract and fails it.
 */
/**
 * The project's kind colours, as a version 2 registry declares them — no profile, so
 * nothing is constrained. `power` is coloured as an element kind only: architecture.json
 * also has a `power` relationship, which must keep its automatic colour.
 */
const BENCH_APPEARANCE_REGISTRY = JSON.stringify(
  {
    schema: "urn:structured-exchange-profile-registry:2",
    appearance: {
      kinds: { SRR: { color: "#dc2626" }, "étude": { color: "#16a34a" }, power: { color: "#b45309" } },
      relationshipKinds: { signal: { color: "#7c3aed" } },
    },
  },
  null,
  2,
);

const DOCUMENT_FILES = {
  // A poster, opened in the poster editor: retouch it, save, export to Word or PowerPoint.
  "posters/Class rules.poster.html": pageOf("Our class rules", { html: POSTER_EXAMPLE.html, css: POSTER_EXAMPLE.css, format: POSTER_EXAMPLE.format }),
  ".pi-outpost/structured-exchange.json": BENCH_APPEARANCE_REGISTRY,
  "diagrams/architecture.json": JSON.stringify(
    {
      schema: "urn:structured-exchange:1",
      kind: "graph",
      data: {
        nodes: [
          { id: "batt", label: "Batterie", kind: "power" },
          { id: "ecu", label: "Calculateur", kind: "compute" },
          { id: "dash", label: "Tableau de bord", kind: "compute" },
        ],
        edges: [
          { from: "batt", to: "ecu", label: "400V", kind: "power" },
          { from: "ecu", to: "dash", label: "état", kind: "signal" },
        ],
      },
    },
    null,
    2,
  ),
  "diagrams/plan.json": JSON.stringify(SEEDED_TIMELINE, null, 2),
  "diagrams/plan-previous.json": JSON.stringify(SEEDED_TIMELINE_PREVIOUS, null, 2),
  "diagrams/not-a-document.json": JSON.stringify({ kind: "graph", data: { nodes: [], edges: [] } }, null, 2),
  "diagrams/future.json": JSON.stringify({ schema: "urn:structured-exchange:2", kind: "constellation" }, null, 2),
  "diagrams/broken.json": JSON.stringify(
    { schema: "urn:structured-exchange:1", kind: "graph", data: { nodes: [{ label: "no id" }], edges: [] } },
    null,
    2,
  ),
};

const root = await makeWorkspace({
  "readme.md": "# workspace\n\nA file the browser is allowed to see.\n",
  "docs/notes.md": "# notes\n\nAnother file, so the tree has a folder in it.\n",
  ".pi/prompts/greet.md": "---\ndescription: say hello\n---\n\nSay hello.\n",
  // A generated report as an HTML file: relative stylesheet, script and picture, a link
  // to another workspace file, anchors on a page long enough to scroll, one external
  // link, one missing picture, and a script that tries to take the whole window.
  "report/index.html": [
    '<!doctype html><html><head><meta charset="utf-8"><title>Bench report</title><link rel="stylesheet" href="style.css"></head><body>',
    '<h1 id="top">Bench report</h1><nav><a href="#end">to the end</a> · <a href="../docs/notes.md">the notes</a> · <a href="https://example.com/">example.com</a> · <a href="missing.html">a missing page</a></nav>',
    '<img src="chart.svg" alt="chart"> <img src="nowhere.png" alt="missing picture">',
    '<p id="counter">0</p><button id="more" type="button">count</button>',
    '<button id="escape" type="button">take the window</button>',
    ...Array.from({ length: 60 }, (_, index) => `<p>Line ${index + 1} of a long page.</p>`),
    '<h2 id="end">End</h2><a href="#top">back to top</a>',
    '<script src="app.js"></script></body></html>',
  ].join("\n"),
  "report/style.css": "body { font-family: Georgia, serif; } h1 { color: #b45309; } img { height: 60px; }\n",
  "report/chart.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="40" height="60" fill="#2563eb"/><rect x="50" y="20" width="40" height="40" fill="#16a34a"/></svg>',
  "report/app.js": [
    'var count = 0;',
    'document.getElementById("more").addEventListener("click", function () { document.getElementById("counter").textContent = String(++count); });',
    'document.getElementById("escape").addEventListener("click", function () { try { top.location.href = "https://example.com/"; } catch (error) { document.getElementById("counter").textContent = "blocked: " + error.name; } });',
  ].join("\n"),
  ...DOCUMENT_FILES,
});

/**
 * Two figures and a report that references them, written by the agent's own tool.
 *
 * Not fixtures. The point of having them here is that the whole path runs in a real
 * process against a real workspace before anyone looks at it: the tool reads the
 * document off disk, validates it, narrows it, and writes an `.svg` the Markdown
 * view then has to fetch and decode. A hand-written SVG dropped in this directory
 * would prove none of that.
 */
async function seedFigures(): Promise<void> {
  const tool = createStructuredExchangeFigureToolDefinition({
    cwd: root,
    allowedRoots: [await realpath(root)],
    maxBytes: 4_000_000,
    writableRoot: await realpath(root),
    projectRoot: root,
  });
  const write = (params: Record<string, unknown>) =>
    (tool.execute as (id: string, params: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>)(
      "bench",
      params,
    );

  const whole = await write({ path: "diagrams/architecture.json", output_path: "figures/whole.svg" });
  const narrowed = await write({
    path: "diagrams/architecture.json",
    output_path: "figures/power-only.svg",
    hide_relationship_kinds: ["signal"],
  });
  // The programme schedule at a page's width, one row per section — the figure a
  // review report carries.
  const plan = await write({ path: "diagrams/plan.json", output_path: "figures/plan.svg", width: 900, compact: true });
  // The update as a review report carries it: compared through the agent's own tool,
  // written beside the plans, then drawn.
  const compareTool = createTimelineComparisonToolDefinition({
    cwd: root,
    allowedRoots: [await realpath(root)],
    maxBytes: 4_000_000,
    writableRoot: await realpath(root),
  });
  const compared = await (compareTool.execute as (id: string, params: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>)("bench", {
    previous_path: "diagrams/plan-previous.json",
    current_path: "diagrams/plan.json",
    label: "Plan of 1 September",
    output_path: "diagrams/plan-compared.json",
  });
  const comparedFigure = await write({ path: "diagrams/plan-compared.json", output_path: "figures/plan-compared.svg", width: 900 });
  for (const result of [whole, narrowed, plan, compared, comparedFigure]) {
    if (result.isError) throw new Error(`the bench could not write its figures: ${result.content[0]?.text}`);
  }

  await writeFile(
    path.join(root, "report.md"),
    [
      "# Vehicle architecture",
      "",
      "The whole document, as the reader would see it in a conversation:",
      "",
      "![The whole architecture](figures/whole.svg)",
      "",
      "And the power path on its own, with the signal relationships hidden. The figure",
      "says so itself, at the bottom of the picture:",
      "",
      "![Power only](figures/power-only.svg)",
      "",
      "The programme schedule, fitted to the page, one row per section:",
      "",
      "![Programme X](figures/plan.svg)",
      "",
      "What changed since the plan of 1 September:",
      "",
      "![Programme X compared](figures/plan-compared.svg)",
      "",
      "Both were written by `write_structure_figure` from `diagrams/architecture.json`.",
      "",
    ].join("\n"),
  );
}

/**
 * A long conversation that has been compacted, so reading back has something to read.
 *
 * Seeded as a real session file in the store the plain server reads: the compaction
 * entry is the SDK's own, and the turns before it are exactly what a reader could not
 * reach before this change. The pre-compaction half carries a tool call, a workspace
 * image and a diagram, because those are what an export has to carry too — a bench that
 * only proves prose survives proves the easy half.
 */
async function seedCompactedSession(): Promise<string> {
  const manager = SessionManager.create(root, path.join(root, ".pi-agent", "sessions"));
  // Real replies carry their billing counters; a fixture without them trips an unguarded
  // read in the SDK's context-usage calculation once a branch holds a compaction entry.
  const usage = { input: 2_400, output: 380, cacheRead: 0, cacheWrite: 0, totalTokens: 2_780 };
  const reply = (text: string) => ({ role: "assistant", content: [{ type: "text", text }], stopReason: "stop", usage });
  const prompt = (text: string) => ({ role: "user", content: [{ type: "text", text }] });

  const userEntryIds: string[] = [];
  for (let turn = 1; turn <= 12; turn++) {
    userEntryIds.push(manager.appendMessage(prompt(`Turn ${turn}: what did we decide about the brake distance?`) as never));
    if (turn === 3) {
      manager.appendMessage({
        role: "assistant",
        content: [{ type: "toolCall", id: `call-${turn}`, name: "read", arguments: { path: "notes/braking.md" } }],
        stopReason: "stop",
        usage,
      } as never);
      manager.appendMessage({
        role: "toolResult",
        toolCallId: `call-${turn}`,
        toolName: "read",
        content: [{ type: "text", text: "# Braking\n\nThe vehicle shall stop within 40 m from 100 km/h.\n" }],
      } as never);
    }
    if (turn === 5) {
      manager.appendMessage(reply("Here is the architecture we settled on:\n\n![The whole architecture](figures/whole.svg)") as never);
    } else if (turn === 7) {
      manager.appendMessage(
        reply("And the flow, as a diagram:\n\n```mermaid\ngraph TD;\n  pedal-->master;\n  master-->caliper;\n```") as never,
      );
    } else {
      manager.appendMessage(reply(`Reply ${turn}. It stops within 40 m from 100 km/h, and $v = \\sqrt{2 a d}$ says why.`) as never);
    }
  }
  // Only the last two turns stay in the model's context: everything above is what the
  // reader could not see.
  manager.appendCompaction(
    "Twelve turns about braking: the vehicle stops within 40 m from 100 km/h, the architecture was agreed, and the flow was drawn.",
    userEntryIds[userEntryIds.length - 2],
    118_000,
  );
  manager.appendMessage({ role: "user", content: [{ type: "text", text: "Turn 13: summarise where we are." }] } as never);
  manager.appendMessage(reply("We are at 40 m from 100 km/h, with the architecture agreed.") as never);
  manager.appendSessionInfo("Braking, twelve turns and a compaction");
  return manager.getSessionFile();
}

await seedFigures();
const compactedSessionFile = await seedCompactedSession();
const plain = await startServer(
  root,
  {
    // Fixed ports, unlike the browser suite's: a bench whose URL changes every
    // run is a bench nobody keeps open in a tab.
    server: { allowedOrigins: [host.url], port: HOST_PORT + 1 },
    branding: { title: "bench" },
    noPromptTemplates: false,
    // A command that completes its arguments as pi-mcp-adapter's /mcp does: type "/servers ".
    extensionPaths: [path.join(REPO, "server/test/fixtures/argument-completion-extension.ts")],
    // The harness turns skills off so a test measures the tool alone. Here the
    // opposite is wanted: the bundled skill is what tells the agent this tool exists
    // and what its two hide lists mean, so leaving it out would make a live bench
    // measure the tool description and call it agent behaviour.
    noSkills: false,
  },
  { env: onlyOneFakeProvider() },
);

// The terminal on and unconfined: a command typed with `!` runs in the local shell, as pi's
// terminal runs it, even where the agent's sandbox would refuse it. The other servers have the
// terminal off, and their fake RPC agent no shell: there the composer holds a `!` command.
const shellRoot = await makeWorkspace({ "readme.md": "# typed shell\n" });
const typedShell = await startServer(
  shellRoot,
  {
    server: { allowedOrigins: [host.url], port: HOST_PORT + 10 },
    branding: { title: "bench typed shell" },
    terminal: { enabled: true },
  },
  { env: onlyOneFakeProvider() },
);

const diagramRoot = await makeWorkspace({
  "readme.md": "# diagrams\n",
  // The picture the schedule reply shows.
  [SEEDED_PLAN_FIGURE_PATH]: SEEDED_PLAN_FIGURE,
  ".pi-outpost/structured-exchange.json": BENCH_APPEARANCE_REGISTRY,
  // The artifact the seeded proposal binds its approval to, and the file its
  // locations point at. Both have to exist here or the reader is driving a
  // document whose links all lead nowhere — which proves only that nothing
  // crashed.
  "evidence/brake-distance.txt": VERIFICATION_REPORT,
  "notes/braking.md": "# Braking\n\nThe vehicle shall stop within 40 m from 100 km/h.\n",
});
const fakeConfig = path.join(diagramRoot, "fake-rpc.json");
await writeFile(fakeConfig, JSON.stringify({ messages: SEEDED_MESSAGES, state: { sessionId: "diagrams-1" } }));
const diagrams = await startServer(
  diagramRoot,
  {
    server: { allowedOrigins: [host.url], port: HOST_PORT + 2 },
    branding: { title: "bench diagrams", defaultTheme: "light" },
    agentRuntime: {
      mode: "rpc",
      executable: process.execPath,
      args: [path.join(REPO, "server/test/fixtures/fake-pi-rpc.mjs")],
      startupTimeoutMs: 20_000,
    },
    // RPC refuses a sandbox it cannot enforce on a child that builds its own tools.
    sandbox: undefined,
  },
  { env: { ...onlyOneFakeProvider(), FAKE_PI_RPC_CONFIG: fakeConfig } },
);

// A server whose scripted RPC child runs a tool that reports a rising completion
// fraction on every prompt — so the tool-card progress bar can be watched by hand.
const progressRoot = await makeWorkspace({ "readme.md": "# progress\n" });
const progressConfig = path.join(progressRoot, "fake-rpc.json");
await writeFile(
  progressConfig,
  JSON.stringify({ state: { sessionId: "progress-1" }, progressDemo: { steps: 8, intervalMs: 600, toolName: "crawl" } }),
);
const progress = await startServer(
  progressRoot,
  {
    server: { allowedOrigins: [host.url], port: HOST_PORT + 5 },
    branding: { title: "bench progress" },
    agentRuntime: {
      mode: "rpc",
      executable: process.execPath,
      args: [path.join(REPO, "server/test/fixtures/fake-pi-rpc.mjs")],
      startupTimeoutMs: 20_000,
    },
    sandbox: undefined,
  },
  { env: { ...onlyOneFakeProvider(), FAKE_PI_RPC_CONFIG: progressConfig } },
);

// A server whose model accepts only a subset of the thinking levels — no `high` —
// so the model-aware thinking slider can be watched by hand. Its second model is the
// reported case: a deployment declaring that it accepts no thinking at all, reached from
// a session sitting on a level that model has never heard of.
const thinkingRoot = await makeWorkspace({ "readme.md": "# thinking\n" });
const thinkingConfig = path.join(thinkingRoot, "fake-rpc.json");
await writeFile(
  thinkingConfig,
  JSON.stringify({
    state: {
      sessionId: "thinking-1",
      thinkingLevel: "high",
      model: { provider: "local", id: "qwen3.8-27b", name: "Qwen3.8 27B", reasoning: true },
    },
    commands_: {
      get_available_models: {
        data: {
          models: [
            { provider: "local", id: "qwen3.8-27b", name: "Qwen3.8 27B", reasoning: true },
            { provider: "local", id: "plain-mini", name: "Plain Mini", reasoning: true },
          ],
        },
      },
    },
    // What the child answers for each model, and what it silently clamps to on a
    // model change — the real one does both.
    thinkingLevelsByModel: {
      // `off` included, as a real reasoning model's set is: thinking can be turned off
      // whatever the effort tiers are. Without it the child would step a returning `off`
      // *up* to `low`, which is a fake's artefact and not what a deployment sees.
      "local/qwen3.8-27b": ["off", "low", "medium", "high", "xhigh"],
      "local/plain-mini": ["off", "low", "medium", "high", "xhigh"],
    },
  }),
);
const thinking = await startServer(
  thinkingRoot,
  {
    server: { allowedOrigins: [host.url], port: HOST_PORT + 6 },
    branding: { title: "bench thinking" },
    // The declaration the child knows nothing about: nobody but the server can clamp
    // a session's level onto this model.
    thinkingLevels: [{ provider: "local", id: "plain-mini", levels: ["off"] }],
    agentRuntime: {
      mode: "rpc",
      executable: process.execPath,
      args: [path.join(REPO, "server/test/fixtures/fake-pi-rpc.mjs")],
      startupTimeoutMs: 20_000,
    },
    sandbox: undefined,
  },
  { env: { ...onlyOneFakeProvider(), FAKE_PI_RPC_CONFIG: thinkingConfig } },
);

// A server whose scripted RPC child asks a question and then holds the turn until
// it is answered — the shape a stray click outside the panel used to cancel. Send
// any prompt to raise it.
const questionRoot = await makeWorkspace({ "readme.md": "# question\n" });
const questionConfig = path.join(questionRoot, "fake-rpc.json");
await writeFile(
  questionConfig,
  JSON.stringify({
    state: { sessionId: "question-1" },
    commands_: {
      prompt: {
        before: [
          {
            type: "extension_ui_request",
            id: "bench-question-1",
            method: "select",
            title: "Which branch should I cut from?\n1. main — the released line\n2. next — where the risky work lands",
            options: ["1. main — the released line", "2. next — where the risky work lands"],
          },
        ],
      },
    },
    // The child keeps the turn open until the answer comes back, as a real
    // extension blocked on a dialog does.
    dialogBlocksCommand: "prompt",
  }),
);
const question = await startServer(
  questionRoot,
  {
    server: { allowedOrigins: [host.url], port: HOST_PORT + 7 },
    branding: { title: "bench question" },
    agentRuntime: {
      mode: "rpc",
      executable: process.execPath,
      args: [path.join(REPO, "server/test/fixtures/fake-pi-rpc.mjs")],
      startupTimeoutMs: 20_000,
    },
    sandbox: undefined,
  },
  { env: { ...onlyOneFakeProvider(), FAKE_PI_RPC_CONFIG: questionConfig } },
);

// The three embed workspace-control policies, each on its own server, because the
// policy is loaded configuration rather than a mount option: the only way to see
// what a deployment would show is to run a server configured that way.
const rootModeRoot = await realpath(
  await makeWorkspace({ "readme.md": "# root mode\n", "inner/notes.md": "# inner\n", "other/notes.md": "# other\n" }),
);
const rootMode = await startServer(
  rootModeRoot,
  {
    server: { allowedOrigins: [host.url], port: HOST_PORT + 3 },
    branding: { title: "bench root mode" },
    embed: { workspaceControls: "root" },
    // Writes confined to the root itself rather than a directory beside it: the
    // harness default pins a writable root that any narrowing would strand, which
    // is a refusal worth testing and a poor thing to leave a bench stuck on.
    sandbox: { root: rootModeRoot, allowWrite: true, allowBash: false },
  },
  { env: onlyOneFakeProvider() },
);

// The agent's shell confined by MXC, network held to an allowlist, and a directory beside the
// project: what a grant is for. Windows only — MXC's process container and Windows PowerShell.
// Live, the agent is the real one and has to reach for `run_with_grant` by itself; the bench's own
// agent directory gets only the developer's credentials, so their sessions and extensions stay out.
const grantsRoot = process.platform === "win32" ? await realpath(await makeWorkspace({ "readme.md": "# grants\n" })) : undefined;
const grantsBeside = grantsRoot ? `${grantsRoot}-beside` : undefined;
let grants: Awaited<ReturnType<typeof startServer>> | undefined;
if (grantsRoot && grantsBeside) {
  const { copyFile, mkdir } = await import("node:fs/promises");
  const { homedir } = await import("node:os");
  await mkdir(grantsBeside, { recursive: true });
  await writeFile(path.join(grantsBeside, "notes.txt"), "release notes v1\n");
  const agentDir = path.join(grantsRoot, ".pi-agent");
  if (LIVE) {
    await mkdir(agentDir, { recursive: true });
    await copyFile(path.join(homedir(), ".pi", "agent", "auth.json"), path.join(agentDir, "auth.json")).catch(() => {});
    await writeFile(path.join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "openai-codex", defaultModel: "gpt-6.1-sol" }));
  }
  grants = await startServer(
    grantsRoot,
    {
      server: { allowedOrigins: [host.url], port: HOST_PORT + 9 },
      branding: { title: "bench grants" },
      agentDir,
      sandbox: {
        root: grantsRoot,
        allowWrite: true,
        allowBash: true,
        bashRunner: "mxc",
        bashShell: path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        allowedHosts: ["registry.npmjs.org", "*.pki.goog"],
      },
    },
    { env: onlyOneFakeProvider() },
  );
}

const projectsSecond = await realpath(await makeWorkspace({ "readme.md": "# second project\n" }));
const projectsMode = await startServer(
  await makeWorkspace({ "readme.md": "# projects mode\n" }),
  {
    server: { allowedOrigins: [host.url], port: HOST_PORT + 4 },
    branding: { title: "bench projects mode" },
    embed: { workspaceControls: "projects" },
    openProjects: [projectsSecond],
  },
  { env: onlyOneFakeProvider() },
);

// A project that holds its structured-exchange documents to a profile of its own, and
// reviews them against rules. The transcript replays requirement tables the profile
// accepts — one with a value outside an open enumeration, one leaving two rule findings
// to check — one breaking a refuse rule, and a conformity report built from a batch by the
// reference validator's own code (also written to reports/). Every prompt presents another
// table, live. Edit profiles/requirements.json or rules/review.json, or break the
// registry, then reload: the statement beside each table follows the files as they are now.
const requirementsProfile = {
  schema: "urn:structured-exchange-profile:1",
  id: "acme/requirements",
  label: "ACME requirements model",
  elementKinds: [
    {
      kind: "requirement",
      attributes: [
        { name: "status", type: "enumeration", values: ["draft", "in review", "approved", "withdrawn"], closed: true, required: true },
        { name: "priority", type: "enumeration", values: ["must", "should", "could"], closed: false },
        { name: "category", type: "enumeration", values: ["derived", "refined", "direct"], closed: true },
        { name: "safety", type: "enumeration", values: ["yes", "no"], closed: true },
      ],
    },
    { kind: "test", attributes: [{ name: "bench", type: "enumeration", values: ["hil", "vehicle", "simulation"], closed: true }] },
  ],
  // Declared ends: a requirement satisfies a requirement, a test verifies a requirement.
  // `derives` leaves its ends open.
  relationshipKinds: [
    { kind: "derives" },
    { kind: "satisfies", from: ["requirement"], to: ["requirement"] },
    { kind: "verifies", from: ["test"], to: ["requirement"] },
  ],
};
const reviewRules = {
  schema: "urn:structured-exchange-rules:1",
  profile: "acme/requirements",
  rules: [
    {
      id: "ARP4754A-derived-no-satisfy",
      source: "ARP4754A",
      statement: "Une exigence dérivée ne satisfait pas une exigence amont.",
      level: "refuse",
      relationship: "satisfies",
      when: { from: { category: ["derived"] } },
      then: "forbidden",
    },
    {
      id: "SAF-satisfied-by-safety",
      source: "Safety plan",
      statement: "Une exigence safety n'est satisfaite que par des exigences safety.",
      level: "refuse",
      relationship: "satisfies",
      when: { to: { safety: ["yes"] } },
      then: { from: { safety: ["yes"] } },
    },
    { id: "SAF-approved", statement: "A safety requirement is approved.", level: "report", element: "requirement", when: { safety: ["yes"] }, then: { status: ["approved"] } },
    {
      id: "VER-safety-on-hil",
      source: "Verification plan",
      statement: "Une exigence safety est vérifiée sur banc HIL.",
      level: "report",
      relationship: "verifies",
      when: { to: { safety: ["yes"] } },
      then: { from: { bench: ["hil"] } },
    },
  ],
};
type BenchRequirement = { id: string; text: string; status: string; priority?: string; category?: string; safety?: string };
type BenchRelation = { from: Record<string, string>; to: Record<string, string> };
const requirementsTable = (rows: BenchRequirement[], relations: BenchRelation[] = []) => ({
  schema: "urn:structured-exchange:2",
  kind: "table",
  profile: "acme/requirements",
  data: {
    columns: ["id", "requirement"],
    rows: rows.map((row) => ({
      id: row.id.toLowerCase(),
      kind: "requirement",
      cells: [row.id, row.text],
      attributes: {
        status: row.status,
        ...(row.priority === undefined ? {} : { priority: row.priority }),
        ...(row.category === undefined ? {} : { category: row.category }),
        ...(row.safety === undefined ? {} : { safety: row.safety }),
      },
    })),
    ...(relations.length === 0 ? {} : { relations: relations.map((relation) => ({ ...relation, kind: "satisfies" })) }),
  },
});
const upstream: BenchRequirement = { id: "SYS-1", text: "The vehicle stops within 40 m", status: "approved", category: "direct", safety: "yes" };
const presented = (toolCallId: string, details: unknown, timestamp: number) => ({
  role: "toolResult",
  toolCallId,
  toolName: "present_structure",
  content: [{ type: "text", text: "Requirements presented." }],
  details,
  isError: false,
  timestamp,
});
const profilesRoot = await makeWorkspace({
  "readme.md": "# profiles\n",
  ".pi-outpost/structured-exchange.json": JSON.stringify(
    {
      schema: "urn:structured-exchange-profile-registry:1",
      profiles: ["profiles/requirements.json"],
      rules: ["rules/review.json"],
      default: "acme/requirements",
    },
    null,
    2,
  ),
  "profiles/requirements.json": JSON.stringify(requirementsProfile, null, 2),
  "rules/review.json": JSON.stringify(reviewRules, null, 2),
});

// The conformity report a reviewer gets from the reference validator, built by the same
// code from a three-requirement batch against this very registry.
const { readProjectRegistry } = await import("../shared/src/structuredExchangeProjectRegistry.ts");
const { buildConformityReport, readBatch } = await import("../shared/src/structuredExchangeConformityReport.ts");
const benchRegistry = await readProjectRegistry(profilesRoot);
if (benchRegistry.state !== "usable") throw new Error(`the bench's registry is unusable: ${JSON.stringify(benchRegistry)}`);
const batchLine = (rows: BenchRequirement[], relations: BenchRelation[] = []) =>
  JSON.stringify({ subjects: [rows[0].id.toLowerCase()], document: requirementsTable(rows, relations) });
const conformityReport = buildConformityReport(
  readBatch(
    [
      JSON.stringify({ heading: "1. Braking", depth: 1 }),
      batchLine([upstream]),
      batchLine([{ id: "REQ-7", text: "Brake pressure rises within 150 ms", status: "approved", category: "derived", safety: "yes" }, upstream], [
        { from: { id: "req-7" }, to: { id: "sys-1" } },
      ]),
      JSON.stringify({ heading: "2. Warning", depth: 1 }),
      batchLine([{ id: "REQ-8", text: "Warn the driver | twice", status: "draft", category: "refined", safety: "yes" }]),
    ].join("\n"),
  ),
  benchRegistry.context,
  { date: "2026-09-13", version: "validate-structured-exchange (bench)", checkedAgainst: benchRegistry.files.map((file) => ({ uri: file.path, sha256: file.sha256 })) },
);
if (conformityReport.table === undefined) throw new Error(`the bench's report is not a table: ${conformityReport.tableRefused}`);
const { mkdir: makeDirectory } = await import("node:fs/promises");
await makeDirectory(path.join(profilesRoot, "reports"), { recursive: true });
await writeFile(path.join(profilesRoot, "reports/conformity.json"), JSON.stringify(conformityReport.table, null, 2));
await writeFile(path.join(profilesRoot, "reports/conformity.md"), conformityReport.markdown);

// The rules register and the rule patterns, presented by the agent's own tool against this
// registry — and written by the same generators to reports/, where the file viewer opens them.
const { createStructuredExchangeProjectModelToolDefinition } = await import("../server/src/structuredExchangeProjectModelTool.ts");
const { createStructuredExchangeToolDefinition } = await import("../server/src/structuredExchangeTool.ts");
type BenchToolResult = { content: { type: "text"; text: string }[]; details?: unknown; isError?: boolean };
const projectModelTool = createStructuredExchangeProjectModelToolDefinition({ projectRoot: profilesRoot });
const presentModel = (view: string) =>
  (projectModelTool.execute as unknown as (id: string, params: unknown) => Promise<BenchToolResult>)("bench", { view });
const rulesRegisterResult = await presentModel("rules-register");
const rulePatternsResult = await presentModel("rule-patterns");
for (const result of [rulesRegisterResult, rulePatternsResult]) {
  if (result.isError) throw new Error(`the bench's project model was refused: ${result.content[0]?.text}`);
}
await writeFile(path.join(profilesRoot, "reports/rules-register.json"), JSON.stringify(rulesRegisterResult.details, null, 2));
await writeFile(path.join(profilesRoot, "reports/rule-patterns.json"), JSON.stringify(rulePatternsResult.details, null, 2));
// A requirement "verifying" a requirement, refused by the declared ends — the refusal text is the real tool's.
const endsRefusal = await (createStructuredExchangeToolDefinition({ projectRoot: profilesRoot }).execute as unknown as (
  id: string,
  params: unknown,
) => Promise<BenchToolResult>)("bench", {
  document: JSON.stringify({
    ...requirementsTable([{ id: "REQ-9", text: "Measure the stopping distance", status: "draft" }, { ...upstream }]),
    data: {
      ...requirementsTable([{ id: "REQ-9", text: "Measure the stopping distance", status: "draft" }, { ...upstream }]).data,
      relations: [{ from: { id: "req-9" }, to: { id: "sys-1" }, kind: "verifies" }],
    },
  }),
  summary: "A requirement verifying a requirement.",
});
if (!endsRefusal.isError) throw new Error("the bench expected the declared ends to refuse a requirement verifying a requirement");

const profilesConfig = path.join(profilesRoot, "fake-rpc.json");
await writeFile(
  profilesConfig,
  JSON.stringify({
    state: { sessionId: "profiles-1" },
    messages: [
      presented("profiles-in-review", requirementsTable([{ id: "REQ-1", text: "Stop within 40 m", status: "in review" }, { id: "REQ-2", text: "Warn the driver", status: "approved" }]), 1),
      presented("profiles-open-value", requirementsTable([{ id: "REQ-3", text: "Log every stop", status: "draft", priority: "urgent" }]), 2),
      // Derived, and satisfying an upstream requirement: breaks a refuse rule.
      presented(
        "profiles-rule-violation",
        requirementsTable([{ id: "REQ-5", text: "Brake pressure rises within 150 ms", status: "approved", category: "derived", safety: "yes" }, upstream], [
          { from: { id: "req-5" }, to: { id: "sys-1" } },
        ]),
        3,
      ),
      // A draft safety requirement (report rule), satisfying something the table does not carry (not verifiable).
      presented(
        "profiles-findings",
        requirementsTable([{ id: "REQ-6", text: "Hold the brake on a slope", status: "draft", category: "direct", safety: "yes" }], [{ from: { id: "req-6" }, to: { ref: "SYS-9" } }]),
        4,
      ),
      presented("profiles-conformity-report", conformityReport.table, 5),
      { role: "toolResult", toolCallId: "profiles-ends-refused", toolName: "present_structure", content: endsRefusal.content, isError: true, timestamp: 6 },
      { role: "toolResult", toolCallId: "profiles-rules-register", toolName: "present_project_model", content: rulesRegisterResult.content, details: rulesRegisterResult.details, isError: false, timestamp: 7 },
      { role: "toolResult", toolCallId: "profiles-rule-patterns", toolName: "present_project_model", content: rulePatternsResult.content, details: rulePatternsResult.details, isError: false, timestamp: 8 },
    ],
    commands_: {
      prompt: {
        after: [
          { type: "agent_start" },
          { type: "tool_execution_start", toolCallId: "profiles-live", toolName: "present_structure", args: {} },
          {
            type: "tool_execution_end",
            toolCallId: "profiles-live",
            toolName: "present_structure",
            result: { content: [{ type: "text", text: "Requirements presented." }], details: requirementsTable([{ id: "REQ-4", text: "Hold on a slope", status: "approved", priority: "must" }]) },
            isError: false,
          },
          { type: "agent_end" },
        ],
      },
    },
  }),
);
const profiles = await startServer(
  profilesRoot,
  {
    server: { allowedOrigins: [host.url], port: HOST_PORT + 8 },
    branding: { title: "bench profiles", defaultTheme: "light" },
    agentRuntime: {
      mode: "rpc",
      executable: process.execPath,
      args: [path.join(REPO, "server/test/fixtures/fake-pi-rpc.mjs")],
      startupTimeoutMs: 20_000,
    },
    sandbox: undefined,
  },
  { env: { ...onlyOneFakeProvider(), FAKE_PI_RPC_CONFIG: profilesConfig } },
);

// Each server requires its token (server/src/serverToken.ts): the host page hands it to the widget.
const link = (server: { base: string; token: string }) =>
  `${host.url}/?server=${encodeURIComponent(server.base)}&token=${encodeURIComponent(server.token)}&theme=light`;
console.log("\n  embed bench — the widget inside a host page that fights it\n");
console.log(`  settings, files, sessions   ${link(plain)}`);
console.log(
  `  compacted conversation      ${link(plain)}   sessions → "Braking, twelve turns and a compaction"`,
);
console.log(`                              (seeded at ${compactedSessionFile})`);
console.log(`  workspace                   ${root}`);
console.log(
  LIVE
    ? "  live: the agent is real — ask it for a figure and watch the file land"
    : "  offline: no model (BENCH_LIVE=1 npm run bench to talk to a real one)",
);
console.log(`  seeded transcript           ${link(diagrams)}   (diagrams + table)`);
console.log(`  tool progress bar           ${link(progress)}   (send any prompt, watch the tool card)`);
console.log(`  agent question panel        ${link(question)}   (send any prompt; the panel holds until answered)`);
console.log(`  project profiles            ${link(profiles)}   (statements beside each table, then the rules register and the rule patterns; edit ${profilesRoot}/profiles/requirements.json and reload)`);
console.log(`  typed shell (terminal on)   ${link(typedShell)}   (!pwd runs unconfined in the workspace; the other servers have no shell for !)`);
console.log(`  model-aware thinking slider ${link(thinking)}   (🧠: low..xhigh, no off; switch to Plain Mini — declared off-only — and watch it settle)`);
if (grants) {
  console.log(`  sandbox grants (MXC)        ${link(grants)}   ask it to fetch https://example.com/, or to write in ${grantsBeside}`);
}
console.log("\n  embed workspace controls — the same widget under each policy\n");
console.log(`  settings (the default)      ${link(plain)}   no header control; the root lives in Settings`);
console.log(`  root                        ${link(rootMode)}   one root, moved from the header`);
console.log(`  projects                    ${link(projectsMode)}   open, switch and close, with a second project already open`);
console.log("\n  ctrl-c to stop\n");

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await profiles.stop();
  await projectsMode.stop();
  await grants?.stop();
  await rootMode.stop();
  await question.stop();
  await thinking.stop();
  await progress.stop();
  await diagrams.stop();
  await plain.stop();
  await host.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
