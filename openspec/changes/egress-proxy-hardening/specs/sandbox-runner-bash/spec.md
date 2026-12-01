# Spec Delta

## ADDED Requirements

### Requirement: TheProxyGoesOutThroughTheParentProxy

When the server's environment names an `http://` proxy in `HTTPS_PROXY`, `HTTP_PROXY` or `ALL_PROXY` (either case), the egress proxy SHALL relay a connection it allows through that parent proxy, sending `Proxy-Authorization` when the parent's URL carries credentials, and SHALL dial directly a host the server's `NO_PROXY` names. The allowlist and the user's answers SHALL be decided before the parent is contacted. Credentials SHALL NOT reach the command, the target host or a log.

#### Scenario: AListedHostIsReachedThroughTheParent
- **GIVEN** the server started with `HTTPS_PROXY` naming a parent proxy, and `sandbox.allowedHosts` naming a host that is reachable only through that parent
- **WHEN** a confined command fetches that host over HTTPS and over plain HTTP
- **THEN** both succeed, and the parent receives a `CONNECT` for the HTTPS fetch and an absolute-form request for the plain one

#### Scenario: TheParentsCredentialsStayInTheServer
- **GIVEN** a parent proxy URL with a user name and password
- **WHEN** a confined command fetches a listed host through it and prints its environment
- **THEN** the parent receives `Proxy-Authorization: Basic` with those credentials, and neither the command's environment nor the request the target host receives nor the server's log contains the password

#### Scenario: AnUnlistedHostNeverReachesTheParent
- **GIVEN** a parent proxy and `sandbox.allowedHosts`
- **WHEN** a command fetches a host the list does not name, with no one to ask
- **THEN** it is refused as before and the parent receives no request for it

#### Scenario: NoProxyHostsAreDialedDirectly
- **GIVEN** a parent proxy and `NO_PROXY` naming a listed host
- **WHEN** a command fetches that host
- **THEN** the proxy connects to it directly and the parent receives nothing

### Requirement: WhatOnlyThisMachineReachesIsNeverChained

With a parent proxy, the egress proxy SHALL NOT send it `localhost` or an address of a refused class: such an address, in any spelling the system's resolver reads, is dialed directly when `sandbox.allowedHosts` names it, and refused otherwise.

#### Scenario: AnAddressOfThisMachineIsNeverChained
- **GIVEN** a parent proxy, no `NO_PROXY`, and `sandbox.allowedHosts` naming `127.0.0.1` in one configuration and `localhost` in another whose user allows every host asked about
- **WHEN** a command connects to `127.0.0.1` under the first, and to `169.254.169.254`, `::1`, `localhost` and `127.0.0.1` spelled `2130706433`, `127.1`, `0x7f.0.0.1` and `127.0.0.1.` under the second
- **THEN** the first connection reaches the local service, the others are refused for their address, and the parent receives nothing

### Requirement: AConnectionBeingOpenedDoesNotOutliveTheProxy

A connection still being opened SHALL end when the egress proxy closes, and a plain request's when its client leaves; none SHALL wait more than 30 seconds to open. An address that does not answer SHALL NOT hold back the next one. An answer cut in its middle SHALL end the client's.

#### Scenario: AnOpeningConnectionEndsWithTheProxy
- **GIVEN** a listed name whose address does not answer
- **WHEN** a command connects to it and the egress proxy closes
- **THEN** no connection is left opening

#### Scenario: ASilentAddressDoesNotHoldBackTheNext
- **GIVEN** a listed name leading to an address that does not answer, then to one that does
- **WHEN** a command connects to it
- **THEN** the second address is reached within 5 seconds

#### Scenario: ACutAnswerEndsTheCommands
- **GIVEN** a listed host, reached directly or through a parent, that resets or closes its connection in the middle of an answer
- **WHEN** a command fetches it over plain HTTP
- **THEN** the command's answer is cut within 5 seconds, and no refusal is recorded

#### Scenario: ACommandGoneIsNoRefusal
- **GIVEN** a parent proxy that does not answer
- **WHEN** a command's plain request is cancelled while the parent is asked
- **THEN** the connection to the parent is closed and no refusal is recorded

### Requirement: AnAnswerThatCannotBeRelayedStopsNothing

The egress proxy and the registry relay SHALL answer the command `502` when the other side's answer has a status, a status text or a header that cannot be written back, or switches protocols. The server SHALL keep running.

#### Scenario: AnAnswerThatCannotBeRelayedStopsNothing
- **GIVEN** a host that answers status `000` or `099`, a control character in its status text, or `101 Switching Protocols`
- **WHEN** a command reaches it through the egress proxy, directly or through a parent, or through the registry relay, as a registry or a git remote
- **THEN** the command gets a `502`, and the server raises no uncaught exception

