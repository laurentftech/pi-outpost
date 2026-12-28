/** The native packages' manifests: `pi-outpost`'s own description and version, and what differs. */
export const NATIVE_COMMAND = "pi-outpost-native";

/**
 * One package per system, as npm knows systems. `sandbox` is what confines there: MXC's library, in
 * process, on Windows and macOS; its executor on Linux. `scripts` are the dependencies npm must be
 * allowed to build: node-pty comes prebuilt for all but Linux.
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
    scripts: "node-pty",
  },
  "darwin-arm64": {
    name: "@pi-outpost/native-macos-arm64",
    label: "macOS",
    program: "pi-outpost",
    sandbox: { "libmxc_ffi.dylib": "the MXC sandbox" },
  },
};
export const SYSTEM = `${process.platform}-${process.arch}`;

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
    bin: { [NATIVE_COMMAND]: program },
    files: [...new Set(Object.keys(nativeFiles(SYSTEMS[system])).map((file) => file.split("/")[0]))],
    publishConfig: { access: "public" },
    dependencies,
  };
}
