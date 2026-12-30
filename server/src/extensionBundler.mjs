/**
 * Turns the extensions `build-exe --with-extension` names into functions the program can hold. Run by Bun, whose
 * bundler it is, on the files already laid out as they will be beside the program (`bundleExtensions.ts`).
 *
 *   bun extensionBundler.mjs <request.json>
 *
 * The request: { root, output, host: [specifiers], extensions: [{ name, place, entries }] }, `place` being a package's
 * folder under `root`. Writes `output`, a module setting the list `builtInExtensions.ts` reads. What stops it goes to
 * standard error, one line each, and the exit code is 1.
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

const request = JSON.parse(readFileSync(process.argv[2], "utf8"));
const root = realpathSync(request.root);
const host = new Set(request.host);
const PI = /^(?:@(?:earendil-works|mariozechner)\/pi-(?:coding-agent|agent-core|ai|tui)|typebox|@sinclair\/typebox)(?:\/|$)/;
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** Packages Bun has a version of its own of. The extension's is the one to put in. */
const REPLACED = /^(?:ws|undici|node-fetch|isomorphic-fetch|abort-controller|@vercel\/fetch)(?:\/|$)/;
const slashes = (file) => file.split(path.sep).join("/");
const isWithin = (file, folder) => !path.relative(folder, file).startsWith("..") && !path.isAbsolute(path.relative(folder, file));
const problems = [];

/**
 * A module's own place, written as names the function around it defines: bundled, `import.meta.url` would be the program's.
 * Names, not strings, so that one inside a string or a comment changes nothing that runs.
 */
