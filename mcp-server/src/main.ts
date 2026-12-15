/**
 * `pi-outpost-mcp`: pi-outpost's MCP servers, standalone — the same tools the pi-outpost app
 * gives its agent, served over stdio to another agent (opencode, Claude Code, any MCP client),
 * without installing all of pi-outpost.
 *
 *   pi-outpost-mcp office [options]   the Word and PowerPoint tools — see `pi-outpost-mcp office --help`
 *   pi-outpost-mcp --help             the servers there are
 *
 * The servers are the ones `pi-outpost mcp …` runs inside the full package, built from the same
 * sources (../../server/src/officeMcp.ts); each new server joins this dispatch as it is added.
 * Only MCP messages go to stdout while serving.
 */
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)); // dist/ in the published package
const PROGRAM = "pi-outpost-mcp";
/** What an MCP client's config puts after `npx -y`. */
const NPX = "@pi-outpost/mcp";

const SERVERS = ["office"] as const;

const HELP = `Usage
  ${PROGRAM} <server> [options]   start an MCP server over stdio (an MCP client starts it)
  ${PROGRAM} --help               show this help

Servers
  office    pi-outpost's Word and PowerPoint tools — see "${PROGRAM} office --help"

An MCP client starts a server; it is not run by hand. For opencode:
  opencode mcp add office -- npx -y ${NPX} office
`;

async function main(): Promise<void> {
  const version: string = JSON.parse(await readFile(path.resolve(HERE, "../package.json"), "utf8")).version;
  const argv = process.argv.slice(2);
  const server = argv[0];
  if (server === undefined || server === "-h" || server === "--help") {
    if (server === undefined) process.stderr.write(`${PROGRAM}: which server? The ones there are: ${SERVERS.join(", ")} — see "${PROGRAM} --help"\n`);
    else process.stdout.write(HELP);
    process.exit(server === undefined ? 2 : 0);
  }
  if (!(SERVERS as readonly string[]).includes(server)) {
    process.stderr.write(`${PROGRAM}: no MCP server named "${server}": the ones there are are ${SERVERS.join(", ")}\n`);
    process.exit(2);
  }
  if (server === "office") {
    const { runOfficeMcpCommand } = await import("../../server/src/officeMcp.ts");
    // The skills ship beside the bundle (dist/skills), copied there by the build; run from
    // source (tsx), they are the repository's skills/.
    const skillsDir = await (async () => {
      const roots = [path.resolve(HERE, "skills"), path.resolve(HERE, "..", "..", "skills")];
      for (const root of roots) {
        if (await stat(path.join(root, "pptx-from-template", "SKILL.md")).then((file) => file.isFile(), () => false)) return root;
      }
      return roots[0];
    })();
    const code = await runOfficeMcpCommand(argv, {
      version,
      cwd: process.cwd(),
      skillsDir,
      out: (text) => process.stdout.write(text),
      err: (text) => process.stderr.write(text),
      program: PROGRAM,
      npx: NPX,
    });
    process.stdout.write("", () => process.exit(code));
    await new Promise(() => {});
  }
}

await main();
