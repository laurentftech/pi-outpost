/**
 * A GitHub Release's notes: the release's changelog section, where to get it, and the
 * pull requests merged since the release before it, grouped by kind.
 *
 * The pull requests come from GitHub's own generated notes (`POST
 * /repos/{owner}/{repo}/releases/generate-notes`, which chooses the range), so which PRs
 * belong to a release is GitHub's decision, as it was with `--generate-notes`. This only
 * regroups that list by the conventional-commit type of each title — the PRs carry no
 * labels, so GitHub's `.github/release.yml` categories would put everything under one
 * heading — and drops the release's own `chore(release)` PR. A line it does not recognise
 * is kept, under "Other", never dropped.
 *
 *   node scripts/release-notes.mjs 0.69.0 laurentftech/pi-outpost generated.md > notes.md
 *
 * A release made on GitHub's site exists before the workflow does, with GitHub's list or
 * nothing for its notes. This prints `replace` when that is all it holds, and `keep` when
 * somebody wrote in it:
 *
 *   node scripts/release-notes.mjs --existing current.md generated.md
 *
 * The Intel Mac's archive is attached later than the others, or not at all: its row joins the
 * notes once the file is there. Prints the notes with it, or as they were without a table to join:
 *
 *   node scripts/release-notes.mjs --add-intel-mac 0.69.0 laurentftech/pi-outpost current.md
 */
import { readFileSync } from "node:fs";
import { sectionFor } from "./changelog-section.mjs";

/** `* <title> by @<login> in <url>`: a "What's Changed" line of GitHub's generated notes. */
const PULL_LINE = /^\* (.+) by @(\S+) in (https:\/\/\S+)$/;
/** `type(scope)!: subject`, a conventional-commit title. */
const CONVENTIONAL = /^([a-z]+)(?:\(([^)]*)\))?(!)?:\s*(.+)$/;

/** Headings in the order they are printed; a kind with no pull request is left out. */
const GROUPS = [
  ["feat", "Features"],
  ["fix", "Fixes"],
  ["docs", "Documentation"],
  ["maintenance", "Maintenance"],
  ["other", "Other"],
];
const MAINTENANCE = new Set(["chore", "ci", "build", "test", "refactor", "perf", "style", "revert", "deps"]);

/** Which group a pull request title belongs to, or null for the release's own PR. */
export function kindOf(title) {
  const match = CONVENTIONAL.exec(title);
  if (!match) return "other";
  const [, type, scope] = match;
  if (type === "chore" && scope === "release") return null;
  if (type === "feat" || type === "fix" || type === "docs") return type;
  return MAINTENANCE.has(type) ? "maintenance" : "other";
}

/** One pull request as printed: its subject, its scope in bold, its author and link. */
function pullLine(title, login, url) {
  const match = CONVENTIONAL.exec(title);
  if (!match) return `- ${title} by @${login} in ${url}`;
  const [, , scope, breaking, subject] = match;
  const prefix = `${breaking ? "**breaking** " : ""}${scope ? `**${scope}:** ` : ""}`;
  return `- ${prefix}${subject} by @${login} in ${url}`;
}

/**
 * GitHub's generated body, regrouped: "What's Changed" becomes "Pull requests" with a
 * heading per kind; every other section ("New Contributors") and the "Full Changelog"
 * line are kept as they are.
 */
export function groupPullRequests(generated) {
  const groups = new Map(GROUPS.map(([kind]) => [kind, []]));
  const rest = [];
  let inChanges = false;
  for (const line of generated.replaceAll("\r\n", "\n").split("\n")) {
    if (line.startsWith("## ")) {
      inChanges = line.trim() === "## What's Changed";
      if (!inChanges) rest.push(line);
      continue;
    }
    if (!inChanges) {
      rest.push(line);
      continue;
    }
    if (line.trim() === "") continue;
    // Only a list item is a change: the "Full Changelog" line follows the list with no
    // heading of its own, and stays where GitHub put it, after everything else.
    if (!line.startsWith("* ")) {
      rest.push("", line);
      continue;
    }
    const pull = PULL_LINE.exec(line);
    if (!pull) {
      // A line this does not know how to read still belongs to the release.
      groups.get("other").push(line.replace(/^\* /, "- "));
      continue;
    }
    const [, title, login, url] = pull;
    const kind = kindOf(title);
    if (kind !== null) groups.get(kind).push(pullLine(title, login, url));
  }
  const sections = GROUPS.filter(([kind]) => groups.get(kind).length > 0).map(
    ([kind, heading]) => [`### ${heading}`, "", ...groups.get(kind)].join("\n"),
  );
  const pulls = sections.length > 0 ? ["## Pull requests", "", sections.join("\n\n")].join("\n") : "";
  return [pulls, rest.join("\n").trim()].filter(Boolean).join("\n\n");
}

