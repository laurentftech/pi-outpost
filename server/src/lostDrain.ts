/**
 * A download that stops for good, in the program Bun compiles.
 *
 * A stream sent to a client waits for the response's `drain` before it writes more. Under load, Bun 1.5.0 sometimes sends
 * everything it was given and never emits it: the response has nothing left to send, the stream waits, and the client
 * hangs. Seen on a folder download, about once in a thousand on a loaded machine.
 *
 * A slow client is not that: its response still holds bytes, so it is left alone and memory stays bounded.
 */
import type { Server, ServerResponse } from "node:http";

export function resumeAfterLostDrain(server: Pick<Server, "on">, everyMs = 500): void {
  server.on("request", (_request: unknown, response: ServerResponse) => {
    response.once("pipe", () => {
      const timer = setInterval(() => {
        if (response.writableNeedDrain && response.writableLength === 0) response.emit("drain");
      }, everyMs);
      timer.unref();
      response.once("close", () => clearInterval(timer));
    });
  });
}
