# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/connect-a-phone/`. Tests carry the scenario's
name in their title unless another title is quoted. "Wire" is a real server process with a stand-in
`tailscale` program replaying answers recorded from Tailscale 1.106.4; "browser" is Chromium through a relay that ends TLS for the tailnet
name, as Tailscale Serve does.

## phone-access

| Scenario | Status | Evidence |
| --- | --- | --- |
| CodePairsADevice | covered | Wire: `server/test/phoneAccessWire.test.mjs` (the token differs from the shared one, opens `/ws` to `hello`, and reads a file's contents) |
| CodeWorksOnce | covered | Wire: `server/test/phoneAccessWire.test.mjs`; unit: `server/test/devices.test.ts`; browser: `e2e/connect-phone.spec.ts`, a second phone opens the spent link |
| CodeExpires | covered | `server/test/devices.test.ts` with a controlled clock, just before and from two minutes |
| NewCodeCancelsThePrevious | covered | `server/test/devices.test.ts` |
| TypedCodeIsForgiving | covered | `server/test/devices.test.ts`; browser: `e2e/connect-phone.spec.ts` types it in lower case with a space |
| GuessingIsStopped | covered | Wire: `server/test/phoneAccessWire.test.mjs` (429 whatever `X-Forwarded-For` says, a good code waits too, the paired device stays connected). That the minute ends is the rate limiter's own contract |
| RefusalsAreAlike | covered | `server/test/pairingRefusals.test.ts` compares status, body and type of the three; wire: `server/test/phoneAccessWire.test.mjs` |
| ForeignPageCannotPair | covered | Wire: `server/test/phoneAccessWire.test.mjs` (foreign Origin, foreign Host, then the same code still pairs) |
| ScanSignsIn | covered | `ui/src/components/ConnectPhone.test.tsx` decodes the drawn QR code with a reader; browser: `e2e/connect-phone.spec.ts` opens that address on a phone profile, connects, and the fragment is gone |
| ExpiredCodeIsNotLeftOnScreen | covered | `ui/src/components/ConnectPhone.test.tsx` |
| PanelSaysWhoJoined | covered | `ui/src/components/ConnectPhone.test.tsx` (not mistaken for a device already there); browser: `e2e/connect-phone.spec.ts` |
| NoUsableAddress | covered | `ui/src/components/ConnectPhone.test.tsx`, one case for each state |
| InterfaceAlreadyOnHttps | covered | `ui/src/components/ConnectPhone.test.tsx`: the QR code decodes to the page's address, with and without Tailscale |
| RemovalIsImmediate | covered | Wire: `server/test/phoneAccessWire.test.mjs` (4401, refused on the routes, and after a restart in DeviceSurvivesARestart; "a removed device that ignores the close is cut off"); browser: `e2e/connect-phone.spec.ts` shows the token screen |
| OthersStayConnected | covered | Wire: `server/test/phoneAccessWire.test.mjs`; browser: `e2e/connect-phone.spec.ts` |
| DeviceSurvivesARestart | covered | Wire: `server/test/phoneAccessWire.test.mjs` |
| UnusedDeviceIsDropped | covered | `server/test/devices.test.ts` with a controlled clock |
| UnreadableListIsSaid | covered | Wire: `server/test/phoneAccessWire.test.mjs` (file named in the log and left as it was, shared token works, pairing answers 503); unit: `server/test/devices.test.ts` |
| PhoneCannotAddAnother | covered | Wire: `server/test/phoneAccessWire.test.mjs`; `ui/src/components/ConnectPhone.test.tsx`; browser: `e2e/connect-phone.spec.ts` |
| PhoneDisconnectsItself | covered | Wire: `server/test/phoneAccessWire.test.mjs`, in DevicesCannotEnrolDevices; `ui/src/components/ConnectPhone.test.tsx`; browser: `e2e/connect-phone.spec.ts` (token screen, nothing left in storage or in the device file) |
| EmbeddedWidgetDoesNotOfferIt | covered | `ui/src/App.test.tsx`; wire: `server/test/phoneAccessWire.test.mjs` refuses the embedding page's origin even with the shared token |
| StoredListDoesNotGrantAccess | covered | `server/test/devices.test.ts` (contents, and mode 0600 on POSIX) |
| LogsHoldNoSecret | covered | Wire: `server/test/phoneAccessWire.test.mjs` |
| NotInstalled | covered | `server/test/tailscale.test.ts`; `ui/src/components/ConnectPhone.test.tsx`, the `not-installed` case |
| StoppedOrSignedOut | covered | `server/test/tailscale.test.ts`; `ui/src/components/ConnectPhone.test.tsx`; browser: `e2e/connect-phone.spec.ts` stops Tailscale under the panel, then checks again |
| CertificatesOff | covered | `server/test/tailscale.test.ts` (no command is run); `ui/src/components/ConnectPhone.test.tsx`, the `no-certificates` case |
| LookingChangesNothing | covered | `server/test/tailscale.test.ts`; browser: `e2e/connect-phone.spec.ts` (nothing served while the confirmation is on screen) |
| SharingWorksAtOnce | covered | Wire: `server/test/phoneAccessWire.test.mjs` (no restart, configuration file unchanged); browser: `e2e/connect-phone.spec.ts` |
| DeclinedLeavesNothing | covered | Wire: `server/test/phoneAccessWire.test.mjs`; `ui/src/components/ConnectPhone.test.tsx` |
| CommandFails | covered | `server/test/tailscale.test.ts`; wire: `server/test/phoneAccessWire.test.mjs`; `ui/src/components/ConnectPhone.test.tsx` |
| SharingSurvivesARestart | covered | Wire: `server/test/phoneAccessWire.test.mjs` |
| AddressAlreadyTaken | covered | `server/test/tailscale.test.ts` |
| AlreadySharedByHand | covered | `server/test/tailscale.test.ts`; wire: `server/test/phoneAccessWire.test.mjs`, "an address the user served by hand is used, and is not turned off with ours" |
| FunnelIsRefused | covered | `server/test/tailscale.test.ts` |
| SharingTurnedOff | covered | Wire: `server/test/phoneAccessWire.test.mjs`; browser: `e2e/connect-phone.spec.ts` |
| PortChangedSince | covered | Wire: `server/test/phoneAccessWire.test.mjs`; `ui/src/components/ConnectPhone.test.tsx` |
| TurnedOffByTheOperator | covered | Wire: `server/test/phoneAccessWire.test.mjs`, four tests on a server paired and shared, then restarted turned off; the routes are read from the source, so one added later is held to it. Settings: `ui/src/App.test.tsx` |

## auth

| Scenario | Status | Evidence |
| --- | --- | --- |
| WsWithValidToken | covered | `server/test/auth.test.mjs`, "a valid token connects and gets the snapshot" |
| WsWithBadToken | covered | `server/test/auth.test.mjs`, "a missing or wrong token is closed with 4401 and gets no data" |
| BrandingRequiresBearer | covered | `server/test/auth.test.mjs`, "/branding needs a Bearer token; /health hides the session id" |
| HealthRedacted | covered | `server/test/auth.test.mjs` |
| DeviceTokenAccepted | covered | Wire: `server/test/phoneAccessWire.test.mjs`, with "every route but the public ones wants a token", over the routes found in the source |
| RemovedDeviceRefused | covered | Wire: `server/test/phoneAccessWire.test.mjs`, same two tests |
| TokenInUrl | covered | `ui/src/authToken.test.ts`; browser: `e2e/secure-transport.spec.ts` |
| BadStoredToken | covered | `ui/src/useAgent.test.ts`, "shows authRequired when closed with code 4401" and "submitToken stores the token and triggers reconnection" |
| EmbedToken | covered | `ui/src/useAgent.test.ts`, "carries the token and the workspace together" |
| PairingLinkOpened | covered | `ui/src/useAgentPairing.test.ts` (under StrictMode, exchanged once); browser: `e2e/connect-phone.spec.ts` |
| PairingLinkRefused | covered | `ui/src/useAgentPairing.test.ts`; browser: `e2e/connect-phone.spec.ts` |
| AlreadyConnectedBrowserKeepsItsAccess | covered | `ui/src/useAgentPairing.test.ts` |
| CodeTypedOnTheTokenScreen | covered | `ui/src/useAgentPairing.test.ts`; browser: `e2e/connect-phone.spec.ts` |
| HostFragmentLeftAlone | covered | `ui/src/useAgentPairing.test.ts` |

## cli

| Scenario | Status | Evidence |
| --- | --- | --- |
| PairFromATerminal | covered | Wire: `server/test/phoneAccessWire.test.mjs` runs the command and pairs with what it printed; `server/test/pairCommand.test.ts` decodes the terminal QR code |
| ServerNotRunning | covered | `server/test/phoneAccessWire.test.mjs` |
| NothingSharedYet | covered | `server/test/phoneAccessWire.test.mjs` |
| HelpDocumentsPair | covered | `server/test/pairCommand.test.ts` |

## api

| Scenario | Status | Evidence |
| --- | --- | --- |
| AllowedOriginReadsTheResponse | covered | `server/test/cors.test.mjs`, "an allowed origin is echoed back, with Vary" |
| EveryRouteAnswersTheSameWay | covered | `server/test/cors.test.mjs`; `server/test/cors-route-inventory.test.mjs` reads the GET routes of every server source file, the new ones included |
| UnknownOriginGetsNoHeader | covered | `server/test/cors.test.mjs` |
| NeverAWildcard | covered | `server/test/cors.test.mjs` |
| LocalDevelopmentStillWorks | covered | `server/test/cors.test.mjs`, "a local development origin passes with an empty allowlist" |
| SharedTailnetOriginReadsTheResponse | covered | `server/test/phoneAccessWire.test.mjs`, there and in SharingTurnedOff for the withdrawal |

## architecture

| Scenario | Status | Evidence |
| --- | --- | --- |
| CrossOriginRejected | covered | `server/test/serverTransport.test.mjs`, HttpsAndWss: an untrusted origin with a valid token is closed with 1008 and received nothing |
| TokenRequired | covered | `server/test/auth.test.mjs`, the 4401 and `/branding` tests |
| SandboxedFileAccess | covered | `server/test/sandbox-tools.test.ts` (relative, absolute and symlink escapes, for reading and writing) |
| UnconfinedBuiltInsAreNotRegistered | covered | `server/test/sandboxBuiltins.test.mjs` |
| OpeningAWorkspaceUnderALock | covered | `server/test/multiProjectLifecycle.test.mjs`, "a pinned server refuses to open, close or switch" |
| ANewWorkspaceIsSandboxedAtItsOwnRoot | covered | `server/test/multiProjectLifecycle.test.mjs`, "a project opened with no settings of its own inherits the server's sandbox" |
| SessionsCannotBeOpenedAcrossWorkspaces | covered | `server/test/multiProjectWorkspaces.test.mjs`, "a session belonging to another project cannot be opened" |
| SharedTailnetOriginAccepted | covered | `server/test/phoneAccessWire.test.mjs` |
