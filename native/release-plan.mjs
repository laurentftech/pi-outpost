/**
 * Which native packages a release publishes, from the ones its jobs proved.
 *
 *   node native/release-plan.mjs <version> <folder of .tgz> [--apart]    prints the files to publish, one per line
 *
 * Every system must be there, at the version of `pi-outpost`: a missing or a different one stops the release
 * before anything is published. A package npm has never seen is left out, and said: a trusted publisher can only
 * be registered on a package that exists, so its first version is published by hand (docs/development.md).
 * `--apart` is for the systems published after the others (manifest.mjs), and for them alone.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { SYSTEMS, TAR } from "./manifest.mjs";

/** `lookup(name)` gives the versions npm has, or undefined for a package it does not know. */
export function plan({ version, own, packages, lookup, apart = false }) {
  const publish = [];
  const notes = [];
  // A tag may release another package than pi-outpost alone: the native ones follow pi-outpost.
  if (own !== version) return { publish, notes: [`pi-outpost is at ${own}, not ${version}: no native package to publish`] };
  for (const { name } of Object.values(SYSTEMS).filter((system) => (system.apart ?? false) === apart)) {
    const built = packages.filter((one) => one.name === name);
    if (built.length !== 1) throw new Error(`${name}: ${built.length} packages were built, and one is expected`);
    if (built[0].version !== version) throw new Error(`${name} was built at ${built[0].version}, and ${version} is released`);
    const versions = lookup(name);
    if (versions === undefined) notes.push(`::warning::${name} is not on npm yet: publish its first version by hand (docs/development.md)`);
    else if (versions.includes(version)) notes.push(`${name}@${version} is already on npm — skipping`);
    else publish.push(built[0].file);
  }
  return { publish, notes };
}

/** npm's answer: only "no such package" means that. A registry that does not answer stops the release. */
export function versionsFrom(name, { status, stdout, stderr }) {
  if (status === 0) return [JSON.parse(stdout)].flat();
  if (/E404/.test(`${stdout}${stderr}`)) return undefined;
  throw new Error(`npm could not say which versions of ${name} exist: ${stderr}`);
}

if (import.meta.main) {
  const [version, folder, apart] = process.argv.slice(2);
  const packages = readdirSync(folder)
    .filter((file) => file.endsWith(".tgz"))
    .map((file) => {
      const manifest = JSON.parse(execFileSync(TAR, ["-xzOf", path.join(folder, file), "package/package.json"], { encoding: "utf8" }));
      // With `./`: `npm publish a/b` is a GitHub repository.
      return { name: manifest.name, version: manifest.version, file: `./${path.posix.join(folder.replaceAll("\\", "/"), file)}` };
    });
  const own = JSON.parse(readFileSync(new URL("../cli/package.json", import.meta.url), "utf8")).version;
  const lookup = (name) => versionsFrom(name, spawnSync("npm", ["view", name, "versions", "--json"], { encoding: "utf8" }));
  const { publish, notes } = plan({ version, own, packages, lookup, apart: apart === "--apart" });
  for (const note of notes) console.error(note);
  for (const file of publish) console.log(file);
}
