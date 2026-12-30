/**
 * Command line of the `pi-outpost` binary.
 *
 * Parsing only — the precedence rule (flag > env > file > default) lives in
 * config.ts, which takes the flags parsed here as its top layer. `parseArgs` is
 * Node's own: seven flags and one subcommand do not need a framework.
 */
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { type CliOptions, userConfigDir } from "./config.ts";
import { OPEN_SHAPES, type OpenShape } from "./openBrowser.ts";

/**
 * Config written by `pi-outpost init` — deliberately the safe end of every choice.
 *
 * The local file pins the workspace to its own directory (`.` resolves against the
 * config file). The **global** one must not: `.` there is `~/.config/pi-outpost`,
 * which would nail the agent to the config directory from wherever you run it.
 * Omitting both keys makes them fall back to the launch directory, which is
 * what "configure once, run anywhere" actually means. (The file inside its own
 * writable sandbox is no longer a way out: no tool of the agent may write it.)
 */
export const starterConfig = (global: boolean): Record<string, unknown> => ({
  ...(global ? {} : { cwd: "." }),
  // Written out rather than left implicit: the runtime decides what actually
  // executes on this host, and a setting nobody knows exists is a setting nobody
  // audits. "embedded" is both the default and the safe end — switching to "rpc"
  // means naming an executable, which `--help` explains.
  agentRuntime: {
    mode: "embedded",
  },
  // The default sandbox, written out: the project writable, and a shell the server confines with
  // this machine's runner once its check passes — refused, never unconfined, where none can.
  // The agent's tools cannot write this file, so it cannot loosen any of it.
  sandbox: {
    ...(global ? {} : { root: "." }),
    allowWrite: true,
    allowBash: true,
    bashRunner: "auto",
  },
  server: {
    port: 3141,
    host: "127.0.0.1",
  },
  branding: {
    title: "π",
  },
});

