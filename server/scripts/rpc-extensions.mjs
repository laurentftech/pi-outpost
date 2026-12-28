/**
 * pi-outpost's two extensions for an RPC child, carried inside a single-file executable.
 *
 * The npm package ships them beside its bundle. An executable has nothing beside it, so without
 * them every `agentRuntime.mode: "rpc"` start is refused: they are bundled here and inlined,
 * compressed, for the server to write out when it needs them (server/src/rpcResourceArgs.ts).
 *
 * Written out, they are far from any `node_modules`, so node cannot import a file of theirs that names
 * the SDK. pi then translates it whole before running it: eleven seconds for the tools, of the fifteen a
 * child is given to start. So they name no package here: the SDK is handed to them by the small entry
 * the server writes beside them.
 */
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import esbuild from "esbuild";

/** What Mermaid's renderer loads at run time; as in cli/scripts/build.mjs. */
const MERMAID_RUNTIME = ["jsdom", "@napi-rs/canvas", "@resvg/resvg-js"];
const REQUIRE = "import { createRequire as ___createRequire } from 'node:module'; const require = ___createRequire(import.meta.url);";

/** The SDK as the entry left it (`carriedEntry` in rpcResourceArgs.ts), in place of an import. */
const SDK_HANDED_OVER = {
  name: "sdk-handed-over",
  setup(build) {
    build.onResolve({ filter: /^@earendil-works\/pi-coding-agent$/ }, () => ({ path: "sdk", namespace: "handed-over" }));
    build.onLoad({ filter: /.*/, namespace: "handed-over" }, () => ({ contents: 'module.exports = globalThis[Symbol.for("pi-outpost.rpc-sdk")];' }));
  },
};

/** The value of `__PI_OUTPOST_RPC_EXTENSIONS__`: file name to gzipped, base64 source. */
export async function rpcExtensionsDefine(repoRoot) {
  const bundled = async (entry) => {
    const result = await esbuild.build({
      entryPoints: [resolve(repoRoot, "server/src", entry)],
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node22",
      write: false,
      external: MERMAID_RUNTIME,
      plugins: [SDK_HANDED_OVER],
      banner: { js: REQUIRE },
    });
    return gzipSync(result.outputFiles[0].contents, { level: 9 }).toString("base64");
  };
  return JSON.stringify({
    "pi-outpost-tools.mjs": await bundled("piOutpostTools.ts"),
    "pi-outpost-app-relay.mjs": await bundled("extensionAppRelayChild.ts"),
  });
}
