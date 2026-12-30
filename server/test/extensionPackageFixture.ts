/** A package holding an extension that has all bundling could break: a dependency, a file beside it, an `await` at its top, a count of its own, and its own copy of pi's SDK. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export function writeFiles(root: string, files: Record<string, string | object>): string {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, ...file.split("/"));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}

const plain = (name: string, version: string, main: string, more: object = {}) => ({
  [`node_modules/${name}/package.json`]: { name, version, main: "index.js", ...more },
  [`node_modules/${name}/index.js`]: main,
});

export const writeExtensionPackage = (root: string): string =>
  writeFiles(root, {
    "package.json": {
      name: "@acme/greeter",
      version: "1.2.3",
      type: "module",
      dependencies: { "greeter-words": "1.0.0" },
      peerDependencies: { "@earendil-works/pi-coding-agent": "*", typebox: "*" },
      pi: { extensions: ["./src/index.ts"], skills: ["./skills"], prompts: ["./prompts"] },
    },
    "src/index.ts": `
      import { readFileSync } from "node:fs";
      import { createRequire } from "node:module";
      import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
      import { SessionManager } from "@earendil-works/pi-coding-agent";
      import { Type } from "typebox";
      import words from "greeter-words";
      import { count } from "./count.ts";
      const require = createRequire(import.meta.url);
      const late = await import("greeter-words");
      const greeting = readFileSync(new URL("../greeting.txt", import.meta.url), "utf8").trim();
      export const seen = { SessionManager, Type };
      export default function (pi: ExtensionAPI) {
        const loads = count();
        const answer = () => [greeting, words.world, late.default.world, require("../package.json").version, loads, typeof SessionManager.create, Type.String().type].join(" ");
        (globalThis as any).greeterLoads = [...((globalThis as any).greeterLoads ?? []), answer()];
        pi.registerCommand("greet", { description: "Greets", handler: async (_args, ctx) => ctx.ui.notify(answer(), "info") });
      }`,
    "src/count.ts": "let loads = 0;\nexport const count = () => ++loads;\n",
    "greeting.txt": "hello\n",
    "skills/greeting/SKILL.md": "---\nname: greeting\ndescription: How to greet\n---\nSay hello.\n",
    "prompts/greet-all.md": "---\ndescription: Greet all\n---\nGreet everyone.\n",
    ".env": "SECRET=1\n",
    ...plain("greeter-words", "1.0.0", 'module.exports = { world: require("greeter-deep") + "!" };', { dependencies: { "greeter-deep": "1.0.0" } }),
    ...plain("greeter-deep", "1.0.0", 'module.exports = "world";'),
    ...plain("greeter-dev", "1.0.0", 'module.exports = "not needed";'),
    ...plain("@earendil-works/pi-coding-agent", "0.0.1", 'exports.SessionManager = { create: undefined }; throw new Error("a second pi");'),
  });

/** What the command answers, and the load notes, the first time its code is loaded. */
export const GREETING = "hello world! world! 1.2.3 1 function string";
