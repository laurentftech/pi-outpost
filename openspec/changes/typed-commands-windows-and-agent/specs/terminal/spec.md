# Delta for terminal

## MODIFIED Requirements

### Requirement: ChooseAnInstalledShellPerTerminalTab
The server SHALL advertise only installed compatible shells. Each new terminal tab MAY select an advertised shell identifier; existing tabs SHALL retain their shell. With no selection, Windows SHALL default to PowerShell 7 where it is installed (on PATH or in its default installation folder), then Windows PowerShell, then cmd; under `terminal.sandbox` it SHALL default to Windows PowerShell, then cmd. An explicit terminal.shell and terminal.shellArgs SHALL remain the default. Selected IDs SHALL be validated and confinement preserved; confined Windows SHALL exclude Git Bash.

#### Scenario: InstalledShellsOnly
- **GIVEN** a host with some known shells missing or duplicated on PATH
- **WHEN** shell choices are discovered, including after removal of an executable
- **THEN** only existing executable files appear, without duplicates

#### Scenario: PowerShellByDefault
- **GIVEN** Windows with PowerShell 7, Windows PowerShell and Git Bash installed and no configured shell
- **WHEN** the user opens a terminal without a shell selection
- **THEN** PowerShell 7 is started; without it, Windows PowerShell; confined, Windows PowerShell

#### Scenario: ConfiguredShellWins
- **GIVEN** terminal.shell and terminal.shellArgs explicitly configured
- **WHEN** a terminal opens without a selection
- **THEN** that shell and those arguments are used

#### Scenario: ChooseShellPerTab
- **GIVEN** an open terminal and advertised shells
- **WHEN** the user chooses another shell and creates a tab
- **THEN** the new tab executes that shell and the original shell remains running

#### Scenario: ShellListChanges
- **GIVEN** a selected shell disappears from the server snapshot
- **WHEN** the user creates a new tab
- **THEN** the selector and new tab use the default instead of a stale identifier

#### Scenario: UnknownShellIsRefused
- **GIVEN** a client sends an identifier not advertised by the server
- **WHEN** terminal_open is received
- **THEN** an error is returned and input cannot reach a spawned terminal

#### Scenario: ConfinedChoicesStayConfined
- **GIVEN** a confined Windows terminal and installed Git Bash
- **WHEN** shells are advertised
- **THEN** Git Bash is absent and native PowerShell arguments keep confined progress handling
