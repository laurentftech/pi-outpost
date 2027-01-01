# Scenario coverage

`release.yml` proves each system's files before anything is published, on every release; the tests named here run in CI on
every pull request. What the workflow did was read in the
[release of 0.94.0](https://github.com/laurentftech/pi-outpost/actions/runs/53149431894): every job passed.

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| ASystemNotYetProvenIsNotPublished | covered | `scripts/native-release.test.mjs`: "a system whose package is missing, or there twice, stops the release", and "TheOthersNeverWaitForIt" for the Intel Mac, whose own publication alone waits for its proof. `native/check.mjs` packs a system's files only after its checks |
| InstalledOnAnotherSupportedSystem | covered | `native/check.mjs`, on Linux x64 and macOS arm64 in the release: InstalledWithScriptsBlocked compares the version printed, TheNativeSandboxIsVerified reads `sandbox doctor` |
| AnUnconfinedBuildStopsTheRelease | covered | `scripts/native-release.test.mjs`: "AnUnconfinedBuildStopsTheRelease, EveryReleaseCarriesThem" (`publish` waits for `native` and `native-confined`, and only Windows may be built where nothing confines). `native/check.mjs` fails when `sandbox doctor` does not say verified: tried with the sandbox library missing, then damaged (#802) |
| TheVersionsMatch | covered | `scripts/native-release.test.mjs`: "TheVersionsMatch", another version stops the release |
| DownloadAndRunWithNothingInstalled | covered | `native/check.mjs` unpacks the archive away from the repository and reads its version and `sandbox doctor`; `native/old-linux.sh` starts it in containers without Node and fetches the page; `release.yml` runs the wire tests on it. Not tried: a macOS archive downloaded by a browser |
| EveryReleaseCarriesThem | covered | `scripts/native-release.test.mjs`: "AnUnconfinedBuildStopsTheRelease, EveryReleaseCarriesThem" (`attach` waits for the build of every system). The release of 0.94.0 carries the four archives |
| ThePlatformIsLegibleFromTheName | covered | `scripts/native-release.test.mjs`: "ThePlatformIsLegibleFromTheName" gives the four names |
