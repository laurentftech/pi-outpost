/** The extensions compiled into the program, once there: which a project loads, and how often their code is evaluated. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { DefaultResourceLoader, type ExtensionAPI, SettingsManager } from "@earendil-works/pi-coding-agent";
import { type BuiltInExtension, builtInFactory, builtInPaths, chooseBuiltIn, evaluateExtension } from "../src/builtInExtensions.ts";
import { loadConfig } from "../src/config.ts";
import { rpcResourceArgs } from "../src/rpcResourceArgs.ts";
import { writeFiles } from "./extensionPackageFixture.ts";

const dirs: string[] = [];
const temp = (files: Record<string, string | object> = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), "built-in-extensions-"));
  dirs.push(dir);
  return writeFiles(dir, files);
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const extension = (name: string, modules: BuiltInExtension["modules"] = []): BuiltInExtension => ({
  name,
  packageName: `@acme/${name}`,
  version: "1.0.0",
  place: `beside/${name}`,
  entries: ["index.ts"],
  skills: ["skills"],
  prompts: ["prompts"],
  modules,
});

/** One counting in a variable of its module, as the build writes it: each evaluation has its own. */
const counting = () => {
  const counted: Array<[cwd: string, count: number]> = [];
  const place = temp();
  const evaluate = (built: BuiltInExtension) => evaluateExtension({ ...built, place }, place, async () => undefined);
  const built = extension("counter", [
    async () => {
      let loads = 0;
      return { default: (_pi: ExtensionAPI) => void counted.push(["", ++loads]) };
    },
  ]);
  return { built, evaluate, counted };
};
/** pi's own loader, for one project, given the extension as a session is. */
const loader = (cwd: string, { built, evaluate }: ReturnType<typeof counting>) => {
  const agentDir = temp();
  return new DefaultResourceLoader({ cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir), extensionFactories: [builtInFactory(built, cwd, evaluate)] });
};

describe("when its code is evaluated", () => {
  // openlore: scenario=TwoProjectsDoNotShareState spec=built-in-extensions
  test("TwoProjectsDoNotShareState: each counts from zero, and a project's next session goes on, as from files", async () => {
    const extension = counting();
    const [one, two] = [temp(), temp()];
    await loader(one, extension).reload();
    await loader(two, extension).reload();
    assert.deepEqual(extension.counted.map(([, count]) => count), [1, 1]);
    await loader(one, extension).reload();
    assert.deepEqual(extension.counted.map(([, count]) => count), [1, 1, 2]);
  });

  // openlore: scenario=AReloadStartsAfresh spec=built-in-extensions
  test("AReloadStartsAfresh: it counts from zero again", async () => {
    const extension = counting();
    const session = loader(temp(), extension);
    await session.reload();
    await session.reload();
    assert.deepEqual(extension.counted.map(([, count]) => count), [1, 1]);
  });

  test("one whose files were left behind says where they are wanted", async () => {
    const folder = temp();
    await assert.rejects(evaluateExtension(extension("a"), folder), (error: Error) => error.message.includes(path.join(folder, "beside", "a")) && /beside the program/.test(error.message));
  });
});

/** What a project's sessions load among `a` and `b`, with these settings and files for the agent. */
const choice = (files: Record<string, string | object>, { project = {}, extensionPaths = [], noExtensions = false }: { project?: Record<string, string | object>; extensionPaths?: string[]; noExtensions?: boolean } = {}) => {
  const agentDir = temp(files);
  const cwd = temp(project);
  const chosen = chooseBuiltIn({ cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir), extensionPaths: extensionPaths.map((file) => path.join(agentDir, file)), noExtensions }, [extension("a"), extension("b")]);
  return { load: chosen.load.map(({ name }) => name), states: chosen.described.map(({ state, installed }) => (installed === undefined ? state : `${state} ${installed}`)), chosen };
};
const settings = (extensions: string[]) => ({ "settings.json": { extensions } });
const installed = { "npm/node_modules/@acme/a/package.json": { name: "@acme/a", version: "2.0.0", pi: { extensions: ["./index.js"] } }, "npm/node_modules/@acme/a/index.js": "" };

