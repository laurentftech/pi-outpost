# Proposal

## Why

Three gaps in the network side of the confined shell, found by comparing it with Anthropic's
`sandbox-runtime` (`network.parentProxy`, its resolved-address check, `deniedDomainReasons`):

1. **Behind a corporate proxy the confined shell reaches nothing.** (The open network was fixed separately by #555; what
   remains is `sandbox.allowedHosts`.) Measured 2026-11-06 (Rocky image,
   internal network + tinyproxy): the server's own `curl` returns 200, the confined one fails with
   `Could not resolve host`. `confinedEnvironment` passes only `PATH`, `LANG`, `TERM`, `COLORTERM`, `TZ`
   and `LC_*`, so `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY` are dropped when the network is open; and under
   `sandbox.allowedHosts` the egress proxy dials every host directly (`connect(target.port, target.host)`),
   which a network that only goes out through a proxy refuses.
2. **A listed name can lead back to this machine.** `allowedHosts` matches by name. Whoever controls the
   DNS of a listed name — or of any label under a listed `*.` suffix — chooses what it resolves to: a
   name pointing at `127.0.0.1` reaches the services on the server's loopback, the server itself
   included, and `169.254.169.254` reaches a cloud's metadata service. The sandbox closes the loopback to
   commands everywhere else; the proxy reopens it to anything a DNS answer names.
3. **Refusals say less than they could.** Every refusal reads `<host> is not in sandbox.allowedHosts`,
   whatever the cause. A refusal that comes from the parent proxy (it wants credentials, it cannot be
   reached) or from the address check would be misread as a missing list entry. The reason also carries a
   host the command chose, and only CR/LF is removed from it before it goes into a status line and the
   model's context.

## What Changes

- **Parent proxy.** The egress proxy takes a parent proxy from the server's own `HTTPS_PROXY` /
  `HTTP_PROXY` (either case), honouring `NO_PROXY`: a connection to a listed host goes through the parent
  (`CONNECT`, with `Proxy-Authorization` when its URL carries credentials), a host `NO_PROXY` names is
  dialed directly. The allowlist is decided before the parent is involved. Only `http://` parents.
- **Resolved-address check.** Before dialing a hostname directly, the proxy resolves it once, drops every
  address in a refused class — unspecified, loopback, link-local (cloud metadata included), multicast and
  broadcast, the server's own interface addresses — and dials an address that passed. None left: refused.
  An IPv4 address listed in `allowedHosts` stays reachable, by itself and by a name resolving to it.
  Connections through the parent are not checked: the parent resolves the name. Private ranges
  (`10/8`, `192.168/16`, …) are not refused: an intranet host is a legitimate thing to list.
- **Refusals that say why and what to do.** Each refusal states its cause: an unlisted host (ask the user
  to add it to `sandbox.allowedHosts`), a user's refusal, a name leading to a refused address (list the
  address itself if that is intended), the parent asking for credentials (`407`) or unreachable (name its
  `host:port`, never its credentials). The note that ends the command groups them by cause. Every
  reason is cleaned before use: control, invisible and bidi characters become a space, `<` and `>` are
  removed, the result is cut to 500 characters, and non-ASCII becomes `?` in a status line.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `sandbox-runner-bash`: adds `TheProxyGoesOutThroughTheParentProxy`,
  `AListedNameCannotLeadToThisMachine`,
  `ARefusalSaysItsCauseAndTheWayThrough`. `AnUnnamedHostIsRefusedAndNothingBypassesTheProxy` keeps its
  contract; its note now groups hosts by cause.

## Impact

`server/src/egressProxy.ts` (parent, address check, reasons), `server/src/confinedBash.ts` (`refusalNote`, refusals carrying a
cause), `server/src/sandbox.ts` (startup line), `docs/sandboxing.md`. No new dependency.

Not in scope: a proxy found only in Windows' system settings or a PAC file (WinINET) — the server reads
environment variables, as curl, git and npm do; a `sandbox.parentProxy` configuration key; an `https://`
or SOCKS parent; masking credentials through the proxy (needs TLS termination); a deny list with
configured reasons (`deniedDomainReasons`) — there is no deny list to attach them to.