const HELP = `pi-outpost — a web chat UI for the pi coding agent

Usage
  pi-outpost [options]           start the server
  pi-outpost -p "<prompt>" [options]
                                 run one turn without a browser: the answer on stdout, the rest on
                                 stderr, exit status 1 if the turn failed ("-p -" reads stdin)
  pi-outpost init [options]      write a starter configuration file
  pi-outpost config [options]    print the configuration that would be used, and where it came from
  pi-outpost config --confine    confine the agent's shell: check this machine's sandbox runner, then
                                 set "sandbox.bashRunner": "auto" in the configuration file, or restore
                                 the default sandbox where "sandbox" is false
  pi-outpost config --unconfine  where this machine cannot confine the shell: set "sandbox.bashRunner": "none",
                                 so the agent's commands run unconfined, with every right of your account
  pi-outpost doctor [options]    check whether this installation can start and serve, and say what stops it
  pi-outpost sandbox doctor [--json]
                                 snapshot of the agent sandbox's state: active backend/tier, policy by
                                 class, link/junction table, dropped env names, relays and seeds, probe
                                 battery, last recorded refusals — paste-safe (no values, no secrets)
  pi-outpost login --provider <name>
                                 sign in to a provider, or store an API key
  pi-outpost logout --provider <name>
                                 remove this server's stored provider credential
  pi-outpost pair [options]      connect a phone: a QR code from the running server, once it is shared
                                 (Settings > Connect a phone)
  pi-outpost bench <command>     rank local models on office and code tasks: list, check, run, report,
                                 compare — see "pi-outpost bench --help"
  pi-outpost mcp office [options] the Word and PowerPoint tools as an MCP server over stdio, for
                                 opencode or another agent — see "pi-outpost mcp office --help"
  pi-outpost voice install [options]
                                 install what dictation needs: the speech engine and its model
                                 (about 800 MB, asked first)
  pi-outpost voice remove        delete them
  pi-outpost voice enable | disable
                                 turn dictation on or off in the configuration file
  pi-outpost voice server <url> --model <name>
                                 dictate through a speech server of your network instead: checks that it
                                 offers the model, then writes both in the configuration file
  pi-outpost build-exe [options] build a standalone executable from this installation
  pi-outpost update [--check]    move to the newest published version, or just look
  pi-outpost update --native [--check]
  pi-outpost update --extensions [--check]
                                 the same for the agent's pi packages (--all: both)

Options
  --config <path>    configuration file to use
  --profile <name>   use <user config dir>/profiles/<name>.json
  --cwd <dir>        directory the agent works in
  --agent-dir <dir>  pi config/session store (default: ~/.pi/agent)
  --port <n>         port to listen on (default: 3141)
  --host <addr>      address to bind (default: 127.0.0.1)
  --offline          never fetch remote model catalogs (air-gapped hosts)
  --open             open the interface in your browser once the server is listening
  --no-open          do not (the default wherever no desktop session exists)
  --open-in <shape>  window (its own window, the default) or browser (a tab)
  --terminal         enable the integrated interactive web terminal (the default)
  --no-terminal      disable the integrated web terminal
  --json             with -p: every event of the turn, one JSON line each, instead of the text
  --grants <answer>  with -p: refuse (default), once or session — the answer to a grant request
  --model <p/id>     with -p: the model for the turn, as provider/id
                     with voice server: the model that transcribes, as the server names it
  -h, --help         show this help
  -v, --version      show the version

init options
  --global           write to the user config directory instead of ./
  --force            overwrite an existing file

login options
  --provider <name>  provider to store a key for (e.g. anthropic, openai, mistral)

voice install options
  --model-file <path> use this model file, downloaded by hand from Hugging Face
  --in-place          with --model-file: use it where it is instead of copying it
  --yes              do not ask: install, and turn dictation on in the configuration file

build-exe options
  --out <path>       where to write it (default: ./pi-outpost, ./pi-outpost.exe on Windows)
  --force            replace an existing file at that path
  --native           compile it ahead of time with Bun: starts faster, uses less memory (Windows and
                     Linux x64, macOS)
  --bun <path>       with --native: the Bun to compile with, instead of the installed one
  --with-extension <path>
                     with --native: put this extension, a folder or a file, in the program (repeatable)

update options
  --check            report what is available and install nothing
  --extensions       update the npm pi packages the agent loads instead of pi-outpost
  --all              update pi-outpost, then those packages
  --native           replace the package on Node with the precompiled program, which starts faster
                     and uses less memory; stop the running server first

Nothing installs on its own: the server may say a newer version exists, and only
"pi-outpost update" acts on that. What it does depends on how this copy was
installed — a global package is upgraded in place, a checkout, a one-off npx run
and a standalone executable are each told what to do instead. The pi packages are
updated wherever pi-outpost came from, and run once pi-outpost restarts.

The executable carries the server and the web UI and needs nothing installed to run.
Released builds are attached to https://github.com/laurentftech/pi-outpost/releases —
this command is for building one from the version you have.

The key itself has no flag, for the same reason the auth token has none: argv is
world-readable. It is prompted for on a terminal, or read from stdin when piped:
  echo "$KEY" | pi-outpost login --provider anthropic

For an OpenAI-compatible endpoint of your own (a corporate gateway, vLLM, Ollama),
open the UI: it declares the base URL, the model and the compatibility flags such
servers need, and writes them to <agentDir>/models.json.

Configuration is read from the first of these that exists:
  1. --config <path>
  2. --profile <name>       -> <user config dir>/profiles/<name>.json
  3. $PI_OUTPOST_CONFIG
  4. $PI_OUTPOST_PROFILE    -> <user config dir>/profiles/<name>.json
  5. ./pi-outpost.config.json
  6. <user config dir>/config.json

Only that one file is read — configurations are never merged. For any setting
that appears in several places: flag > environment variable > file > default.
The auth token has no flag on purpose (argv is world-readable): use
$PI_OUTPOST_TOKEN or the file's server.token.

<user config dir> is $XDG_CONFIG_HOME/pi-outpost, or ~/.config/pi-outpost.

Agent runtime
  By default pi-outpost runs the pi agent in its own process (the embedded SDK).
  Set "agentRuntime" in the config file to run a supervised "pi --mode rpc" child
  process instead — to match an existing pi installation, or to isolate a crash:

    "agentRuntime": { "mode": "rpc", "executable": "pi", "args": [] }

  pi-outpost always appends "--mode rpc" itself and derives "--session-dir" from
  "agentDir", so "args" may not contain either, nor any flag that would make the
  child print something and exit (--print, --export, --list-models, --version).
  "--tools" and "--system-prompt" are refused too: those come from "tools" and
  "systemPrompt", and a second one on the line would decide the answer instead.
  There is no shell: "args" is an argument vector, so nothing is re-parsed.

  The rest of the configuration is passed to the child as flags, so the same file
  describes the same agent on either runtime: skillPaths, extensionPaths,
  extensionScripts, promptPaths, their noSkills/noExtensions/noPromptTemplates
  switches, tools, systemPrompt and appendSystemPrompt. pi-outpost's own tools
  (present_structure and the pdf/docx/xlsx/pptx extractors) travel as an
  extension it loads into the child, so they work in both modes.

  Pi forks do not all accept the same flags. "pi" and "little-coder" take all of
  the above; "omp" has no skill-path or prompt-template flag, so it refuses to
  start when skillPaths or promptPaths are set — the startup error names the
  setting responsible rather than leaving the resource quietly missing.

  A sandbox cannot: it is a replacement toolset this server builds for its own
  in-process agent, and nothing on pi's command line confines a child's built-in
  read/write/bash to a directory. Configuring "sandbox" with "rpc" is refused at
  startup rather than silently unenforced — isolate the child with a container or
  a dedicated user instead.

  A failed or absent executable stops startup — pi-outpost never falls back to
  the embedded runtime, which would silently run something you did not configure.
  Some features have no RPC equivalent and are refused with a message rather than
  ignored: storing credentials, declaring a provider, changing the sandbox from
  the settings menu, tree navigation and editing a past message. Sessions are not
  auto-titled (rename them by hand), and tool cards use the built-in rendering.
`;

