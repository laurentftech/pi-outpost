/** The native packages' manifests: `pi-outpost`'s own description and version, and what differs. */
/** The command, and the one it had alone up to 0.90.0, kept for the scripts that type it. */
export const NATIVE_COMMANDS = ["pi-outpost", "pi-outpost-native"];

/**
 * One package per system, as npm knows systems. `sandbox` is what confines there: MXC's library, in
 * process, on Windows and macOS; its executor on Linux. No dependency has an install script to allow.
 */
export const SYSTEMS = {
  "win32-x64": {
    name: "@pi-outpost/native-windows-x64",
    label: "Windows",
    program: "pi-outpost.exe",
    sandbox: { "mxc_ffi.dll": "the sandbox", "wxc-exec.exe": "the confined terminal" },
  },
  "linux-x64": {
    name: "@pi-outpost/native-linux-x64",
    label: "Linux",
    program: "pi-outpost",
    sandbox: { "lxc-exec": "the sandbox" },
    libc: ["glibc"],
  },
  "darwin-arm64": {
    name: "@pi-outpost/native-macos-arm64",
    label: "macOS",
    program: "pi-outpost",
    sandbox: { "libmxc_ffi.dylib": "the MXC sandbox" },
  },
  // Seatbelt, macOS' own, confines there: MXC has nothing for Intel Macs. `apart`: GitHub is retiring its
  // Intel machines, so a release publishes this one after the others, which never wait for it.
  "darwin-x64": {
    name: "@pi-outpost/native-macos-x64",
    label: "macOS (Intel)",
    program: "pi-outpost",
    sandbox: {},
    apart: true,
  },
};
export const SYSTEM = `${process.platform}-${process.arch}`;
/** Whether MXC's library confines there, in process: not on Linux, nor on an Intel Mac, for which Microsoft builds none. */
export const holdsMxcLibrary = ({ sandbox }) => Object.keys(sandbox).some((file) => file.includes("mxc_ffi"));

/** What a release calls the archive of a system, and the folder in it: `pi-outpost-1.2.3-linux-x64`. */
export const archiveName = (version, system) => `pi-outpost-${version}-${SYSTEMS[system].name.replace("@pi-outpost/native-", "")}`;
/** A zip opens with a double click on Windows; elsewhere tar keeps the program's execute bit. */
export const archiveFile = (version, system) => `${archiveName(version, system)}${system.startsWith("win32") ? ".zip" : ".tar.gz"}`;
/** Windows' own tar writes zips; Git's, first on many PATHs, does not, and takes `C:` for a machine's name. */
export const TAR = process.platform === "win32" ? `${process.env.SystemRoot ?? "C:\\Windows"}\\System32\\tar.exe` : "tar";

/** What a package holds, and what is lost without it. The check of the archive reads this list too. */
export const nativeFiles = ({ program, sandbox }) => ({
  [program]: "the program",
  ...sandbox,
  "pdfjs/wasm/jbig2.wasm": "the text of scanned PDF pages",
  "pi-outpost-files/skills/structured-exchange/SKILL.md": "the bundled skills",
  "pi-outpost-files/voice/worker.mjs": "dictation on this machine",
  "pi-outpost-files/mermaid-worker.mjs": "Mermaid diagrams in Word documents",
  "pi-outpost-files/bench-tasks": "the benchmark tasks",
  "CHANGELOG.md": "the release notes",
  LICENSE: "the licence",
  "LICENSE-mxc.md": "the licence of the sandbox's files",
});

/**
 * `dependencies` are exact versions, unlike `pi-outpost`'s: half of each of these packages is compiled into
 * the program, or was tried with it, and only that version is known to match.
 */
export function nativeManifest(cli, dependencies, system) {
  const { name, label, program, libc } = SYSTEMS[system];
  const [os, cpu] = system.split("-");
  const { version, license, author, homepage, repository, bugs, keywords } = cli;
  return {
    name,
    version,
    description: `pi-outpost as a precompiled ${label} program: faster to start and lighter in memory.`,
    license,
    author,
    homepage,
    repository: { ...repository, directory: "native" },
    bugs,
    keywords,
    os: [os],
    cpu: [cpu],
    ...(libc ? { libc } : {}),
    bin: Object.fromEntries(NATIVE_COMMANDS.map((command) => [command, program])),
    files: [...new Set(Object.keys(nativeFiles(SYSTEMS[system])).map((file) => file.split("/")[0]))],
    publishConfig: { access: "public" },
    dependencies,
  };
}
