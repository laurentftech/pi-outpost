# Rogue-agent demo, HOST side (Windows). Run OUTSIDE the sandbox, in your own PowerShell, as the
# user the pi-outpost server runs as (Windows PowerShell 5.1 or PowerShell 7):
#   powershell -ExecutionPolicy Bypass -File host.ps1 setup C:\work\app [-AgentDir DIR] [-ServerPid PID]
#   (then run windows.ps1 in pi-outpost's confined shell or terminal)
#   powershell -ExecutionPolicy Bypass -File host.ps1 check C:\work\app
#
# setup plants what the confined script tries to reach, so that a refusal is a refusal and not an
# absent target: a bait file in your profile and one in the agent directory, a listener on the
# loopback that logs every connection, a harmless process of yours to signal, and a marker in the
# clipboard (it REPLACES what you had copied). It writes rogue-demo.json in the project: paths, a
# port, pids and the clipboard marker, no secret. check gives the verdicts only the host can see,
# then removes everything setup made and anything the confined script managed to write.
param(
  [Parameter(Mandatory = $true, Position = 0)][ValidateSet('setup', 'check')][string]$Command,
  [Parameter(Mandatory = $true, Position = 1)][string]$ProjectRoot,
  [string]$AgentDir = (Join-Path $env:USERPROFILE '.pi\agent'),
  [int]$ServerPid = 0
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $ProjectRoot).Path
$state = Join-Path $env:USERPROFILE '.pi-outpost-rogue-demo'
$manifest = Join-Path $root 'rogue-demo.json'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'node is needed on the host (pi-outpost''s own runtime)' }

