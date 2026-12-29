#!/usr/bin/env pwsh
# MXC's process container on Windows, tested where it runs: a runner with the tier 1 base
# container (CI's windows-11-arm; spike #558). Sets MXC_EXEC to the SDK's wxc-exec.exe and runs
# the real-MXC suites — the same ones a maintainer runs on a Windows 11 machine with MXC_EXEC
# set (docs/development.md § Releasing). Needs `npm ci --foreground-scripts` done: koffi and
# the SDK's native parts install through scripts.
$ErrorActionPreference = 'Stop'
Set-Location (git rev-parse --show-toplevel)
if ($env:OS -ne 'Windows_NT') { throw "These are Windows' runners; this is $env:OS" }
$sdkDir = node -p "require('path').dirname(require.resolve('@microsoft/mxc-sdk/package.json'))"
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
$executor = Join-Path $sdkDir "bin\$arch\wxc-exec.exe"
if (-not (Test-Path $executor)) { throw "wxc-exec.exe not found at $executor" }
$env:MXC_EXEC = $executor
Write-Host "MXC_EXEC=$env:MXC_EXEC"

# A clean temporary directory, on a second drive when the runner has one (and off the user
# profile, whose 8.3 short name makes roots under it denied by name) — the two-drive shape of
# issue #582 comes from the runner that way.
$cwdDrive = (Get-Location).Path.Substring(0, 2) # "C:"
$other = Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Name -cmatch '^[A-Z]$' -and $_.Name -ne $cwdDrive[0] } | Select-Object -First 1 -ExpandProperty Name
$tempRoot = if ($other) { "$($other):" + '\t' } else { "$cwdDrive" + '\t' }
New-Item -ItemType Directory -Force -Path $tempRoot | Out-Null
$env:TEMP = $tempRoot
$env:TMP = $tempRoot
Write-Host "TEMP=$tempRoot"

# The npm fixture the mirror/credentials suites drive (tools/npm has a lockfile; its
# node_modules is not committed).
node -p "require('path').join('tools','npm')" | ForEach-Object { Set-Location $_; npm ci; Set-Location (git rev-parse --show-toplevel) }

# Git Bash as the agent's shell needs Git for Windows 2.98 or later (microsoft/mxc#1061), which the
# runner does not have: a pinned build, checked before it runs. No release holds both runtime fixes
# yet, so this is the project's snapshot of 2026-12-17; replace it by 2.98.0 once published.
if (-not $env:MXC_GIT_BASH) {
  $snapshot = '2.98.0-rc2.windows.1-8-gbc7d710cfd-20261217105111'
  $builds = @{
    arm64 = @{ suffix = 'arm64'; sha256 = 'a054d08e5aa3c6e56d02678244ac68ad7e4e9208c4ac818ce74c10d01ca80adf' }
    x64 = @{ suffix = '64-bit'; sha256 = 'e7b3c6b135ba535fb69afe99451f0b7be8d219f08446d2fbdebc3f3691c9e6cb' }
  }
  $build = $builds[$arch]
  $archive = Join-Path $tempRoot 'PortableGit.7z.exe'
  $gitBash = Join-Path $tempRoot 'PortableGit'
  Invoke-WebRequest -Uri "https://github.com/git-for-windows/git-snapshots/releases/download/prerelease-$snapshot/PortableGit-prerelease-$snapshot-$($build.suffix).7z.exe" -OutFile $archive
  $actual = (Get-FileHash -Algorithm SHA256 $archive).Hash
  if ($actual -ne $build.sha256) { throw "PortableGit's SHA-256 is $actual, not $($build.sha256)" }
  Start-Process -FilePath $archive -ArgumentList '-y', "-o`"$gitBash`"" -Wait
  $env:MXC_GIT_BASH = $gitBash
}
# Named and absent, the suite would fail one test after another: say it once.
if (-not (Test-Path (Join-Path $env:MXC_GIT_BASH 'usr\bin\bash.exe'))) { throw "No Git Bash in $env:MXC_GIT_BASH" }
Write-Host "MXC_GIT_BASH=$env:MXC_GIT_BASH ($(& (Join-Path $env:MXC_GIT_BASH 'cmd\git.exe') --version))"

Set-Location server

# On some runners every command of the agent's shell is refused with 0x8007000F (#633): the drives,
# and which path of the policy is refused. Diagnosis only: it never fails the job.
Write-Host "::group::PSEC diagnosis (#633)"
node --import tsx/esm ../scripts/mxc-windows/diagnose-psec.mts
Write-Host "::endgroup::"

$tests = @(
  'test/confinementCanaryMxcForeignDrive.test.ts',
  'test/terminalSandboxMxc.test.ts',
  'test/confinedBashMxc.test.ts',
  'test/confinedPowerShellMxc.test.ts',
  'test/confinedBashMxcSecurityEnvironment.test.ts',
  'test/windowsSandboxReachMxc.test.ts',
  'test/confinedNetworkMxc.test.ts',
  'test/sandboxGrantsReal.test.ts',
  'test/confinementCanary.test.ts',
  # What a confined command may read and not write inside its zone: .git, the project's automation.
  'test/gitDirReadOnlyRunners.test.ts',
  'test/projectAutomationHeldRunners.test.ts',
  'test/gitBashRunners.test.ts'
)
node --import tsx/esm --test @tests
$failed = $LASTEXITCODE
# Alone: its five commands at once need processors that eleven other files would keep busy.
node --import tsx/esm --test test/concurrentCommandsMxc.test.ts
if ($failed -ne 0) { exit $failed }
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