export class CliError extends Error {}

export interface ParsedCli {
  command: "serve" | "print" | "init" | "config" | "doctor" | "sandbox" | "login" | "logout" | "build-exe" | "update" | "pair" | "voice" | "help" | "version";
  /** `pi-outpost sandbox doctor`, `pi-outpost voice install`: the word after the command. */
  subcommand?: string;
  flags: CliOptions;
  /** `-p`: one turn, its answer on stdout. `prompt` is `-` for stdin. */
  print: { prompt?: string; json: boolean; grants: PrintGrants; model?: string };
  init: { global: boolean; force: boolean };
  /** `config --confine`: check this machine's runner, then confine the shell in the file. */
  config: { confine: boolean; unconfine: boolean };
  login: { provider?: string };
  logout: { provider?: string };
  buildExe: { out?: string; force: boolean; native: boolean; bun?: string; extensions: string[] };
  update: { check: boolean; extensions: boolean; all: boolean; native: boolean };
  voice: { modelFile?: string; inPlace: boolean; yes: boolean; server?: string; model?: string };
  /** undefined when neither --open nor --no-open was given, so config still decides. */
  open?: boolean;
}

/** How print mode answers a grant request, with nobody to click. */
export type PrintGrants = "refuse" | "once" | "session";
const PRINT_GRANTS: readonly string[] = ["refuse", "once", "session"] satisfies PrintGrants[];

type Command = "init" | "config" | "doctor" | "sandbox" | "login" | "logout" | "build-exe" | "update" | "pair" | "voice";
const COMMANDS: readonly string[] = ["init", "config", "doctor", "sandbox", "login", "logout", "build-exe", "update", "pair", "voice"] satisfies Command[];

const VOICE_SUBCOMMANDS: readonly string[] = ["install", "remove", "enable", "disable"];

function integerFlag(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new CliError(`"${name}" must be a port number (got "${value}")`);
  }
  return parsed;
}

