# Scenario coverage

`server/test/updateNative.test.ts` runs the command against a model of npm that writes and removes real folders under npm's
rule of one package per command. `native/check.mjs --cli` types it with the real packages and npm 12, from a local registry;
`release.yml` runs that on every system. OpenLore was unavailable: the scenarios were listed with `rg`.

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| SwitchesToTheNativePackage | covered | `native/check.mjs`: typed in the package on Node, which is gone afterwards, and both commands start the program; `server/test/updateNative.test.ts`: the order of the commands, each one printed |
| TheNativeProgramIsTriedFirst | covered | `server/test/updateNative.test.ts`: a failed download and a program that does not start; only the trial ran, the package on Node is still there and the trial's folder is not |
| AFailedSwitchPutsTheNodePackageBack | covered | `native/check.mjs`: another file has the second command's name, npm refuses once pi-outpost is removed, and `pi-outpost` runs again; `server/test/updateNative.test.ts`: also a program that no longer starts, and the version put back |
| TheCommandToTypeIsGivenWhenNothingCouldBePutBack | covered | `server/test/updateNative.test.ts`: every global installation fails, and the last line is the command |
| APackageInUseIsLeftAsItIs | covered | `server/test/updateNative.test.ts`: the removal fails, no other command follows, and the message names the server |
| BothPackagesBecomeTheNativeOne | covered | `server/test/updateNative.test.ts`: both folders before, the newer native one alone after |
| TheNativePackageAloneIsOnlyUpdated | covered | `server/test/updateNative.test.ts`: one command, the ordinary installation |
| CheckSaysWhatTheSwitchWouldDo | covered | `server/test/updateNative.test.ts`: both versions said, no command run |
| NoSwitchWithoutAFittingProgram | covered | `server/test/updateNative.test.ts`: the four cases, each with its reason, no command run |
| APlainUpdateNeverSwitches | covered | `server/test/updateNative.test.ts`: the one command installs `pi-outpost` |
