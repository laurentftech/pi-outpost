/**
 * Where the code of an executable looks for what is not inside it: beside the program, never elsewhere.
 *
 * Bundled code still asks for packages by name: native modules, and optional ones it does without. In a program
 * compiled by Bun, the bundle's own address is not on the disk, and Bun then looks in the directory the
 * program was started from. That is the user's project: its `node_modules/koffi` ran inside the server,
 * outside the sandbox, at each start. So in an executable every `require` of the bundle looks from the folder
 * beside the program (`BESIDE_FOLDER`, office/src/beside.ts), and up through the program's own directories.
 * Under node, where a test runs the same bundle, nothing changes.
 *
 * `import.meta.url` itself stays as it is: pi knows a program of Bun's by it, and without that gives extensions none
 * of the packages they import.
 */
import { readFile, writeFile } from "node:fs/promises";
import { BESIDE_FOLDER } from "../../office/src/beside.ts";

/** Read before anything changes `process.execPath` (server/src/standalone.ts). */
export const PROGRAM_BANNER = [
  "import { createRequire as ___createRequire } from 'node:module';",
  "import { realpathSync as ___realpath } from 'node:fs';",
  "import { dirname as ___dirname, join as ___join } from 'node:path';",
  "import { pathToFileURL as ___pathToFileURL } from 'node:url';",
  "const ___isProgram = globalThis.Bun?.isStandaloneExecutable === true || process.getBuiltinModule?.('node:sea')?.isSea?.() === true;",
  `const ___programUrl = ___isProgram ? ___pathToFileURL(___join(___dirname(___realpath(process.execPath)), ${JSON.stringify(BESIDE_FOLDER)}, 'program.mjs')).href : import.meta.url;`,
  "const require = ___createRequire(___programUrl);",
].join("\n");

/** Once bundled: what each module would make its own `require` of looks from there too. */
export function anchorRequires(source) {
  return source.replaceAll(/(\bcreateRequire\d*)\(import\.meta\.url\)/g, "$1(___programUrl)");
}

export async function anchorBundle(file) {
  const source = await readFile(file, "utf8");
  if (!source.includes(PROGRAM_BANNER)) throw new Error(`${file} lacks the banner that says where the program is`);
  await writeFile(file, anchorRequires(source));
}
