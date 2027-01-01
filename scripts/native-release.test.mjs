import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { archiveFile, SYSTEMS } from "../native/manifest.mjs";
import { plan, versionsFrom } from "../native/release-plan.mjs";

const names = Object.values(SYSTEMS).filter(({ apart }) => !apart).map(({ name }) => name);
const later = Object.values(SYSTEMS).filter(({ apart }) => apart).map(({ name }) => name);
const built = (version = "1.2.0") => names.map((name, at) => ({ name, version, file: `./p/${at}.tgz` }));
const release = (changes = {}) => plan({ version: "1.2.0", own: "1.2.0", packages: built(), lookup: () => ["1.1.0"], ...changes });

// openlore: scenario=TheVersionsMatch spec=native-package
test("TheVersionsMatch: every system's package is published at pi-outpost's version, or the release stops", () => {
  assert.equal(names.length, 3);
  assert.deepEqual(release(), { publish: ["./p/0.tgz", "./p/1.tgz", "./p/2.tgz"], notes: [] });
  assert.throws(() => release({ packages: built("1.1.9") }), /was built at 1\.1\.9, and 1\.2\.0 is released/);
  // Another package's release: pi-outpost is not published, and neither are these.
  const other = release({ own: "1.1.0", packages: built("1.1.0") });
  assert.deepEqual(other.publish, []);
  assert.match(other.notes[0], /pi-outpost is at 1\.1\.0/);
});

// openlore: scenario=TheOthersNeverWaitForIt spec=native-package
test("a system published apart is not expected with the others, and is planned alone, held to the same checks", () => {
  assert.deepEqual(later, ["@pi-outpost/native-macos-x64"]);
  const intel = { name: later[0], version: "1.2.0", file: "./p/intel.tgz" };
  assert.deepEqual(release({ packages: [...built(), intel] }).publish, release().publish);
  assert.deepEqual(release({ packages: [intel], apart: true }), { publish: ["./p/intel.tgz"], notes: [] });
  assert.throws(() => release({ packages: [], apart: true }), /0 packages were built/);
  assert.throws(() => release({ packages: [{ ...intel, version: "1.1.9" }], apart: true }), /was built at 1\.1\.9/);
});

test("a system whose package is missing, or there twice, stops the release", () => {
  assert.throws(() => release({ packages: built().slice(1) }), new RegExp(`${names[0]}: 0 packages were built`));
  assert.throws(() => release({ packages: [...built(), built()[2]] }), new RegExp(`${names[2]}: 2 packages were built`));
});

test("a version already on npm is skipped, and a package npm does not know waits for its first publication by hand", () => {
  const { publish, notes } = release({ lookup: (name) => (name === names[0] ? undefined : name === names[1] ? ["1.1.0", "1.2.0"] : ["1.1.0"]) });
  assert.deepEqual(publish, ["./p/2.tgz"]);
  assert.match(notes[0], new RegExp(`^::warning::${names[0]} is not on npm yet`));
  assert.equal(notes[1], `${names[1]}@1.2.0 is already on npm — skipping`);
});

test("only npm's `no such package` means that: a registry that does not answer stops the release", () => {
  assert.deepEqual(versionsFrom("x", { status: 0, stdout: '["1.0.0","1.1.0"]', stderr: "" }), ["1.0.0", "1.1.0"]);
  assert.deepEqual(versionsFrom("x", { status: 0, stdout: '"1.0.0"', stderr: "" }), ["1.0.0"], "npm gives one version bare");
  assert.equal(versionsFrom("x", { status: 1, stdout: '{"error":{"code":"E404"}}', stderr: "" }), undefined);
  assert.throws(() => versionsFrom("x", { status: 1, stdout: "", stderr: "npm error code ETIMEDOUT" }), /could not say.*ETIMEDOUT/);
});

