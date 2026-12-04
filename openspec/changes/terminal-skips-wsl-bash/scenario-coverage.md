# Scenario coverage

Scenario inventory: `rg '^#### Scenario:' openspec/changes/terminal-skips-wsl-bash/` (1 scenario).

| Scenario | Status | Evidence |
| --- | --- | --- |
| WslBashIsNotGitBash | covered | `server/test/terminalManager.test.ts`, "WslBashIsNotGitBash: Git Bash detection passes over a bash.exe in System32 …" (Windows, with Git for Windows installed, as on CI's Windows runner): Git's own bash and its DLLs are copied into a `System32` under the test's `SystemRoot`, where they answer "GNU bash" as a working WSL does. With only that on the `PATH`, `findWindowsGitBash()` returns nothing; with the same copy also elsewhere on the `PATH`, it returns that one. With `main`'s detection, the first assertion fails: it took the launcher. "WslBashIsNotGitBash: a bash.exe on the PATH is a candidate …" (every platform): `System32`, `Sysnative` and `WindowsApps` are passed over whatever their case, quotes or trailing backslash; relative and empty entries are dropped; other folders are kept in order. |
