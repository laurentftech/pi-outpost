# Spec Delta

## ADDED Requirements

### Requirement: EachSystemIsPublishedOnItsOwnProof

A native package for Linux x64 or macOS on Apple silicon SHALL be built on that system by the release, and SHALL be
published only when its confinement is verified there.

#### Scenario: ASystemNotYetProvenIsNotPublished
- **GIVEN** a system whose native build does not have its confinement verified
- **WHEN** a release is published
- **THEN** no native package for that system is published, and those already supported are held to their own checks

#### Scenario: InstalledOnAnotherSupportedSystem
- **GIVEN** a published native package for the machine's system
- **WHEN** the user installs it with install scripts blocked
- **THEN** `pi-outpost-native --version` prints the version, and `sandbox doctor` reports the confinement as verified

### Requirement: ANativePackageIsProvenBeforeItIsPublished

A release SHALL publish the native package at the version of `pi-outpost`, from a build made on Windows for that
release. A build whose confinement is not verified, or whose version differs, SHALL stop the release before anything is
published.

#### Scenario: AnUnconfinedBuildStopsTheRelease
- **GIVEN** a native build for which `sandbox doctor` does not report the confinement as verified
- **WHEN** the release runs
- **THEN** it fails, and no package is published

#### Scenario: TheVersionsMatch
- **WHEN** a release is published
- **THEN** the native package and `pi-outpost` carry the same version
