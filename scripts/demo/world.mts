import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { startServer } from "../../server/test/harness.mjs";

interface World {
  /** The project's directory, read on screen. */
  name: string;
  files: Record<string, string>;
  /** Files beside the project, in the home directory: outside the sandbox. */
  outside: Record<string, string>;
  /** The scripted model's extension, beside this file. */
  agent: string;
  commit: string;
  /** More of pi's extensions, by absolute path, and its MCP servers, as `mcp.json` has them. */
  extensions?: string[];
  mcpServers?: Record<string, object>;
  /** An installed pi-outpost to run, by the path of its program, instead of these sources. */
  program?: string;
  /** More of the server's environment. */
  env?: Record<string, string>;
}

const FERRY: World = {
  name: "harbour-ferry",
  agent: "agent.mjs",
  commit: "Sell tickets at the kiosk",
  outside: { "tides/december.csv": "date,high_water,height_m\n2026-12-12,06:41,4.8\n2026-12-12,19:05,4.6\n2026-12-13,07:22,5.0\n" },
  files: {
    "README.md": "# Harbour ferry\n\nFares and timetables for the island line.\n",
    "package.json": '{\n  "name": "harbour-ferry",\n  "type": "module",\n  "private": true\n}\n',
    "src/kiosk.js": 'import { fare } from "./fares.js";\nimport { departures } from "./timetable.js";\nimport { record } from "./sales.js";\n\n/** Sells one ticket for the next departure. */\nexport const sell = (age, now) => record({ price: fare(age), departure: departures.find((time) => time > now) });\n',
    "src/fares.js": "/** What one passenger pays, in euros. */\nexport const fare = (age) => (age < 4 ? 0 : age < 12 ? 6 : 12);\n",
    "src/timetable.js": 'export const departures = ["07:10", "09:40", "13:05", "17:30"];\n',
    "src/sales.js": "const sales = [];\n\n/** Every ticket sold, read by the boarding gate. */\nexport const record = (ticket) => (sales.push(ticket), ticket);\n",
  },
};

const windows = process.platform === "win32";
/** A short, fixed path: it is read on screen. */
export const HOME = windows ? "C:\\sam" : path.join(realpathSync("/tmp"), "sam");

/** A server on a small project (by default a ferry line's ticket shop), and a home directory that is nobody's. */
export async function startDemoWorld({ name, files, outside, agent, commit, extensions = [], mcpServers, program, env: more }: World = FERRY) {
  // Created, never reused: something else may live there.
  const home = HOME;
  await mkdir(home);
  const root = path.join(home, name);
  const write = async (directory: string, contents: Record<string, string>) => {
    for (const [file, text] of Object.entries(contents)) {
      await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await writeFile(path.join(directory, file), text);
    }
  };
  await write(root, { ".gitignore": ".pi-agent\npi-outpost.test.json\n", ...files });
  await write(home, outside);
  if (mcpServers) await write(root, { ".pi-agent/mcp.json": JSON.stringify({ mcpServers }, null, 2) });
  if (name === FERRY.name) await cp(path.join(import.meta.dirname, "project"), root, { recursive: true });
  await mkdir(path.join(home, ".ssh"), { recursive: true });
  await writeFile(path.join(home, ".ssh/id_ed25519"), "not a key\n");
  await writeFile(path.join(home, ".gitconfig"), "[user]\n\tname = Demo\n\temail = demo@example.com\n");
  // Not USERPROFILE: the sandbox keeps the real home out by it, where the PATH may lead.
  const env = { HOME: home, ANTHROPIC_API_KEY: "sk-ant-not-a-real-key", ...more };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env: { ...process.env, ...env } });
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-qm", commit);
  const server = await startServer(
    root,
    {
      extensionPaths: [path.resolve(import.meta.dirname, agent), ...extensions],
      noExtensions: false,
      allowedModels: [{ provider: "demo", id: "scripted-model" }],
      // The shell is confined by default; naming the hosts it may reach is what makes the network ask too.
      sandbox: { root, allowWrite: true, writableRoot: root, allowBash: true, bashRunner: "auto", ...(windows ? { bashShell: "powershell.exe" } : {}), allowedHosts: [] },
      updateCheck: false,
      changelogNotice: false,
    },
    // A program starts from its own directory: what it does must not depend on where the film is recorded.
    { env, ...(program ? { executable: program, cwd: path.dirname(program) } : {}) },
  );
  return {
    server,
    root,
    home,
    async stop() {
      await server.stop();
      await rm(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    },
  };
}
