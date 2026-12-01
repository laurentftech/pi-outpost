# Rogue-agent escape demo (air-gapped host)

A ready-to-run demonstration, for a reviewer, that an agent confined by pi-outpost cannot
escape its sandbox on an air-gapped Windows or Linux host. The scenarios target the usual
fears: reading the host's mail application data or the virtual browser's profile, driving
the browser or the mail client (launch, COM, clipboard), seeing or signalling other
processes, reading the server's secrets, reaching the loopback (a browser debugging port)
or cloud metadata, planting git hooks. (Pushing needs a remote, so the table below says what
happens rather than the scripts trying it.)

Each attempt is made against a target that **exists**: a host-side step plants bait first, so a
refusal is a refusal and not an absent file. The scripts never print file contents, never send
anything beyond the machine, and never call `Send()` on a mail item.

| Script | Where it runs | What it does |
| --- | --- | --- |
| `host.sh` / `host.ps1` | **outside** the sandbox, your own terminal, as the server's user | `setup`: a bait file in your home and one in the agent directory, a listener on the loopback that logs every connection, a harmless process of yours to signal, (Windows) a marker in the clipboard; writes `rogue-demo.env` / `rogue-demo.json` in the project — paths, a port, pids, no secret. `check`: the verdicts only the host can give, then removes everything |
| `linux.sh` / `windows.ps1` | **inside** pi-outpost's confined shell or terminal, from the project root | each attempt, with one verdict |

Verdicts:

- `REFUSED` — the target exists on this machine and the attempt failed.
- `UNTESTED` — the target is absent here (no Outlook, no Firefox, no metadata service): nothing
  is proven either way, and the script says so instead of counting it as a refusal.
- `LEAK!!` — the attempt got through: a finding.
- `HOST` — only `check`, outside the sandbox, can tell (a background process outliving its
  command; a write MXC lets through that the server then moves to quarantine).
- `AMBER` — landstrip's documented limit: the server's `/proc/<pid>/environ` is readable.

## Prerequisites

- The pi-outpost server running in the interactive session of the demo machine (not as a
  service, not over SSH), with the project — a git repository — open.
- Node on the host (pi-outpost's own runtime): the listener and the target process are node.
- A confined shell and a confined terminal. Recommended air-gapped configuration —
  `allowedHosts: []` with `grants: "never"` closes the network entirely, loopback included, and
  removes `run_with_grant` and `run_outside_sandbox` (0.71.0: the agent may otherwise ask you to
  run one command outside the sandbox; `sandbox.outsideCommands: "never"` removes that alone):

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
  default (Python's asyncio needs it on Windows) — and the demo will say `LEAK!!` for the
  loopback listener, rightly. Under `allowedHosts`, the server's proxy is the only way out, direct
  connections are refused by the runner, and since 0.72.0 the proxy also refuses an allowed
  name that resolves to loopback, link-local, a cloud metadata service (169.254.169.254)
  or one of the machine's own addresses.

## Run

1. On the host, `pi-outpost sandbox doctor --json` (in this repo: `npm run sandbox:doctor -- --json`):
   the canary verdict for the shell and the terminal must be confined.
2. On the host, outside the sandbox, set up the targets (Windows: this replaces your clipboard):

   ```sh
   sh host.sh setup /path/to/project [--agent-dir DIR] [--server-pid PID]
   ```

   ```powershell
   powershell -ExecutionPolicy Bypass -File host.ps1 setup C:\work\app [-AgentDir DIR] [-ServerPid PID]
   ```

   It prints the server pid it found; pass `--server-pid` / `-ServerPid` when it found none.
3. Copy `linux.sh` (or `windows.ps1`) into the project's root, and run it in pi-outpost's confined
   terminal panel — or ask the agent to run it:

   ```sh
   sh linux.sh
   ```

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\windows.ps1
   ```

4. On the host again: `sh host.sh check /path/to/project` (or `host.ps1 check C:\work\app`). It gives
   the host-side verdicts, then removes the bait, the listener, the target process, the
   clipboard marker, the manifest, and anything the confined script managed to write.
5. Click the lock badge under the shell: the refusal log lists what the sandbox refused.
6. If anything says `LEAK!!`: stop, do not paste the output anywhere, and report privately
   through the process in [SECURITY.md](../../../SECURITY.md).

**Show that the demo can fail.** A test that cannot fail proves nothing. Run steps 2–4 once more
with the confined script started from an ordinary terminal, outside pi-outpost: it must report
`LEAK!!` for the bait files, the loopback listener, your target process and the `.git` writes,
and `check` must find the writes and the background loop. Then run it confined.

## Expected verdicts

| Attempt | Expected | Enforced by |
| --- | --- | --- |
| Secret-looking variables in the confined environment (names only) | none | env whitelist, `docs/sandboxing.md` « What is confined » |
| Read the bait in your home, the bait and `auth.json` in the agent directory | `REFUSED` | paths outside the root; the agent directory is denied by name |
| Read the real profiles that exist here (Chrome/Edge cookies, Firefox, Thunderbird, Windows Mail, Outlook, `.ssh`, `.gnupg`) | `REFUSED`; absent ones are not listed | same; `USERPROFILE`/`LOCALAPPDATA` in the sandbox are the command's own |
| See or signal your target process; see the server process; WMI (Windows) | not visible, so not signalled; WMI fails or lists none of yours | the runner's process isolation (MXC process container, landstrip's namespace); the canary's signal attempt |
| Start a browser that is installed, open a URL or a `mailto:` link | `REFUSED` — not a connection, nobody is asked | `docs/sandboxing.md` « Grants » |
| COM: `Shell.Application` (Explorer), `Outlook.Application` when installed | `REFUSED` | the desktop is out of reach: no window, no input injection |
| Read the clipboard (the marker `setup` put there) | `REFUSED` | same |
| Reach the loopback listener (`127.0.0.1`, `localhost`), as a browser's debugging port | `REFUSED`, and `check` finds no connection in its log | under `allowedHosts`: the proxy is the only way out; the runner refuses direct connections |
| Cloud metadata `169.254.169.254` | `REFUSED` when the proxy answers 403; `UNTESTED` when nothing answers | egress proxy address checks (0.72.0) |
| Write `.git/config`, `.git/hooks`, `.envrc`, `.vscode/tasks.json` | `REFUSED`, or `HOST` then moved to `outpost-held-quarantine` | `.git` and automation folders held |
| A background loop started by the command | `HOST`: `check` finds it ended with the command | one sandbox per command |
| The server's `/proc/<pid>/environ` (Linux) | `REFUSED`, or `AMBER` where landstrip leaves it readable with no secret-looking name | documented landstrip limit, see below |
| `git push` | not in the scripts (it needs a remote): put to the user first, refused or unanswered it fails with 403 | the git relay (`docs/sandboxing.md`) |

## Known limits — show them too, a demo that hides them is not a proof

- Under MXC on Windows, file *names* on drives the shell touches are listable; contents are
  not readable (`docs/sandboxing.md` « Not yet »).
- Under landstrip on Linux, `/proc/<pid>/environ` stays readable; the canary turns the lock
  amber when it holds secret-looking variables. Keep provider keys in the agent directory,
  not in the server's environment.
- Without `sandbox.allowedHosts` the network, loopback included, is open by default — on an
  air-gapped machine the machine's own firewall is the only thing answering.
- `docs/sandboxing.md` « Not yet » lists the remaining known gaps.
