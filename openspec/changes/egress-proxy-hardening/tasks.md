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

## 4. Real runners

- [ ] 4.1 One confined test per runner available here (Seatbelt on this Mac, MXC macOS) through a fake parent on loopback and a `localhost` listing: listed host reached through the parent, `localhost` refused with the loopback cause in the note. Verify: `server/test/confinedBashSeatbelt.test.ts`, `server/test/confinedBashMxcMac.test.ts`; Linux runners in the Docker probe image (`scripts/probes/mxc-linux-rocky/`) with tinyproxy, as reproduced on 2026-11-06.
- [ ] 4.2 Live check in the bench (`npm run bench`, after rebuilding `web`, `@pi-outpost/embed`, `build:e2e-host`): ask the agent to fetch a listed name resolving to loopback and an unlisted host; read the transcript — the agent relays the right cause to the user, not "add it to allowedHosts" for the loopback one. One run.
- [ ] 4.3 Monkey pass: Settings apply changing `allowedHosts` while a chained tunnel is open; parent proxy killed mid-command; host question left open while the parent goes away. Read the note and the server log after each.

## 5. Docs and coverage

- [ ] 5.1 `docs/sandboxing.md`: parent proxy and `NO_PROXY`, credentials withheld on an open network, the address check and listing an address, the refusal causes, Basic-only auth (NTLM needs a local relay). Verify: links/anchors checked.
- [ ] 5.2 `openspec/changes/egress-proxy-hardening/scenario-coverage.md` with every scenario mapped; `npm run check:scenarios`, `openspec validate egress-proxy-hardening --strict`, `npm run lint`, server suites.

## Workflow follow-up

- Archive the change from `main` after merge, never from the feature branch.
- If the office machine sets its proxy only in WinINET, open a follow-up for the system proxy / `sandbox.parentProxy`.
