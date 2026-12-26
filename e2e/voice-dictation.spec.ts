/**
 * Dictation in the running app: Chromium's fake microphone plays a tone, the browser records and
 * decodes it, the server hands it to its real worker process, and the engine of
 * server/test/voiceFixture.mjs says what it was given. The speech itself is the engine's business,
 * measured in the change's design.
 */
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";
import { startSpeechServer } from "../server/test/speechServerFixture.mjs";
import { installFakeVoice } from "../server/test/voiceFixture.mjs";

test.describe.configure({ timeout: 90_000 });

/** A 16-bit mono WAV: a 440 Hz tone, or silence. Chromium plays it in a loop as the microphone. */
function wav(amplitude: number): Buffer {
  const rate = 48_000;
  const data = Buffer.alloc(rate * 2 * 2);
  for (let i = 0; i < data.length / 2; i++) data.writeInt16LE(Math.round(amplitude * Math.sin((2 * Math.PI * 440 * i) / rate)), i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Not loopback to the browser, though it leads there: a page of another machine, over plain HTTP. */
const INSECURE = "http://pi-outpost.test";

let dir: string;
let root: string;
let second: string;
let voice: Awaited<ReturnType<typeof installFakeVoice>>;
let server: Awaited<ReturnType<typeof startServer>>;
const browsers: Browser[] = [];

test.beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(tmpdir(), "pi-voice-e2e-"));
  voice = await installFakeVoice(dir);
  root = await makeWorkspace();
  second = await makeWorkspace();
  server = await startServer(root, { openProjects: [second], voice: { enabled: true, maxSeconds: 4 }, server: { allowedOrigins: [INSECURE] }, terminal: { enabled: false } }, { env: { XDG_CONFIG_HOME: dir, ANTHROPIC_API_KEY: "e2e-not-a-real-key" } });
});
test.afterAll(async () => {
  await server?.stop();
  for (const folder of [dir, root, second]) await fs.rm(folder, { recursive: true, force: true, maxRetries: 5 });
});
test.afterEach(async () => {
  for (const browser of browsers.splice(0)) await browser.close();
});

/** The app in a browser of its own: what its microphone hears is decided when it starts. */
async function open({ amplitude = 12_000, granted = true, viewport, target = server, address = target.base }: { amplitude?: number; granted?: boolean; target?: typeof server; address?: string; viewport?: { width: number; height: number } } = {}): Promise<Page> {
  const sound = path.join(dir, `microphone-${amplitude}.wav`);
  await fs.writeFile(sound, wav(amplitude));
  const browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", `--use-fake-ui-for-media-stream${granted ? "" : "=deny"}`, `--use-file-for-fake-audio-capture=${sound}`, `--host-resolver-rules=MAP pi-outpost.test:80 127.0.0.1:${server.port}`] });
  browsers.push(browser);
  const context = await browser.newContext({ ...(granted ? { permissions: ["microphone"] } : {}), ...(viewport ? { viewport, hasTouch: true, isMobile: true } : {}) });
  const page = await context.newPage();
  // Every microphone the page is given, so that a test can ask whether one is still open.
  await page.addInitScript(() => {
    const given: MediaStreamTrack[] = [];
    Object.assign(window, { given });
    if (!navigator.mediaDevices) return;
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      given.push(...stream.getTracks());
      return stream;
    };
  });
  await page.goto(`${address}/?token=${encodeURIComponent(target.token)}`);
  await expect(field(page)).toBeEnabled({ timeout: 30_000 });
  return page;
}

