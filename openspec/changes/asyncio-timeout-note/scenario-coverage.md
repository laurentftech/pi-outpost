# Scenario coverage

`server/test/asyncioTimeoutNote.test.ts` fakes the SDK and runs everywhere. The tests in
`server/test/confinedLoopbackMxc.test.ts` and `e2e/asyncio-note-mxc-win.spec.ts` need MXC on Windows 11
and Python, which no CI runner has. They were run on 2026-12-01 on Windows 11 build 26100 with Python 3.15.2.

| Scenario | Status | Evidence |
| --- | --- | --- |
| ATimedOutPythonCommandNamesAsyncio | covered | `server/test/asyncioTimeoutNote.test.ts`, "ATimedOutPythonCommandNamesAsyncio": both settings, "may", the check, said once; "under the default limit it comes first" for the order. `server/test/confinedLoopbackMxc.test.ts`, "ATimedOutPythonCommandNamesAsyncio, for real": real asyncio under real MXC prints nothing, then the note. `e2e/asyncio-note-mxc-win.spec.ts`: what the agent reads and the user sees |
| OtherTimeoutsDoNotNameAsyncio | covered | `server/test/asyncioTimeoutNote.test.ts`, "OtherTimeoutsDoNotNameAsyncio": each case checks how the command ended, then that there is no note; "a command looks like Python" for which commands count. `server/test/confinedBash.test.ts`, "OtherTimeoutsDoNotNameAsyncio, another runner": a command that counts as Python, its loopback closed either way |
| TheAsyncioCheckTellsTheSandboxApart | covered | `server/test/confinedLoopbackMxc.test.ts`, "MXC itself: under sandbox.allowedHosts": the note's own command, through PowerShell, in both sandboxes |
