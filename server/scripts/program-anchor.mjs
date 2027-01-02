/**
 * Where the code of an executable looks for what is not inside it: beside the program, never elsewhere.
 *
 * Bundled code still asks for packages by name: native modules, and optional ones it does without. In a program
 * compiled by Bun, the bundle's own address is not on the disk, and Bun then looks in the directory the
 * program was started from. That is the user's project: its `node_modules/koffi` ran inside the server,
 * outside the sandbox, at each start. So in an executable the bundle's `require` and `import.meta.url` are
 * those of a file in the folder beside the program (`BESIDE_FOLDER`, office/src/beside.ts), from which the
 * search goes up through the program's own directories. Under node, where a test runs the same bundle,
 * nothing changes.
 */
import { BESIDE_FOLDER } from "../../office/src/beside.ts";

/** For esbuild: to spread in the options of a bundle an executable is made of. */
export const PROGRAM_DEFINE = { "import.meta.url": "___programUrl" };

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
