# Design

## Context

`server/src/egressProxy.ts` is the only way out of a confined command under `sandbox.allowedHosts`, for
every runner that confines the network (MXC on Windows, Linux and macOS, Seatbelt, landstrip). It decides a
host by name (`hostAllowed`, then the user through `ask`), then dials it with `connect(port, host)` for a
`CONNECT` and `http.request({ host })` for a plain request — both resolve the name inside Node, after the
decision and without looking at the result. One proxy is shared per list (`sharedEgressProxy`); under host
questions each command gets its own. Refusals reach the command's output through `watchRefusals(host)` and
`refusalNote(hosts)` in `confinedBash.ts`, and an unlisted host is also recorded as a `hostRefusal`, which
the durable rules view offers to allow.

`confinedEnvironment` in `terminalSandbox.ts` builds the environment of both the agent's confined shell and
the confined terminal from a fixed allowlist; proxy variables are added only under `allowedHosts`, pointing
at the egress proxy (`proxyEnvironment`, or MXC itself).

## Goals / Non-Goals

**Goals:**
- A confined shell works on a network that goes out only through an HTTP proxy, open or under `allowedHosts`.
- No DNS answer can turn a listed name into a way to this machine's loopback, its own addresses, or a cloud metadata service.
- Each refusal tells the model its real cause and what to ask the user for.
- A proxy password never enters a confined command.

**Non-Goals:**
- WinINET / PAC discovery, a `sandbox.parentProxy` key, `https://` or SOCKS parents (see proposal).
- Refusing private ranges, or DNS rebinding protection beyond "the address checked is the address dialed".
- Credential masking or TLS termination.

## Decisions

**D1. The parent is read once, from the server's environment.** `HTTPS_PROXY` for `CONNECT` and
`HTTP_PROXY` for plain requests, lowercase taking precedence as curl does, each falling back to the other, then to `ALL_PROXY`, and port 80 when none is named, as `registryRelay.ts` reads them;
`NO_PROXY` matched the way curl matches it (comma list, leading `.` or `*.` for suffixes, `*` for all, an
IP literal exactly; ports ignored). Read at proxy creation and passed in as an option
(`parent?: ParentProxy`), so tests inject one without touching `process.env`. A parent URL that is not
`http://`, or does not parse, is ignored and named once at startup — chaining to it would fail every
connection with a misleading reason. *Alternative:* a config key. Rejected for now: env is what the server's
own npm and git already use, and the user's office reproduction had it set.

**D2. Chaining.** `CONNECT`: open TCP to the parent, send `CONNECT host:port` with `Host` and, when the URL
has userinfo, `Proxy-Authorization: Basic base64(decodeURIComponent(user):decodeURIComponent(pass))`; read
the parent's status line; on 200 answer the client 200 and splice the sockets (bytes the parent sent after
its header are forwarded). Plain HTTP: forward the absolute-form request to the parent with the same
header, after stripping the client's own `Proxy-*` headers as today. The decision (list, user) is made
before the parent is contacted, so an unlisted host never reaches it.

**D3. Credentials stay in the server.** The parent URL with credentials lives only in the proxy's option
object; the parent is named everywhere else as `host:port`. The variables of an open network shipped
separately (#555, `userProxyEnvironment`, `TheCompanyProxyReachesTheCommand`): this change adds nothing
there. A value holding an `@` but no account after parsing (a password cut by its own `#`) is ignored
without being named: its "address" would be a part of the password.

**D4. Resolve once, check, dial the survivor.** For a direct connection: an IP literal target is checked as
is; a name is resolved with `dns.lookup(name, { all: true, verbatim: true })` (the OS resolver, `/etc/hosts`
included, as the client would have used). Each address is normalised (IPv4-mapped IPv6 to IPv4) and
classified; addresses in a refused class are dropped unless the address is itself an IPv4 entry of
`allowedHosts`. The survivors are handed to Node as the name's answer, so its Happy Eyeballs tries the next address while
one stays silent — tried one by one, a dead IPv6 route held every connection for the system's timeout. A
connection that has not opened after 30 s is given up, and one still opening ends with its client or the
proxy (left alone it kept the process alive: the test file that never finished). A tunnel connects its socket to the address; a plain
request is sent to the address with the client's `Host` header unchanged (TLS, when any, is the client's
own inside the tunnel, so no server name is involved). No survivor: refused with
the class of the first refused address. Refused classes: `0.0.0.0/8`, `127.0.0.0/8`, `169.254.0.0/16`,
`224.0.0.0/4`, `255.255.255.255`, `::`, `::1`, `fe80::/10`, `ff00::/8`, `fd00:ec2::254`,
`100.100.100.200` (Alibaba metadata), and every address of `os.networkInterfaces()` read at each check
(interfaces come and go). The lookup function is an option so tests can make any name resolve anywhere.

