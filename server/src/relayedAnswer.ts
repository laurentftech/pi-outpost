import type { ClientRequest, IncomingMessage, OutgoingHttpHeaders, ServerResponse } from "node:http";

/**
 * Writes the head of an answer relayed from another server, and whether it could. Node reads heads it
 * refuses to write — status `000` or `099`, a control character in the status text — and throws. The
 * answer arrives in a callback nobody called from, so that one throw stopped the whole server: any
 * host a command may reach over plain HTTP could do it. Such an answer is a 502 for that command.
 *
 * The answer's failure is heard too: an answer whose connection closes in its middle reports it here,
 * not on the request, and unheard it left the command waiting for the rest.
 */
export function writeRelayedHead(answer: IncomingMessage, response: ServerResponse, headers: OutgoingHttpHeaders): boolean {
  answer.on("error", () => response.destroy());
  try {
    response.writeHead(answer.statusCode ?? 502, answer.statusMessage, headers);
    return true;
  } catch {
    answer.resume();
    unrelayable(response);
    return false;
  }
}

/** Hears a protocol switch (101): nothing here asks for one, and unheard it is never an answer. */
export function refuseProtocolSwitch(upstream: ClientRequest, response: ServerResponse): void {
  upstream.on("upgrade", (_answer, socket) => {
    socket.destroy();
    unrelayable(response);
  });
}

function unrelayable(response: ServerResponse): void {
  if (response.headersSent) response.destroy();
  else response.writeHead(502, "the answer could not be relayed", { "content-type": "text/plain" }).end("[pi-outpost] the server answered something that cannot be relayed\n");
}

/**
 * Runs the handler of one request, whose failure ends that request alone: `connection` is its response
 * or its socket. Nothing else hears it — these handlers are called by an event, and what they throw or
 * reject with stopped the server. What they expect to fail, they answer themselves.
 */
export async function contained(connection: { destroy(): unknown }, handler: () => void | Promise<void>): Promise<void> {
  try {
    await handler();
  } catch (error) {
    // The kind of error, not its text: that can hold what a command or another server chose.
    console.error(`[sandbox] network: a request failed unexpectedly (${(error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name ?? "unknown"})`);
    connection.destroy();
  }
}
