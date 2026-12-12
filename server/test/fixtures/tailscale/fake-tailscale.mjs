/**
 * A stand-in for the `tailscale` program, named by PI_OUTPOST_TAILSCALE.
 *
 * It answers as the real one did when `scripts/probes/tailscale-serve.mjs` recorded it, and keeps
 * what it serves in the JSON file FAKE_TAILSCALE names:
 *   { status: {…}, serve: {…}, fail?: "message", hang?: true, calls: [[…args]] }
 */
import { readFileSync, writeFileSync } from "node:fs";

const file = process.env.FAKE_TAILSCALE;
const state = JSON.parse(readFileSync(file, "utf8"));
const args = process.argv.slice(2);
state.calls.push(args);
const save = () => writeFileSync(file, JSON.stringify(state, null, 2));
save();

const fail = (message) => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};
const flag = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

if (args[0] === "status") {
  if (state.status === null) fail("failed to connect to local Tailscale service; is Tailscale running?");
  process.stdout.write(JSON.stringify(state.status));
} else if (args[0] === "serve" && args[1] === "status") {
  process.stdout.write(`${JSON.stringify(state.serve, null, 2)}\n`);
} else if (args[0] === "serve") {
  if (state.fail) fail(state.fail);
  const port = flag("https") ?? "443";
  const address = `${state.status.Self.DNSName.replace(/\.$/, "")}:${port}`;
  if (args.at(-1) === "off") {
    const handlers = state.serve.Web?.[address]?.Handlers;
    if (!handlers?.["/"]) fail("error: failed to remove web serve: handler does not exist");
    delete handlers["/"];
    if (Object.keys(handlers).length === 0) {
      delete state.serve.Web[address];
      delete state.serve.TCP[port];
    }
  } else {
    (state.serve.TCP ??= {})[port] = { HTTPS: true };
    (state.serve.Web ??= {})[address] = { Handlers: { ...state.serve.Web[address]?.Handlers, "/": { Proxy: args.at(-1) } } };
  }
  save();
} else fail(`unexpected: ${args.join(" ")}`);
