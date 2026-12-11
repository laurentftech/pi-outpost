/**
 * The environment a stdio MCP server starts with (openspec mcp-server-environment).
 *
 * pi's built-in MCP starts each stdio server with the whole environment of the process that
 * runs it, and the process running pi-outpost holds the model providers' keys. An MCP server
 * is a program the configuration names, often fetched by `npx` at start: it gets what any
 * program needs to run and to reach the network, and the secrets its entry names in `env`
 * (`"GITHUB_TOKEN": "$GITHUB_TOKEN"`), not the rest. This is what the reference MCP SDK
 * gives a stdio server by default, plus what a corporate network needs: proxies and their
 * certificates.
 */
import type { McpTransportFactory } from "@earendil-works/pi-coding-agent";
// Not exported from the package root; pi's own factory, so a server is started exactly as pi
// starts it, with only its environment changed.
import { createDefaultTransport } from "../../node_modules/@earendil-works/pi-coding-agent/dist/extensions/mcp/runtime.js";

/** Variables a stdio MCP server inherits, matched regardless of case (Windows: `Path`). */
const INHERITED = new Set(
  [
    // What the reference SDK passes on POSIX.
    "HOME", "LOGNAME", "PATH", "SHELL", "TERM", "USER",
    // Locale, time zone, temporary and per-user directories.
    "LANG", "LANGUAGE", "TZ", "TMPDIR", "TMP", "TEMP",
    "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR",
    // What the reference SDK passes on Windows, and what a program there expects to find.
    "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH", "USERPROFILE", "USERNAME", "USERDOMAIN",
    "SYSTEMDRIVE", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "PROGRAMDATA", "PROGRAMFILES",
    "PROGRAMFILES(X86)", "PROGRAMW6432", "COMMONPROGRAMFILES", "COMMONPROGRAMFILES(X86)",
    "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "OS", "PUBLIC", "ALLUSERSPROFILE",
    // Reaching the network from behind a corporate proxy: `npx` fetches the server itself.
    "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY",
    "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE",
  ],
);

function inherited(name: string): boolean {
  const upper = name.toUpperCase();
  return INHERITED.has(upper) || upper.startsWith("LC_");
}

/** The part of `source` a stdio MCP server inherits. */
export function mcpServerEnvironment(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const environment: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && inherited(name)) environment[name] = value;
  }
  return environment;
}

/** Options of pi's stdio transport that this reads; the rest is passed on untouched. */
interface StdioOptions {
  command: string;
  env?: Record<string, string>;
  inheritEnv?: boolean;
}

/**
 * pi's transport, with a stdio server's environment reduced to `mcpServerEnvironment()` and
 * what its entry names. An HTTP server is pi's transport unchanged.
 */
export const confinedMcpTransport: McpTransportFactory = (entry, cwd, authProvider) => {
  const transport = createDefaultTransport(entry, cwd, authProvider);
  const options = (transport as { options?: StdioOptions }).options;
  if (!options || typeof options.command !== "string") return transport;
  // The same class, so pi still recognises it as stdio (its pid, its stderr in the log).
  const Stdio = transport.constructor as new (options: StdioOptions) => typeof transport;
  return new Stdio({ ...options, inheritEnv: false, env: { ...mcpServerEnvironment(), ...options.env } });
};