### Requirement: ARequestThatCannotBeReadStopsNothing

The registry relay SHALL answer `400` to a path that is no URL or leaves its registry or git host. An unexpected failure in the egress proxy or the registry relay SHALL end that request alone, and the server SHALL keep running.

#### Scenario: ARequestThatCannotBeReadStopsNothing
- **GIVEN** a registry or a git host served by the registry relay
- **WHEN** a command sends the relay a path that is no URL, directly or through the egress proxy
- **THEN** it gets a `400`, and the server raises no uncaught exception or unhandled rejection

### Requirement: AListedNameCannotLeadToThisMachine

Before dialing a hostname directly, the egress proxy SHALL resolve it once and dial only an address outside the refused classes: unspecified, loopback, link-local (cloud metadata included), multicast, broadcast, and the server's own interface addresses, IPv4-mapped IPv6 included. With no address left the connection SHALL be refused. An IPv4 address listed in `sandbox.allowedHosts` SHALL stay reachable, as a literal and by a name resolving to it.

#### Scenario: ANameResolvingToLoopbackIsRefused
- **GIVEN** `sandbox.allowedHosts` naming `localhost`, and a server listening on the host's loopback
- **WHEN** a confined command fetches `http://localhost:<port>/` and opens a `CONNECT` to `localhost:<port>`
- **THEN** both are refused, the listening server receives no connection, and the refusal names the class of address (loopback), not the address

#### Scenario: AMetadataAddressIsRefused
- **GIVEN** a listed name that resolves to `169.254.169.254`, and another that resolves to `::ffff:127.0.0.1`
- **WHEN** a command connects to either through the proxy
- **THEN** each is refused with the class of address it resolved to

#### Scenario: TheAddressThatPassedIsTheOneDialed
- **GIVEN** a listed name that resolves to a loopback address and to a public one
- **WHEN** a command connects to it
- **THEN** the proxy dials the public address and never the loopback one, and resolves the name once

#### Scenario: AListedAddressStaysReachable
- **GIVEN** `sandbox.allowedHosts` naming `127.0.0.1` and a name that resolves to it
- **WHEN** a command connects to `127.0.0.1:<port>` and to that name
- **THEN** both connections reach the listening service

#### Scenario: APrivateAddressIsNotRefused
- **GIVEN** a listed intranet name resolving to an address in `10.0.0.0/8`
- **WHEN** a command connects to it
- **THEN** the proxy dials that address

#### Scenario: AChainedConnectionIsLeftToTheParent
- **GIVEN** a parent proxy, and a listed name that would resolve to a loopback address on the server
- **WHEN** a command connects to it
- **THEN** the proxy does not resolve it and sends the `CONNECT` to the parent by name

### Requirement: ARefusalSaysItsCauseAndTheWayThrough

Every refusal SHALL state its cause and the way through: a host the list does not name, a user's refusal, a name leading to a refused class of address, a parent asking for credentials, a parent that refuses the host, a parent that cannot be reached. A parent SHALL be named by `host:port` alone. The note ending the command SHALL group hosts by cause.

#### Scenario: EachCauseIsNamed
- **GIVEN** `sandbox.allowedHosts`, no one to ask, and one command that fetches an unlisted host and a listed name resolving to loopback
- **WHEN** the command ends
- **THEN** its output ends with one line naming the unlisted host and `sandbox.allowedHosts`, and one naming the other host, the loopback class and that listing the address itself is the way to allow it

#### Scenario: TheParentsRefusalIsNotCalledAMissingEntry
- **GIVEN** a parent proxy that answers `407` to every request, and another configuration whose parent's port is closed
- **WHEN** a command fetches a listed host under each
- **THEN** the first refusal says the parent proxy `host:port` asked for credentials, the second that it could not be reached; neither mentions `sandbox.allowedHosts` as the cause and neither contains the parent's credentials

### Requirement: AReasonIsCleaned

Every refusal's reason SHALL have controls, invisible and bidi characters made a space, `<` `>` removed, and be cut to 500 characters; a status line SHALL carry ASCII only.

#### Scenario: AHostileHostNameIsCleaned
- **GIVEN** a `CONNECT` whose target host is longer than 500 characters, a plain request whose target contains `<` and `>` and is longer than 500 characters, and a user's answer containing a right-to-left override, a zero-width joiner, a line break, `<` and `>`
- **WHEN** the proxy refuses each, and a client sends a `CONNECT` the HTTP parser itself rejects
- **THEN** each status line is ASCII, no reason or log line contains any of those characters, each reason is at most 500 characters, and the proxy keeps serving other connections
