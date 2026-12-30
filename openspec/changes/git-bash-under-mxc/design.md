# Design

## Context

See proposal.md for the motivation and the measurements. What constrains the approach:

- `confinedEnvironment` drops every search-path folder holding `msys-2.0.dll` (`withoutMsysFolders`). This also serves
  PowerShell users: Git's `perl` must not shadow a native one (`OnWindowsPerlIsTheNativeOne`).
- `mxcTerminalConfig` makes the shell's own folder readable, and `toolInstallations` recognises a Git installation by
  `mingw64\bin\git.exe`. Git 2.98 has `ucrt64\bin\git.exe` instead.
- MXC sets `TEMP` to `<LOCALAPPDATA>\Packages\sandbox.{…}\AC\Temp`, with an identifier unknown before the launch. The
  runtime maps `/tmp` to it, and the folder did not exist in the runs measured. `TMPDIR` names the private temporary directory.
- The startup canary runs the configured shell under the real policy. It passed with the snapshot and failed with
  2.45.1, but only said `the canary did not report "beside-root"`.

## Goals / Non-Goals

**Goals:**

- One rule decides whether a shell may run: the canary. Detection only chooses words and paths.
- Nothing changes for a PowerShell or busybox shell, or for another runner.

**Non-Goals:**

- Git Bash as the default shell, or chosen automatically when installed.
- Git Bash in the confined terminal: its pseudo-terminal was not measured.
- Git Bash under landstrip on Windows, and WSL's `bash.exe`.
- Working around `mkdir -p` in pi-outpost.

## Decisions

### 1. Capability is a marker in the runtime, not a version

`msys-2.0.dll` reports `3.6.12-<commit>`. The commit cannot be ordered, and 3.6.12 covers runtimes with no fix, the
first fix and both. The second fix (git-for-windows/msys2-runtime#155), which ends about 1 % of starts crashing, adds
the text `cannot reserve the cygheap`. It is absent from 2.45.1 and present in the snapshot. The runtime is read once
per file, keyed by path, size and modification time, so that updating Git is seen.

*Alternatives:* comparing versions (cannot tell them apart); a list of known commits (stale at each release); running
`git --version` (says nothing about the runtime of a standalone MSYS2).

### 2. The canary decides, the marker explains

The canary runs whatever the marker says. If the marker's text changes upstream, a working Git Bash still runs; only the
wording of a failure could be wrong. When the canary fails and the marker is absent, the reason becomes: this Git
Bash's runtime cannot run in the sandbox, install Git for Windows 2.98 or later, or use PowerShell.

*Alternative:* refusing on the marker alone. It would block a working shell the day the text changes.

### 3. Search path: only the chosen shell's own `usr\bin`

When the shell is Git Bash, its `usr\bin` goes first, as in Git Bash itself, where `find` and `sort` are not Windows'
own. Other MSYS2 folders stay out: programs from two MSYS2 runtimes should not be mixed. For any other shell the
rule is unchanged, even with a fixed runtime.

*Alternative:* keeping every folder whose runtime is fixed. Git's `perl` and `find` would then shadow native ones for
PowerShell users who asked for nothing.

### 4. The launcher is resolved to the real bash, and the installation is readable

`Git\bin\bash.exe` only starts `Git\usr\bin\bash.exe`. pi-outpost starts the latter directly and makes the
installation's folder readable, never writable, under the guard `toolInstallations` already applies (never the home
directory, the agent directory or the configuration). Without the installation, `/etc/fstab` is unreadable and paths
become `/cygdrive/c/…`. Git is recognised by `ucrt64\bin\git.exe` as well as `mingw64\bin\git.exe`.

### 5. `/tmp` is prepared by a `BASH_ENV` file

A small file in the command's private directory, named by `BASH_ENV`, unsets that variable and creates the folder
`/tmp` maps to, with a relative `mkdir -p` from `TMPDIR`. Measured: `/tmp` and `mktemp /tmp/…` work, and exit code, `$0`
and line numbers are unchanged, for about 0.1 s on some runs. `BASH_ENV` from the server's environment is not passed on
today, and stays out.

