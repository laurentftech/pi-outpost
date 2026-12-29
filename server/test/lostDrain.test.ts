import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { test } from "node:test";
import { resumeAfterLostDrain } from "../src/lostDrain.ts";

const SIZE = 20 * 1024 * 1024;

/** A server that sends 20 MB, with its response handed to `arrange` first. */
async function serving(arrange: (response: http.ServerResponse) => void, body: (port: number) => Promise<void>) {
  const server = http.createServer();
  resumeAfterLostDrain(server, 20);
  server.on("request", (_request, response) => {
    arrange(response);
    let left = SIZE;
    new Readable({
      read() {
        const size = Math.min(left, 65_536);
        left -= size;
        this.push(size === 0 ? null : Buffer.alloc(size, 1));
      },
    }).pipe(response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await body((server.address() as AddressInfo).port);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test("a download goes on after its drain was lost", { timeout: 20_000 }, async () => {
  let drains = 0;
  await serving(
    (response) => {
      const emit = response.emit.bind(response) as (event: string, ...args: unknown[]) => boolean;
      // What Bun does: everything is sent, the response still says it needs a drain, and the event never comes.
      response.emit = ((event: string, ...args: unknown[]) => {
        if (event === "drain" && drains++ === 0) {
          // Once Node is done with this event: it would see the change and send another one itself.
          setImmediate(() => Object.defineProperty(response, "writableNeedDrain", { value: true, configurable: true }));
          return false;
        }
        if (event === "drain") delete (response as { writableNeedDrain?: boolean }).writableNeedDrain;
        return emit(event, ...args);
      }) as typeof response.emit;
    },
    async (port) => {
      const received = await (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(10_000) })).arrayBuffer();
      assert.equal(received.byteLength, SIZE);
      assert.ok(drains > 1, "a drain was lost, and another one came");
    },
  );
});

test("a client that stopped reading is sent nothing more", { timeout: 20_000 }, async () => {
  let response: http.ServerResponse | undefined;
  await serving(
    (sent) => (response = sent),
    async (port) => {
      const request = http.get({ host: "127.0.0.1", port }, (incoming) => incoming.pause());
      const settled = async () => {
        for (let before = -1; ; ) {
          const now = response?.socket?.bytesWritten ?? -1;
          if (now > 0 && now === before) return;
          before = now;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      };
      await settled();
      let drains = 0;
      response!.on("drain", () => drains++);
      const held = response!.writableLength;
      await new Promise((resolve) => setTimeout(resolve, 300)); // fifteen checks
      assert.ok(held > 0);
      assert.deepEqual([drains, response!.writableLength], [0, held]);
      request.destroy();
    },
  );
});