function placed(source, n) {
  const own = source
    .replace(/\bimport\.meta\.url\b/g, `__piUrl_${n}`)
    .replace(/\bimport\.meta\.(?:dirname|dir)\b/g, `__piDir_${n}`)
    .replace(/\bimport\.meta\.(?:filename|path)\b/g, `__piFile_${n}`)
    // Nothing in an extension is what was started: a file that is also a command stays quiet.
    .replace(/\bimport\.meta\.main\b/g, "false")
    .replace(/\bimport\.meta\.resolve\(/g, `__piResolve_${n}(`)
    .replace(/(?<![\w$.])__dirname(?![\w$])/g, `__piDir_${n}`)
    .replace(/(?<![\w$.])__filename(?![\w$])/g, `__piFile_${n}`);
  // Already bundled by another tool, with a `require` of its own handed from function to function: Bun leaves those alone.
  // Not so the one TypeScript hands to an "UMD" module's function, which is the real one: what it loads is to be bundled.
  if (!/\bdefine\(\s*\[\s*["']require["']/.test(source) && /\bfunction\b[^(]*\([^)]*\brequire\b[^)]*\)\s*\{|\([^()]*\brequire\b[^()]*\)\s*=>/.test(source)) return own;
  return own
    // `require` used otherwise than to name a package outright: handed to a function (UMD), given a computed name, or defined.
    .replace(/(?<![\w$.])require\.resolve\(/g, `__piRequire_${n}.resolve(`)
    .replace(/((?:const|let|var)\s+)require(\s*=)/g, `$1__piRequire_${n}$2`)
    .replace(/([(,]\s*)require(?=\s*[,)])/g, `$1__piRequire_${n}`)
    .replace(/(?<![\w$.])require\((?=[A-Za-z_$])/g, `__piRequire_${n}(`);
}

/**
 * A bundled module as the body of an async function giving back its exports. A module, for the `await` some have at their
 * top; a function, as a module is evaluated once and an extension is again on each reload. Every import has become a call
 * by now, but the one Bun's helpers may bring.
 */
function asFunctionBody(module, entry) {
  let exported = "";
  // What it exports is said once, at its end: the last such line, as a text in it may hold another.
  const at = module.lastIndexOf("\nexport {");
  const end = at < 0 ? -1 : module.indexOf("};", at);
  if (end >= 0) {
    exported = module
      .slice(at + "\nexport {".length, end)
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean)
      .map((name) => {
        const [local, as = local] = name.split(/\s+as\s+/);
        return `get ${JSON.stringify(as)}() { return ${local}; }`;
      })
      .join(", ");
  }
  const body = (end < 0 ? module : `${module.slice(0, at)}\n${module.slice(end + 2)}`)
    .replace(/^import \{ createRequire \} from "(?:node:)?module";$/m, 'const { createRequire } = __piLent("node:module");')
    .replace(/\bcreateRequire\(import\.meta\.url\)/g, `createRequire(__piAt(${JSON.stringify(entry)}).url)`)
    // An entry in CommonJS: all it exports is its default.
    .replace(/^export default (require_[\w$]+\(\));\s*$/m, (_, call) => {
      exported = `default: ${call}`;
      return "";
    });
  const whole = `${body}\nreturn { ${exported} };`;
  try {
    new (async () => {}).constructor(whole);
    return whole;
  } catch {
    return undefined;
  }
}

async function bundle(extension, entry) {
  const base = path.join(root, extension.place);
  const own = path.join(root, extension.root);
  const used = new Map(); // a module that names its place, and its number
  const shims = new Map();
  const missing = (specifier, importer) => {
    const from = slashes(path.relative(base, importer));
    const why = host.has(specifier) || !PI.test(specifier) ? "which is not installed with it" : "which pi does not give to extensions";
    problems.push(`${extension.name}: ${from} imports "${specifier}", ${why}`);
  };
  /** Loaded when the code asks for it, from the files beside the program, or failing there as it would on disk. */
  const later = (specifier, importer) => {
    const key = `${importer}\0${specifier}`;
    shims.set(key, { specifier, importer });
    return { path: key, namespace: "later" };
  };
  const plugin = {
    name: "pi-outpost",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        const { path: specifier, importer, kind } = args;
        // Without an importer: the entry, or what Bun's own helpers import.
        if (kind.startsWith("entry-point") || !path.isAbsolute(importer.replace(/^later:/, ""))) return undefined;
        if (host.has(specifier) || /^(?:node|bun):/.test(specifier)) return { path: specifier, namespace: "lent" };
        if (specifier.startsWith("data:")) return undefined;
        const from = importer.startsWith("later:") ? base : importer;
        const optional = kind === "require-call" || kind === "require-resolve" || kind === "dynamic-import";
        if (PI.test(specifier)) {
          if (!optional) missing(specifier, from);
          return later(specifier, from);
        }
        let found;
        try {
          found = Bun.resolveSync(specifier, path.dirname(from));
        } catch {
          // Said below, unless the code can do without it.
        }
        // One of the runtime's own modules.
        if (found !== undefined && !path.isAbsolute(found)) return REPLACED.test(specifier) ? undefined : { path: found, namespace: "lent" };
        // Found above the extension's own files, it would not be there beside the program.
        if (found === undefined || !isWithin(realpathSync(found), own)) {
          if (!optional) missing(specifier, from);
          return later(specifier, from);
        }
        if (/\.(?:node|wasm)$/.test(found)) return later(specifier, from);
        return undefined; // Bun's own resolution
      });
      build.onLoad({ filter: /.*/, namespace: "lent" }, (args) => ({ contents: `module.exports = __piLent(${JSON.stringify(args.path)});`, loader: "js" }));
      build.onLoad({ filter: /.*/, namespace: "later" }, (args) => {
        const { specifier, importer } = shims.get(args.path);
        const n = number(importer);
        return { contents: `module.exports = __piRequire_${n}(${JSON.stringify(specifier)});`, loader: "js" };
      });
      build.onLoad({ filter: SCRIPT }, (args) => {
        const source = readFileSync(args.path, "utf8");
        if (!/import\.meta|__dirname|__filename|\brequire\b/.test(source)) return undefined;
        const n = number(args.path);
        return { contents: placed(source, n), loader: args.path.replace(/^.*\.[cm]?/, "") };
      });
    },
  };
  const number = (file) => {
    if (!used.has(file)) used.set(file, used.size);
    return used.get(file);
  };

  const before = problems.length;
  let result;
  try {
    result = await Bun.build({ entrypoints: [path.join(base, entry)], target: "node", format: "esm", plugins: [plugin], throw: false });
  } catch (error) {
    problems.push(`${extension.name}: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
  if (problems.length > before) return undefined;
  if (!result.success) {
    for (const log of result.logs.filter(({ level }) => level === "error").slice(0, 5)) {
      const where = log.position?.file ? `${slashes(path.relative(base, log.position.file))}:${log.position.line}: ` : "";
      problems.push(`${extension.name}: ${where}${log.message}`);
    }
    if (problems.length === before) problems.push(`${extension.name}: Bun could not bundle it`);
    return undefined;
  }
  const code = asFunctionBody(await result.outputs.find(({ kind }) => kind === "entry-point").text(), `${extension.place}/${entry}`);
  if (code === undefined) {
    problems.push(`${extension.name}: Bun bundled it in a form this version of pi-outpost cannot put in the program`);
    return undefined;
  }
  // `var`: a file that made its own `require` declares that name again.
  const names = [...used]
    .map(([file, n]) => {
      const at = `__piAt(${JSON.stringify(slashes(path.relative(root, realpathSync(file))))})`;
      return `var __piPlace_${n} = ${at}, __piUrl_${n} = __piPlace_${n}.url, __piDir_${n} = __piPlace_${n}.dirname, __piFile_${n} = __piPlace_${n}.filename, __piRequire_${n} = __piPlace_${n}.require, __piResolve_${n} = __piPlace_${n}.resolve;`;
    })
    .join("\n");
  return `async (__piAt, __piLent) => {\n${names}\n${code}\n}`;
}

const written = [];
for (const extension of request.extensions) {
  const modules = [];
  for (const entry of extension.entries) {
    if (!existsSync(path.join(root, extension.place, entry))) problems.push(`${extension.name}: ${entry} does not exist`);
    else modules.push(await bundle(extension, entry));
  }
  const { root: _root, ...described } = extension;
  written.push(`Object.assign(${JSON.stringify(described)}, { modules: [\n${modules.join(",\n")}\n] })`);
}
if (problems.length > 0) {
  console.error([...new Set(problems)].join("\n"));
  process.exit(1);
}
writeFileSync(request.output, `globalThis[Symbol.for("pi-outpost.built-in-extensions")] = [\n${written.join(",\n")}\n];\n`);
