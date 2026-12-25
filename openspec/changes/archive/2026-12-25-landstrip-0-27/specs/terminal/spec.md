## ADDED Requirements

### Requirement: TheTerminalTellsLandstripsRefusalsInWords

Under landstrip 0.27, a confined terminal SHALL show each refusal landstrip reports as one line naming the operation and its
target, instead of its JSON message. Other output, and what the user types, SHALL NOT be held back.

#### Scenario: ATerminalShowsRefusalsInWords
- **GIVEN** a terminal confined by landstrip 0.27
- **WHEN** the user writes a file outside the writable zone, then ends the shell
- **THEN** the terminal shows `[sandbox] refused write <path>` and no JSON
