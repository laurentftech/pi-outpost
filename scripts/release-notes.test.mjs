import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { archiveFile, archiveName, SYSTEMS } from "../native/manifest.mjs";
import { downloads, groupPullRequests, isUnwritten, kindOf, releaseNotes, withIntelMac } from "./release-notes.mjs";

const REPO = "laurentftech/pi-outpost";
const pr = (n) => `https://github.com/${REPO}/pull/${n}`;

// The body GitHub generated for v0.68.1, as published, with three more kinds of title added.
const GENERATED = [
  "## What's Changed",
  `* fix(sandbox): prune unopenable deny entries when the security environment refuses the policy (0x80070005) by @laurentftech in ${pr(590)}`,
  `* chore(release): v0.68.1 by @laurentftech in ${pr(591)}`,
  `* feat(sandbox)!: hold the project's automation paths read-only, like .git by @laurentftech in ${pr(598)}`,
  `* docs: the MXC volume root by @someone in ${pr(608)}`,
  `* chore(deps): patch and minor updates by @dependabot[bot] in ${pr(600)}`,
  `* ci: run the held-path runner tests under every MXC job by @laurentftech in ${pr(602)}`,
  `* Update README.md by @someone in ${pr(613)}`,
  "* a line GitHub may write that is no pull request",
  "",
  "## New Contributors",
  `* @someone made their first contribution in ${pr(608)}`,
  "",
  "",
  `**Full Changelog**: https://github.com/${REPO}/compare/v0.68.0...v0.68.1`,
].join("\n");

