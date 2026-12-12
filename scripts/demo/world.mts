import { execFileSync } from "node:child_process";
import { cp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { startServer } from "../../server/test/harness.mjs";

const FILES: Record<string, string> = {
  "README.md": "# Harbour ferry\n\nFares and timetables for the island line.\n",
  "package.json": '{\n  "name": "harbour-ferry",\n  "type": "module",\n  "private": true\n}\n',
  "src/kiosk.js": 'import { fare } from "./fares.js";\nimport { departures } from "./timetable.js";\nimport { record } from "./sales.js";\n\n/** Sells one ticket for the next departure. */\nexport const sell = (age, now) => record({ price: fare(age), departure: departures.find((time) => time > now) });\n',
  "src/fares.js": "/** What one passenger pays, in euros. */\nexport const fare = (age) => (age < 4 ? 0 : age < 12 ? 6 : 12);\n",
  "src/timetable.js": 'export const departures = ["07:10", "09:40", "13:05", "17:30"];\n',
  "src/sales.js": "const sales = [];\n\n/** Every ticket sold, read by the boarding gate. */\nexport const record = (ticket) => (sales.push(ticket), ticket);\n",
  ".gitignore": ".pi-agent\npi-outpost.test.json\n",
};

/** A server on a small project with a few modules, and a home directory that is nobody's. */
export async function startDemoWorld() {
  // A short, fixed path: it is read on screen. Created, never reused: something else may live there.
  const home = path.join(await realpath("/tmp"), "sam");
  await mkdir(home);
  const root = path.join(home, "harbour-ferry");
  for (const [name, text] of Object.entries(FILES)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), text);
  }
  await cp(path.join(import.meta.dirname, "project"), root, { recursive: true });
  await mkdir(path.join(home, ".ssh"), { recursive: true });
  await writeFile(path.join(home, ".ssh/id_ed25519"), "not a key\n");
  await mkdir(path.join(home, "tides"));
  await writeFile(path.join(home, "tides/december.csv"), "date,high_water,height_m\n2026-12-12,06:41,4.8\n2026-12-12,19:05,4.6\n2026-12-13,07:22,5.0\n");
  await writeFile(path.join(home, ".gitconfig"), "[user]\n\tname = Demo\n\temail = demo@example.com\n");
  const env = { HOME: home, ANTHROPIC_API_KEY: "sk-ant-not-a-real-key" };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env: { ...process.env, ...env } });
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-qm", "Sell tickets at the kiosk");
  const server = await startServer(
    root,
    {
      extensionPaths: [path.resolve(import.meta.dirname, "agent.mjs")],
      noExtensions: false,
      allowedModels: [{ provider: "demo", id: "scripted-model" }],
      // The shell is confined by default; naming the hosts it may reach is what makes the network ask too.
      sandbox: { root, allowWrite: true, writableRoot: root, allowBash: true, bashRunner: "auto", allowedHosts: [] },
      updateCheck: false,
      changelogNotice: false,
    },
    { env },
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
