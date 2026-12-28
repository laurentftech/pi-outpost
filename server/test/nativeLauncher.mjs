/**
 * The system's launcher, replaced where the server looks for it, on PATH, so that no window opens
 * on the machine running the tests. The scripts record their call; Windows runs no script as
 * explorer.exe, so a harmless program takes its name there and nothing is recorded.
 */
import { chmod, copyFile, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export async function fakeLauncher() {
  const bin = await mkdtemp(path.join(tmpdir(), "pi-launcher-"));
  const log = path.join(bin, "calls.log");
  const recorded = process.platform !== "win32";
  if (recorded) {
    for (const name of ["xdg-open", "open"]) {
      await writeFile(path.join(bin, name), `#!/bin/sh\necho "$*" >> "${log}"\n`);
      await chmod(path.join(bin, name), 0o755);
    }
  } else {
    await copyFile(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "hostname.exe"), path.join(bin, "explorer.exe"));
  }
  // Windows calls the variable `Path`, and a second one would confuse the child.
  const name = Object.keys(process.env).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
  return {
    env: { [name]: `${bin}${path.delimiter}${process.env[name]}`, SSH_CONNECTION: undefined, SSH_CLIENT: undefined },
    /** The files asked for, in order; undefined where nothing records them. */
    opened: async () => (recorded ? (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean) : undefined),
  };
}