describe("which a project loads", () => {
  // openlore: scenario=TurnedOffInTheSettings spec=built-in-extensions
  test("TurnedOffInTheSettings: by its name or a pattern, in the agent's settings, which the project's override", () => {
    const { chosen, ...off } = choice(settings(["-builtin:a"]));
    assert.deepEqual(off, { load: ["b"], states: ["off", "loaded"] });
    assert.deepEqual(builtInPaths(chosen.load, path.resolve("/p")).skills, [path.resolve("/p/beside/b/skills")]);
    assert.deepEqual(choice(settings(["!builtin:*", "+builtin:b"])).load, ["b"]);
    assert.deepEqual(choice(settings(["-builtin:a"]), { project: { ".pi/settings.json": { extensions: ["+builtin:a", "-builtin:b"] } } }).load, ["a"]);
    assert.deepEqual(choice({}, { noExtensions: true }).states, ["off", "off"]);
    assert.deepEqual(choice(settings(["-builtin:mcp"])).load, ["a", "b"]);
  });

  // openlore: scenario=TheInstalledCopyRuns spec=built-in-extensions
  test("TheInstalledCopyRuns: installed for the agent, named by its path, or in the agent's extensions folder", () => {
    const { chosen: _chosen, ...configured } = choice({ "settings.json": { packages: ["npm:@acme/a"] }, ...installed });
    assert.deepEqual(configured, { load: ["b"], states: ["replaced 2.0.0", "loaded"] });
    assert.deepEqual(choice({ "elsewhere/package.json": { name: "@acme/b", version: "3.0.0" }, "elsewhere/src/index.ts": "" }, { extensionPaths: ["elsewhere/src/index.ts"] }).states, ["loaded", "replaced 3.0.0"]);
    assert.deepEqual(choice({ "extensions/a/package.json": { name: "@acme/a", version: "4.0.0" }, "extensions/a/index.ts": "" }).states, ["replaced 4.0.0", "loaded"]);
  });

  // openlore: scenario=AConfiguredCopyThatIsMissingDoesNotCount spec=built-in-extensions
  test("AConfiguredCopyThatIsMissingDoesNotCount: configured and not installed, or installed and not configured, the built-in one runs", () => {
    assert.deepEqual(choice({ "settings.json": { packages: ["npm:@acme/a"] } }).load, ["a", "b"]);
    assert.deepEqual(choice(installed).load, ["a", "b"]);
  });
});

describe("the RPC runtime", () => {
  // openlore: scenario=TheRpcRuntimeGetsThemToo spec=built-in-extensions
  test("TheRpcRuntimeGetsThemToo: its arguments name their files beside the program, their skills and prompts after the user's", () => {
    const own = temp({ "mine/SKILL.md": "", "prompts/p.md": "", "outpost.json": {} });
    const config = { ...loadConfig(own, { config: path.join(own, "outpost.json") }, { HOME: own } as NodeJS.ProcessEnv), noSkills: false, noPromptTemplates: false, skillPaths: [path.join(own, "mine")], promptPaths: [path.join(own, "prompts")] };
    const program = path.resolve("/p");
    const args = rpcResourceArgs(config, { bundledSkills: [], builtIn: builtInPaths([extension("a")], program), appendSystemPrompt: [] });
    const named = (option: string) => args.filter((_, index) => args[index - 1] === option);
    assert.deepEqual(named("--extension"), [path.join(program, "beside", "a", "index.ts")]);
    assert.deepEqual(named("--skill"), [path.join(own, "mine"), path.join(program, "beside", "a", "skills")]);
    assert.deepEqual(named("--prompt-template"), [path.join(own, "prompts"), path.join(program, "beside", "a", "prompts")]);
  });
});
