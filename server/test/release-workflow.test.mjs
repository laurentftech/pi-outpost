import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Checked out with CRLF on Windows: read as LF, so a pattern spanning a line break holds there too.
const workflow = readFileSync(
  new URL("../../.github/workflows/release.yml", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");

test("EveryReleaseCarriesThem: a missing GitHub Release is created before assets are uploaded", () => {
  const publishJob = workflow.slice(workflow.indexOf("\n  publish:"), workflow.indexOf("\n  attach:"));
  const attachJob = workflow.slice(workflow.indexOf("\n  attach:"));
  const view = attachJob.indexOf('gh release view "$GITHUB_REF_NAME"');
  const create = attachJob.indexOf('gh release create "$GITHUB_REF_NAME"');
  const upload = attachJob.indexOf('gh release upload "$GITHUB_REF_NAME"');

  assert.ok(view >= 0, "the attach job must check whether the GitHub Release exists");
  assert.ok(create > view, "a missing GitHub Release must be created after the check");
  assert.ok(upload > create, "assets must be uploaded after the GitHub Release exists");
  assert.match(publishJob, /matched=""[\s\S]+matched="\$matched \$pkg"/);
  assert.match(publishJob, /if \[ -z "\$matched" \]; then[\s\S]+exit 1/);
  assert.doesNotMatch(
    publishJob,
    /if \[ -z "\$publish" \]; then[\s\S]+exit 1/,
    "an npm-complete rerun must continue to the release repair job",
  );
  assert.match(attachJob, /if ! gh release view[\s\S]+then[\s\S]+gh release create/);
  assert.match(attachJob, /gh release upload[^\n]+--clobber/);
});

// openlore: scenario=TheChannelComesFromTheVersion spec=update
test("PrereleasesAreNotWhatAnInstallationIsOffered: one derivation feeds both the npm channel and the release listing", () => {
  const publishJob = workflow.slice(workflow.indexOf("\n  publish:"), workflow.indexOf("\n  attach:"));
  const attachJob = workflow.slice(workflow.indexOf("\n  attach:"));

  // Publishing with no tag moves `latest`, which is the tag the update check reads —
  // so a prerelease published that way is offered to every existing installation.
  assert.doesNotMatch(publishJob, /npm publish --workspace "\$pkg"\s*$/m, "publishing with no dist-tag moves latest");
  assert.match(publishJob, /npm publish --workspace "\$pkg" --tag "\$channel"/);
  assert.match(publishJob, /channel=\$\(node scripts\/release-channel\.mjs/, "the channel must come from the version");

  // openlore: scenario=APrereleaseIsListedAsOne spec=update
  assert.match(attachJob, /channel=\$\(node scripts\/release-channel\.mjs/, "the same rule decides the listing");
  assert.match(attachJob, /if \[ "\$channel" != "latest" \]; then prerelease="--prerelease"; fi/);
  assert.match(attachJob, /gh release create[\s\S]{0,200}\$prerelease/);

  // The rule lives in a working copy, and this job had none.
  assert.match(attachJob, /actions\/checkout/, "the attach job must check out the rule it runs");

  // A rerun repairs an existing release and skips the create, so a flag passed only
  // at creation never reaches a release that is already marked wrongly.
  assert.match(attachJob, /gh release edit "\$GITHUB_REF_NAME" --prerelease --repo/);
  assert.match(attachJob, /gh release edit "\$GITHUB_REF_NAME" --prerelease=false --latest --repo/);
});

// openlore: scenario=AReleaseWithoutASectionIsRefused spec=update-changelog
test("AReleaseWithoutASectionIsRefused: the changelog is checked before npm, and becomes the release's notes", () => {
  const publishJob = workflow.slice(workflow.indexOf("\n  publish:"), workflow.indexOf("\n  attach:"));
  const attachJob = workflow.slice(workflow.indexOf("\n  attach:"));
  const gate = publishJob.indexOf('node scripts/changelog-section.mjs "${GITHUB_REF_NAME#v}"');
  assert.ok(gate >= 0, "the publish job must refuse a release the changelog does not describe");
  assert.ok(gate < publishJob.indexOf("npm publish"), "and refuse it before anything is published");
  // The notes open with that section (scripts/release-notes.mjs reads it through
  // changelog-section.mjs, and refuses a release without one): built from GitHub's
  // generated list, before the release is created with them and nothing else.
  const generated = attachJob.indexOf('gh api --method POST "repos/$GITHUB_REPOSITORY/releases/generate-notes"');
  const built = attachJob.indexOf(
    'node scripts/release-notes.mjs "${GITHUB_REF_NAME#v}" "$GITHUB_REPOSITORY" generated-notes.md > release-notes.md',
  );
  const created = attachJob.indexOf('gh release create "$GITHUB_REF_NAME"');
  assert.ok(generated >= 0, "the attach job must ask GitHub for the merged pull requests");
  assert.match(attachJob.slice(generated), /^gh api[^\n]+\\\n\s+-f tag_name="\$GITHUB_REF_NAME" --jq \.body > generated-notes\.md/);
  assert.ok(built > generated, "the notes must be built from GitHub's list");
  assert.ok(created > built, "and the release created after they are built");
  assert.match(attachJob, /gh release create[\s\S]+--notes-file release-notes\.md/);
  assert.doesNotMatch(attachJob, /--generate-notes/, "GitHub's flat list must not be appended after the built notes");
});

test("a release that already exists gets the built notes only when nobody wrote its own", () => {
  const attachJob = jobOf(workflow, "attach");
  const existing = /if ! gh release view[\s\S]+?\n {10}else\n([\s\S]+?)\n {10}fi\n/.exec(attachJob)?.[1];
  assert.ok(existing, "the attach job must handle a release made before it ran");
  const read = existing.indexOf('--json body --jq .body --repo "$GITHUB_REPOSITORY" > current-notes.md');
  const asked = existing.indexOf("existing=$(node scripts/release-notes.mjs --existing current-notes.md generated-notes.md)");
  assert.ok(read >= 0 && asked > read, "its notes are read, then judged");
  assert.match(
    existing.slice(asked),
    /if \[ "\$existing" = "replace" \]; then\n\s+gh release edit "\$GITHUB_REF_NAME" --notes-file release-notes\.md [^\n]+\n\s+fi$/,
  );
  // Nowhere else, or notes somebody wrote would be lost.
  assert.equal(attachJob.match(/gh release edit[^\n]+--notes-file/g)?.length, 1);
});

/** One job of a workflow, as written: from its name to the next one's. */
function jobOf(text, name) {
  const start = text.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `a ${name} job`);
  const rest = text.slice(start + 1);
  const next = rest.slice(1).search(/^ {2}[\w-]+:$/m);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

test("nothing is published before every suite has passed, each in a job of its own", () => {
  const publish = jobOf(workflow, "publish");
  assert.match(publish, /^ {4}needs: \[executables, tests, e2e\]$/m);
  // A condition calling always() or failure() would publish over a red suite.
  assert.match(publish, /^ {4}if: startsWith\(github\.ref, 'refs\/tags\/v'\)$/m);
  assert.doesNotMatch(publish, /npm test|test:e2e/, "a suite here counts against the publish's time limit");

  const tests = jobOf(workflow, "tests");
  assert.match(tests, /^ {8}suite: \[server, ui\]$/m);
  assert.match(tests, /^ {6}- run: npm test --workspace \$\{\{ matrix\.suite \}\}$/m);

  // Sharded as CI's: scripts/ci-workflow.test.mjs lists those and finds every test once.
  const ci = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  const sharding = (text) => {
    const job = jobOf(text, "e2e");
    return [/^ {8}shard: \[[\d, ]+\]$/m.exec(job)?.[0], /npm run test:e2e -- --shard=\$\{\{ matrix\.shard \}\}\/\d+$/m.exec(job)?.[0]];
  };
  assert.ok(sharding(ci).every(Boolean), "CI's e2e job is sharded");
  assert.deepEqual(sharding(workflow), sharding(ci));

  // On a tag, `inputs` is empty and both run; neither may let its failure through.
  for (const job of [tests, jobOf(workflow, "e2e")]) {
    assert.match(job, /^ {4}if: \$\{\{ !inputs\.executables_only \}\}$/m);
    assert.doesNotMatch(job, /continue-on-error/);
  }
});