// openlore: scenario=TheOthersNeverWaitForIt spec=native-package
// openlore: scenario=ItJoinsTheReleaseOnceProven spec=native-package
test("TheOthersNeverWaitForIt: only the Intel Mac's own publication waits for its build, which is held to the same steps", () => {
  const { jobs } = parse(readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8"));
  const needs = (job) => [jobs[job].needs ?? []].flat();
  const waitsFor = (job, seen = new Set()) => {
    for (const other of needs(job)) if (!seen.has(other)) waitsFor(other, seen.add(other));
    return seen;
  };
  assert.deepEqual(Object.keys(jobs).filter((job) => waitsFor(job).has("native-intel")), ["publish-intel"]);
  assert.deepEqual(needs("publish-intel").sort(), ["attach", "native-intel", "publish"]);
  assert.equal(jobs["publish-intel"].if, "startsWith(github.ref, 'refs/tags/v')", "a failed build skips it: no always()");
  assert.deepEqual(jobs["native-intel"].steps, jobs.native.steps);

  // Finished early, its files must not be taken by the jobs that publish the others.
  const [{ apart, system }] = jobs["native-intel"].strategy.matrix.include;
  const uploaded = jobs.native.steps.filter(({ uses }) => uses?.startsWith("actions/upload-artifact")).map((step) => step.with.name.replace("${{ matrix.apart }}", apart).replace("${{ matrix.system }}", system));
  const downloads = (job) => jobs[job].steps.filter(({ uses }) => uses?.startsWith("actions/download-artifact")).map((step) => step.with);
  for (const { pattern } of [...downloads("publish"), ...downloads("attach")]) {
    assert.ok(pattern.endsWith("*"));
    for (const name of uploaded) assert.ok(!name.startsWith(pattern.slice(0, -1)), `${pattern} takes ${name}`);
  }
  assert.deepEqual(downloads("publish-intel").map(({ name }) => name).sort(), uploaded.sort());
});

// openlore: scenario=AnUnconfinedBuildStopsTheRelease spec=native-package
// openlore: scenario=EveryReleaseCarriesThem spec=standalone-executable
test("AnUnconfinedBuildStopsTheRelease, EveryReleaseCarriesThem: nothing is published or attached before every system's build is proven", () => {
  const { jobs } = parse(readFileSync(new URL("../.github/workflows/release.yml", import.meta.url), "utf8"));
  for (const job of ["native", "native-confined"]) assert.ok(jobs.publish.needs.includes(job), `publish does not wait for ${job}`);
  for (const job of ["native", "publish"]) assert.ok(jobs.attach.needs.includes(job), `attach does not wait for ${job}`);
  for (const job of ["publish", "attach"]) assert.equal(jobs[job].if, "startsWith(github.ref, 'refs/tags/v')", "a failed build skips it: no always()");

  const systems = jobs.native.strategy.matrix.include;
  assert.deepEqual(systems.map(({ system }) => system).sort(), names.map((name) => name.replace("@pi-outpost/native-", "")).sort());
  // Only Windows may be built where nothing confines, as `native-confined` then checks those very files.
  assert.deepEqual(systems.filter(({ check }) => check).map(({ system, check }) => [system, check]), [["windows-x64", "--cannot-confine"]]);
  assert.equal(jobs["native-confined"].needs, "native");
  const proof = jobs["native-confined"].steps.find(({ run }) => run?.includes("check:native")).run;
  assert.ok(proof.includes("--tarball") && proof.includes("--archive") && !proof.includes("--cannot-confine"), proof);
});

// openlore: scenario=ThePlatformIsLegibleFromTheName spec=standalone-executable
test("ThePlatformIsLegibleFromTheName: an archive's name ends with its system and processor", () => {
  assert.deepEqual(Object.keys(SYSTEMS).map((system) => archiveFile("1.2.0", system)).sort(), [
    "pi-outpost-1.2.0-linux-x64.tar.gz",
    "pi-outpost-1.2.0-macos-arm64.tar.gz",
    "pi-outpost-1.2.0-macos-x64.tar.gz",
    "pi-outpost-1.2.0-windows-x64.zip",
  ]);
});
