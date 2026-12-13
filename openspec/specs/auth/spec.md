# Auth Specification

## Purpose

Optional shared-secret token authentication for the WebSocket and HTTP API, with a browser
token flow (URL parameter, localStorage, token screen) and an embed token option.

## Requirements

### Requirement: OptionalSharedToken

The system SHALL require a shared-secret token on every listener, loopback included. It is `server.token`, overridden by `PI_OUTPOST_TOKEN` (env wins); empty tokens MUST be rejected at config load. When neither is set, the server SHALL generate a random token at first start, keep it in a file of the agent directory readable by its owner only, and reuse it on later starts.

#### Scenario: EnvOverridesConfig
- **WHEN** both server.token and PI_OUTPOST_TOKEN are set
- **THEN** the environment variable's value is the effective token

#### Scenario: NoTokenConfigured
- **GIVEN** neither server.token nor PI_OUTPOST_TOKEN set, on a literal loopback listener
- **WHEN** the server starts twice
- **THEN** both starts require the same generated token, kept in the agent directory
- **AND** a WebSocket connection without it closes with code 4401

#### Scenario: GeneratedTokenOutOfTheSandbox
- **GIVEN** a generated token and the agent's shell confined by any sandbox runner
- **WHEN** a command lists its environment and reads the token's file
- **THEN** the token appears in neither

### Requirement: ProtectedSurfaces

The system SHALL require the token on the WebSocket (via `?token=` query parameter or `Authorization:
Bearer`) and on `/branding` (via `Authorization: Bearer`), comparing timing-safely, whatever the
client's `Origin` — a client sending none is not trusted for being local. Static assets stay public;
`/health` stays public but MUST NOT expose the session id. The WS handshake completes before an auth
failure closes the socket with code 4401, so the client can distinguish bad credentials from an
unreachable server. A paired device's own token SHALL be accepted wherever the shared token is, except
where `phone-access` reserves an action to the shared token.

#### Scenario: WsWithValidToken
- **WHEN** a WS connection includes the correct ?token=
- **THEN** The connection proceeds normally (Origin allowlist still applies)

#### Scenario: WsWithBadToken
- **WHEN** a WS connection has a missing or wrong token
- **THEN** The handshake completes and the socket closes immediately with code 4401
- **AND** no snapshot or agent data is sent

#### Scenario: WsWithoutOriginNeedsTheToken
- **GIVEN** a loopback server with no configured token
- **WHEN** a native client connects to the WebSocket without an Origin header and without the token
- **THEN** the socket closes with code 4401 and no agent data is sent

#### Scenario: BrandingRequiresBearer
- **WHEN** GET /branding lacks a valid Authorization: Bearer header
- **THEN** 401 is returned

#### Scenario: HealthRedacted
- **WHEN** GET /health is called
- **THEN** 200 with ok status but without the session id

#### Scenario: DeviceTokenAccepted
- **WHEN** a paired device presents its own token on the WebSocket or an HTTP route
- **THEN** it is accepted as the shared token would be

#### Scenario: RemovedDeviceRefused
- **WHEN** a removed device presents its token
- **THEN** the WebSocket closes with code 4401 and HTTP routes answer 401

### Requirement: BrowserTokenFlow

The frontend SHALL accept the token from a `?token=` URL parameter (persisting it to
localStorage and stripping it from the address bar), reuse the stored token on later visits,
and on a 4401 close SHALL stop reconnecting and show a token screen whose submission stores
the token and reconnects. It SHALL also accept a pairing code, from the address's fragment or typed
on the token screen, and store the device token received in exchange.

#### Scenario: TokenInUrl
- **WHEN** the app loads with ?token=… in the URL
- **THEN** The token is stored, removed from the address bar, and used for the WS connection

#### Scenario: BadStoredToken
- **WHEN** the WS closes with code 4401
- **THEN** The reconnect loop stops and a token input screen is shown
- **AND** submitting a token stores it and reconnects

#### Scenario: EmbedToken
- **WHEN** the embed widget is mounted with a token option
- **THEN** That token is used for the WS and branding requests (no token screen involved)

#### Scenario: PairingLinkOpened
- **WHEN** the standalone app loads with a pairing code in the address's fragment
- **THEN** the code is removed from the address bar, exchanged once, and the app connects

#### Scenario: PairingLinkRefused
- **WHEN** the code in the link is no longer valid
- **THEN** the token screen says the code has expired or was already used
- **AND** a token already stored in that browser is kept and used

#### Scenario: AlreadyConnectedBrowserKeepsItsAccess
- **GIVEN** a browser whose stored token the server still accepts
- **WHEN** it opens a pairing link
- **THEN** it connects with its own token, and the code is not used up

#### Scenario: CodeTypedOnTheTokenScreen
- **WHEN** a valid pairing code is typed on the token screen
- **THEN** the device is paired and connects

#### Scenario: HostFragmentLeftAlone
- **WHEN** the embed widget loads in a page whose address has a fragment
- **THEN** the widget neither reads nor changes it

### Requirement: StartupUrlCarriesTheToken

When the token was generated, the URL the server prints at startup, and the one it opens in a browser,
SHALL carry it as `?token=`, so the operator reaches the interface without typing it. A token the operator
configured SHALL NOT be printed.

#### Scenario: OpenedBrowserIsAuthenticated
- **GIVEN** a loopback server with a generated token that opens the interface in a browser
- **WHEN** the page loads from the opened URL
- **THEN** the interface connects without showing the token screen, and the address bar no longer shows the token

#### Scenario: AConfiguredTokenIsNeverPrinted
- **GIVEN** a server started with `server.token` set
- **WHEN** it prints its startup line
- **THEN** the address has no `token` parameter and the token appears nowhere in its output
