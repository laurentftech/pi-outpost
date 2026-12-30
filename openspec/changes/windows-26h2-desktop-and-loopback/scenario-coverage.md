# Scenario coverage

The real-MXC tests were run on Windows 11 26H2, build 26300.10253, x64, in an interactive session. CI runs neither: hosted
runners have no interactive session for the first, and `confinedLoopbackMxc.test.ts` is not in its list.

| Scenario | Coverage | Evidence |
| --- | --- | --- |
| TheRequestKeepsTheDesktopOutOfReach | covered | `server/test/terminalSandbox.test.ts`: the request's user-interface policy, in every write mode |
| AConfinedProgramCannotDriveTheDesktop | covered | `server/test/confinedPowerShellMxc.test.ts`: the program's own report under real MXC — cursor, windows, no clipboard format read, none written — after the same clipboard calls succeeded outside. It fails when the request allows the clipboard |
| AClosedLoopbackKeepsHostServicesOut | covered | `server/test/confinedLoopbackMxc.test.ts`: a real host service, refused with the loopback closed and reached with it open |
| AnUpdatedWindowsRunsAsyncioWithTheLoopbackClosed | covered | `server/test/confinedLoopbackMxc.test.ts`: a real Python under real MXC; required on 26300.10253 and later revisions |
| HostLoopbackMustBeABoolean | covered | `server/test/config.test.ts`: kept when a boolean, refused with the key's name otherwise |
