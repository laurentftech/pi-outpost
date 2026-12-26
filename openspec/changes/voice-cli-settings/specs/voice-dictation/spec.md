# voice-dictation Specification

## ADDED Requirements

### Requirement: SetDictationFromTheCommandLine

`pi-outpost voice enable` and `voice disable` SHALL set `voice.enabled` in the configuration file the server would read,
name that file, and say that a restart is needed. They MUST change nothing else in it, and MUST NOT leave a file the
server could not read.

#### Scenario: DictationIsTurnedOnAndOff
- **GIVEN** a configuration without dictation and nothing installed
- **WHEN** the user runs `voice enable`, then `voice disable`
- **THEN** each writes its value and names the file, and the first says what is still missing

#### Scenario: NothingElseInTheFileChanges
- **WHEN** one of these commands writes the file
- **THEN** every other setting, the layout and the permissions of the file are kept

#### Scenario: AnotherConfigurationIsNamed
- **WHEN** the user adds `--profile` or `--config`
- **THEN** that file is changed and no other

#### Scenario: NoConfigurationFile
- **WHEN** there is no configuration file
- **THEN** the command fails, names the command that writes one, and creates nothing

### Requirement: NameASpeechServerFromTheCommandLine

`pi-outpost voice server <url> --model <name>` SHALL ask the server for its models, then set `voice.server`, turn
dictation on, and remove `voice.model`. The key MUST be neither written nor printed.

#### Scenario: ASpeechServerIsNamed
- **GIVEN** a key and a server offering the model
- **WHEN** the user runs the command
- **THEN** the list is asked for with the key, and the file names the server and its model without the key

#### Scenario: AModelTheServerDoesNotHave
- **WHEN** the server's list does not hold the model
- **THEN** the command fails, shows the names offered, and leaves the file unchanged

#### Scenario: TheModelIsNotGiven
- **WHEN** `--model` is left out
- **THEN** the command fails, shows the names offered, and leaves the file unchanged

#### Scenario: TheServerCannotBeAsked
- **WHEN** the server is unreachable, refuses, or gives no list
- **THEN** the settings are written, and the command says they were not checked and why

### Requirement: OfferDictationOnceInstalled

`voice install` SHALL end by asking whether to turn dictation on, naming the file it would change. It MUST NOT change
it unasked, except with `--yes`.

#### Scenario: TheInstallerOffersToTurnItOn
- **GIVEN** a model used with `--in-place` and a configuration naming a speech server
- **WHEN** the installation succeeds and the user agrees
- **THEN** dictation is on with that model, and the question had said the speech server would be replaced

#### Scenario: TheInstallerIsDeclined
- **WHEN** the user declines, or nobody is there to answer
- **THEN** the file is unchanged and the setting to write is printed
