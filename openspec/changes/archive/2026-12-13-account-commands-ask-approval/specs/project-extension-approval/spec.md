## ADDED Requirements

### Requirement: TheAccountCommandsLoadOnlyWhatTheUserAllowed
`pi-outpost login` and `pi-outpost logout` SHALL NOT run an extension or a package that the project brings and the user has not allowed for its current content, and SHALL name each one left out.

#### Scenario: AnAccountCommandRunsNoExtensionTheUserDidNotAllow
- **GIVEN** a directory whose `.pi/extensions/` holds an extension the user has not allowed
- **WHEN** the user runs `pi-outpost login` on a terminal, or `pi-outpost logout`, in it
- **THEN** the extension does not run, and the command names it

#### Scenario: AnAllowedExtensionServesTheAccountCommands
- **GIVEN** the same extension, allowed
- **WHEN** the user runs one of these commands
- **THEN** it is loaded
