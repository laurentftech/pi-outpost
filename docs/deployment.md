# Deployment and updates

[Home](../README.md) · [How-to](how-to.md)

- [Staying up to date](#staying-up-to-date)
- [Running it as a service](#running-it-as-a-service)
- [Remote transport: HTTPS or SSH](#remote-transport-https-or-ssh)
- [Private access with Tailscale](#private-access-with-tailscale)
- [Docker with Python](docker.md)
- [Installing it as an app](#installing-it-as-an-app)

## Remote transport: HTTPS or SSH

Local HTTP on `127.0.0.1` remains the default. A listener bound off loopback needs a
shared token **and** HTTPS/WSS; a token alone does not encrypt traffic. Existing remote
HTTP configurations now refuse startup until you choose one of these deployments:

- **Native HTTPS:** set `server.tls.certFile` and `server.tls.keyFile` to matching PEM
  files, and add the exact public HTTPS origin to `server.allowedOrigins`. See the
  [complete example](how-to.md#reach-it-from-your-phone-or-another-machine). TLS 1.2 is
  the minimum. Use a certificate trusted by your clients with the correct DNS/IP SAN;
  provide the full chain and an unencrypted key readable only by the service account.
  Certificate issuance/renewal is external; restart after renewal. Startup rejects
  unreadable, malformed, mismatched, expired or not-yet-valid material, with no HTTP fallback.
- **SSH:** leave `server.host` at `127.0.0.1` on the remote machine, then run this on
  your client (OpenSSH on Windows, Linux or macOS):

  ```sh
  ssh -N -L 127.0.0.1:3141:127.0.0.1:3141 user@server.example.com
  ```

  Open `http://127.0.0.1:3141` locally. SSH encrypts the network transit; the HTTP/WS
  endpoints stay on loopback at each end. No plaintext exception is needed. Keep a
  token on shared machines and verify the SSH host key. Choose another local port
  if 3141 is occupied.
- **TLS reverse proxy:** keep pi-outpost on loopback and terminate HTTPS at the proxy,
  including WebSocket upgrade forwarding. Allow the exact public HTTPS origin and
  keep the token enabled. If a container/private-network hop requires a non-loopback
  listener, explicitly set `server.allowInsecureHttp: true` (or
  `PI_OUTPOST_ALLOW_INSECURE_HTTP=1`) and prevent clients from reaching that listener
  directly. This emits a warning and leaves that hop unencrypted. Forwarded headers
  never opt into plaintext automatically; TLS errors never fall back to HTTP.

The [Docker template](docker.md) explicitly permits its host-local container hop;
persisted configurations are not silently rewritten. These settings apply to the
pi-outpost listener, not a separately deployed Open WebUI service or provider endpoints.

## Private access with Tailscale

[Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) lets your own
devices reach pi-outpost without opening a router port or exposing it to the public
internet. Serve terminates HTTPS and forwards requests to a local HTTP service, so
pi-outpost stays bound to loopback.

**From the interface**: Settings, **Connect a phone**, does it for you, with no
configuration to edit and no restart. See
[Connect a phone](how-to.md#connect-a-phone). It never
replaces what Tailscale already serves (it takes HTTPS port 443, else 8443, else 10000),
never turns on the public Tailscale Funnel, and refuses an address Funnel has made public.
On Linux, the account running pi-outpost needs the right to change Serve: run
`sudo tailscale set --operator=<account>` once. A server in a container, or one with
`server.tls`, is not shared this way.

pi-outpost looks for the `tailscale` program on the `PATH`, then where macOS and Windows
install it. `PI_OUTPOST_TAILSCALE` names another place.

**By hand**, for a container or a setup you want in the configuration file:

1. Install Tailscale on the server and the client devices, and sign them in to the same
   tailnet. In the Tailscale admin console, enable **MagicDNS** and **HTTPS Certificates**
   on the DNS page. Tailscale HTTPS certificates publish the device's full DNS name in
   Certificate Transparency logs; choose a non-sensitive machine name before enabling
   certificates.
2. Configure pi-outpost in `~/.config/pi-outpost/config.json` (or your platform's user
   config directory):

   ```json
   {
     "server": {
       "host": "127.0.0.1",
       "port": 3141,
       "token": "replace-with-a-long-random-secret",
       "allowedOrigins": ["https://pi-outpost.example-tailnet.ts.net"]
     }
   }
   ```

   Generate a token with `openssl rand -hex 32`. Replace the example hostname with the
   server's full MagicDNS name, shown in the Tailscale admin console or by `tailscale status`.
   The origin must be exactly the HTTPS origin you will open; omit the port when
   Serve uses its default HTTPS port 443. Keep the config private because it contains the
   shared token. Restart pi-outpost after changing it.
3. On the server, expose the local port through Serve:

   ```sh
   tailscale serve --bg 3141
   tailscale serve status
   ```

   Open `https://<server>.<tailnet>.ts.net/?token=<secret>` from a device connected to the
   tailnet, replacing the placeholders with the HTTPS URL from `tailscale serve status` and
   the configured token. pi-outpost stores the token in that browser and removes it from the
   URL. Serve is private to the tailnet; do not use `tailscale funnel` for this setup.
   Tailnet access rules still control which devices can connect.

To stop sharing the service, run `tailscale serve --https=443 off`, with the port it is served
on. pi-outpost never removes an address you served by hand. pi-outpost remains available on
the server's loopback address. For a Docker deployment on the same host, the supplied
Compose file already publishes port 3141 on `127.0.0.1`, so the same Serve command can
proxy to it without changing the container's network settings. See the
[Tailscale Serve reference](https://tailscale.com/docs/reference/tailscale-cli/serve) for
other target and port options.

## Staying up to date

The server checks once a day whether a newer version has been published, and says so in one
line if there is — in the terminal, and in the standalone interface as a notice with the
command to copy and a link to the new version's release notes, which can be dismissed for
that version. **It never installs pi-outpost on its own** — `pi-outpost update` is the only
thing that installs it, and only when you run it without `--check`.

After an update, the standalone interface says which version you moved from and, on
**What's changed**, shows the [changelog](../CHANGELOG.md) sections in between. The changelog
ships inside the package and the executables, so this needs no network and works with
update checks turned off. It is shown for as long as the new version runs, until you dismiss
it in that browser; a first install shows nothing, and `changelogNotice: false` turns it off.

**pi packages** — extensions installed with `pi install npm:…`, such as
`@gotgenes/pi-permission-system` or `openlore` — are listed in Settings with the version
installed and, once checked, whether a newer one is published; a check that fails says why.
**Update** installs the newer version after a confirmation naming both versions. A running
server cannot load an extension's new code, so the package then shows *restart to use it*,
and **Restart pi-outpost** stops and starts the server again in the same terminal: every
open window reconnects by itself and conversations are kept. Restarting is refused while an
agent is running a turn, and is never offered in an embedded widget; `extensionLock` forbids
updating. A version changed from a terminal (`pi update`) is marked the same way.

**Add a package** installs one without a terminal: type its npm name (`openlore`,
`@scope/name`, or `name@1.2.3` to pin that version) and choose *all projects* (the agent's
settings, the default) or *this project only* (the project's `.pi/settings.json`, which lives
in the repository). The name is looked up on the registry your npm configuration names first;
a name it does not know, or a package already there, is refused in place. A confirmation
names the version and where it goes, and the package runs once pi-outpost restarts.
**Remove** takes a package out of its settings and uninstalls it, after a confirmation. The
agent keeps running it until the restart, so it stays listed, struck through, with **Undo**,
which puts it back as it was. The restart notice names each package once, by its latest
change, and drops one that is back to what runs. Adding and removing are refused while a
session that loads the package is running a turn, and under `extensionLock`.

From a terminal, `pi-outpost update --extensions` does the same for every npm pi package at
once — the agent directory's, the one the server uses (`agentDir`, `--agent-dir`), and the
current directory's project — and `pi-outpost update --all` updates pi-outpost first, then
them. It works however pi-outpost was installed, the standalone executable included.
`--check` reports and installs nothing; pinned packages are left as they are; a failed
lookup, an install that installed nothing or an unreadable `settings.json` exits non-zero;
`extensionLock` refuses; git and local packages are named and left to `pi update`. The new
versions run once pi-outpost restarts. A plain `pi-outpost update` ends by naming the
packages that have a newer version.

What `update` does depends on how this copy was installed, which it works out rather than
asking:

| How you run it | What `update` does |
|------|------|
| Global npm install | Prints `npm install -g --allow-scripts=node-pty,koffi pi-outpost@latest`, runs it, reports the version it moved to |
| Global npm install, with `--native` | Replaces it with the [precompiled program](getting-started.md#a-precompiled-program), after trying it; stop the server first |
| Source checkout | Refuses, and tells you to `git pull` — installing would put a *second* copy elsewhere and leave the one you are running untouched |
| `npx --allow-scripts=node-pty,koffi pi-outpost` | Explains that your next `npx` already fetches the newest version |
| Standalone executable | Refuses to overwrite itself, and points at the [releases](https://github.com/laurentftech/pi-outpost/releases) |
| Anything it cannot recognise | Refuses rather than guessing, and prints what it compared: the entry it runs from, npm's global `node_modules` (or that `npm root -g` gave no answer), and the runtime |

A check that fails is never reported as "up to date": `update --check` says it could not
check, and why, and exits non-zero.

| Key | Effect |
|------|------|
| `updateCheck` | `false` disables checking entirely. `true` enables it **even under `offline`**. Unset, `offline` decides |
| `updateRegistry` | Optional registry override, when npm's own configuration does not name the right one |
| `changelogNotice` | `false` hides what an update changed. The running version is still recorded, so turning it back on does not announce a past update |

Version checks normally run through `npm view`, so an existing `.npmrc` remains the source
of truth for an internal registry, authentication, CA certificates and proxies. No duplicate
pi-outpost setting is required for a Nexus setup that already works with npm.

`offline` means "remote model catalogs are unreachable", which is not the same network as a
package registry — a host air-gapped from the former can still reach an internal npm proxy,
and that is exactly the deployment where knowing a release exists matters. So `offline` is a
default for update checking, not a veto.

## Running it as a service

```bash
npm run start
```

Builds the interface once and starts **one** Node process serving the app, `/ws`,
`/branding` and `/health` together on `server.port` — nothing else to run or keep track of.
Point a process manager (systemd, pm2, Docker `CMD`, …) at that one command.

For a complete Docker/Compose recipe with Python, the integrated terminal and landstrip confinement,
see [Docker with Python](docker.md). It runs the full app; the Open WebUI tool-server image is separate.

It reads *your* configuration (`./pi-outpost.config.json`, or any of the locations above);
with none, it refuses to start and says so. There is no hot reload here: rebuild
(`npm run build --workspace web`) and restart after a UI change.

To distribute a version that needs no Node.js at all — a Windows `.exe` for non-technical
users, say — see [`docs/sea-packaging.md`](sea-packaging.md).

## Installing it as an app

The standalone interface declares itself to the browser, so it can be installed from the
address bar and opened from the desktop or taskbar: its own window, its own name and icon,
no tabs.

The window `pi-outpost` opens by itself carries the same icon without installing. On macOS
the Dock still shows the browser's icon for that window: only an installed app gets its own.

It is the same interface, on the same server, with the same sessions — installation changes
where it runs, never what it is. It also caches nothing of itself: with the server down, an
installed app says it cannot reach it rather than showing a stale copy of a previous build.

A mounted widget claims nothing on its host page: no manifest, no icon, no change to whether
the host page itself is installable.