const field = (page: Page) => page.getByRole("textbox", { name: /message pi/i });
const microphone = (page: Page) => page.getByRole("button", { name: "Dictate" });
const stopButton = (page: Page) => page.getByRole("button", { name: "Stop and transcribe" });
const openMicrophones = (page: Page) => page.evaluate(() => (window as unknown as { given: MediaStreamTrack[] }).given.filter((track) => track.readyState === "live").length);
async function switchTo(page: Page, from: string, to: string): Promise<void> {
  await page.getByTitle(new RegExp(`^Project: ${path.basename(from)}`)).click();
  await page.getByRole("menuitem").filter({ hasText: path.basename(to) }).click();
  await expect(page.getByTitle(new RegExp(`^Project: ${path.basename(to)}`))).toBeVisible();
  await expect(field(page)).toBeEnabled({ timeout: 30_000 });
}
const transcriptions = async () => (await voice.log()).filter((line) => line.startsWith("start")).length;

// openlore: scenario=TheTranscriptJoinsTheDraft spec=voice-dictation
test("TheTranscriptJoinsTheDraft: a real recording comes back as text at the cursor, unsent, and the microphone closes", async () => {
  const page = await open();
  await field(page).fill("before after");
  await field(page).evaluate((element: HTMLTextAreaElement) => element.setSelectionRange(6, 6));
  await microphone(page).click();
  await expect(page.getByText("Recording", { exact: true })).toBeVisible();
  expect(await openMicrophones(page)).toBe(1);
  await page.waitForTimeout(1500);
  await stopButton(page).click();
  await expect(field(page)).toHaveValue(/^before heard -?\d+ in \d+ samples, any language after$/);
  // About the time recorded, at the engine's 16 kHz: decoded and resampled, not passed as it was.
  const count = Number(/in (\d+) samples/.exec(await field(page).inputValue())![1]);
  expect(count).toBeGreaterThan(16_000);
  expect(count).toBeLessThan(4 * 16_000 + 1);
  expect(await openMicrophones(page)).toBe(0);
  await expect(page.getByRole("main").getByText(/heard/)).toHaveCount(0);
  await expect(microphone(page)).toBeEnabled();
});

// openlore: scenario=ADiscardedRecordingLeavesNothing spec=voice-dictation
test("ADiscardedRecordingLeavesNothing", async () => {
  const page = await open();
  await field(page).fill("draft");
  const before = await transcriptions();
  await microphone(page).click();
  await expect(stopButton(page)).toBeVisible();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(microphone(page)).toBeEnabled();
  expect(await openMicrophones(page)).toBe(0);
  await expect(field(page)).toHaveValue("draft");
  expect(await transcriptions()).toBe(before);
});

// openlore: scenario=SilenceInsertsNothing spec=voice-dictation
test("SilenceInsertsNothing: a silent microphone is said, and not sent", async () => {
  const page = await open({ amplitude: 0 });
  const before = await transcriptions();
  await microphone(page).click();
  await expect(stopButton(page)).toBeVisible();
  await page.waitForTimeout(800);
  await stopButton(page).click();
  await expect(page.getByText("No speech was heard.")).toBeVisible();
  await expect(field(page)).toHaveValue("");
  expect(await transcriptions()).toBe(before);
});

// openlore: scenario=ThePermissionIsRefused spec=voice-dictation
test("ThePermissionIsRefused: said, and the draft stays editable", async () => {
  const page = await open({ granted: false });
  await microphone(page).click();
  await expect(page.getByText(/The microphone was refused/)).toBeVisible();
  await field(page).fill("typed instead");
  await expect(field(page)).toHaveValue("typed instead");
});

// openlore: scenario=APageWithoutASecureContext spec=voice-dictation
test("APageWithoutASecureContext: over plain HTTP from elsewhere, the button says it needs HTTPS", async () => {
  const page = await open({ address: INSECURE });
  expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
  await expect(microphone(page)).toHaveAttribute("aria-disabled", "true");
  // Forced: Playwright takes `aria-disabled` for a button nobody can press, and this one answers why.
  await microphone(page).click({ force: true });
  await expect(page.getByText(/The microphone needs HTTPS/)).toBeVisible();
});

