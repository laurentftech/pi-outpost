## ADDED Requirements

### Requirement: FindNeedsNoProgram

The agent's `find` tool SHALL answer, with or without a sandbox and in the embedded and RPC runtimes, on a machine that has no fd and cannot download it, with what fd would have
found: names at any depth for a pattern without `/`, paths from the searched folder otherwise, hidden files included,
what git ignores left out. It SHALL stay within the sandbox where there is one, and not follow links. fd SHALL stay
the first choice, and an extension's own `find` SHALL keep its place.

#### Scenario: FindWorksWithoutFd
- **GIVEN** a machine with no fd, and no network to fetch it
- **WHEN** the agent calls `find`
- **THEN** it gets the answers fd gives for the same pattern, folder and limit; a folder outside the sandbox is refused; and fd is not looked for again on later calls

#### Scenario: FindWorksWithoutASandbox
- **GIVEN** a machine with no fd and no network, and a configuration without `sandbox`, or the RPC runtime
- **WHEN** the agent, or a sub-agent created in the server, calls `find`
- **THEN** it answers; the tool is active only where pi's own would be, and an extension's own `find` is not replaced
