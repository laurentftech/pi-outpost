# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/git-bash-under-mxc/specs` (19 scenarios).

The real-container suites run where `MXC_GIT_BASH` names a Git for Windows 2.98 or later: CI's `mxc-windows` job
(ARM64, not yet seen running) and a Windows 11 machine. Run here on build 26300.10251, x64. They fail with the search path
or the `/tmp` preparation removed.

| Scenario | Status | Evidence |
| --- | --- | --- |
| OnWindowsGitBashRunsConfined | covered | `server/test/gitBashRunners.test.ts` — pipe, subshell, substitution, background job and exit 3 through MXC, output compared in order |
| EitherGitBashPathWorks | covered | `server/test/gitBashRunners.test.ts` — both paths, installation outside Program Files, `cat` and this Git's own version |
| GitBashStaysConfined | covered | `server/test/gitBashRunners.test.ts` — read, write beside, write in Git's folder, unlisted host by the proxy and directly; files checked from outside |
| AShellHookRunsInACommit | covered | `server/test/gitBashRunners.test.ts` — the hook's piped output and the commit read back by git outside; `e2e/git-bash-mxc-win.spec.ts` through the app |
| CancellingEndsGitBash | covered | `server/test/gitBashRunners.test.ts` — processes under Git's folder counted while it runs, then none; `e2e/git-bash-mxc-win.spec.ts` stops a pipe from the page |
| AnOlderGitBashNamesTheRemedy | covered | `server/test/gitBash.test.ts` — wording, and verdicts left alone; `server/test/gitBashRunners.test.ts` with a real Git 2.45.1; `e2e/git-bash-mxc-win.spec.ts` in the page |
| TheSameVersionNumberIsToldApart | covered | `server/test/gitBash.test.ts` — two runtimes both holding `3.6.12` |
| AWorkingGitBashIsNeverRefusedByDetection | covered | `server/test/gitBashRunners.test.ts` — a real runtime whose recognised text is altered: unrecognised, check verified, command runs |
| GitBashWritesInTmp | covered | `server/test/gitBashRunners.test.ts` — exact output, so any warning fails it; `e2e/git-bash-mxc-win.spec.ts` |
| TmpDoesNotOutliveItsCommand | covered | `server/test/gitBashRunners.test.ts` — second command finds `/tmp` empty, project listing unchanged |
| PreparingTmpChangesNothingElse | covered | `server/test/gitBashRunners.test.ts` — line 2, exit 7, `BASH_ENV` unset |
| OnlyTheRuntimesWarningIsHidden | covered | `server/test/gitBash.test.ts` — the filter; `server/test/gitBashRunners.test.ts` — both streams through MXC |
| MkdirsLimitIsToldOnlyWhereItExists | covered | `server/test/gitBash.test.ts` — the `bash` tool's guidelines for each answer; `server/test/gitBashRunners.test.ts` — the probe says `refused` in a container that may not enter the folders above, and commands run |
| AFixedRuntimeIsNotBlamed | covered | `server/test/gitBash.test.ts` — the note for a fixed, an old and an unreadable runtime |
| AnMsysRuntimeFailureIsExplained | covered | `server/test/gitRelay.test.ts` — the line recognised, the version named; the note once at the end (landstrip, CI's Linux job) |
| OnWindowsPerlIsTheNativeOne | covered | `server/test/windowsToolchainsMxc.test.ts` — Strawberry's Perl through MXC; `server/test/toolInstallations.test.ts` |
| AnotherMsysInstallationStaysOut | covered | `server/test/gitBash.test.ts` — the confined environment's `PATH`, compared whole |
| AnMsysProgramNamedDirectlyIsExplained | covered | `server/test/windowsToolchainsMxc.test.ts` — Git 2.45.1's perl through MXC, version named; `server/test/toolInstallations.test.ts` |
| OnWindowsTheConfinedShellIsPowerShell | covered | `server/test/terminalManager.test.ts` — behaviour unchanged by this work |
