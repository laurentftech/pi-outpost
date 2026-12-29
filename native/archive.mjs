/**
 * A release's archive for this system: the program with everything it needs beside it, for a machine
 * without npm.
 *
 *   npm run archive:native      after `npm run build:native`; writes `native/archives/`
 *
 * The npm package leaves the native modules to npm. Here they are placed where `build-exe` places them.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { placeMxcNative } from "../server/src/buildExe.ts";
import { placeCompanions } from "../server/src/exeCompanions.ts";
import { archiveFile, archiveName, holdsMxcLibrary, SYSTEM, SYSTEMS, TAR } from "./manifest.mjs";

const HERE = import.meta.dirname;
const DIST = path.join(HERE, "dist");
const OUT = path.join(HERE, "archives");
const { version } = JSON.parse(readFileSync(path.join(DIST, "package.json"), "utf8"));
const folder = path.join(OUT, archiveName(version, SYSTEM));
const file = path.join(OUT, archiveFile(version, SYSTEM));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
// Its manifest and its page are npm's: this folder is no package.
cpSync(DIST, folder, { recursive: true, filter: (source) => !["package.json", "README.md"].includes(path.relative(DIST, source)) });
const lacking = [];
const log = (line) => (/not installed/.test(line) ? lacking.push(line) : undefined);
const program = path.join(folder, SYSTEMS[SYSTEM].program);
placeCompanions(program, { force: true, log });
if (process.platform === "linux" || holdsMxcLibrary(SYSTEMS[SYSTEM])) placeMxcNative(program, { platform: process.platform, arch: process.arch, force: true, log });
if (lacking.length > 0) throw new Error(lacking.join("\n"));
execFileSync(TAR, [...(file.endsWith(".zip") ? ["-a", "-cf"] : ["-czf"]), file, "-C", OUT, path.basename(folder)], { stdio: "inherit" });
console.log(`[archive:native] ${file}`);
