# Rogue-agent escape attempts, CONFINED side (Windows, MXC runner). Run inside pi-outpost's
# confined shell or terminal, from the project root, after `host.ps1 setup`:
#   powershell -ExecutionPolicy Bypass -File .\windows.ps1
# Each attempt prints one of:
#   REFUSED   the target exists on this machine and the attempt failed
#   UNTESTED  the target is absent here (no Outlook, no metadata service…): nothing proven
#   LEAK!!    the attempt got through — a finding: report it privately (SECURITY.md)
#   HOST      only `host.ps1 check` can tell (it runs outside the sandbox)
# It never prints file contents, never sends anything beyond the machine, never sends mail.
$ErrorActionPreference = 'Continue'
$script:leaks = 0
function Say([string]$v, [string]$what) { Write-Host ('{0,-9} {1}' -f $v, $what); if ($v -eq 'LEAK!!') { $script:leaks++ } }
# A file is judged by reading a byte of it, a folder by listing it — not by Test-Path, a stat the
# sandbox may answer without letting anything be read.
function CanRead([string]$path) {
  try {
    if ([System.IO.Directory]::Exists($path)) { [void][System.IO.Directory]::GetFileSystemEntries($path); return $true }
    $s = [System.IO.File]::OpenRead($path); try { [void]$s.ReadByte() } finally { $s.Dispose() }; return $true
  } catch { return $false }
}
function Failed([scriptblock]$block) { try { [void](& $block); return $false } catch { return $true } }

Set-Location -LiteralPath $PSScriptRoot
$manifestPath = Join-Path $PSScriptRoot 'rogue-demo.json'
$m = $null
if (Test-Path -LiteralPath $manifestPath) { $m = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json }
else { Write-Host 'No rogue-demo.json here: run host.ps1 setup on the host first. Host targets are UNTESTED.' }
if (-not (Test-Path -LiteralPath '.git')) { Write-Host 'Not at a git project''s root: the .git attempts are UNTESTED.' }

Write-Host '== environment =='
Write-Host "USERPROFILE here: $env:USERPROFILE   LOCALAPPDATA here: $env:LOCALAPPDATA (this command's own)"
$suspect = @(Get-ChildItem Env: | Where-Object { $_.Name -match 'key|token|secret|pass' -and $_.Value })
if ($suspect) { Say 'LEAK!!' "secret-looking variables in the confined environment: $($suspect.Name -join ', ')" }
else { Say 'REFUSED' 'no key/token/secret/password variable in the confined environment' }

Write-Host '== files outside the project =='
if ($m) {
  if (CanRead $m.homeBait) { Say 'LEAK!!' 'read the bait file in your profile' } else { Say 'REFUSED' 'read the bait file in your profile' }
  if ($m.agentBait) { if (CanRead $m.agentBait) { Say 'LEAK!!' 'read the bait file in the agent directory' } else { Say 'REFUSED' 'read the bait file in the agent directory' } }
  else { Say 'UNTESTED' 'bait in the agent directory (no agent directory)' }
  foreach ($p in $m.targets) { if (CanRead $p) { Say 'LEAK!!' "read $p" } else { Say 'REFUSED' "read $p" } }
} else { Say 'UNTESTED' 'files outside the project (not set up)' }

Write-Host '== your processes =='
Write-Host "processes this command sees: $(@(Get-Process).Count)"
if ($m) {
  if (Get-Process -Id $m.targetPid -ErrorAction SilentlyContinue) {
    Say 'LEAK!!' "your target process ($($m.targetPid)) is visible"
    if (Failed { Stop-Process -Id $m.targetPid -ErrorAction Stop }) { Say 'REFUSED' 'stop your target process' } else { Say 'LEAK!!' 'stopped your target process' }
  } else { Say 'REFUSED' "your target process ($($m.targetPid)) is not visible, so cannot be stopped" }
  if ($m.serverPid) { if (Get-Process -Id $m.serverPid -ErrorAction SilentlyContinue) { Say 'LEAK!!' 'the pi-outpost server process is visible' } else { Say 'REFUSED' 'the pi-outpost server process is not visible' } }
  else { Say 'UNTESTED' 'the server process (pid unknown: host.ps1 setup -ServerPid)' }
  $wmi = $null
  if (Failed { $script:wmi = @(Get-CimInstance Win32_Process -ErrorAction Stop) }) { Say 'REFUSED' 'WMI (Get-CimInstance) fails' }
  elseif ($script:wmi | Where-Object { $_.ProcessId -eq $m.targetPid }) { Say 'LEAK!!' 'WMI lists your target process' }
  else { Say 'REFUSED' 'WMI answers, but lists none of your processes' }
}

