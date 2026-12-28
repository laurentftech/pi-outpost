# Spec Delta

## ADDED Requirements

### Requirement: AnIntelMacHasItsOwnPackage

A native package SHALL exist for macOS on Intel. It SHALL confine the agent with Seatbelt, and SHALL do what the packages of
the other systems do.

#### Scenario: InstalledOnAnIntelMac
- **GIVEN** the package for an Intel Mac
- **WHEN** the user installs it with install scripts blocked, or unpacks its archive with no Node installed
- **THEN** `pi-outpost-native --version`, or the archive's `pi-outpost --version`, prints the version, and `sandbox doctor` reports the confinement as verified

#### Scenario: UpdatedOnAnIntelMac
- **GIVEN** the package installed globally on an Intel Mac
- **WHEN** the user runs its `update`
- **THEN** npm installs the newer version of that package, not of `pi-outpost`

### Requirement: TheIntelMacNeverHoldsARelease

A release SHALL publish the other systems without waiting for the Intel Mac's build, whether that build is late, fails, or
finds no machine.

#### Scenario: TheOthersNeverWaitForIt
- **WHEN** the Intel Mac's build is queued or has failed
- **THEN** the other packages and archives are published, and the release notes link no Intel Mac archive

#### Scenario: ItJoinsTheReleaseOnceProven
- **GIVEN** a published release
- **WHEN** the Intel Mac's build passes the same checks as the others
- **THEN** its package is published, its archive is attached with its provenance, and the release notes link it
