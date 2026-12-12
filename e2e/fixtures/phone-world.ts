import { execFileSync } from "node:child_process";
import { realpath, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeWorkspace, startServer, type HarnessServer } from "../../server/test/harness.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const GUIDE = [
  "# The guide",
  "",
  "Read this on a phone.",
  "",
  "| Column one | Column two | Column three | Column four | Column five | Column six |",
  "|---|---|---|---|---|---|",
  "| a fairly long cell | another long cell | a third long cell | a fourth one | a fifth one | the last |",
  "",
  "```ts",
  "export const aVeryLongLineOfCode = 'that does not fit on a phone and has to scroll inside its own block, not with the page';",
  "```",
  "",
  ...Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the guide.\n`),
].join("\n");

export interface PhoneWorld {
  server: HarnessServer;
  /** The server with its token, for a first visit. */
  url: string;
  root: string;
  second: string;
  /** The file that ends a `HOLD` turn. */
  release: string;
  stop(): Promise<void>;
}

/** A standalone server with everything the phone layout has a place for. */
export async function startPhoneWorld(config: Record<string, unknown> = {}, env: Record<string, string> = {}): Promise<PhoneWorld> {
  const root = await realpath(
    await makeWorkspace({
      "readme.md": "# A project with a fairly long name\n",
      "docs/guide.md": GUIDE,
      "docs/plain.txt": "plain\n",
      "src/app.ts": "export const answer = 42;\n",
      ".gitignore": ".pi-agent\npi-outpost.test.json\nreleased\n",
    }),
  );
  const second = await realpath(await makeWorkspace({ "only-in-the-second.md": "# second\n" }));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root });
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-qm", "Write the guide");
  const release = path.join(root, "released");
  const server = await startServer(
    root,
    {
      extensionPaths: [path.join(REPO, "server/test/fixtures/phone-world-provider.mjs")],
      noExtensions: false,
      allowedModels: [{ provider: "phone-world", id: "scripted-agent" }],
      openProjects: [second],
      sandbox: false,
      updateCheck: false,
      changelogNotice: false,
      ...config,
    },
    { env: { ANTHROPIC_API_KEY: "sk-ant-not-a-real-key", PHONE_WORLD_RELEASE: release, ...env } },
  );
  return {
    server,
    root,
    second,
    release,
    url: `${server.base}/?token=${encodeURIComponent(server.token!)}`,
    async stop() {
      await server.stop();
      await rm(second, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    },
  };
}
