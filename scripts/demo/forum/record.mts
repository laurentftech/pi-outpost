/**
 * Records the forum film: `npx tsx scripts/demo/forum/record.mts [options]`, or `npm run demo:forum -- [options]`.
 * About five minutes, without sound, 1920 × 1080, made to play in a loop on a stand: each scene opens on a card and is
 * understood alone, and the last card leads back to the first. The cards and captions are in French or in English;
 * what the application shows is in English in both.
 *
 *   --out <directory>      where the film goes (the temporary folder)
 *   --language fr|en       the cards and captions (fr)
 *   --theme light|dark     the application's theme (light)
 *   --scenes <directory>   your own scenes, added to those of ./scenes; one of the same file name replaces it
 *   --only, --skip a,b     scenes to keep or leave out, by the start of their file name
 *   --list                 names the scenes, and records nothing
 *
 * A scene is one file, whose name starts with a number: see ./example and docs/development.md. Scenes play in the order of their file names. As in
 * the other demos everything is real but the model. It needs what engineering.mts does.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { chromium, type Frame, type Locator, type Page } from "@playwright/test";
import { ask, desktop, drag, ffmpeg, ffprobe, point, roll, square, sweep } from "../film.mts";
import { startDemoWorld } from "../world.mts";
import { PROJECTS } from "./projects.mjs";

/** A text in French, then in English. */
type Words = [french: string, english: string];
interface Card { over?: Words; title: Words; text: Words; commands?: [system: string, command: string][]; small?: Words; seconds: number }
type Project = Partial<Parameters<typeof startDemoWorld>[0]> & { name: string };
interface Scene {
  id: string;
  url: string;
  title: Words;
  text: Words;
  /** One of projects.mjs by name, or its own. Scenes that follow each other in one project share its server. */
  project: string | Project;
  /** Added to the project: files, files beside it, extensions, MCP servers. */
  files?: Record<string, string>;
  outside?: Record<string, string>;
  extensions?: string[];
  mcpServers?: Record<string, object>;
  /** It goes on from the scene before, instead of opening a new session. */
  continues?: boolean;
  /** Behind the card, before the scene. */
  prepare?(on: Hands): Promise<void>;
  play(on: Hands): Promise<void>;
}

const usage = (problem: string): never => {
  console.error(`${problem}\nusage: record.mts [--out <directory>] [--language fr|en] [--theme light|dark] [--scenes <directory>] [--only a,b] [--skip a,b] [--list]`);
  process.exit(1);
};
const { values: options } = parseArgs({
  options: {
    out: { type: "string", default: path.join(tmpdir(), "pi-outpost-forum") },
    language: { type: "string", default: "fr" },
    theme: { type: "string", default: "light" },
    scenes: { type: "string" },
    only: { type: "string" },
    skip: { type: "string" },
    list: { type: "boolean", default: false },
  },
});
const { language, theme } = options;
if (language !== "fr" && language !== "en") usage(`unknown language: ${language}`);
if (theme !== "light" && theme !== "dark") usage(`unknown theme: ${theme}`);
const directory = path.resolve(options.out);

const STAGE = { file: "forum/stage.html", viewport: { width: 2880, height: 1620 } };
/** The frames are full-range pictures; a television expects the range and colours of video. */
const VIDEO = ["-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"];
/** The words of the film, in the language asked for. French spacing: no line starts with a colon or a question mark. */
const said = ([french, english]: Words) => (language === "fr" ? french.replace(/ (?=[:;?!€])/g, "\u00a0") : english);

