/**
 * `pi-outpost voice enable | disable | server`, run as a user runs them, and the question the
 * installer ends with. What each leaves in the configuration file is read back.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseCli } from "../src/cli.ts";
import { offerDictation, setDictation, setSpeechServer } from "../src/voiceCommand.ts";
import { listSpeechModels } from "../src/voiceServer.ts";
import { envWithoutCoverageSink } from "./childEnv.mjs";
import { startSpeechServer } from "./speechServerFixture.mjs";
import { installFakeVoice } from "./voiceFixture.mjs";

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TSX_LOADER = pathToFileURL(path.join(SERVER_DIR, "..", "node_modules", "tsx", "dist", "esm", "index.mjs")).href;
const KEY = "sk-the-key-nobody-may-see";

describe("dictation's settings from the command line", () => {
  let root;
  let dir;
  let home;
  let file;
  let speech;
  const offers = (...names) => (_req, res) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ object: "list", data: names.map((id) => ({ id })) }));

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "pi-voice-command-"));
    speech = await startSpeechServer();
  });
  after(async () => {
    await speech.stop();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });
  beforeEach(async () => {
    dir = await mkdtemp(path.join(root, "project-"));
    home = path.join(dir, "home");
    file = path.join(dir, "pi-outpost.config.json");
    speech.behave(offers("voxtral-small-24B", "mistral-large"));
  });

  const voice = (args, env = {}) =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [`--import=${TSX_LOADER}`, path.join(SERVER_DIR, "src", "index.ts"), "voice", ...args], {
        cwd: dir,
        env: envWithoutCoverageSink({ PI_OUTPOST_CONFIG: undefined, PI_OUTPOST_PROFILE: undefined, PI_OUTPOST_VOICE_API_KEY: undefined, PI_OFFLINE: "1", XDG_CONFIG_HOME: home, INIT_CWD: dir, ...env }),
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      let out = "";
      child.stdout.on("data", (chunk) => (out += chunk));
      child.stderr.on("data", (chunk) => (out += chunk));
      const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
      child.on("error", reject);
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ code, out });
      });
    });
  const written = async () => JSON.parse(await readFile(file, "utf8"));

  // openlore: scenario=DictationIsTurnedOnAndOff spec=voice-dictation
  // openlore: scenario=NothingElseInTheFileChanges spec=voice-dictation
  test("DictationIsTurnedOnAndOff, NothingElseInTheFileChanges: one value changes, in the file's own layout", async () => {
    const original = '{\r\n\t"branding": { "title": "mine" },\r\n\t"voice": {\r\n\t\t"language": "fr"\r\n\t}\r\n}\r\n';
    await writeFile(file, original);
    if (process.platform !== "win32") await chmod(file, 0o640);
    const on = await voice(["enable"]);
    assert.equal(on.code, 0, on.out);
    assert.ok(on.out.includes(file) && /dictation is on\. Restart pi-outpost/.test(on.out), on.out);
    assert.match(on.out, /It cannot work yet\..*pi-outpost voice install/);
    assert.deepEqual(await written(), { branding: { title: "mine" }, voice: { language: "fr", enabled: true } });
    const text = await readFile(file, "utf8");
    assert.ok(text.endsWith("}\r\n") && text.includes('\r\n\t"voice"') && !/[^\r]\n/.test(text), JSON.stringify(text));
    if (process.platform !== "win32") assert.equal((await stat(file)).mode & 0o777, 0o640);

    // Again: not written. Installed: nothing is missing.
    await installFakeVoice(home);
    const again = await voice(["enable"]);
    assert.match(again.out, /unchanged, dictation is already on/);
    assert.doesNotMatch(again.out, /cannot work/);
    assert.equal(await readFile(file, "utf8"), text);

    const off = await voice(["disable"]);
    assert.equal(off.code, 0, off.out);
    assert.deepEqual((await written()).voice, { language: "fr", enabled: false });
    assert.deepEqual((await readdir(dir)).sort(), ["home", "pi-outpost.config.json"], "no working file is left");
  });

  // openlore: scenario=AnotherConfigurationIsNamed spec=voice-dictation
  test("AnotherConfigurationIsNamed: --profile changes that one alone", async () => {
    await writeFile(file, "{}");
    const profile = path.join(home, "pi-outpost", "profiles", "work.json");
    await mkdir(path.dirname(profile), { recursive: true });
    await writeFile(profile, "{}");
    const { code, out } = await voice(["enable", "--profile", "work"]);
    assert.equal(code, 0, out);
    assert.deepEqual(JSON.parse(await readFile(profile, "utf8")), { voice: { enabled: true } });
    assert.equal(await readFile(file, "utf8"), "{}");
  });

  // openlore: scenario=NoConfigurationFile spec=voice-dictation
  test("NoConfigurationFile: refused, naming the command that writes one", async () => {
    for (const args of [["enable"], ["server", speech.url, "--model", "voxtral-small-24B"]]) {
      const { code, out } = await voice(args);
      assert.equal(code, 1);
      assert.match(out, /no configuration file.*pi-outpost init/);
    }
    assert.deepEqual(await readdir(dir), []);
  });

  // openlore: scenario=ASpeechServerIsNamed spec=voice-dictation
  test("ASpeechServerIsNamed: checked with the key, written without it, a model file set aside", async () => {
    await writeFile(file, JSON.stringify({ voice: { model: "mine.gguf", language: "fr" }, title: 1 }));
    const { code, out } = await voice(["server", `${speech.url}/`, "--model", "voxtral-small-24B"], { PI_OUTPOST_VOICE_API_KEY: KEY });
    assert.equal(code, 0, out);
    assert.deepEqual(await written(), { voice: { language: "fr", enabled: true, server: { url: speech.url, model: "voxtral-small-24B" } }, title: 1 });
    assert.match(out, /Checked: .* offers this model/);
    assert.match(out, /"voice\.model" was removed.*mine\.gguf/);
    const asked = speech.requests.at(-1);
    assert.deepEqual([asked.method, asked.url, asked.headers.authorization], ["GET", "/v1/models", `Bearer ${KEY}`]);
    assert.ok(!out.includes(KEY) && !(await readFile(file, "utf8")).includes(KEY));
    // Turned off and on, it is still the one.
    await voice(["disable"]);
    assert.match((await voice(["enable"])).out, new RegExp(`Recordings are sent to ${speech.host}`));
    assert.equal((await written()).voice.server.model, "voxtral-small-24B");
  });

  // openlore: scenario=AModelTheServerDoesNotHave spec=voice-dictation
  // openlore: scenario=TheModelIsNotGiven spec=voice-dictation
  test("AModelTheServerDoesNotHave, TheModelIsNotGiven: the names offered are shown, and the file is untouched", async () => {
    const original = '{"voice":{"enabled":false}}';
    await writeFile(file, original);
    speech.behave(offers("voxtral-small-24B", "whisper", "\u001b[2Jevil"));
    const wrong = await voice(["server", speech.url, "--model", "voxtral"]);
    const none = await voice(["server", speech.url]);
    assert.match(wrong.out, /nothing was changed: .* has no model "voxtral"/);
    assert.match(none.out, /name the model with --model/);
    for (const { code, out } of [wrong, none]) {
      assert.equal(code, 1);
      assert.match(out, /\n {2}voxtral-small-24B\n {2}whisper/);
      assert.ok(!out.includes("\u001b[2J"), "a name cannot drive the terminal");
    }
    for (const url of ["ai.example.com/v1", `https://me:${KEY}@ai.example.com/v1`]) {
      const { code, out } = await voice(["server", url, "--model", "m"]);
      assert.equal(code, 1);
      assert.match(out, /voice\.server\.url/);
      assert.ok(!out.includes(KEY), out);
    }
    assert.equal(await readFile(file, "utf8"), original);
  });

  // openlore: scenario=TheServerCannotBeAsked spec=voice-dictation
  test("TheServerCannotBeAsked: written all the same, saying it was not checked and why", async () => {
    const closed = await startSpeechServer();
    await closed.stop();
    const cases = [
      [closed.url, undefined, /Not checked: .*could not be reached \(ECONNREFUSED\)/],
      [speech.url, (_req, res) => res.writeHead(401).end(), /Not checked: .*without a key: set PI_OUTPOST_VOICE_API_KEY/],
      [speech.url, (_req, res) => res.writeHead(404).end("<html>"), /Not checked: .*usually ends in \/v1/],
    ];
    for (const [url, behaviour, said] of cases) {
      await writeFile(file, "{}");
      if (behaviour) speech.behave(behaviour);
      const { code, out } = await voice(["server", url, "--model", "m"]);
      assert.equal(code, 0, out);
      assert.match(out, said);
      assert.deepEqual((await written()).voice, { enabled: true, server: { url, model: "m" } });
    }
  });

  const offer = (model, confirm) => {
    const lines = [];
    return offerDictation(model, confirm, { launchDir: dir, flags: { config: file }, env: {}, out: (line) => lines.push(line) }).then((settled) => ({ settled, lines }));
  };

  // openlore: scenario=TheInstallerOffersToTurnItOn spec=voice-dictation
  test("TheInstallerOffersToTurnItOn: asked with the file named, a speech server replaced only once that is said", async () => {
    await writeFile(file, JSON.stringify({ voice: { language: "fr", server: { url: "https://ai.example.com/v1", model: "m" } } }));
    const model = path.join(dir, "mine.gguf");
    const questions = [];
    const { settled } = await offer(model, async (question) => questions.push(question) > 0);
    assert.equal(settled, true);
    assert.deepEqual(questions, [`Turn dictation on in ${file}, instead of the speech server it names?`]);
    assert.deepEqual((await written()).voice, { language: "fr", enabled: true, model });
    // Already so: nothing to ask. Installing again keeps the model the user chose.
    for (const same of [model, undefined]) assert.equal((await offer(same, () => assert.fail("asked for nothing"))).settled, true);
    assert.equal((await written()).voice.model, model);
  });

  // openlore: scenario=TheInstallerIsDeclined spec=voice-dictation
  test("TheInstallerIsDeclined: the file is untouched, whether someone said no or nobody is there to ask", async () => {
    await writeFile(file, "{}");
    assert.equal((await offer(undefined, async () => false)).settled, false);
    assert.equal((await offer(undefined, undefined)).settled, false);
    assert.equal(await readFile(file, "utf8"), "{}");
    await rm(file);
    const lines = [];
    assert.equal(await offerDictation(undefined, () => assert.fail("asked about no file"), { launchDir: dir, flags: {}, env: { XDG_CONFIG_HOME: home }, out: (line) => lines.push(line) }), false);
    assert.match(lines[0], /not turned on.*pi-outpost init/);
  });

  // The same functions without a process each: every branch, where the tests above show the wiring.
  const direct = async (run, extra = {}) => {
    const lines = [];
    await run({ launchDir: dir, flags: { config: file }, env: { XDG_CONFIG_HOME: home }, out: (line) => lines.push(line), ...extra });
    return lines.join("\n");
  };

  // openlore: scenario=DictationIsTurnedOnAndOff spec=voice-dictation
  test("on and off: already so, through a speech server, and in the executable, which needs one", async () => {
    await writeFile(file, "{}");
    assert.match(await direct((input) => setDictation(false, input)), /unchanged, dictation is already off/);
    await assert.rejects(direct((input) => setDictation(true, input), { standalone: true }), /only through a speech server: "pi-outpost voice server/);
    assert.equal(await readFile(file, "utf8"), "{}");
    assert.match(await direct((input) => setDictation(true, input)), /dictation is on\./);
    assert.match(await direct((input) => setDictation(true, input)), /already on/);

    const server = { url: "https://ai.example.com/v1", model: "m" };
    await writeFile(file, JSON.stringify({ voice: { server } }));
    assert.match(await direct((input) => setDictation(true, input), { standalone: true }), /Recordings are sent to ai\.example\.com\.$/);
    assert.deepEqual((await written()).voice, { server, enabled: true });

    // The user's own model: it is that file whose absence is said.
    await writeFile(file, JSON.stringify({ voice: { model: path.join(dir, "absent.gguf") } }));
    assert.match(await direct((input) => setDictation(true, input)), /cannot work yet/);
  });

  // openlore: scenario=ASpeechServerIsNamed spec=voice-dictation
  // openlore: scenario=AModelTheServerDoesNotHave spec=voice-dictation
  // openlore: scenario=TheModelIsNotGiven spec=voice-dictation
  test("a speech server: named, renamed, refused, or impossible to ask", async () => {
    await writeFile(file, "{}");
    assert.match(await direct((input) => setSpeechServer(speech.url, "mistral-large", input)), /Checked: /);
    assert.equal((await written()).voice.server.model, "mistral-large");
    await assert.rejects(direct((input) => setSpeechServer(speech.url, "absent", input)), /nothing was changed: .*\n {2}voxtral-small-24B/);
    speech.behave(offers());
    await assert.rejects(direct((input) => setSpeechServer(speech.url, undefined, input)), /name the model with --model.*\n {2}no model/);
    speech.behave((_req, res) => res.writeHead(403).end());
    await assert.rejects(direct((input) => setSpeechServer(speech.url, undefined, input)), /could not be read: .*without a key/);
    assert.match(await direct((input) => setSpeechServer(speech.url, "m", input), { env: { PI_OUTPOST_VOICE_API_KEY: KEY } }), /Not checked: .*refused the key in/);
    await assert.rejects(direct((input) => setSpeechServer(speech.url, "m", input), { flags: {}, launchDir: root }), /no configuration file/);
    await writeFile(file, '{"voice":3}');
    await assert.rejects(direct((input) => setSpeechServer(speech.url, "m", input)), /"voice" must be an object/);
  });

  // openlore: scenario=TheServerCannotBeAsked spec=voice-dictation
  test("the list of models: silent, redirected, or not a list", async () => {
    speech.behave(() => {});
    assert.match((await listSpeechModels(speech.url, undefined, 200)).problem, /did not answer/);
    const other = await startSpeechServer();
    try {
      speech.behave((_req, res) => res.writeHead(307, { location: `${other.url}/models` }).end());
      assert.match((await listSpeechModels(speech.url, KEY)).problem, /no list of models \(307\)/);
      assert.deepEqual(other.requests, [], "the key does not follow");
    } finally {
      await other.stop();
    }
    speech.behave((_req, res) => res.end(JSON.stringify({ data: [{ id: "a" }, { id: 3 }, null, "b"] })));
    assert.deepEqual(await listSpeechModels(speech.url), { models: ["a"] });
    speech.behave((_req, res) => res.end("[]"));
    assert.match((await listSpeechModels(speech.url)).problem, /no list of models \(200\)/);
    assert.match((await listSpeechModels("http://127.0.0.1:1/v1")).problem, /could not be reached/);
  });

  test("a file changed while the speech server was asked is not overwritten", async () => {
    await writeFile(file, "{}");
    const list = offers("m");
    speech.behave((req, res) => void writeFile(file, '{"title":2}').then(() => list(req, res)));
    const { code, out } = await voice(["server", speech.url, "--model", "m"]);
    assert.equal(code, 1);
    assert.match(out, /changed in the meantime/);
    assert.equal(await readFile(file, "utf8"), '{"title":2}');
  });

  test("the command line: each word's own arguments, and --model nowhere else", () => {
    assert.deepEqual(parseCli(["voice", "server", "https://h/v1", "--model", "whisper"]).voice, { inPlace: false, yes: false, server: "https://h/v1", model: "whisper" });
    assert.equal(parseCli(["voice", "enable", "--profile", "work"]).flags.profile, "work");
    for (const wrong of [["voice", "server"], ["voice", "server", "a", "b"], ["voice", "enable", "now"], ["voice", "enable", "--model", "m"], ["voice", "disable", "--yes"], ["-p", "x", "--model", "whisper"]]) {
      assert.throws(() => parseCli(wrong), /pi-outpost --help/, wrong.join(" "));
    }
  });
});
