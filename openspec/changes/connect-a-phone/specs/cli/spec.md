# Spec Delta

## ADDED Requirements

### Requirement: PairCommand
The binary SHALL accept a `pair` subcommand that obtains a pairing code from the running server and prints
it as a QR code and as text, with its address and time left. It SHALL NOT print the shared token, start a
server, or change what Tailscale serves.

#### Scenario: PairFromATerminal
- **GIVEN** a running server already shared on the tailnet
- **WHEN** the user runs `pi-outpost pair` with the same configuration
- **THEN** a scannable QR code, the address and the code are printed, and it exits zero

#### Scenario: ServerNotRunning
- **WHEN** no server answers at the configured address
- **THEN** it exits non-zero and says where it looked

#### Scenario: NothingSharedYet
- **WHEN** the server has no shared address
- **THEN** it exits non-zero and says how to share it

#### Scenario: HelpDocumentsPair
- **WHEN** the user runs `pi-outpost --help`
- **THEN** the `pair` subcommand appears alongside the other commands
