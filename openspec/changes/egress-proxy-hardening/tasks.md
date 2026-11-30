# Tasks

## 1. Reasons with a cause (D6, D7)

- [x] 1.1 `cleanReason` / status-line form in `server/src/egressProxy.ts`; applied to log, status line, body and watcher reason. Verify: `server/test/egressProxy.test.ts` — `AHostileHostNameIsCleaned` (RLO, ZWJ, `<>`, 600-char host over raw `CONNECT`; ASCII status line, ≤500 chars, proxy still answers the next request).
- [x] 1.2 Refusals carry `{ host, cause, reason }` through `HostDecision`, `watchRefusals` and `refusalNote` (`server/src/confinedBash.ts`); only `unlisted` feeds `hostRefusal`. Verify: unit test of `refusalNote` with every cause, existing `AnotherHostIsRefusedWithTheReason` tests still green.

## 2. Resolved-address check (D4, D5)

- [x] 2.1 Address classifier (IPv4-mapped normalisation, refused classes, own interfaces) with an injectable `lookup` option; resolve once, try survivors in order, dial the address for tunnels and plain requests. Verify: `egressProxy.test.ts` — `ANameResolvingToLoopbackIsRefused` (real `localhost`, listening server counts zero connections), `AMetadataAddressIsRefused`, `TheAddressThatPassedIsTheOneDialed` (lookup called once, loopback listener untouched), `AListedAddressStaysReachable`, `APrivateAddressIsNotRefused`.
- [x] 2.2 A host granted by the user or a rule still goes through the check; an address refusal records no `hostRefusal`. Verify: test with `ask` allowing a name that resolves to loopback.

## 3. Parent proxy (D1, D2, D3)

- [x] 3.1 Read the parent and `NO_PROXY` from the server environment (`parentProxyFromEnv`), pass it to `startEgressProxy` from `sharedEgressProxy` and the per-command proxies in `server/src/sandbox.ts`; unsupported schemes ignored and named. Verify: unit tests of the parser (case precedence, fallback, `NO_PROXY` forms, `https://`/`socks5://` ignored).
- [x] 3.2 Chain `CONNECT` and plain requests through the parent with `Proxy-Authorization`; `NO_PROXY` hosts dialed directly (with the address check); no address check when chained. Verify: `egressProxy.test.ts` with a fake parent — `AListedHostIsReachedThroughTheParent`, `TheParentsCredentialsStayInTheServer` (target never sees `Proxy-Authorization`, log has no password), `AnUnlistedHostNeverReachesTheParent`, `NoProxyHostsAreDialedDirectly`, `AChainedConnectionIsLeftToTheParent`, `TheParentsRefusalIsNotCalledAMissingEntry` (407 with `Proxy-Authenticate` scheme named; closed port).
- [x] 3.3 Dropped: the open network's proxy variables shipped with #555 (`TheCompanyProxyReachesTheCommand`).
- [x] 3.4 Found while rebasing, each reproduced by a failing test first (`egressProxyAddresses.test.ts`, `egressProxyParent.test.ts`): a connection still opening outlived its command and the proxy; an address that does not answer held back the next; a parent closing without an answer was waited on forever; a command gone while the parent is asked was told as a refusal; `:80` read as 1080, a lone `%` in a password threw, a `#` named part of it; this machine's addresses were sent to the parent (D4b).

- [x] 3.5 From Mistral Large 4's review (2026-11-30), each reproduced first: an answer closed in its middle left the command waiting (it did not crash the server, as the review said); other spellings of an address, and the command's `Host`, went to the parent; NAT64; `confinedBashNotes.test.ts` did not typecheck; `landstripNotes.test.ts` depended on the machine's proxy. Not taken: a plain request's 407 from the target itself reads as the parent's, which nothing tells apart.

## 4. Real runners

- [ ] 4.1 One confined test per runner through a parent with a password. Done: Seatbelt (`confinedBashSeatbelt.test.ts`, on this Mac and in CI's `mxc-macos` job) and landstrip 0.22.6 (`confinedNetworkLandstrip.test.ts`, in CI's Linux job and, under the Docker recipe's seccomp profile, `scripts/probes/egress-parent/suite.sh`). Left: MXC on macOS, Linux and Windows.
- [x] 4.2 Live agent, one turn (2026-11-30, Mistral Large, `pi-outpost -p`): `scripts/probes/egress-parent/live.sh`, the Docker recipe on an internal network whose only way out is tinyproxy with a password. Instead of the bench: the bench has no landstrip and no company network. uv and npm went through the parent, the `NO_PROXY` intranet host was reached directly with no `Proxy-Authorization`, a listed name leading to 169.254.169.254 was refused, as was an unlisted host; the agent relayed each cause. Checked in the parent's and the intranet's own logs: the parent was never asked for a refused or intranet host, and the password is in no output, log or file, nor in any `/proc/*/environ` the command could read. Found on the way, not part of this change: the embedded runtime's model requests ignore `HTTPS_PROXY` unless `NODE_USE_ENV_PROXY=1`.
- [ ] 4.3 Monkey pass: Settings apply changing `allowedHosts` while a chained tunnel is open; parent proxy killed mid-command; host question left open while the parent goes away. Read the note and the server log after each.

## 5. Docs and coverage

- [ ] 5.1 `docs/sandboxing.md`: parent proxy and `NO_PROXY`, credentials withheld on an open network, the address check and listing an address, the refusal causes, Basic-only auth (NTLM needs a local relay). Verify: links/anchors checked.
- [ ] 5.2 `openspec/changes/egress-proxy-hardening/scenario-coverage.md` with every scenario mapped; `npm run check:scenarios`, `openspec validate egress-proxy-hardening --strict`, `npm run lint`, server suites.

## Workflow follow-up

- Archive the change from `main` after merge, never from the feature branch.
- If the office machine sets its proxy only in WinINET, open a follow-up for the system proxy / `sandbox.parentProxy`.