test("on a phone the button is there, and a recording ends by itself at the limit", async () => {
  const page = await open({ viewport: { width: 390, height: 800 } });
  await microphone(page).tap();
  await expect(stopButton(page)).toBeVisible();
  await expect(field(page)).toHaveValue(/heard/, { timeout: 15_000 });
  expect(Number(/in (\d+) samples/.exec(await field(page).inputValue())![1])).toBeLessThanOrEqual(4 * 16_000);
  // Nothing pushed out of the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

// openlore: scenario=AProjectSwitchKeepsTheTextWithItsProject spec=voice-dictation
test("AProjectSwitchKeepsTheTextWithItsProject: the text on its way does not land in the other project's draft", async () => {
  const page = await open();
  let asked = () => {};
  const sent = new Promise<void>((resolve) => (asked = resolve));
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/transcribe", async (route) => {
    asked();
    await held;
    await route.continue().catch(() => {});
  });
  await field(page).fill("draft of the first");
  await microphone(page).click();
  await expect(stopButton(page)).toBeVisible();
  await page.waitForTimeout(500);
  await stopButton(page).click();
  await sent;
  await switchTo(page, root, second);
  await field(page).fill("draft of the second");
  release();
  await page.waitForTimeout(1000);
  await expect(field(page)).toHaveValue("draft of the second");
  await expect(microphone(page)).toBeEnabled();

  // And while still recording: the microphone does not stay open behind the other project.
  await microphone(page).click();
  await expect(stopButton(page)).toBeVisible();
  await switchTo(page, second, root);
  expect(await openMicrophones(page)).toBe(0);
  await expect(field(page)).toHaveValue("draft of the first");
});

test("hammered: bursts of clicks, sending, reloading and a crash under it leave one working button", async () => {
  const page = await open();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.evaluate(async () => {
    for (let i = 0; i < 25; i++) {
      const button = [...document.querySelectorAll("button")].find((candidate) => /^(Dictate|Stop and transcribe|)$/.test(candidate.getAttribute("aria-label") ?? "-"));
      const discard = [...document.querySelectorAll("button")].find((candidate) => candidate.textContent === "Discard");
      (i % 3 === 2 && discard ? discard : button)?.click();
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  });
  // Whatever stage it was left at, it comes back to rest, at the latest when the limit is reached.
  await expect(microphone(page)).toBeEnabled({ timeout: 20_000 });
  expect(await openMicrophones(page)).toBe(0);

  // The microphone taken away while recording: what was said until then is transcribed.
  await field(page).fill("");
  await microphone(page).click();
  await expect(stopButton(page)).toBeVisible();
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    for (const track of (window as unknown as { given: MediaStreamTrack[] }).given) {
      if (track.readyState === "live") track.stop();
    }
  });
  await expect(field(page)).toHaveValue(/heard/, { timeout: 15_000 });

  // The server out of reach while transcribing.
  await page.route("**/transcribe", (route) => route.abort());
  await microphone(page).click();
  await expect(stopButton(page)).toBeVisible();
  await page.waitForTimeout(500);
  await stopButton(page).click();
  await expect(page.getByText(/The server could not be reached/)).toBeVisible();
  await expect(microphone(page)).toBeEnabled();
  expect(errors).toEqual([]);
});

