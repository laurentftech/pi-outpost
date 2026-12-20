/** What both ends of the extension app relay share: one JSON message per line. */
import type { Socket } from "node:net";

export const APP_RELAY_ENV = "PI_OUTPOST_APP_RELAY";
/** Above the largest page and data allowed (`extensionApps.ts`), JSON escapes included. */
const MAX_LINE_CHARS = 64 * 1024 * 1024;
const MAX_GREETING_CHARS = 1024;

/** Give `onMessage` each line parsed, `undefined` for one that is not JSON. `trusted` lifts the greeting's limit. */
export function onLines(socket: Socket, trusted: () => boolean, onMessage: (message: unknown) => void): void {
  let parts: string[] = [];
  let length = 0;
  socket.setEncoding("utf8");
  socket.on("data", (chunk) => {
    const lines = String(chunk).split("\n");
    for (const [i, text] of lines.entries()) {
      parts.push(text);
      length += text.length;
      if (length > (trusted() ? MAX_LINE_CHARS : MAX_GREETING_CHARS)) return void socket.destroy();
      if (i === lines.length - 1) return;
      const line = parts.join("");
      parts = [];
      length = 0;
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        message = undefined;
      }
      onMessage(message);
      if (socket.destroyed) return;
    }
  });
}
