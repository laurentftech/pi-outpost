/**
 * A command that completes its arguments the way pi-mcp-adapter's `/mcp` does: subcommands first,
 * then a server name after the ones that take one, each described by its state. The bench loads it
 * so the composer's argument completion can be driven without an MCP server; tests load it to
 * prove what reaches the composer.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const SERVERS = [
  { name: "github", state: "connected, 42 tools" },
  { name: "sentry", state: "needs sign-in" },
  { name: "docs", state: "disconnected, reconnects on next call" },
];
const SUBCOMMANDS = [
  { value: "reconnect ", label: "reconnect — Reconnect a server" },
  { value: "enable ", label: "enable — Enable a server" },
  { value: "disable ", label: "disable — Disable a server" },
  { value: "status", label: "status — Show server status" },
];
const TAKES_SERVER = new Set(["reconnect", "enable", "disable"]);

export default function argumentCompletionExtension(pi: ExtensionAPI): void {
  pi.registerCommand("servers", {
    description: "Manage demo MCP servers (argument completion fixture)",
    getArgumentCompletions: async (prefix: string) => {
      // As an extension that looks its state up: an answer that is not immediate.
      await new Promise((resolve) => setTimeout(resolve, 50));
      const match = /^(\S+)\s+(.*)$/.exec(prefix.trimStart());
      if (!match) {
        const items = SUBCOMMANDS.filter((item) => item.value.startsWith(prefix.trimStart()));
        return items.length > 0 ? items : null;
      }
      const [, subcommand, serverPrefix] = match;
      if (!TAKES_SERVER.has(subcommand)) return null;
      const items = SERVERS.filter((server) => server.name.startsWith(serverPrefix)).map((server) => ({
        value: `${subcommand} ${server.name}`,
        label: server.name,
        description: server.state,
      }));
      return items.length > 0 ? items : null;
    },
    handler: async (args, ctx) => {
      const [subcommand, server] = args.trim().split(/\s+/);
      if (subcommand === "status" || !subcommand) {
        ctx.ui.notify(SERVERS.map((s) => `${s.name}: ${s.state}`).join("\n"), "info");
        return;
      }
      ctx.ui.notify(`${subcommand} ${server ?? "(no server)"}: done`, "info");
    },
  });
}