/** Where to get this version: the attached files, npm, the images, and how to check a file. */
export function downloads(version, repository) {
  const base = `https://github.com/${repository}/releases/download/v${version}`;
  const file = (name) => `[\`${name}\`](${base}/${name})`;
  const owner = repository.split("/")[0].toLowerCase();
  return [
    "## Downloads",
    "",
    "| Platform | File |",
    "| --- | --- |",
    `| macOS, Apple silicon | ${file(`pi-outpost-${version}-macos-arm64.tar.gz`)} |`,
    `| Linux x64 | ${file(`pi-outpost-${version}-linux-x64.tar.gz`)} |`,
    `| Windows x64 | ${file(`pi-outpost-${version}-windows-x64.zip`)} |`,
    `| Claude Desktop | ${file("pi-outpost-plannings.mcpb")}, ${file("pi-outpost-posters.mcpb")} |`,
    `| [The film](https://github.com/${repository}/blob/v${version}/docs/forum-film.md), to record with your own scenes | ${file(`pi-outpost-forum-film-${version}.tgz`)} |`,
    "",
    "Unpack the archive, keep its files together, and run `pi-outpost` in it. Neither Node nor npm is needed.",
    `Every file is attested by the release workflow: \`gh attestation verify <file> -R ${repository}\`,`,
    `or offline with \`--bundle pi-outpost-${version}.sigstore.json\`` +
      ` ([Verify a download](https://github.com/${repository}/blob/v${version}/docs/sea-packaging.md#verify-a-download)).`,
    "",
    `- npm: \`npm install -g --allow-scripts=node-pty,koffi pi-outpost@${version}\``,
    `- Docker, the full app (Linux x64): \`ghcr.io/${owner}/pi-outpost:${version}\``,
    `- Docker, the Open WebUI server: \`ghcr.io/${owner}/pi-outpost-openwebui:${version}\``,
  ].join("\n");
}

/** Published notes with the row of the Intel Mac's archive, after the other Mac's. Added once. */
export function withIntelMac(notes, version, repository) {
  const name = `pi-outpost-${version}-macos-x64.tar.gz`;
  if (notes.includes(name)) return notes;
  const row = `| macOS, Intel | [\`${name}\`](https://github.com/${repository}/releases/download/v${version}/${name}) |`;
  // GitHub gives the notes back with CRLF once they were edited on its site.
  return notes.replace(/^(\| macOS, Apple silicon \|.*)(\r?)$/m, (_, line, cr) => `${line}${cr}\n${row}${cr}`);
}

/** The whole notes: the changelog section first, as the update notice links it. */
export function releaseNotes({ version, repository, changelog, generated }) {
  return [sectionFor(changelog, version), downloads(version, repository), groupPullRequests(generated)]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Whether an existing release's notes are nobody's writing: empty, or GitHub's generated list
 * untouched. The site saves its text with CRLF and its own trailing blank lines. Any other
 * difference counts as an edit, so a doubt keeps what is there.
 */
export function isUnwritten(current, generated) {
  const plain = (text) => text.replaceAll("\r\n", "\n").replace(/[ \t]+$/gm, "").trim();
  return plain(current) === "" || plain(current) === plain(generated);
}

// Called by the release workflow: prints the notes, or what to do with those already there.
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop())) {
  const [first, second, generatedPath, currentPath] = process.argv.slice(2);
  try {
    if (first === "--add-intel-mac" && currentPath) {
      process.stdout.write(withIntelMac(readFileSync(currentPath, "utf8"), second, generatedPath));
      process.exit(0);
    }
    if (!first || !second || !generatedPath || (first !== "--existing" && !/^[^/\s]+\/[^/\s]+$/.test(second))) {
      throw new Error(
        "usage: node scripts/release-notes.mjs <version> <owner/repo> <generated-notes.md>\n" +
          "       node scripts/release-notes.mjs --existing <current-notes.md> <generated-notes.md>",
      );
    }
    const generated = readFileSync(generatedPath, "utf8");
    if (first === "--existing") {
      process.stdout.write(`${isUnwritten(readFileSync(second, "utf8"), generated) ? "replace" : "keep"}\n`);
    } else {
      const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
      process.stdout.write(`${releaseNotes({ version: first, repository: second, changelog, generated })}\n`);
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
