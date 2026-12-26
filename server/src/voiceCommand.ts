/**
 * `pi-outpost voice enable | disable | server`, and the question `voice install` ends with: dictation's
 * settings, written into the configuration file the server would read.
 */
import fs from "node:fs";
import { asObject, type CliOptions, findConfigFile, NoConfigError, parseVoiceServer, VOICE_KEY_VARIABLE } from "./config.ts";
import { rewriteConfiguration } from "./confineCommand.ts";
import { VoiceInstallError, voiceReadiness } from "./voiceInstall.ts";
import { listSpeechModels } from "./voiceServer.ts";

export interface VoiceCommandInput {
  launchDir: string;
  flags: CliOptions;
  env?: NodeJS.ProcessEnv;
  out: (line: string) => void;
  /** The executable, which cannot load the engine. */
  standalone?: boolean;
}

const RESTART = "Restart pi-outpost for it to take effect.";

interface VoiceFile {
  file: string;
  /** What the file says of dictation; undefined when it says nothing. */
  voice: Record<string, unknown>;
  write: (voice: Record<string, unknown>) => void;
}

function openVoiceSettings({ launchDir, flags, env = process.env }: VoiceCommandInput): VoiceFile {
  let file: string;
  try {
    file = findConfigFile(launchDir, flags, env);
  } catch (error) {
    if (error instanceof NoConfigError) throw new VoiceInstallError('there is no configuration file to change: "pi-outpost init" writes one, then run this again');
    throw error;
  }
  const original = fs.readFileSync(file, "utf8");
  const raw = asObject(JSON.parse(original), "the configuration");
  return {
    file,
    voice: raw.voice === undefined ? {} : asObject(raw.voice, "voice"),
    write: (voice) => rewriteConfiguration({ file, original, next: { ...raw, voice }, launchDir, flags, env }),
  };
}

const serverOf = (voice: Record<string, unknown>) => (voice.server === undefined ? undefined : parseVoiceServer(voice.server));

export function setDictation(enabled: boolean, input: VoiceCommandInput): void {
  const { out } = input;
  const { file, voice, write } = openVoiceSettings(input);
  const server = serverOf(voice);
  if (enabled && server === undefined && input.standalone) {
    throw new VoiceInstallError('the standalone executable has dictation only through a speech server: "pi-outpost voice server <url> --model <name>"');
  }
  if ((voice.enabled ?? false) === enabled) out(`${file}: unchanged, dictation is already ${enabled ? "on" : "off"}.`);
  else {
    write({ ...voice, enabled });
    out(`${file}: dictation is ${enabled ? "on" : "off"}. ${RESTART}`);
  }
  if (!enabled) return;
  if (server !== undefined) return out(`Recordings are sent to ${new URL(server.url).host}.`);
  const state = voiceReadiness({ enabled, maxSeconds: 1, ...(typeof voice.model === "string" ? { model: voice.model } : {}) });
  if (!state.ready) out(`It cannot work yet. ${state.reason}`);
}

export async function setSpeechServer(url: string, model: string | undefined, input: VoiceCommandInput): Promise<void> {
  const { out, env = process.env } = input;
  const settings = openVoiceSettings(input);
  // The same refusals as when the server reads the file.
  const server = parseVoiceServer({ url, model: model ?? "not given" });
  const host = new URL(server.url).host;
  const listed = await listSpeechModels(server.url, env[VOICE_KEY_VARIABLE]?.trim() || undefined);

  const offered = listed.models === undefined ? "" : `${host} offers:\n${listed.models.map((name) => `  ${name}`).join("\n") || "  no model"}`;
  if (model === undefined) throw new VoiceInstallError(`name the model with --model. ${listed.models === undefined ? `The list could not be read: ${listed.problem}` : offered}`);
  if (listed.models !== undefined && !listed.models.includes(server.model)) throw new VoiceInstallError(`nothing was changed: ${host} has no model "${server.model}". ${offered}`);

  // A model file and a server exclude each other.
  const { model: file, ...rest } = settings.voice;
  settings.write({ ...rest, enabled: true, server });
  out(`${settings.file}: dictation is on, through ${host} with ${server.model}. ${RESTART}`);
  if (file !== undefined) out(`"voice.model" was removed from it (${JSON.stringify(file)}): that file is no longer used.`);
  if (listed.models !== undefined) out(`Checked: ${host} offers this model. Whether it transcribes, a first dictation will tell.`);
  else out(`Not checked: ${listed.problem}`);
  out(`If this server wants a key, ${VOICE_KEY_VARIABLE} must hold it each time pi-outpost starts.`);
}

/**
 * After an installation: the setting that makes use of it, once agreed to. False when it is left to
 * the user, whom the installer then tells what to write.
 */
export async function offerDictation(model: string | undefined, confirm: ((question: string) => Promise<boolean>) | undefined, input: VoiceCommandInput): Promise<boolean> {
  let settings: VoiceFile;
  try {
    settings = openVoiceSettings(input);
  } catch (error) {
    input.out(`Dictation is not turned on: ${(error as Error).message}`);
    return false;
  }
  const { server, ...rest } = settings.voice;
  const next = { ...rest, enabled: true, ...(model !== undefined ? { model } : {}) };
  if (settings.voice.enabled === true && server === undefined && (model === undefined || settings.voice.model === model)) {
    input.out(`Dictation is on in ${settings.file}. ${RESTART}`);
    return true;
  }
  const instead = server === undefined ? "" : `, instead of the speech server it names`;
  if (confirm === undefined || !(await confirm(`Turn dictation on in ${settings.file}${instead}?`))) return false;
  settings.write(next);
  input.out(`${settings.file}: dictation is on. ${RESTART}`);
  return true;
}
