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
- [x] 3.6 From the second review (2026-11-30), reproduced first: a path that is no URL stopped the server through the registry relay. The relay checks it, and each request of both relays is contained.

## 4. Real runners

- [x] 4.1 One confined test per runner through a parent with a password, the same for all (`server/test/behindAParent.ts`): Seatbelt, landstrip 0.22.6 and MXC on Linux run here (2026-11-30); MXC on macOS (Apple silicon only) and on Windows run in CI's `mxc-macos` and `mxc-windows` jobs, which must be green before the merge.
- [x] 4.2 Live agent, one turn (2026-11-30, Mistral Large, `pi-outpost -p`): `scripts/probes/egress-parent/live.sh`, the Docker recipe on an internal network whose only way out is tinyproxy with a password. Instead of the bench: the bench has no landstrip and no company network. uv and npm went through the parent, the `NO_PROXY` intranet host was reached directly with no `Proxy-Authorization`, a listed name leading to 169.254.169.254 was refused, as was an unlisted host; the agent relayed each cause. Checked in the parent's and the intranet's own logs: the parent was never asked for a refused or intranet host, and the password is in no output, log or file, nor in any `/proc/*/environ` the command could read. Found on the way, not part of this change: the embedded runtime's model requests ignore `HTTPS_PROXY` unless `NODE_USE_ENV_PROXY=1`.
- [x] 4.3 Break-it pass (2026-11-30). `storm.mts`: 1500 connections and 8 closes in the middle of them, four seeds, against a parent that stays mute, cuts, resets, answers garbage. `monkey-server.mts`, 22/22 on the real server under Seatbelt: parent killed mid-answer, turn stopped while it is mute (plain and tunnel), question answered after it has gone or left by its client, `localhost` allowed by the user, settings applied with a tunnel open (`allowedHosts` itself cannot be changed there). It found that a host answering status `000` or `099`, or a control character, stopped the whole server (v0.71.0 too, code from v0.42.0), and that `101` and a package cut in its middle left the command waiting: fixed in both relays (`server/src/relayedAnswer.ts`). Known: a tunnel whose client left while the parent is mute stays up to 30 s, as Node does not report that client gone; the proxy's close ends it.

## 5. Docs and coverage

- [x] 5.1 `docs/sandboxing.md`: parent proxy and `NO_PROXY`, credentials withheld on an open network, the address check and listing an address, the refusal causes, Basic-only auth (NTLM needs a local relay). Verify: links/anchors checked.
- [x] 5.2 `openspec/changes/egress-proxy-hardening/scenario-coverage.md` with every scenario mapped; `npm run check:scenarios`, `openspec validate egress-proxy-hardening --strict`, `npm run lint`, server suites.

## Workflow follow-up

- Archive the change from `main` after merge, never from the feature branch.
- If the office machine sets its proxy only in WinINET, open a follow-up for the system proxy / `sandbox.parentProxy`.