*Alternatives measured:* mounting another folder on `/tmp` (`Operation not permitted`); starting through `cmd`, which
would create the folder before bash (quoting breaks); creating it from the server (identifier unknown).
Prepending lines to the script would shift the line numbers in errors.

The runtime writes `could not find /tmp, please create!` before any file is read. That line is removed from standard
error only, where the SDK already gives a separate stream, and only if it comes before anything else there. Standard
output is never filtered.

### 6. `mkdir -p` is told where it fails, not patched

GNU `mkdir -p` enters each parent folder, and an MXC older than November 2026's Windows update refuses to enter a
read-only one (microsoft/mxc#1467; see `upstream-mkdir-report.md`). Measured on 2026-12-29, same machine, same Git:

| Windows build | `mkdir -p` with an absolute path, under pi-outpost's policy |
|---|---|
| 26100.9711 | fails on `/c` |
| 26300.9711 | same refusal, measured with the drive readable |
| 26300.10251 | works, drive root readable or only enumerable |

The startup check tries it once, and the agent is advised only where it fails. Rejected: comparing build numbers, which
needs the revision and a list per Windows version; always giving the advice, which costs context for a fixed defect.

### 7. A shell removed while the server runs is named

Found by the break-it pass: MXC answered `CreateProcessW failed with error code 2`, naming no file. Under MXC on Windows a command
now checks that its shell is still there and says which one is gone. This holds for any shell, PowerShell included.

## Measured in the running application

2026-12-30, Windows 11 build 26300.10251, x64, Git snapshot `2.98.0-rc2.windows.1-8-gbc7d710cfd`, MXC itself, scripted
model (`e2e/git-bash-mxc-win.spec.ts`):

| Tried | Result |
|---|---|
| Test a small project, `/tmp`, commit past a `#!/bin/sh` hook | `bash` ran; commit made after the grant; no `/tmp` warning in the page or the session file |
| An extension blocking a `bash` command | the command did not run, the next one did |
| PowerShell, then Git Bash, then PowerShell, one project | each start offers its own shell and runs |
| Two sessions in two servers, one stopped in the middle of a pipe | the stopped one writes nothing more; the other finishes |
| Git removed under the server, then put back | the error names the missing shell; works again once back |
| Git 2.45.1 | nothing runs; the page and the agent read which version to install |

Not tried: a real model choosing its own commands.

## The release candidate, measured

2026-12-30, Windows 11 build 26300.10253, x64, `wxc-exec.exe` 1.3.0, `bash.exe` started by PowerShell inside the container.
rc1 has the first runtime fix only; the snapshot of 2026-12-17 has both. rc0 was not measured, and rc2 is a tag without a
published build.

| | 2.98.0-rc1 | snapshot |
|---|---|---|
| Starts | 594/600, the others `0xC0000142` | 200/200 |
| Scripts of 10 substitutions with a pipe of 4 | 199/200, the other `0xC0000142` | 66/66 |

`server/test/gitBashRunners.test.ts` passes on rc1 but for the two tests that need the second fix's marker. So rc1 is named
as usable, not as the version to install. Nothing refuses it: the check at startup decides.

## Risks / Trade-offs

- [2.98.0 is released without the second fix, or under another number] → the text naming 2.98 is confirmed against the
  published release before merging (task 5.2).
- [CI's Windows runner has an older Git, so real tests would be skipped and prove nothing] → the job fetches a pinned
  Git for Windows, checked by SHA-256, and fails if it is missing.
- [That runner is Windows 11 on ARM64; every measurement here is x64] → the ARM64 build is measured there first (task 2.4).
  If it does not run, the documentation limits support to x64 and the real suite stays a maintainer's check.
- [A crash at start on some runs] → 600 starts showed none; the series is run again on the released version.
- [Windows 11 25H2, used by the target users, not measured] → the documentation says which build was.
- [`usr\bin` holds MSYS2's `ssh` and `gpg`] → same container, same policy: they open nothing new. Signing keeps using
  the existing relay.

## Migration Plan

Opt-in through `sandbox.bashShell`; no existing configuration changes meaning. To go back, name `powershell.exe`.
