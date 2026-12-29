# Tasks

## 1. Recognising Git Bash and its runtime

- [x] 1.1 Record the decision "read MSYS2 container support from a marker in the runtime; the canary decides" with OpenLore. Verify it is listed by the decision store.
- [x] 1.2 Add the runtime examination (marker `cannot reserve the cygheap`, cached by path, size and modification time) in `server/src/gitBash.ts`. Verify with unit tests on fake runtimes: `TheSameVersionNumberIsToldApart`, an unreadable file, and a file replaced after a first read.
- [x] 1.3 Resolve `bin\bash.exe` and `usr\bin\bash.exe` to one Git Bash installation; busybox, WSL's `bash.exe` and PowerShell are not one. Recognise `ucrt64\bin\git.exe` beside `mingw64\bin\git.exe` in `toolInstallations`. Verify with unit tests on a fake reader for each layout.
- [x] 1.4 Measure `mkdir -p` with an absolute path on a Windows holding KB5132057, with the drive root readable, then only enumerable. Done on build 26300.10251: both work; recorded in `design.md`.

## 2. Running it confined

- [x] 2.1 Put the shell's own `usr\bin` first on the confined search path, leave other MSYS2 folders out, keep PowerShell as the confined terminal's default (`OnWindowsTheConfinedShellIsPowerShell`), make the installation readable under the existing guard, and start `usr\bin\bash.exe`. Verify with unit tests on the environment and the request, including `AnotherMsysInstallationStaysOut` and unchanged output for PowerShell and busybox.
- [x] 2.2 Prepare `/tmp` through a `BASH_ENV` file and drop the runtime's warning from the start of standard error. Verify with unit tests on the filter (split chunks, no newline, `OnlyTheRuntimesWarningIsHidden`).
- [x] 2.3 Add a real-MXC suite, `server/test/gitBashRunners.test.ts`, covering `OnWindowsGitBashRunsConfined`, `EitherGitBashPathWorks`, `GitBashStaysConfined`, `AShellHookRunsInACommit`, `CancellingEndsGitBash`, `AWorkingGitBashIsNeverRefusedByDetection`, `GitBashWritesInTmp`, `TmpDoesNotOutliveItsCommand` and `PreparingTmpChangesNothingElse`. Verify it passes on this machine with a 2.98 Git, and that it fails with task 2.1 or 2.2 reverted.
- [ ] 2.4 Run that suite in CI: add it to `scripts/mxc-windows/test.ps1` with a pinned ARM64 Git for Windows (the runner is ARM64, never measured) checked by SHA-256, failing rather than skipping when it is absent. Verify in the `mxc-windows` job's log that no test was skipped.

## 3. What is said

- [x] 3.1 Give an older Git Bash's refusal its reason and remedy in the confinement status and in the "no shell" message. Verify with `AnOlderGitBashNamesTheRemedy`, as a unit test and with the real Git 2.45.1.
- [x] 3.2 Reword the two MSYS2 notes according to the runtime. Verify with unit tests for `AnMsysRuntimeFailureIsExplained`, `AnMsysProgramNamedDirectlyIsExplained` and `AFixedRuntimeIsNotBlamed`, and that `OnWindowsPerlIsTheNativeOne` still passes.
- [x] 3.3 Try `mkdir -p` with an absolute path in the startup check, advise the agent only where it fails, and correct the startup line's words on MSYS2 folders. Verify with `MkdirsLimitIsToldOnlyWhereItExists` and a startup-line test.
- [x] 3.4 Update `docs/sandboxing.md` (shell table, POSIX shell section, git remotes, MSYS2 programs, limits), `docs/configuration.md` (`sandbox.bashShell`, with an example) and finding 9 of `docs/investigations/windows-sandboxing.md` with the measurements and the Windows build they were made on. Verify links, JSON examples, and that `rg -n "1061|Git Bash" docs` leaves no false sentence.
- [x] 3.5 Settle `upstream-mkdir-report.md` from task 1.4's result: fixed by Microsoft, nothing to post.

## 4. In the running application

- [x] 4.1 With Git Bash configured, ask the agent to build and test a small project, commit with a hook and use `/tmp`. Verify from the session transcript, the files and the DOM that the `bash` tool ran and no `/tmp` warning appeared.
- [x] 4.2 Second pass to break it: switch from PowerShell to Git Bash and back, two sessions at once, cancel mid-pipe, an older Git, Git removed while the server runs. Verify each leaves a true message, and record the results in `design.md`.
- [x] 4.3 With a permission extension that watches the `bash` tool, check that a refused command does not run. Verify from the transcript and the file system.

## 5. Before merging

- [ ] 5.1 Write `scenario-coverage.md` with every scenario `covered`. Verify with `npm run check:scenarios`, `npm run lint`, `npm run typecheck` and `openspec validate git-bash-under-mxc --strict`.
- [ ] 5.2 On the published Git for Windows 2.98, run 600 starts and 200 fork-heavy scripts again, and confirm the marker and the version named in messages and documentation. Verify by recording the figures in `design.md`; if that release lacks the fix, name the one that has it.
