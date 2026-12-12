# Design

## Context

See proposal.md for why. What shapes the approach in today's code:

- **A server always has a token.** With none configured it generates one in the agent directory
  (`serverToken.ts`), which every sandbox runner denies to the agent. So there is no token to create.
- **One function decides.** `tokenValid()` guards `/ws`, `/branding`, `/files/raw`, the Word export and
  uploads. The token travels as a Bearer header, or as `?token=` where a browser cannot set headers.
- **Origins are read from `config.allowedOrigins`**, by `originAllowed` (WebSocket, CORS, uploads) and by
  `hostAllowed` (the DNS-rebinding guard, active when the token is generated). Both refuse a `*.ts.net`
  address today unless the file names it.
- **`allowedOrigins` also names embedding pages**, so it cannot be used to guess the server's own address.
- **Tailscale Serve terminates TLS** and calls the server over plain HTTP from `127.0.0.1`. The server
  cannot tell from its own listener that the browser is on HTTPS, and every client has the same address.

## Goals / Non-Goals

**Goals:**
- One scan from "server on my Mac" to "signed in on my phone".
- One credential check, extended, rather than a second one beside it.
- Never change the user's Tailscale setup without being asked, and never undo something pi-outpost did
  not set up.

**Non-Goals:**
- Distinguishing users: a paired device has the same powers as the shared token, apart from managing
  devices.
- Installing Tailscale or changing tailnet-wide settings.

## Decisions

### D1. A device token, carried like the shared token, not a cookie

Pairing returns 32 random bytes. The phone keeps them where a browser keeps the shared token today and
sends them the same way. The server stores only the SHA-256.

*Alternative: an `HttpOnly` cookie, as in the fork.* Page scripts could not read it. Rejected because:
- it would be a second way to authenticate on five surfaces, with cross-site request rules to get right;
- cookies ignore ports, so two servers on one machine would overwrite each other's;
- the cross-origin embed widget cannot use it;
- behind Serve the server believes it is on HTTP and would omit `Secure`, as the fork does.

*Cost accepted:* Safari may delete script-written storage for a site not visited for a week. The phone
then shows the token screen and is paired again.

### D2. The device store is a file in the agent directory

`<agentDir>/outpost-devices.json`, mode `0600`, written to a temporary file then renamed. It holds, per
device: id, token hash, name, creation and last-use times; plus the shared tailnet origin (D4). It sits
beside the generated token, where sandboxed commands are already denied. Last use is written at most once
a day per device. A device unused for 90 days is dropped.

A file that cannot be parsed is an error naming the file, with pairing unavailable; the shared token keeps
working. It is never silently replaced by an empty list.

### D3. Pairing codes live in memory

Ten characters of Crockford base32 (50 bits, no look-alike letters), shown as `XXXXX-XXXXX`, valid two
minutes and once. Case, spaces, dashes and I/L/O are forgiven when typed. Making a new code cancels the
previous one. Only the hash is kept.

The QR encodes `<address>/#pair=<code>`. A fragment is never sent to a server or written in a proxy log.
The page removes it from the address bar, then posts it to `POST /pair`.

`/pair` is the one new route without a credential. It applies the Host and Origin checks, answers every
refusal alike, and is limited to 20 attempts a minute **for the whole server**: behind Serve all clients
share one address, so a per-address limit would mean nothing more.

### D4. The tailnet origin is admitted at run time

Turning sharing on records the `https://<name>.ts.net[:port]` origin in the device store and adds it to a
runtime set that `originAllowed` and `hostAllowed` consult beside the configuration. No configuration edit,
no restart. Turning it off removes it from both and closes connections made from that origin.

*Alternative: write `server.allowedOrigins`.* Rejected: the file may be read-only or shared, and this is
state about one machine, not operator configuration.

### D5. Driving `tailscale`

The executable is looked up on `PATH`, then at the usual place on macOS and Windows (a server started from
the desktop often has a short `PATH`). Arguments are passed as an array, with no shell, no stdin and a
timeout.

1. `tailscale status --json`: running, signed in, DNS name, certificate domains.
2. `tailscale serve status --json`: what is already served.
3. After confirmation, `tailscale serve --bg --https=<port> http://127.0.0.1:<our port>`.

The HTTPS port is the first of 443, 8443, 10000 that is free or already points at this server. A mapping
to anything else is never replaced. A port with Funnel on is refused, since it would be public. After the
command, the status is read again: only an observed mapping counts as success.

Each missing piece has its own message and next step: not installed, stopped, signed out, HTTPS
certificates off, and on Linux the permission to run `serve`. A failing command's own text is shown.

Sharing is offered only when the listener is plain HTTP reachable on loopback. In a container there is no
`tailscale` to find; the panel then points to the documentation.

### D6. Managing devices needs the shared token

Making a code, listing, removing and sharing are HTTP routes accepting only the shared token, and only
from the standalone interface, not from a page embedding the widget. A phone can therefore not enrol
another device. A phone may remove itself. Routes rather than WebSocket messages, because
`pi-outpost pair` needs them without opening a project.

### D7. Fit with `multi-user-local-accounts`

That change replaces `tokenValid(): boolean` by a function returning who is connected. This one needs the
same shape, so it introduces it: the check returns the shared credential, a device, or nothing. Accounts
can later add a third case. While `accounts` is not implemented there is nothing to disable; that change
must decide whether a device belongs to an account.

### D8. The QR generator

`qrcode-generator` (MIT, no dependencies), drawn as SVG in the interface and as half-blocks in the
terminal. The code is made locally: it is a credential and never goes to an online service.

### D9. An operator can turn it off

Some deployments will not want it, a professional one first. `server.connectPhone: false`, on by default,
is enforced in the server: the one gate every route passes, the device check and the shared address all
answer no. Hiding the section alone would leave the routes usable by anyone holding the shared token.
The device file is kept, so turning it back on restores the list. Tailscale is not touched at startup:
a server does not change another program's configuration unasked; it says which command does.

## Risks / Trade-offs

- [A paired phone can open the terminal, so it can read the shared token and outlive its removal]
  → Removal protects against a lost phone, not against someone who already used it maliciously. The
  documentation says so and gives the remedy: change the shared token and remove all devices.
- [Someone photographs the QR code] → Single use, two minutes; the panel shows the device that joined.
- [Link previews or scanners open the link first] → The code is spent only by the page's script, not by
  fetching the address.
- [Enabling Tailscale certificates publishes the machine's name] → Said before confirming.
- [The server later starts on another port, leaving Serve pointing at the old one] → The panel compares
  the mapping with the real port and offers to repair it.
- [`tailscale serve` output differs between versions] → Task 1 records real output first; unknown output
  is reported as unknown, never as success.

## Migration Plan

Nothing to migrate. Going back to an earlier version ignores the device file: phones see the token screen.
Serve keeps its mapping until `tailscale serve` is told otherwise, which the documentation states.
