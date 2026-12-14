## ADDED Requirements

### Requirement: FindNeedsNoProgram

The sandboxed `find` tool SHALL answer on a machine that has no fd and cannot download it, with what fd would have
found: names at any depth for a pattern without `/`, paths from the searched folder otherwise, hidden files included,
what git ignores left out. It SHALL stay within the sandbox, and not follow links.

#### Scenario: FindWorksWithoutFd
- **GIVEN** a machine with no fd, and no network to fetch it
- **WHEN** the agent calls `find`
- **THEN** it gets the answers fd gives for the same pattern, folder and limit; a folder outside the sandbox is refused; and fd is not looked for again on later calls
