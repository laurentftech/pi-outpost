# Spec Delta

## MODIFIED Requirements

### Requirement: CrossOriginResponses

The server SHALL answer a request carrying an `Origin` header it accepts with the
response headers a browser requires before handing that response to the page. This
applies to every HTTP route the server exposes; the existing status codes, bodies,
size limits, confinement and token checks are unchanged.

An origin is accepted here on exactly the terms the WebSocket upgrade already uses:
local development origins, plus the exact origins listed in
`server.allowedOrigins`, plus the tailnet origin the user chose to share. There SHALL be one predicate answering "is this origin
allowed", not two — a route that answered differently from the WebSocket would be a
difference nobody could explain and everybody would eventually rely on.

The allowed origin SHALL be echoed back exactly as sent. The server SHALL NOT
answer with `*`: a wildcard would extend to origins the configuration never named,
and it is not a shorthand for the list — it is a different, larger claim.

Responses that vary by origin SHALL say so (`Vary: Origin`), including requests
that omit `Origin` and responses to refused origins, so a shared cache cannot
serve one origin's response to another.

A request whose `Origin` is not accepted SHALL receive no CORS headers. The
response itself is unchanged — the request is still served or still refused on its
own merits — because withholding the header already stops the browser from
delivering it, and changing the status as well would leak whether an origin is
configured.

Cross-origin permission grants no authority. A route that requires a token still
requires it, a confined path is still confined, and a refused request is still
refused. What changes is only whether the browser lets the page read a response the
server had already decided to send.

#### Scenario: AllowedOriginReadsTheResponse
- **GIVEN** a server whose `server.allowedOrigins` names `https://app.example.com`
- **WHEN** it receives `GET /branding` with that `Origin`
- **THEN** the response carries that exact origin in its CORS headers
- **AND** it carries `Vary: Origin`

#### Scenario: EveryRouteAnswersTheSameWay
- **GIVEN** an accepted origin
- **WHEN** it requests any HTTP route the server exposes
- **THEN** each response carries the CORS headers, on the same terms

#### Scenario: UnknownOriginGetsNoHeader
- **GIVEN** a server whose allowlist does not name `https://evil.example`
- **WHEN** it receives a request with that `Origin`
- **THEN** the response carries no CORS headers, and the browser withholds it from the page

#### Scenario: NeverAWildcard
- **WHEN** any request is answered with CORS headers
- **THEN** the allowed origin is a single exact origin and never `*`

#### Scenario: LocalDevelopmentStillWorks
- **GIVEN** a server with an empty `server.allowedOrigins`
- **WHEN** a page served from a localhost dev server requests a route
- **THEN** the response carries the CORS headers, as the WebSocket already accepts that origin

#### Scenario: SharedTailnetOriginReadsTheResponse
- **GIVEN** a server shared on the tailnet
- **WHEN** a page at the shared origin requests any HTTP route
- **THEN** the response carries that exact origin in its CORS headers
- **AND** it no longer does once sharing is turned off