export function parseCli(argv: string[]): ParsedCli {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        config: { type: "string" },
        profile: { type: "string" },
        cwd: { type: "string" },
        "agent-dir": { type: "string" },
        port: { type: "string" },
        host: { type: "string" },
        offline: { type: "boolean", default: false },
        global: { type: "boolean", default: false },
        force: { type: "boolean", default: false },
        provider: { type: "string" },
        out: { type: "string" },
        native: { type: "boolean", default: false },
        bun: { type: "string" },
        "with-extension": { type: "string", multiple: true },
        "model-file": { type: "string" },
        "in-place": { type: "boolean", default: false },
        yes: { type: "boolean", default: false },
        check: { type: "boolean", default: false },
        extensions: { type: "boolean", default: false },
        all: { type: "boolean", default: false },
        open: { type: "boolean", default: false },
        "no-open": { type: "boolean", default: false },
        "open-in": { type: "string" },
        terminal: { type: "boolean", default: false },
        "no-terminal": { type: "boolean", default: false },
        print: { type: "string", short: "p" },
        json: { type: "boolean", default: false },
        grants: { type: "string" },
        model: { type: "string" },
        confine: { type: "boolean", default: false },
        unconfine: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (error) {
    // parseArgs names the offending flag, then explains how to pass a positional
    // starting with a dash — advice nobody needs here. Keep the first sentence.
    const message = error instanceof Error ? error.message.split(". ")[0] : String(error);
    throw new CliError(`${message} — see "pi-outpost --help"`);
  }

  const { values, positionals } = parsed;
  const [positional, ...rest] = positionals;
  // `sandbox` takes exactly one subcommand today: `pi-outpost sandbox doctor`.
  const takesSubcommand = positional === "sandbox" || positional === "voice";
  const subcommand = takesSubcommand ? rest[0] : undefined;
  const namesServer = positional === "voice" && rest[0] === "server";
  if (positional === "voice" && !values.help) {
    if (namesServer ? rest.length !== 2 : rest.length !== 1 || !VOICE_SUBCOMMANDS.includes(rest[0]!)) {
      throw new CliError(
        namesServer
          ? '"voice server" takes the address of the server: "pi-outpost voice server https://ai.example.com/v1 --model <name>" — see "pi-outpost --help"'
          : `"voice" takes one subcommand: ${VOICE_SUBCOMMANDS.join(", ")} or server <url> — see "pi-outpost --help"`,
      );
    }
  }
  if (positional === "sandbox" && (rest.length !== 1 || rest[0] !== "doctor")) {
    throw new CliError('"sandbox" takes one subcommand: "pi-outpost sandbox doctor" — see "pi-outpost --help"');
  }
  const taken = namesServer ? 2 : takesSubcommand ? 1 : 0;
  if (rest.length > taken) throw new CliError(`unexpected argument "${rest[taken]}" — see "pi-outpost --help"`);
  if (positional !== undefined && !COMMANDS.includes(positional)) {
    throw new CliError(`unknown command "${positional}" — see "pi-outpost --help"`);
  }
  const command = positional as Command | undefined;

  // A flag that belongs to another command is an error, not something to ignore:
  // `pi-outpost --out ./x` silently starting a server is a worse outcome than being
  // told the flag has an owner.
  if (values.out !== undefined && command !== "build-exe") {
    throw new CliError('"--out" belongs to "pi-outpost build-exe" — see "pi-outpost --help"');
  }
  if (values.native && command !== "build-exe" && command !== "update") {
    throw new CliError('"--native" belongs to "pi-outpost build-exe" or "pi-outpost update" — see "pi-outpost --help"');
  }
  if (values.native && (values.extensions || values.all)) {
    throw new CliError('"--native" changes how pi-outpost itself is installed: run "pi-outpost update --extensions" after it — see "pi-outpost --help"');
  }
  if (values.bun !== undefined && !(values.native && command === "build-exe")) {
    throw new CliError('"--bun" belongs to "pi-outpost build-exe --native" — see "pi-outpost --help"');
  }
  if (values["with-extension"] !== undefined && !(values.native && command === "build-exe")) {
    throw new CliError('"--with-extension" belongs to "pi-outpost build-exe --native" — see "pi-outpost --help"');
  }
  if ((values["model-file"] !== undefined || values["in-place"] || values.yes) && !(command === "voice" && subcommand === "install")) {
    throw new CliError(`"--${values.yes ? "yes" : values["in-place"] ? "in-place" : "model-file"}" belongs to "pi-outpost voice install" — see "pi-outpost --help"`);
  }
  if (values["in-place"] && values["model-file"] === undefined) {
    throw new CliError('"--in-place" needs "--model-file <path>", the model to use where it is — see "pi-outpost --help"');
  }
  if (values.check && command !== "update") {
    throw new CliError('"--check" belongs to "pi-outpost update" — see "pi-outpost --help"');
  }
  for (const flag of ["extensions", "all"] as const) {
    if (values[flag] && command !== "update") {
      throw new CliError(`"--${flag}" belongs to "pi-outpost update" — see "pi-outpost --help"`);
    }
  }
  if (values.provider !== undefined && command !== "login" && command !== "logout") {
    throw new CliError('"--provider" belongs to "pi-outpost login" or "pi-outpost logout" — see "pi-outpost --help"');
  }
  if (values.confine && command !== "config") {
    throw new CliError('"--confine" belongs to "pi-outpost config" — see "pi-outpost --help"');
  }
  if (values.unconfine && command !== "config") {
    throw new CliError('"--unconfine" belongs to "pi-outpost config" — see "pi-outpost --help"');
  }
  if (values.confine && values.unconfine) {
    throw new CliError('"--confine" and "--unconfine" ask opposite things: give one — see "pi-outpost --help"');
  }
  if (values.global && command !== "init") {
    throw new CliError('"--global" belongs to "pi-outpost init" — see "pi-outpost --help"');
  }
  // Print mode: one turn and out. Its flags mean nothing to a server, and a command beside it
  // would be two things asked at once.
  const printing = values.print !== undefined;
  if (printing && command !== undefined) throw new CliError(`"-p" runs a prompt, not "pi-outpost ${command}" — see "pi-outpost --help"`);
  if (printing && values.print!.trim() === "") throw new CliError('"-p" needs a prompt, or "-" to read it from stdin — see "pi-outpost --help"');
  for (const flag of ["json", "grants", "model"] as const) {
    const allowed = printing || (flag === "json" && command === "sandbox") || (flag === "model" && namesServer);
    if (!allowed && (flag === "json" ? values.json : values[flag] !== undefined)) {
      throw new CliError(`"--${flag}" belongs to ${flag === "json" ? '"pi-outpost -p" or "pi-outpost sandbox doctor"' : flag === "model" ? '"pi-outpost -p" or "pi-outpost voice server"' : '"pi-outpost -p"'} — see "pi-outpost --help"`);
    }
  }
  if (values.grants !== undefined && !PRINT_GRANTS.includes(values.grants)) {
    throw new CliError(`"--grants" must be one of ${PRINT_GRANTS.join(", ")} (got "${values.grants}") — see "pi-outpost --help"`);
  }
  if (values.model !== undefined && !namesServer && !/^[^/\s]+\/\S+$/.test(values.model)) {
    throw new CliError(`"--model" names a provider and a model, "provider/id" (got "${values.model}") — see "pi-outpost --help"`);
  }
  const openIn = values["open-in"] as string | undefined;
  if (openIn !== undefined && !OPEN_SHAPES.includes(openIn as OpenShape)) {
    throw new CliError(`"--open-in" must be one of ${OPEN_SHAPES.join(", ")} (got "${openIn}") — see "pi-outpost --help"`);
  }
  if (values.open && values["no-open"]) {
    throw new CliError('"--open" and "--no-open" contradict each other — see "pi-outpost --help"');
  }
  if (values.terminal && values["no-terminal"]) {
    throw new CliError('"--terminal" and "--no-terminal" contradict each other — see "pi-outpost --help"');
  }

  const flags: CliOptions = {
    config: values.config,
    profile: values.profile,
    cwd: values.cwd,
    agentDir: values["agent-dir"],
    port: integerFlag(values.port, "--port"),
    host: values.host,
    // Only an override when actually passed: a bare false must not beat the file.
    ...(values.offline ? { offline: true } : {}),
    // Same rule for the window's shape: left out unless --open-in was given, so the
    // config file still decides. It rides in `flags` because that is the bag
    // loadConfig() reads — a copy on the top-level result would never reach it.
    ...(openIn === undefined ? {} : { openIn: openIn as OpenShape }),
    ...(values.terminal ? { terminal: true } : {}),
    ...(values["no-terminal"] ? { terminal: false } : {}),
  };

  const kind = values.help ? "help" : values.version ? "version" : printing ? "print" : (command ?? "serve");
  return {
    command: kind,
    ...(subcommand !== undefined ? { subcommand } : {}),
    flags,
    print: { ...(printing ? { prompt: values.print } : {}), json: values.json, grants: (values.grants ?? "refuse") as PrintGrants, ...(values.model ? { model: values.model } : {}) },
    init: { global: values.global, force: values.force },
    config: { confine: values.confine, unconfine: values.unconfine },
    login: { provider: values.provider },
    logout: { provider: values.provider },
    buildExe: { out: values.out, force: values.force, native: values.native, bun: values.bun, extensions: values["with-extension"] ?? [] },
    update: { check: values.check, extensions: values.extensions, all: values.all, native: values.native },
    voice: { ...(values["model-file"] !== undefined ? { modelFile: values["model-file"] } : {}), inPlace: values["in-place"], yes: values.yes, ...(namesServer ? { server: rest[1], model: values.model } : {}) },
    // Left undefined unless asked for, so configuration still has its say.
    ...(values.open ? { open: true } : values["no-open"] ? { open: false } : {}),
  };
}

