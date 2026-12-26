/**
 * A speech server that is not one: the transcription route as vLLM serves it, saying back what it
 * was sent. `behave` replaces the answer of the next requests.
 */
import http from "node:http";
import https from "node:https";

export async function startSpeechServer({ port = 0, tls, behave } = {}) {
  const requests = [];
  const state = { behave };
  const onRequest = async (req, res) => {
    const seen = { method: req.method, url: req.url, headers: req.headers, closed: false };
    requests.push(seen);
    res.on("close", () => (seen.closed = !res.writableFinished));
    const chunks = [];
    try {
      for await (const chunk of req) chunks.push(chunk);
    } catch {
      return;
    }
    const form = await new Response(Buffer.concat(chunks), { headers: { "content-type": req.headers["content-type"] ?? "" } }).formData().catch(() => undefined);
    const file = form?.get("file");
    Object.assign(seen, { model: form?.get("model"), language: form?.get("language"), name: file?.name, wav: file && Buffer.from(await file.arrayBuffer()) });
    if (state.behave) return state.behave(req, res, seen);
    const first = seen.wav?.readInt16LE(44);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ text: ` heard ${first} in ${(seen.wav.length - 44) / 2} samples, ${seen.language ?? "any language"}, by ${seen.model} `, usage: { type: "duration" } }));
  };
  const server = tls ? https.createServer(tls, onRequest) : http.createServer(onRequest);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const host = `127.0.0.1:${server.address().port}`;
  return {
    host,
    port: server.address().port,
    url: `${tls ? "https" : "http"}://${host}/v1`,
    requests,
    behave: (next) => (state.behave = next),
    stop: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
