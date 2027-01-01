# Scenario coverage

`native/check.mjs` was run on an Intel iMac (macOS 26, x64). GitHub's Intel machine runs it at each release.

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| InstalledOnAnIntelMac | covered | `native/check.mjs`: global install under npm 12 with no script approved, and the archive unpacked with no Node on the `PATH`; each prints the version, and `sandbox doctor` must say the confinement is verified |
| UpdatedOnAnIntelMac | covered | `native/check.mjs`: a real `update` while a server runs, the package installed read back. `server/test/update.test.ts`: every native package is recognised by its folder |
| TheOthersNeverWaitForIt | covered | `scripts/native-release.test.mjs`: the needs of every job of `release.yml`, followed to their end; the plan of the others without it. `scripts/release-notes.test.mjs`: no link before it is attached |
| ItJoinsTheReleaseOnceProven | covered | `scripts/native-release.test.mjs`: `publish-intel` needs the proven build and the release, and publishes that build's files; `scripts/release-notes.test.mjs`: the row added, once. The attachment itself is GitHub's, seen at the first release |