// openlore: scenario=ThePullRequestsAreGroupedByKind spec=update-changelog
test("ThePullRequestsAreGroupedByKind: each pull request under its kind, the release's own left out, nothing else dropped", () => {
  const notes = groupPullRequests(GENERATED);
  const section = (heading) => {
    const start = notes.indexOf(`### ${heading}\n`);
    assert.ok(start >= 0, `a "${heading}" heading`);
    const end = notes.slice(start + 1).search(/\n#{2,3} /);
    return notes.slice(start, end === -1 ? undefined : start + 1 + end).trimEnd();
  };
  assert.match(notes, /^## Pull requests\n/);
  assert.doesNotMatch(notes, /What's Changed/);
  // In this order, each holding its own pull requests only.
  const order = ["Features", "Fixes", "Documentation", "Maintenance", "Other"].map((h) => notes.indexOf(`### ${h}\n`));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.equal(section("Features"), `### Features\n\n- **breaking** **sandbox:** hold the project's automation paths read-only, like .git by @laurentftech in ${pr(598)}`);
  assert.equal(section("Fixes"), `### Fixes\n\n- **sandbox:** prune unopenable deny entries when the security environment refuses the policy (0x80070005) by @laurentftech in ${pr(590)}`);
  assert.equal(section("Documentation"), `### Documentation\n\n- the MXC volume root by @someone in ${pr(608)}`);
  assert.equal(
    section("Maintenance"),
    `### Maintenance\n\n- **deps:** patch and minor updates by @dependabot[bot] in ${pr(600)}\n- run the held-path runner tests under every MXC job by @laurentftech in ${pr(602)}`,
  );
  assert.equal(
    section("Other"),
    `### Other\n\n- Update README.md by @someone in ${pr(613)}\n- a line GitHub may write that is no pull request`,
  );
  // The release's own PR is not listed; every other one is, once.
  assert.doesNotMatch(notes, /pull\/591/);
  const listed = [...notes.matchAll(/^- .* in https:\/\/\S+\/pull\/(\d+)$/gm)].map(([, n]) => Number(n));
  assert.deepEqual(listed.sort((a, b) => a - b), [590, 598, 600, 602, 608, 613], "each other pull request listed once");
  // The other sections, and the comparison link, as GitHub wrote them.
  assert.match(notes, new RegExp(`## New Contributors\n\\* @someone made their first contribution in ${pr(608)}`));
  assert.ok(notes.endsWith(`**Full Changelog**: https://github.com/${REPO}/compare/v0.68.0...v0.68.1`));
  assert.equal(groupPullRequests(GENERATED.replaceAll("\n", "\r\n")), notes);
});

test("a release with no pull request but its own keeps the comparison link alone", () => {
  const notes = groupPullRequests(`## What's Changed\n* chore(release): v1.0.1 by @a in ${pr(1)}\n\n\n**Full Changelog**: x...y`);
  assert.equal(notes, "**Full Changelog**: x...y");
  assert.equal(kindOf("chore(release): v1.0.1"), null);
  assert.equal(kindOf("chore(docker): landstrip 0.22.6"), "maintenance");
  assert.equal(kindOf("wip: something"), "other");
});

/** What the release workflow attaches and publishes, read from the workflow itself. */
function published() {
  const workflow = readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const matrix = [...workflow.matchAll(/- \{ runner: \S+, system: ([\w-]+)[ ,]/g)].map(([, system]) => system);
  // The ones published apart come later: their job adds their row.
  const archives = Object.keys(SYSTEMS).filter((system) => !SYSTEMS[system].apart).map((system) => archiveFile("{v}", system));
  assert.deepEqual(matrix.map((system) => `pi-outpost-{v}-${system}`).sort(), Object.keys(SYSTEMS).map((system) => archiveName("{v}", system)).sort(), "the workflow builds every system's archive");
  const bundles = [...new Set([...workflow.matchAll(/^\s+name: (pi-outpost-[a-z]+\.mcpb)$/gm)].map(([, name]) => name))];
  assert.ok(bundles.length > 0, "the attached MCP bundles are found");
  const films = [...workflow.matchAll(/^\s+path: film-package\/(pi-outpost-forum-film-)\*(\.tgz)$/gm)].map(([, name, extension]) => `${name}{v}${extension}`);
  assert.equal(films.length, 1, "the attached film package is found");
  const images = [...new Set([...workflow.matchAll(/ghcr\.io\/\$\{GITHUB_REPOSITORY_OWNER(?:,,)?\}\/([a-z-]+)/g)].map(([, name]) => name))];
  assert.ok(images.length > 0, "the published images are found");
  return { archives, bundles, films, images };
}

// openlore: scenario=TheNotesSayWhereToGetIt spec=update-changelog
test("TheNotesSayWhereToGetIt: every file the workflow attaches, at this version, the npm package, both images and how to verify", () => {
  const text = downloads("0.69.0", REPO);
  const linked = [...text.matchAll(/\]\((https:\/\/github\.com\/[^)]+\/releases\/download\/[^)]+)\)/g)].map(([, url]) => url);
  const { archives, bundles, films, images } = published();
  const expected = [...[...archives, ...films].map((name) => name.replace("{v}", "0.69.0")), ...bundles].map(
    (name) => `https://github.com/${REPO}/releases/download/v0.69.0/${name}`,
  );
  assert.deepEqual([...linked].sort(), [...expected].sort(), "exactly the attached files, each linked");
  for (const image of images) assert.match(text, new RegExp(`\`ghcr\\.io/laurentftech/${image}:0\\.69\\.0\``), image);
  assert.match(text, /`npm install -g --allow-scripts=node-pty,koffi pi-outpost@0\.69\.0`/);
  assert.match(text, /`gh attestation verify <file> -R laurentftech\/pi-outpost`/);
  assert.match(text, /--bundle pi-outpost-0\.69\.0\.sigstore\.json/);
  assert.match(text, /blob\/v0\.69\.0\/docs\/sea-packaging\.md#verify-a-download/);
  assert.match(text, /Unpack the archive/);
  // The anchor the notes link to is a heading of the page they link.
  const guide = readFileSync(new URL("../docs/sea-packaging.md", import.meta.url), "utf8");
  assert.match(guide, /^### Verify a download\r?$/m);
});

// openlore: scenario=ItJoinsTheReleaseOnceProven spec=native-package
test("the Intel Mac's archive joins the notes once it is attached, once, and nothing else changes", () => {
  const before = downloads("0.69.0", REPO);
  assert.doesNotMatch(before, /macos-x64/, "no link to a file that may never come");
  const after = withIntelMac(before, "0.69.0", REPO);
  const file = archiveFile("0.69.0", "darwin-x64");
  const row = `| macOS, Intel | [\`${file}\`](https://github.com/${REPO}/releases/download/v0.69.0/${file}) |`;
  const lines = after.split("\n");
  assert.match(lines[lines.indexOf(row) - 1], /^\| macOS, Apple silicon \|/);
  assert.equal(lines.filter((line) => line !== row).join("\n"), before);
  assert.equal(withIntelMac(after, "0.69.0", REPO), after);
  assert.equal(withIntelMac("Written by hand.", "0.69.0", REPO), "Written by hand.");
  assert.equal(withIntelMac(before.replaceAll("\n", "\r\n"), "0.69.0", REPO), after.replaceAll("\n", "\r\n"));
});

// openlore: scenario=TheNotesSayWhereToGetIt spec=update-changelog
test("the notes begin with the changelog section, then the downloads, then the pull requests", () => {
  const changelog = "# Changelog\n\n## [0.69.0] - 2026-11-30\n\n### Fixed\n\n- a fix\n\n## [0.68.1]\n\n- old\n";
  const notes = releaseNotes({ version: "0.69.0", repository: REPO, changelog, generated: GENERATED });
  assert.ok(notes.startsWith("### Fixed\n\n- a fix\n\n## Downloads\n"));
  assert.ok(notes.indexOf("## Downloads") < notes.indexOf("## Pull requests"));
  assert.doesNotMatch(notes, /- old/);
  assert.throws(() => releaseNotes({ version: "0.70.0", repository: REPO, changelog, generated: GENERATED }), /no "## \[0\.70\.0\]/);
});

test("a release made on GitHub's site gets the built notes, unless somebody wrote in it", (t) => {
  const changelog = "## [0.69.0] - 2026-11-30\n\n### Fixed\n\n- a fix\n";
  const built = releaseNotes({ version: "0.69.0", repository: REPO, changelog, generated: GENERATED });
  const cases = [
    ["nothing", "", "replace"],
    ["blank lines", "\r\n\n", "replace"],
    ["GitHub's list", GENERATED, "replace"],
    ["GitHub's list as the site saves it", `${GENERATED.replaceAll("\n", "\r\n")}\r\n`, "replace"],
    ["a sentence before the list", `Thank you all!\n\n${GENERATED}`, "keep"],
    ["a sentence after the list", `${GENERATED}\n\nThank you all!`, "keep"],
    ["a line removed from the list", GENERATED.replace("* a line GitHub may write that is no pull request\n", ""), "keep"],
    ["notes written by hand", "The first stable release.", "keep"],
    ["the built notes, on a rerun", built, "keep"],
  ];
  const dir = mkdtempSync(join(tmpdir(), "release-notes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [current, generated] = [join(dir, "current.md"), join(dir, "generated.md")];
  writeFileSync(generated, `${GENERATED}\n`);
  for (const [name, body, expected] of cases) {
    assert.equal(isUnwritten(body, GENERATED), expected === "replace", name);
    // The word the workflow compares, as it runs it.
    writeFileSync(current, body);
    const script = fileURLToPath(new URL("./release-notes.mjs", import.meta.url));
    assert.equal(execFileSync(process.execPath, [script, "--existing", current, generated], { encoding: "utf8" }), `${expected}\n`, name);
  }
});
