# Spec Delta

## MODIFIED Requirements

### Requirement: ExecutablesAreAttachedToEveryRelease

Every published release SHALL carry an archive for each supported platform, named after it. The archive SHALL hold, in
one folder, the precompiled program built for that platform with every file it needs beside it. Unpacked on a machine
with no runtime installed, the program SHALL do what the npm package does, confinement included. The release page is a
complete answer for an operator running a downloaded program, which is what the update path points them at.

#### Scenario: DownloadAndRunWithNothingInstalled
- **GIVEN** a machine with no Node runtime and no pi-outpost installation
- **WHEN** the operator unpacks the archive for their platform from a release and runs the program in it
- **THEN** the server starts and serves the web interface, and `sandbox doctor` reports the confinement as verified where the system can confine

#### Scenario: EveryReleaseCarriesThem
- **WHEN** a release is published
- **THEN** it carries one archive per supported platform, and a release missing them is a failed release rather than a quiet omission

#### Scenario: ThePlatformIsLegibleFromTheName
- **WHEN** an operator looks at a release's files
- **THEN** each archive's name states the operating system and architecture it is for
