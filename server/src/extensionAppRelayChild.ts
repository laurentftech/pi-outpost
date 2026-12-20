/**
 * The end of the extension app relay (`extensionAppRelay.ts`) that runs inside `pi --mode rpc`, as
 * the first extension it loads: the ones after it register their apps while they load.
 */
import { connect, type Socket } from "node:net";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ExtensionApps, type ExtensionAppCall } from "./extensionApps.ts";
import { APP_RELAY_ENV, onLines } from "./extensionAppRelayLine.ts";

interface Line {
  address: string;
  token: string;
  socket?: Socket;
}

/** Kept on the process: a new session loads this file again, after the environment was cleaned. */
const KEPT = Symbol.for("pi-outpost.extension-app-relay");

function relayLine(): Line | undefined {
  const kept = globalThis as { [KEPT]?: Line };
  const given = process.env[APP_RELAY_ENV];
  // A command the agent runs inherits this environment: the token must not be in it.
  delete process.env[APP_RELAY_ENV];
  if (given !== undefined) kept[KEPT] = JSON.parse(given) as Line;
  return kept[KEPT];
}

export default function extensionAppRelayChild(pi: ExtensionAPI): void {
  const line = relayLine();
  if (line === undefined) return;
  const apps = new ExtensionApps(pi.events);
  line.socket?.destroy();
  const socket = connect(line.address);
  line.socket = socket;
  socket.unref();
  // The server is gone, and this process with it soon: nothing to say it to.
  socket.on("error", () => socket.destroy());
  const send = (message: object) => {
    if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
  };
  send({ token: line.token });
  apps.onPush = (push) => send({ push });
  onLines(socket, () => true, (message) => {
    const { op, id, call, requestId } = message as { op: string; id: string; call: Omit<ExtensionAppCall, "signal">; requestId: number };
    void (op === "page" ? apps.page(id) : apps.call(id, call)).then(
      (result) => send({ id: requestId, result }),
      (error: unknown) => send({ id: requestId, error: error instanceof Error ? error.message : String(error) }),
    );
  });
}