test.describe("through a speech server", () => {
  const KEY = "sk-the-key-nobody-may-see";
  let empty: string;
  let project: string;
  let speech: Awaited<ReturnType<typeof startSpeechServer>>;
  let relay: typeof server;

  test.beforeAll(async () => {
    empty = await fs.mkdtemp(path.join(tmpdir(), "pi-voice-e2e-"));
    project = await makeWorkspace();
    speech = await startSpeechServer();
    relay = await startServer(
      project,
      { voice: { enabled: true, language: "fr", server: { url: speech.url, model: "voxtral-small-24B" } }, terminal: { enabled: false } },
      { env: { XDG_CONFIG_HOME: empty, PI_OUTPOST_VOICE_API_KEY: KEY, ANTHROPIC_API_KEY: "e2e-not-a-real-key" } },
    );
  });
  test.afterEach(() => speech.behave(undefined));
  test.afterAll(async () => {
    await relay?.stop();
    await speech?.stop();
    for (const folder of [empty, project]) await fs.rm(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  const dictate = async (page: Page) => {
    await microphone(page).click();
    await expect(stopButton(page)).toBeVisible();
    await page.waitForTimeout(700);
    await stopButton(page).click();
  };

  // openlore: scenario=TheSpeechServerTranscribes spec=voice-dictation
  // openlore: scenario=TheHostIsNamed spec=voice-dictation
  test("TheSpeechServerTranscribes, TheHostIsNamed: with nothing installed, the browser's recording reaches it and its text joins the draft", async () => {
    const page = await open({ target: relay });
    const received: string[] = [];
    page.on("websocket", (socket) => socket.on("framereceived", (frame) => received.push(String(frame.payload))));
    await page.reload();
    await expect(microphone(page)).toHaveAttribute("title", `Dictate. The recording is sent to ${speech.host}`);
    await field(page).fill("before ");
    await dictate(page);
    await expect(field(page)).toHaveValue(/^before heard -?\d+ in \d+ samples, fr, by voxtral-small-24B$/);
    const { wav, headers } = speech.requests.at(-1)!;
    const loudest = Math.max(...Array.from({ length: (wav!.length - 44) / 2 }, (_, i) => Math.abs(wav!.readInt16LE(44 + i * 2))));
    expect(loudest).toBeGreaterThan(1000);
    expect(wav!.readUInt32LE(24)).toBe(16_000);
    expect(headers.authorization).toBe(`Bearer ${KEY}`);
    expect(received.join("")).toContain(speech.host);
    expect(received.join("") + (await page.content())).not.toContain(KEY);
  });

  // openlore: scenario=TheSpeechServerIsUnreachable spec=voice-dictation
  test("broken under it: refusals, a server gone in the middle, cancels and bursts leave the draft and one working button", async () => {
    const page = await open({ target: relay });
    await field(page).fill("mine");
    speech.behave((_req, res) => void res.writeHead(401).end("no"));
    await dictate(page);
    await expect(page.getByText(/refused the key in PI_OUTPOST_VOICE_API_KEY/)).toBeVisible();

    // Discarded while the speech server thinks: it is let go.
    speech.behave(() => {});
    let before = speech.requests.length;
    await dictate(page);
    await expect.poll(() => speech.requests[before]?.wav?.length ?? 0).toBeGreaterThan(44);
    await page.getByRole("button", { name: "Discard" }).click();
    await expect.poll(() => speech.requests[before]!.closed).toBe(true);
    await expect(microphone(page)).toBeEnabled();

    // Reloaded while it thinks: the same.
    before = speech.requests.length;
    await dictate(page);
    await expect.poll(() => speech.requests[before]?.wav?.length ?? 0).toBeGreaterThan(44);
    await page.reload();
    await expect.poll(() => speech.requests[before]!.closed).toBe(true);
    await field(page).fill("mine");

    // Gone in the middle, then absent.
    before = speech.requests.length;
    await dictate(page);
    await expect.poll(() => speech.requests[before]?.wav?.length ?? 0).toBeGreaterThan(44);
    const { port, host } = speech;
    await speech.stop();
    await expect(page.getByText(new RegExp(`${host} could not be reached`))).toBeVisible();
    await dictate(page);
    await expect(page.getByText(/could not be reached \(ECONNREFUSED\)/)).toBeVisible();
    await expect(field(page)).toHaveValue("mine");

    // Back: a burst of clicks makes one recording, and its text arrives.
    speech = await startSpeechServer({ port });
    await microphone(page).dblclick();
    await expect(stopButton(page)).toBeVisible();
    await page.waitForTimeout(500);
    await stopButton(page).dblclick();
    await expect(field(page)).toHaveValue(/^mine heard /);
    expect(speech.requests).toHaveLength(1);
    expect(await openMicrophones(page)).toBe(0);
  });
});