/** The scenes of a directory, by file name: those that start with a number. What stands beside them is theirs to use. */
async function scenesOf(folder: string): Promise<Scene[]> {
  const names = (await readdir(folder)).filter((name) => /^\d.*\.mjs$/.test(name)).sort();
  return Promise.all(names.map(async (name) => {
    const url = pathToFileURL(path.join(folder, name)).href;
    const { default: scene } = await import(url);
    for (const key of ["project", "title", "text", "play"]) if (!scene?.[key]) usage(`${path.join(folder, name)}: a scene needs \`${key}\``);
    return { ...scene, id: name.slice(0, -4), url };
  }));
}
const own = options.scenes && path.resolve(options.scenes);
const found = new Map((await scenesOf(path.join(import.meta.dirname, "scenes"))).map((scene) => [scene.id, scene]));
for (const scene of own ? await scenesOf(own) : []) found.set(scene.id, scene);
const all = [...found.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
/** The scenes a list names; a name that matches none is a mistake, not an empty choice. */
const named = (list: string) => list.split(",").flatMap((start) => {
  const matches = all.filter(({ id }) => id.startsWith(start.trim()));
  return matches.length && start.trim() ? matches : usage(`no scene starts with "${start}"`);
});
const kept = options.only ? named(options.only) : all;
const left = options.skip ? named(options.skip) : [];
const scenes = all.filter((scene) => kept.includes(scene) && !left.includes(scene));
if (!scenes.length) usage("no scene left");
for (const [index, scene] of scenes.entries()) {
  if (scene.continues && scenes[index - 1] !== all[all.indexOf(scene) - 1]) usage(`${scene.id} goes on from ${all[all.indexOf(scene) - 1]?.id}: keep both`);
}
if (options.list) {
  for (const { id, title } of scenes) console.log(`${id.padEnd(24)} ${said(title)}`);
  process.exit(0);
}
const ownCards = own && path.join(own, "cards.mjs");
const cards: { opening: Card; closing: Card[] } = (await import(ownCards && existsSync(ownCards) ? pathToFileURL(ownCards).href : "./cards.mjs")).default;
await mkdir(directory, { recursive: true });

/** What a scene plays with: the page, and the gestures of a visitor. */
const handsOf = (page: Page, app: Frame) => {
  const pageOf = (testId = "interactive-page") => app.getByTestId(testId).last().contentFrame().locator("iframe").contentFrame();
  const hands = {
    page,
    app,
    wait: (ms: number) => page.waitForTimeout(ms),
    /** The caption under the application. */
    say: (french: string, english: string) => page.evaluate((words) => void (document.getElementById("caption")!.textContent = words), said([french, english])),
    ask: (text: string) => ask(page, app, text),
    point: (target: Locator) => point(page, target),
    drag: (target: Locator, by: { x: number; y: number }) => drag(page, target, by),
    sweep: (from: { x: number; y: number }, to: { x: number; y: number }, duration?: number) => sweep(page, from, to, duration),
    /** Waits for the end of an answer that says `words`. */
    async settled(words: string | RegExp) {
      await app.getByText(words).last().waitFor({ timeout: 60_000 });
      await app.getByRole("button", { name: "Send message" }).waitFor({ timeout: 60_000 });
    },
    /** Waits for `label` in the last draw.io diagram of the conversation. */
    drawn: (label: string) => app.getByTestId("drawio-block-reply").last().getByTestId("drawio-frame").contentFrame().getByText(label).first().waitFor({ timeout: 60_000 }),
    /** Inside the last page the agent drew. */
    pageOf,
    /** That page at full size: what is moved there is read from further away. */
    async enlarge() {
      await point(page, app.getByTestId("interactive-page-card").last().getByRole("button", { name: "⤢ enlarge" }));
      const large = pageOf("interactive-page-large");
      await large.locator("svg path").first().waitFor();
      await page.waitForTimeout(1200);
      return large;
    },
    /** Takes a slider of a page to `value`, as a hand would. */
    async slide(slider: Locator, value: number) {
      const box = (await slider.boundingBox())!;
      const { min, max, now } = await slider.evaluate((input: HTMLInputElement) => ({ min: +input.min, max: +input.max, now: +input.value }));
      // The middle of the track is where `drag` takes it: the slider has to start there.
      if (Math.abs(now - (min + max) / 2) > (max - min) / 100) throw new Error("the slider is not at its middle");
      const thumb = 32;
      await drag(page, slider, { x: (((value - now) / (max - min)) * (box.width - thumb)) / 2, y: 0 });
    },
  };
  return hands;
};
type Hands = ReturnType<typeof handsOf>;

async function show(page: Page, over: string, title: string, text: string, small = "", commands: Card["commands"] = []) {
  // No function with a name in what the page runs: tsx would have it call a helper the page does not have.
  await page.evaluate((lines) => {
    const words = document.getElementById("words")!;
    words.replaceChildren();
    for (const [tag, text, name = ""] of lines) {
      if (!text) continue;
      const line = Object.assign(document.createElement(tag), { textContent: text, className: name });
      if (tag === "dt" || tag === "dd") (words.querySelector("dl") ?? words.appendChild(document.createElement("dl"))).append(line);
      else words.append(line);
    }
    document.getElementById("card")!.classList.add("shown");
  }, [["small", over], ["b", title], ["p", text], ...commands.flatMap(([system, command]) => [["dt", system], ["dd", command]]), ["p", small, "small"]]);
}
const showCard = async (page: Page, { over, title, text, commands, small, seconds }: Card) => {
  await show(page, over ? said(over) : "", said(title), said(text), small && said(small), commands);
  await page.waitForTimeout(seconds * 1000);
};

/** A card, what is prepared behind it, then the scene. */
async function stage(hands: Hands, film: Awaited<ReturnType<typeof roll>>, scene: Scene, first: boolean) {
  const { page, app } = hands;
  const from = Date.now();
  const number = scenes.indexOf(scene) + 1;
  await show(page, `${number} / ${scenes.length}`, said(scene.title), said(scene.text));
  await film.chapter(said(scene.title));
  await page.waitForTimeout(500);
  await page.evaluate(({ now, all }) => {
    document.getElementById("steps")!.innerHTML = Array.from({ length: all }, (_, index) => `<i class="${index + 1 < now ? "done" : index + 1 === now ? "now" : ""}"></i>`).join("");
    document.getElementById("cursor")!.style.transform = "translate(760px, 900px)";
  }, { now: number, all: scenes.length });
  // A project opens on a session of its own.
  if (!scene.continues && !first) {
    await app.getByRole("button", { name: /New session/ }).click();
    await app.getByText("Send a message to start the agent.").waitFor();
  }
  await scene.prepare?.(hands);
  await square(page);
  await page.waitForTimeout(Math.max(0, 4200 - (Date.now() - from)));
  await page.evaluate(() => document.getElementById("card")!.classList.remove("shown"));
  await page.waitForTimeout(900);
  await scene.play(hands);
}

/** The scenes that follow each other in one project. */
const projectOf = ({ project }: Scene): Project => (typeof project === "string" ? (PROJECTS as Record<string, Project>)[project] ?? usage(`unknown project: ${project}`) : project);
const groups: Scene[][] = [];
for (const scene of scenes) {
  const last = groups.at(-1);
  if (last && projectOf(last[0]).name === projectOf(scene).name) last.push(scene);
  else groups.push([scene]);
}

/** Films one project's scenes. */
async function part(index: number): Promise<{ file: string; chapters: { at: number; title: string }[] }> {
  const played = groups[index];
  const project = projectOf(played[0]);
  const gathered = (key: "files" | "outside" | "mcpServers") => Object.assign({}, project[key], ...played.map((scene) => scene[key]));
  const servers = gathered("mcpServers");
  const world = await startDemoWorld({
    name: project.name,
    commit: project.commit ?? "First version",
    agent: "forum/agent.mjs",
    files: gathered("files"),
    outside: gathered("outside"),
    extensions: [...(project.extensions ?? []), ...played.flatMap(({ extensions = [] }) => extensions)],
    ...(Object.keys(servers).length ? { mcpServers: servers } : {}),
    env: { DEMO_SCENES: JSON.stringify(played.map(({ url }) => url)) },
  });
  const browser = await chromium.launch();
  let film: Awaited<ReturnType<typeof roll>> | undefined;
  try {
    const { page, app } = await desktop(browser, world, theme as "light" | "dark", STAGE);
    // The card is up before the film starts: a part never opens on the bare application.
    await show(page, "", "", "");
    await page.waitForTimeout(700);
    film = await roll(page);
    const hands = handsOf(page, app);
    if (index === 0) await showCard(page, cards.opening);
    for (const scene of played) {
      console.log(`${scene.id}: ${said(scene.title)}`);
      await stage(hands, film, scene, scene === played[0]);
    }
    if (index === groups.length - 1) for (const card of cards.closing) await showCard(page, card);
    else {
      await show(page, "", "", "");
      await page.waitForTimeout(600);
    }
    const file = path.join(directory, `part-${index}.mp4`);
    ffmpeg(...(await film.cut()), "-vf", "fps=30,scale=1920:1080:flags=lanczos+accurate_rnd+full_chroma_int:out_range=tv:out_color_matrix=bt709,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", ...VIDEO, file);
    return { file, chapters: film.chapters };
  } catch (error) {
    // What was on screen says more than the timeout.
    const failure = path.join(directory, "failure.png");
    await browser.contexts()[0]?.pages()[0]?.screenshot({ path: failure });
    console.error(`what was on screen: ${failure}`);
    throw error;
  } finally {
    await browser.close();
    await world.stop();
    await film?.discard();
  }
}

const parts: Awaited<ReturnType<typeof part>>[] = [];
for (const index of groups.keys()) parts.push(await part(index));

const list = path.join(directory, "parts.txt");
await writeFile(list, parts.map(({ file }) => `file '${path.basename(file)}'`).join("\n"));
const film = path.join(directory, `pi-outpost-forum-${language}${theme === "dark" ? "-dark" : ""}.mp4`);
const lengths = parts.map(({ file }) => Number(ffprobe(file)));
const total = lengths.reduce((sum, length) => sum + length, 0);
// Both ends fade to the cards' own ground, which is where the loop joins.
ffmpeg("-f", "concat", "-safe", "0", "-i", list, "-vf", `fade=t=in:st=0:d=0.5:color=0x18181b,fade=t=out:st=${(total - 0.5).toFixed(2)}:d=0.5:color=0x18181b,format=yuv420p`, "-c:v", "libx264", "-preset", "veryfast", "-tune", "animation", "-crf", "16", "-profile:v", "high", "-g", "60", ...VIDEO, "-movflags", "+faststart", film);
let start = 0;
for (const [index, { chapters }] of parts.entries()) {
  for (const { at, title } of chapters) console.log(`${(start + at).toFixed(1).padStart(6)} s  ${title}`);
  start += lengths[index];
}
await Promise.all([list, ...parts.map(({ file }) => file)].map((file) => rm(file)));
console.log(`${total.toFixed(1)} s  ${film}`);
process.exit(0);