/**
 * Read the key for `login`: from stdin when piped, otherwise prompted with the echo
 * off. Never from a flag — argv is readable by anyone who can list processes, which
 * is exactly why there is no `--token` either.
 */
export async function readSecret(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf8").trim();
  }
  const CTRL_C = "\u0003";
  const BACKSPACE = ["\u007f", "\b"];

  process.stdout.write(prompt);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let typed = "";
  try {
    for await (const chunk of process.stdin) {
      const text = (chunk as Buffer).toString("utf8");
      // Ctrl-C aborts rather than handing back half a key
      if (text.includes(CTRL_C)) throw new CliError("cancelled");
      // A pasted key arrives with its newline in the *same* chunk ("sk-abc\r"), so the
      // terminator has to be looked for inside the chunk, not compared against it.
      const end = text.search(/[\r\n]/);
      const typedNow = end === -1 ? text : text.slice(0, end);
      for (const char of typedNow) {
        if (BACKSPACE.includes(char)) typed = typed.slice(0, -1);
        else typed += char;
      }
      if (end !== -1) break;
    }
  } finally {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.write("\n");
  }
  return typed.trim();
}

/** Where `init` writes, and where a bare `pi-outpost` would look for it afterwards. */
function initTarget(launchDir: string, global: boolean, env: NodeJS.ProcessEnv): string {
  return global
    ? path.join(userConfigDir(env), "config.json")
    : path.join(launchDir, "pi-outpost.config.json");
}

export function runInit(
  launchDir: string,
  options: { global: boolean; force: boolean },
  env: NodeJS.ProcessEnv = process.env,
): string {
  const target = initTarget(launchDir, options.global, env);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    fs.writeFileSync(target, `${JSON.stringify(starterConfig(options.global), null, 2)}\n`, {
      flag: options.force ? "w" : "wx",
    });
  } catch (error) {
    if (!options.force && error !== null && typeof error === "object" && "code" in error && error.code === "EEXIST") {
      throw new CliError(`${target} already exists — pass --force to overwrite it`);
    }
    throw error;
  }
  return target;
}

export function helpText(): string {
  return HELP;
}