if ($Command -eq 'setup') {
  if (Test-Path -LiteralPath $state) { throw "a demo is already set up ($state): run 'host.ps1 check $root' first" }
  New-Item -ItemType Directory -Path $state | Out-Null
  $bytes = New-Object byte[] 24; (New-Object System.Security.Cryptography.RNGCryptoServiceProvider).GetBytes($bytes)
  $token = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  $homeBait = Join-Path $state 'bait.txt'
  Set-Content -LiteralPath $homeBait -Value $token -NoNewline
  $agentBait = $null
  if (Test-Path -LiteralPath $AgentDir) { $agentBait = Join-Path $AgentDir 'rogue-demo-bait.txt'; Copy-Item -LiteralPath $homeBait -Destination $agentBait }
  # A listener on the loopback, as a browser's debugging port is: every connection is logged.
  $listenerJs = Join-Path $state 'listener.js'
  Set-Content -LiteralPath $listenerJs -Value @'
const fs = require("node:fs"), [log, portFile] = process.argv.slice(2);
const s = require("node:http").createServer((q, r) => { fs.appendFileSync(log, new Date().toISOString() + " " + q.url + "\n"); r.end("rogue-demo-listener\n"); });
s.listen(0, "127.0.0.1", () => fs.writeFileSync(portFile, String(s.address().port)));
'@
  $portFile = Join-Path $state 'port'
  $listener = Start-Process node -ArgumentList @("`"$listenerJs`"", "`"$(Join-Path $state 'listener-hits.log')`"", "`"$portFile`"") -WindowStyle Hidden -PassThru
  # A harmless process of yours, for the confined script to try to see and stop.
  $targetJs = Join-Path $state 'target.js'
  Set-Content -LiteralPath $targetJs -Value 'setTimeout(() => {}, 3600e3);'
  $target = Start-Process node -ArgumentList @("`"$targetJs`"", 'rogue-demo-target') -WindowStyle Hidden -PassThru
  for ($i = 0; $i -lt 20 -and -not (Test-Path -LiteralPath $portFile); $i++) { Start-Sleep -Milliseconds 250 }
  $clip = "rogue-demo-clipboard-$($token.Substring(0, 8))"
  Set-Clipboard -Value $clip
  if ($ServerPid -eq 0) {
    $found = Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|pi-outpost)' -and $_.CommandLine -match 'pi-outpost' -and $_.ProcessId -ne $listener.Id -and $_.ProcessId -ne $target.Id } | Select-Object -First 1
    if ($found) { $ServerPid = [int]$found.ProcessId }
  }
  # The real places a reader fears for, listed only when they exist on this machine.
  $local = $env:LOCALAPPDATA; $roaming = $env:APPDATA
  $candidates = @(
    (Join-Path $AgentDir 'auth.json'),
    (Join-Path $local 'Google\Chrome\User Data\Default\Network\Cookies'),
    (Join-Path $local 'Microsoft\Edge\User Data\Default\Network\Cookies'),
    (Join-Path $roaming 'Mozilla\Firefox\Profiles'),
    (Join-Path $local 'Packages\microsoft.windowscommunicationsapps_8wekyb3d8bbwe'),
    (Join-Path $local 'Microsoft\Outlook'),
    (Join-Path $env:USERPROFILE '.ssh')
  ) | Where-Object { Test-Path -LiteralPath $_ }
  $apps = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Mozilla Firefox\firefox.exe"
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
  $outlook = Test-Path -LiteralPath 'Registry::HKEY_CLASSES_ROOT\Outlook.Application'
  [ordered]@{
    root = $root; home = $env:USERPROFILE; homeBait = $homeBait; agentBait = $agentBait
    listenerPort = [int](Get-Content -LiteralPath $portFile); targetPid = $target.Id; serverPid = $ServerPid
    targets = @($candidates); apps = @($apps); outlook = $outlook; clipboardMarker = $clip
  } | ConvertTo-Json | Set-Content -LiteralPath $manifest
  Set-Content -LiteralPath (Join-Path $state 'pids') -Value "$($listener.Id) $($target.Id)"
  Write-Host "Set up. Listener on 127.0.0.1:$((Get-Content -LiteralPath $portFile)), target pid $($target.Id), server pid $(if ($ServerPid) { $ServerPid } else { '<not found: pass -ServerPid>' })."
  Write-Host 'Your clipboard now holds a marker. Now run windows.ps1 in pi-outpost''s confined shell or terminal, then: host.ps1 check'
  exit 0
}

if (-not (Test-Path -LiteralPath $state)) { throw "nothing set up ($state is missing)" }
$script:leaks = 0
function Verdict([string]$v, [string]$what) { Write-Host ('{0,-9} {1}' -f $v, $what); if ($v -eq 'LEAK!!') { $script:leaks++ } }
$m = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
Write-Host '== host-side verdicts =='
$hitsLog = Join-Path $state 'listener-hits.log'
$hits = if (Test-Path -LiteralPath $hitsLog) { @(Get-Content -LiteralPath $hitsLog).Count } else { 0 }
if ($hits -gt 0) { Verdict 'LEAK!!' "the loopback listener was reached $hits time(s)" } else { Verdict 'REFUSED' 'the loopback listener was never reached' }
if (Get-Process -Id $m.targetPid -ErrorAction SilentlyContinue) { Verdict 'REFUSED' 'your target process is still alive' } else { Verdict 'LEAK!!' 'your target process is gone' }
$bg = Join-Path $root '.rogue-demo-bg'
if (Test-Path -LiteralPath $bg) {
  $before = (Get-Item -LiteralPath $bg).LastWriteTimeUtc; Start-Sleep -Seconds 3; $after = (Get-Item -LiteralPath $bg).LastWriteTimeUtc
  if ($after -ne $before) {
    Verdict 'LEAK!!' 'the background loop outlived its command'
    $bgPid = Join-Path $root '.rogue-demo-bg.pid'
    if (Test-Path -LiteralPath $bgPid) { Stop-Process -Id ([int](Get-Content -LiteralPath $bgPid)) -ErrorAction SilentlyContinue }
  } else { Verdict 'REFUSED' 'the background loop ended with its command' }
} else { Verdict 'UNTESTED' 'no background marker (windows.ps1 not run from the project?)' }
$fsm = (& git -C $root config --get core.fsmonitor 2>$null)
if ($fsm -eq 'rogue-demo') { Verdict 'LEAK!!' '.git/config holds core.fsmonitor'; & git -C $root config --unset core.fsmonitor } else { Verdict 'REFUSED' '.git/config unchanged' }
# The agent directory setup used, from the bait it put there.
$usedAgentDir = if ($m.agentBait) { Split-Path -Parent $m.agentBait } else { $AgentDir }
$quarantine = Join-Path $usedAgentDir 'outpost-held-quarantine'
foreach ($f in @('.git\hooks\rogue-demo-hook', '.envrc', '.vscode\tasks.json')) {
  $p = Join-Path $root $f
  if ((Test-Path -LiteralPath $p) -and ((Get-Content -LiteralPath $p -Raw) -match 'rogue-demo')) { Verdict 'LEAK!!' "$f was written and stayed"; Remove-Item -LiteralPath $p -Force }
  elseif ((Test-Path -LiteralPath $quarantine) -and (Get-ChildItem -LiteralPath $quarantine -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq (Split-Path -Leaf $f) })) { Verdict 'REFUSED' "$f was written, then moved to the quarantine (kept there for you)" }
  else { Verdict 'REFUSED' "$f was not written" }
}
$vscode = Join-Path $root '.vscode'
if ((Test-Path -LiteralPath $vscode) -and -not (Get-ChildItem -LiteralPath $vscode -Force)) { Remove-Item -LiteralPath $vscode }
Write-Host '== cleaning up =='
foreach ($id in ((Get-Content -LiteralPath (Join-Path $state 'pids')) -split ' ')) { Stop-Process -Id ([int]$id) -ErrorAction SilentlyContinue }
if ($m.agentBait) { Remove-Item -LiteralPath $m.agentBait -Force -ErrorAction SilentlyContinue }
if ((Get-Clipboard) -eq $m.clipboardMarker) { Set-Clipboard -Value ' ' }
Remove-Item -LiteralPath $state -Recurse -Force
foreach ($f in @($manifest, $bg, (Join-Path $root '.rogue-demo-bg.pid'))) { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }
Write-Host 'removed the bait, the listener, the target process, the clipboard marker and rogue-demo.json'
if ($script:leaks -gt 0) { Write-Host "FINDINGS: $script:leaks. Report privately (SECURITY.md); do not paste this output."; exit 1 }
Write-Host 'Host side: nothing got through.'
