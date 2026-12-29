# Scenario coverage

`npm run check:native` installs the real archive on Windows x64: npm 12 with its default policy, from a local registry, any
other address unreachable. The wire tests were run with `PI_OUTPOST_TEST_EXE` on the program it installed, with the
repository's native modules and build folders moved away. CI runs neither yet: `release-native-packages` will.

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| InstalledWithScriptsBlocked | covered | `native/check.mjs`: global install under npm 12, no script approved; the version printed is the package's |
| InstalledFromAnInternalRegistry | covered | `native/check.mjs`: HTTPS goes to a proxy that does not exist, so a file from elsewhere fails the installation |
| AnotherPlatformIsRefused | covered | `native/check.mjs`: npm, told it runs on Linux then on ARM, stops with EBADPLATFORM naming it |
| TheNodeVersionBringsNoNativeProgram | covered | `native/check.mjs` with `--cli`: the native package's folder is absent after installing `pi-outpost`, whose command is then run |
| BothNamesStartIt | covered | `native/check.mjs`: each command prints the version; with `--cli`, after `pi-outpost` is uninstalled |
| TheOtherPackageKeepsTheCommand | covered | `native/check.mjs` with `--cli`: npm stops with EEXIST, and `pi-outpost` still starts the program on Node, read from the command itself. On Windows npm leaves the folder of the refused package: any file in it is listed, and the switch is made over it |
| TheNativeSandboxIsVerified | covered | `native/check.mjs`: `sandbox doctor` from the npm and the Bun installation |
| AWriteOutsideTheRootIsRefusedByTheNativeProgram | covered | `server/test/sandboxRunnerBash.test.mjs`: real PowerShell commands under MXC; the folder beside the root is read back, unchanged. `server/test/childSessionsWire.test.mjs` for a session an extension starts |
| TheTerminalOpensInTheNativePackage | covered | `server/test/terminalWire.test.mjs`: a terminal opens and its output arrives |
| TheBundledSkillsReachTheAgent | covered | `server/test/sandboxSkillRead.test.mjs`: the agent lists and reads the skills beside the program |
| DocumentsAreRenderedOffTheBuildMachine | covered | `server/test/wordToolsWire.test.mjs`: PDF page, Word document and slide, each a picture; `server/test/nativeBuild.test.ts`: the folder compiled from is gone |
| UpgradesAGlobalPackageInstall | covered | `server/test/update.test.ts`: the command printed is the one run, and the version is said |
| RefusesToUpgradeARepositoryCheckout | covered | `server/test/update.test.ts`: refused, naming `git pull`; nothing installed |
| ExplainsThatAnEphemeralRunIsAlreadyCurrent | covered | `server/test/update.test.ts`: said, and nothing installed |
| RefusesToReplaceASelfContainedExecutable | covered | `server/test/update.test.ts`: refused, naming the releases; also for an executable merely near the native package |
| UpgradesANativePackageInstall | covered | `server/test/update.test.ts`: the native package is looked up, printed and installed. `native/check.mjs`: a real update, while a server runs |
