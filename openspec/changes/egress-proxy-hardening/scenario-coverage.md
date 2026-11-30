# Scenario coverage

Every test drives the real proxy over real sockets; only the parent proxy and the name resolver are stand-ins.
`Addresses` is `server/test/egressProxyAddresses.test.ts`, `Parent` is `server/test/egressProxyParent.test.ts`.

| Scenario | Status | Evidence |
| --- | --- | --- |
| AListedHostIsReachedThroughTheParent | covered | `server/test/egressProxyParent.test.ts`, "a listed host is reached through the parent": the parent's own record of the `CONNECT` and the absolute-form request |
| TheParentsCredentialsStayInTheServer | covered | `server/test/egressProxyParent.test.ts`, "the parent's credentials go to the parent alone": parent, target, refusals and log; `server/test/confinedBashSeatbelt.test.ts`, "behind a parent proxy": a real command's environment; the same under landstrip in `server/test/confinedNetworkLandstrip.test.ts` |
| AnUnlistedHostNeverReachesTheParent | covered | `server/test/egressProxyParent.test.ts`, "an unlisted host is refused as before": the parent recorded nothing |
| NoProxyHostsAreDialedDirectly | covered | `server/test/egressProxyParent.test.ts`, "a host NO_PROXY names is dialed directly", by name |
| AnAddressOfThisMachineIsNeverChained | covered | `server/test/egressProxyParent.test.ts`, "an address that means something only from this machine" |
| AnOpeningConnectionEndsWithTheProxy | covered | `server/test/egressProxyAddresses.test.ts`, "a name leading to a private address is dialed": no connection request is left in the process |
| ASilentAddressDoesNotHoldBackTheNext | covered | `server/test/egressProxyAddresses.test.ts`, "an address that does not answer does not hold back the next one" |
| ACutAnswerEndsTheCommands | covered | `server/test/egressProxyParent.test.ts`, "an answer cut in its middle": reset and closed, directly and through the parent |
| AnAnswerThatCannotBeRelayedStopsNothing | covered | `server/test/relayedAnswers.test.ts`, every answer through the four ways: direct, parent, registry and git |
| ARequestThatCannotBeReadStopsNothing | covered | `server/test/relayedAnswers.test.ts`, "a path that is no URL" for each relay and route, and "a failure nobody foresaw ends that request alone" |
| ACommandGoneIsNoRefusal | covered | `server/test/egressProxyParent.test.ts`, "a command gone while the parent is asked" |
| ANameResolvingToLoopbackIsRefused | covered | `server/test/egressProxyAddresses.test.ts`, "localhost, listed by name": the listening server counts no connection |
| AMetadataAddressIsRefused | covered | `server/test/egressProxyAddresses.test.ts`, "a name resolving to the metadata service" |
| TheAddressThatPassedIsTheOneDialed | covered | `server/test/egressProxyAddresses.test.ts`, "of a name's addresses the refused ones are dropped": both addresses listen on the same port |
| AListedAddressStaysReachable | covered | `server/test/egressProxyAddresses.test.ts`, "an address the list names stays reachable" |
| APrivateAddressIsNotRefused | covered | `server/test/egressProxyAddresses.test.ts`, "every refused class" and "a name leading to a private address is dialed" |
| AChainedConnectionIsLeftToTheParent | covered | `server/test/egressProxyParent.test.ts`, "a chained connection is not resolved here" |
| EachCauseIsNamed | covered | `server/test/egressProxyAddresses.test.ts`, "one line for the unlisted hosts": the note from real refusals; `server/test/confinedBashSeatbelt.test.ts`, "behind a parent proxy": the end of a real confined command; the same under landstrip in `server/test/confinedNetworkLandstrip.test.ts` |
| TheParentsRefusalIsNotCalledAMissingEntry | covered | `server/test/egressProxyParent.test.ts`, "a parent asking for credentials, refusing, or not there" |
| AHostileHostNameIsCleaned | covered | `server/test/egressProxyAddresses.test.ts`, "a host with < > and longer than 500 characters" |

"behind a parent proxy" is one check (`server/test/behindAParent.ts`) run by each runner's real suite: Seatbelt
and MXC in CI's `mxc-macos` job, landstrip in the Linux job, MXC in `mxc-linux` and `mxc-windows`.
