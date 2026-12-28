import assert from "node:assert/strict";
import test from "node:test";
import { SYSTEMS } from "../native/manifest.mjs";
import { plan, versionsFrom } from "../native/release-plan.mjs";

const names = Object.values(SYSTEMS).map(({ name }) => name);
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