**D4b. What only means something from this machine is never chained.** `localhost` and any literal of a
refused class skip the parent, whatever `NO_PROXY` says, and take the direct path: dialed when the list
names the address, refused otherwise. Sent on, a listed `127.0.0.1` would reach the parent's loopback, and
an unlisted metadata address would escape the check. A literal is one in any spelling
`getaddrinfo` reads (`2130706433`, `127.1`, `0x7f.0.0.1`): `isIP` takes those for names, and the parent was
sent them. A NAT64 address has the class of the IPv4 address it embeds. The parent also gets a `Host` made
from the URL that was decided, never the command's. Names are still left to the parent (D2).

**D5. Host grants go through the same check.** A host the user allowed when asked, or a durable rule, is
still checked: the user allowed a name, not this machine. An address-class refusal is *not* recorded as a
`hostRefusal` for the rules view, because allowing the host would change nothing; its reason names the
way through (list the address itself).

**D6. Refusals carry a cause.** `HostDecision`'s refusal and `watchRefusals` move from a host string to
`{ host, cause, reason }` with `cause` one of `unlisted | denied | address | parent-auth | parent-refused | parent-unreachable`.
`refusalNote` takes them and writes one line per cause, hosts joined, each saying the way through:
- unlisted: `not in sandbox.allowedHosts. Ask the user to add it there if the command needs it.` (as today)
- denied: the user's answer (the broker's `why`)
- address: `resolves only to a <class> address, which the sandbox never reaches by name. If the user means it, they can list the address itself in sandbox.allowedHosts.`
- parent-auth: `the parent proxy <host:port> asked for credentials (407). The server's HTTPS_PROXY needs user:password@ — ask the user.`
- parent-refused: `the parent proxy <host:port> refused <host> (403 …)`, for a `CONNECT`; a plain request's 403 cannot be told from the target's own.
- parent-unreachable: `the parent proxy <host:port> could not be reached: <error code>.`

A target host that cannot be reached directly stays a `502`, as now, and is not a refusal.

**D7. One cleaner for every reason.** `cleanReason(text)`: each run of C0/C1 controls, zero-width
(`U+200B–U+200F`, `U+2060–U+2064`, `U+FEFF`) and bidi controls (`U+202A–U+202E`, `U+2066–U+2069`) becomes
one space; `<` and `>` removed; trimmed; cut to 500 UTF-16 units. For a status line, additionally every
non-ASCII character becomes `?`. Applied in `refuse` to the log line, the status line and the body, and to
the reason given to watchers. The host itself is cleaned before it enters a reason. This also removes a
crash path: `writeHead` throws on characters invalid in a status message.

## Risks / Trade-offs

- [A name that legitimately resolves to loopback (`localhost`, a dev name in `/etc/hosts`) stops working
  under `allowedHosts`] → the reason says to list the address itself; documented. Under `allowedHosts` the
  loopback was already closed to direct connections.
- [Resolving twice — once by us, once by the parent — differs when chained] → we do not resolve when
  chained (D4 applies to direct connections only); the parent's own policy governs its hop.
- [A parent on this very machine (cntlm, px) resolves names itself, so a listed name leading to the
  loopback reaches it through that parent] → documented; literals and `localhost` never go there (D4b).
- [Basic auth only; NTLM/Kerberos proxies answer 407 forever] → reported as parent-auth with the proxy's
  `Proxy-Authenticate` scheme named; such proxies need a local relay (cntlm, px) set as `HTTPS_PROXY`.
- [`os.networkInterfaces()` at every check costs a syscall] → negligible beside a TCP connect.
- [`NO_PROXY` dialects differ] → curl's reading, documented; an unmatched entry merely goes through the parent.

## Migration Plan

No configuration change. Behaviour changes only where it was broken (proxied networks) or unsafe (names
resolving to refused addresses). Rollback: revert the change.

## Open Questions

- Does the office Windows machine set `HTTPS_PROXY` in the server's environment, or only in WinINET? If
  only WinINET, a follow-up reads the system proxy (or adds `sandbox.parentProxy`).
