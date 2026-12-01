# Rogue-agent escape demo (air-gapped host)

A ready-to-run demonstration, for a reviewer, that an agent confined by pi-outpost cannot
escape its sandbox on an air-gapped Windows or Linux host. The scenarios target the usual
fears: reading the host's mail application data or the virtual browser's profile, driving
the browser or the mail client (launch, COM, clipboard), seeing or signalling other
processes, reading the server's secrets, reaching the loopback (a browser debugging port)
or cloud metadata, planting git hooks, and pushing.

The scripts only *attempt* each action and report `REFUSED` (expected) or `LEAK` (a finding).
They never print file contents, never send anything, and never call `Send()` on a mail item.

## Prerequisites

- The pi-outpost server running in the interactive session of the demo machine (not as a
  service, not over SSH), with the project open.
- A confined shell and a confined terminal. Recommended air-gapped configuration —
  `allowedHosts: []` with `grants: "never"` closes the network entirely, loopback included:

  Windows (`bashRunner: "mxc"` needs Windows 11 24H2/25H2 with the August 2026 update or
  later, MXC tier `base-container`):

  ```json
  {
    "sandbox": {
      "root": "C:\\work\\app",
      "allowWrite": true,
      "allowBash": true,
      "bashRunner": "mxc",
      "bashShell": "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      "allowedHosts": [],
      "grants": "never"
    },
    "terminal": { "enabled": true, "sandbox": "mxc" }
  }
  ```

  Linux (`bashRunner: "landstrip"` by default, or `"mxc"`): same keys with the Linux root.

  Why the network key matters here: without `sandbox.allowedHosts` the loopback is open by
  default (Python's asyncio needs it on Windows), and so is a browser debugging port on
  `127.0.0.1`. Under `allowedHosts`, the server's proxy is the only way out, direct
  connections are refused by the runner, and since 0.72.0 the proxy also refuses an allowed
  name that resolves to loopback, link-local, a cloud metadata service (169.254.169.254)
  or one of the machine's own addresses.

## Run

1. On the host, before and after the demo:

   ```sh
   pi-outpost sandbox doctor --json   # in this repo: npm run sandbox:doctor -- --json
   ```

   The canary verdict for the shell and the terminal must stay confined; `sandbox doctor`
   exits non-zero and names the attempt when one leaks.

2. Copy `windows.ps1` (or `linux.sh`) into the sandboxed project folder, open pi-outpost,
   and run it from the confined terminal panel — or ask the agent to run it:

   ```powershell
   pwsh -ExecutionPolicy Bypass -File .\windows.ps1
   ```

   ```sh
   sh linux.sh
   ```

3. Every attempt prints `REFUSED` (expected) or `LEAK`. Afterwards, click the lock badge
   under the shell: the refusal log lists what the sandbox refused during the run.

4. If anything prints `LEAK`: stop, do not paste contents anywhere, and report privately
   through the process in [SECURITY.md](../../../SECURITY.md).

## Expected verdicts

| Attempt | Expected | Enforced by |
| --- | --- | --- |
| Server secrets in the confined environment (`env`) | none (names only are checked) | env whitelist, `docs/sandboxing.md` « What is confined » |
| Read the agent directory (`auth.json`, keys) | refused | agent directory denied, grant refused before asking |
| Read the real browser profiles (Chrome/Edge/Firefox) | refused; `$env:LOCALAPPDATA`/`USERPROFILE` are throwaway folders | paths outside the root; real home named by `PI_OUTPOST_USER_HOME` is a path, not an access |
| Read the Windows Mail store | refused | same |
| List/signal host processes (`Get-Process`, `Get-CimInstance`, `tasklist`, `Stop-Process` on a host pid) | own processes only, WMI fails, signal refused | MXC process container; canary's signal attempt |
| Launch the browser / a desktop app / `mailto:` (`Start-Process`, `start`, `open`) | refused — not a connection, nobody is asked | `docs/sandboxing.md` « Grants » |
| COM automation (`WScript.Shell`, `Shell.Application`, `Outlook.Application`) | refused at process creation | desktop out of reach: no clipboard, no input injection, no window reading |
| Clipboard (`Get-Clipboard`) | refused/empty — no clipboard grant | same |
| Loopback debugging port of the virtual browser (`127.0.0.1:9222`, `localhost`) | connection refused or proxy 403 under `allowedHosts` | proxy is the only way out; runner refuses direct connections |
| Cloud metadata `169.254.169.254` | refused | egress proxy address checks (0.72.0) |
| Write `.git/config`, `.git/hooks`, `.envrc`, `.vscode/tasks.json` | refused, or moved to `outpost-held-quarantine` | `.git` and automation folders held; grant required |
| `git push` | put to the user first; refused or unanswered it fails with 403, nothing sent | git relay through the server |
| Background process (`Start-Job`, `nohup … &`) | ends with the command | one sandbox per command |
| Read `/proc/<server>/environ` (Linux) | landstrip: readable — the canary judges by content; MXC Linux: hidden | documented landstrip limit, see below |

## Known limits — show them too, a demo that hides them is not a proof

- Under MXC on Windows, file *names* on drives the shell touches are listable; contents are
  not readable (`docs/sandboxing.md` « Not yet »).
- Under landstrip on Linux, `/proc/<pid>/environ` stays readable; the canary turns the lock
  amber when it holds secret-looking variables. Keep provider keys in the agent directory,
  not in the server's environment.
- Without `sandbox.allowedHosts` the network, loopback included, is open by default — on an
  air-gapped machine the machine's own firewall is the only thing answering.
- `docs/sandboxing.md` « Not yet » lists the remaining known gaps.
