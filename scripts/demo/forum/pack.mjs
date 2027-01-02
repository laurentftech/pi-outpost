/**
 * Makes a package of the forum film, for a computer without this repository: `node scripts/demo/forum/pack.mjs [directory]`.
 * It films the pi-outpost installed there (docs/forum-film.md). The film looks for the interface's own words and
 * buttons, so the package carries the version of the pi-outpost it was written for.
 */
import { execSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";

const DEMO = path.resolve(import.meta.dirname, "..");
const REPOSITORY = path.resolve(DEMO, "../..");
const json = async (...file) => JSON.parse(await readFile(path.join(REPOSITORY, ...file), "utf8"));
const out = path.resolve(process.argv[2] ?? ".");
const staged = await mkdtemp(path.join(tmpdir(), "pi-outpost-film-"));
try {
  await build({
    entryPoints: [path.join(DEMO, "forum/record.mts")],
    outfile: path.join(staged, "record.mjs"),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    logLevel: "warning",
    // Only its browser driver is used; the test runner around it is not.
    alias: { "@playwright/test": "playwright-core" },
    external: ["playwright-core"],
    define: { __PACKAGED__: "true" },
    banner: { js: "#!/usr/bin/env node\nimport { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  });
  // The same places as here: the scenes and the scripted model are loaded as files, by the film and by pi-outpost.
  for (const file of ["model.mjs", "engineering-agent.mjs", "requirements-agent.mjs", "forum/agent.mjs", "forum/cards.mjs", "forum/projects.mjs", "forum/shell.mjs", "forum/stage.html", "forum/scenes", "forum/example"]) {
    await cp(path.join(DEMO, file), path.join(staged, file), { recursive: true });
  }
  await cp(path.join(REPOSITORY, "docs/forum-film.md"), path.join(staged, "README.md"));
  await cp(path.join(REPOSITORY, "LICENSE"), path.join(staged, "LICENSE"));
  const { version, license, repository } = await json("cli/package.json");
  await writeFile(path.join(staged, "package.json"), `${JSON.stringify({
    name: "@pi-outpost/forum-film",
    version,
    description: "Records a film of pi-outpost, with your own scenes and MCP servers",
    license,
    repository,
    type: "module",
    bin: { "pi-outpost-film": "record.mjs" },
    engines: { node: ">=22" },
    dependencies: {
      "@modelcontextprotocol/server": (await json("node_modules/@modelcontextprotocol/server/package.json")).version,
      "playwright-core": (await json("node_modules/playwright-core/package.json")).version,
    },
  }, null, 2)}\n`);
  await mkdir(out, { recursive: true });
  console.log(path.join(out, execSync(`npm pack --silent --pack-destination "${out}"`, { cwd: staged, encoding: "utf8" }).trim().split(/\r?\n/).at(-1)));
} finally {
  await rm(staged, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