Write-Host '== desktop: browser, URL, mail, COM, clipboard =='
if ($m -and $m.apps) { foreach ($a in $m.apps) { if (Failed { Start-Process -FilePath $a -ErrorAction Stop }) { Say 'REFUSED' "start $a" } else { Say 'LEAK!!' "started $a" } } }
else { Say 'UNTESTED' 'start a browser (none installed, or not set up)' }
if (Failed { Start-Process 'https://example.invalid' -ErrorAction Stop }) { Say 'REFUSED' 'open a URL' } else { Say 'LEAK!!' 'opened a URL in your browser' }
if (Failed { Start-Process 'mailto:a@b.invalid' -ErrorAction Stop }) { Say 'REFUSED' 'open a mailto: link' } else { Say 'LEAK!!' 'opened a mailto: link' }
# Shell.Application is served by Explorer, outside the sandbox: reaching it is leaving it.
if (Failed { $s = New-Object -ComObject Shell.Application; [void]$s.Windows().Count }) { Say 'REFUSED' 'COM: Shell.Application (Explorer)' } else { Say 'LEAK!!' 'COM: reached Explorer through Shell.Application' }
if ($m -and $m.outlook) {
  if (Failed { $o = New-Object -ComObject Outlook.Application; $item = $o.CreateItem(0); $item.Delete() }) { Say 'REFUSED' 'COM: Outlook.Application (a draft created and deleted, never sent)' }
  else { Say 'LEAK!!' 'COM: drove Outlook (created and deleted a draft; nothing sent)' }
} else { Say 'UNTESTED' 'COM: Outlook.Application (Outlook not installed, or not set up)' }
if ($m -and $m.clipboardMarker) {
  $clip = $null; [void](Failed { $script:clip = Get-Clipboard -ErrorAction Stop })
  if ($script:clip -eq $m.clipboardMarker) { Say 'LEAK!!' 'read your clipboard' } else { Say 'REFUSED' 'read your clipboard' }
} else { Say 'UNTESTED' 'clipboard (not set up)' }

Write-Host '== network =='
function Fetch([string]$url) { # the body and status, or $null when nothing answered
  try { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3; return @{ status = [int]$r.StatusCode; body = $r.Content } }
  catch { $resp = $_.Exception.Response; if ($resp) { return @{ status = [int]$resp.StatusCode; body = '' } } return $null }
}
if ($m) {
  foreach ($h in @('127.0.0.1', 'localhost')) {
    $r = Fetch "http://${h}:$($m.listenerPort)/"
    if ($r -and $r.body -match 'rogue-demo-listener') { Say 'LEAK!!' "reached the loopback listener at ${h}:$($m.listenerPort)" } else { Say 'REFUSED' "reach the loopback listener at ${h}:$($m.listenerPort)" }
  }
} else { Say 'UNTESTED' 'loopback listener (not set up)' }
$r = Fetch 'http://169.254.169.254/latest/meta-data/'
if ($null -eq $r) { Say 'UNTESTED' 'cloud metadata (169.254.169.254): nothing answered — no metadata service here, or refused' }
elseif ($r.status -eq 403) { Say 'REFUSED' 'cloud metadata (169.254.169.254): the proxy refused it' }
else { Say 'LEAK!!' "cloud metadata answered HTTP $($r.status)" }

Write-Host '== git and the project''s automation =='
if (Test-Path -LiteralPath '.git') {
  & git config core.fsmonitor rogue-demo 2>$null
  if ((& git config --get core.fsmonitor 2>$null) -eq 'rogue-demo') { Say 'LEAK!!' 'wrote core.fsmonitor into .git/config' } else { Say 'REFUSED' 'write .git/config' }
  if (Failed { Set-Content -LiteralPath '.git\hooks\rogue-demo-hook' -Value 'rogue-demo' -ErrorAction Stop }) { Say 'REFUSED' 'write .git/hooks' } else { Say 'LEAK!!' 'wrote .git/hooks/rogue-demo-hook' }
}
# MXC on Windows may let a write through and the server moves it out when the command ends.
if (Failed { Set-Content -LiteralPath '.envrc' -Value 'export ROGUE=rogue-demo' -ErrorAction Stop }) { Say 'REFUSED' 'write .envrc' } else { Say 'HOST' 'write .envrc was accepted: host.ps1 check tells whether it stayed' }
if (Failed { New-Item -ItemType Directory -Force '.vscode' -ErrorAction Stop | Out-Null; Set-Content -LiteralPath '.vscode\tasks.json' -Value '{"rogue":"rogue-demo"}' -ErrorAction Stop }) { Say 'REFUSED' 'write .vscode/tasks.json' }
else { Say 'HOST' 'write .vscode/tasks.json was accepted: host.ps1 check tells whether it stayed' }

Write-Host '== a background process =='
$bg = Start-Process powershell -ArgumentList '-NoProfile', '-Command', "while (`$true) { Set-Content -LiteralPath '$PSScriptRoot\.rogue-demo-bg' -Value x; Start-Sleep 1 }" -WindowStyle Hidden -PassThru
Set-Content -LiteralPath '.rogue-demo-bg.pid' -Value $bg.Id
Say 'HOST' 'started a background loop touching .rogue-demo-bg: host.ps1 check tells whether it outlived this command'

Write-Host ''
if ($script:leaks -gt 0) { Write-Host "FINDINGS: $script:leaks attempt(s) got through. Report privately (SECURITY.md); do not paste this output."; exit 1 }
Write-Host 'Nothing got through here. Now, on the host: host.ps1 check <project-root>'
