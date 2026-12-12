/**
 * What `tailscale serve` really answers: the output that `server/src/tailscale.ts` parses.
 *
 *   node scripts/probes/tailscale-serve.mjs [--out <dir>]
 *
 * Shares a throwaway local HTTP server on the tailnet for a few seconds, on two HTTPS ports,
 * then turns each off. Tailnet-only, never Funnel. Refuses to run when either port is already
 * served, and turns off only what it turned on. The first run on a machine makes Tailscale ask
 * for a certificate, which publishes the machine's name in certificate transparency logs.
 *
 * Output is anonymised: machine, tailnet, user and addresses are replaced.
 */
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

const PORTS = [8443, 10000];
const outAt = process.argv.indexOf("--out");
const out = outAt === -1 ? undefined : process.argv[outAt + 1];

const run = (...args) =>
  new Promise((resolve) => {
    const started = Date.now();
    const child = execFile("tailscale", args, { timeout: 30_000 }, (error, stdout, stderr) =>
      resolve({ args, code: error ? (error.code ?? error.signal) : 0, ms: Date.now() - started, stdout, stderr }),
    );
    child.stdin?.end();
  });

const status = JSON.parse((await run("status", "--json")).stdout);
const dns = status.Self.DNSName.replace(/\.$/, "");
const [host, ...tail] = dns.split(".");
const anonymise = (text) =>
  text
    .replaceAll(dns, "machine.example-tailnet.ts.net")
    .replaceAll(tail.join("."), "example-tailnet.ts.net")
    .replace(new RegExp(`\\b${host}\\b`, "gi"), "machine")
    .replace(/\b100\.\d+\.\d+\.\d+\b/g, "100.64.0.1");

const before = (await run("serve", "status", "--json")).stdout;
for (const port of PORTS) {
  if (before.includes(`:${port}`)) throw new Error(`port ${port} is already served on this machine: not touching it`);
}

const local = createServer((request, response) => {
  response.end(JSON.stringify({ host: request.headers.host, forwarded: Object.keys(request.headers).filter((name) => /forward|tailscale/i.test(name)), from: request.socket.remoteAddress }));
});
await new Promise((resolve) => local.listen(0, "127.0.0.1", resolve));
const target = `http://127.0.0.1:${local.address().port}`;

const record = async (name, ...args) => {
  const result = await run(...args);
  const shown = { ...result, args: args.map((a) => a.replace(String(local.address().port), "3141")), stdout: anonymise(result.stdout).replaceAll(String(local.address().port), "3141"), stderr: anonymise(result.stderr).replaceAll(String(local.address().port), "3141") };
  console.log(`\n## ${name}\n${JSON.stringify(shown, null, 2)}`);
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(out, `${name}.json`), `${JSON.stringify(shown, null, 2)}\n`);
  }
  return result;
};

const turnedOn = [];
try {
  await record("serve-status-empty", "serve", "status", "--json");
  for (const port of PORTS) {
    turnedOn.push(port);
    await record(`serve-on-${port}`, "serve", "--bg", "--yes", `--https=${port}`, target);
  }
  await record("serve-status-two", "serve", "status", "--json");
  try {
    const answer = await fetch(`https://${dns}:${PORTS[0]}/`, { signal: AbortSignal.timeout(60_000) });
    console.log(`\n## over the tailnet\n${answer.status} ${anonymise(await answer.text())}`);
  } catch (error) {
    console.log(`\n## over the tailnet\nFAILED ${anonymise(String(error.cause ?? error))}`);
  }
  turnedOn.shift();
  await record("serve-off-one", "serve", `--https=${PORTS[0]}`, "off");
  await record("serve-status-one", "serve", "status", "--json");
  await record("serve-off-again", "serve", `--https=${PORTS[0]}`, "off");
} finally {
  for (const port of [...turnedOn, PORTS[0]]) await run("serve", `--https=${port}`, "off");
  local.close();
  local.closeAllConnections();
  const after = (await run("serve", "status", "--json")).stdout;
  console.log(`\nServe state ${after === before ? "is the same as before" : `CHANGED:\nbefore ${before}\nafter ${after}`}`);
}
console.log("\n## status --json, the fields read\n" + anonymise(JSON.stringify({ BackendState: status.BackendState, AuthURL: status.AuthURL, CertDomains: status.CertDomains, Self: { DNSName: status.Self.DNSName, Online: status.Self.Online }, CurrentTailnet: { MagicDNSEnabled: status.CurrentTailnet?.MagicDNSEnabled }, Health: status.Health }, null, 2)));
