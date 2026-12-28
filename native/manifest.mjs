/** The native package's manifest: `pi-outpost`'s own description and version, and what differs. */
export const NATIVE_PACKAGE = "@pi-outpost/native-windows-x64";
export const NATIVE_COMMAND = "pi-outpost-native";

/** What the package holds, and what is lost without it. The check of the archive reads this list too. */
export const NATIVE_FILES = {
  "pi-outpost.exe": "the program",
  "mxc_ffi.dll": "the sandbox",
  "wxc-exec.exe": "the confined terminal",
  "pdfjs/wasm/jbig2.wasm": "the text of scanned PDF pages",
  "pi-outpost-files/skills/structured-exchange/SKILL.md": "the bundled skills",
  "pi-outpost-files/voice/worker.mjs": "dictation on this machine",
  "pi-outpost-files/mermaid-worker.mjs": "Mermaid diagrams in Word documents",
  "pi-outpost-files/bench-tasks": "the benchmark tasks",
  "CHANGELOG.md": "the release notes",
  LICENSE: "the licence",
  "LICENSE-mxc.md": "the licence of the sandbox's files",
};

/**
 * `dependencies` are exact versions, unlike `pi-outpost`'s: half of each of these packages is compiled into
 * the program, or was tried with it, and only that version is known to match.
 */
export function nativeManifest(cli, dependencies) {
  const { version, license, author, homepage, repository, bugs, keywords } = cli;
  return {
    name: NATIVE_PACKAGE,
    version,
    description: "pi-outpost as a precompiled Windows program: faster to start and lighter in memory.",
    license,
    author,
    homepage,
    repository: { ...repository, directory: "native" },
    bugs,
    keywords,
    os: ["win32"],
    cpu: ["x64"],
    bin: { [NATIVE_COMMAND]: "pi-outpost.exe" },
    files: [...new Set(Object.keys(NATIVE_FILES).map((file) => file.split("/")[0]))],
    publishConfig: { access: "public" },
    dependencies,
  };
}
