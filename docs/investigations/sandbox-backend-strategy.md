# Investigation: whose sandbox layer — pi-outpost's own, or a maintained one

Status: decided for now (2026-11-29), to revisit on the criteria below. The question: should
pi-outpost keep building and maintaining the policy layer that confines the agent's shell, or adopt a
maintained one — Anthropic's [sandbox-runtime](https://github.com/anthropics/sandbox-runtime) (srt)
or NVIDIA's [OpenShell](https://github.com/NVIDIA/OpenShell/tree/windows) — so as not to carry it?

## Two layers, not one

What pi-outpost calls its sandbox is two things, and only the first is what a library would take over:

| Layer | What it is | Who could carry it |
| --- | --- | --- |
| **Policy** | What a command may read, write, list and reach; per-runner quirks (MXC's enumeration levels, Bubblewrap's missing read-only paths, landstrip's refusal formats, the 0x80070005 deny-list limit, a rename onto a denied name) | A maintained library, if one fits |
| **Around it** | Grants and their dialog, the notes the agent reads (`[pi-outpost] …`), the canary and its verdict, `sandbox doctor`, the refusal log and durable rules, carried configurations (uv, npm, pip, cargo, git signing), the registry relay | pi-outpost, whatever runs underneath: neither candidate does this the same way |

The cost is real and sits mostly in the first layer. Over 2026-11-27/29 alone: the MXC whitelist
(#595), `node_modules\.bin` on `PATH`, the uv.toml key (#599), landstrip 0.22's refusal stanzas
(#601), its static binary in CI and Docker (#601, #603), the held project automation (#598) and the
rename gap below.

## The candidates, measured against this project's targets

The target that decides: a domain-joined, IT-managed Windows PC with no administrator rights, whose
project lives on another drive than the profile (see [windows-sandboxing.md](windows-sandboxing.md)).

| | srt (sandbox-runtime 0.0.83) | OpenShell (`windows` branch) | pi-outpost's own |
| --- | --- | --- | --- |
| Shape | npm library, TypeScript, used by Claude Code | A gateway, a host supervisor and a boundary process per sandbox: sandboxes as a service | Policy builders per runner, in the server |
| Linux / macOS | bubblewrap, Seatbelt | Docker, Podman, VMs (not native Windows) | landstrip, Bubblewrap through MXC, Seatbelt |
| Windows | `srt-win` (alpha): a local `srt-sandbox` user, WFP filters, ACLs — **one elevated install**. MXC backend (experimental): reads everywhere on the system drive **except a deny-list** | MXC ProcessContainer; by its own account "not a production-qualified security boundary"; no TTY, `--detach` only, no restart recovery | MXC ProcessContainer, **a whitelist** with the way down enumerable (#593) |
| On the target PC | `srt-win` needs an administrator; the deny-list is the shape Windows refused there (`CreateProcessSecurityEnvironment` 0x80070005 past ~556 entries) | Built for an operator running a gateway, not an agent's shell in a desktop app | Works (verified on the target, #595) |

## Decision

1. **Keep pi-outpost's layer for now.** Neither candidate confines the agent on the target PC today.
2. **Keep the boundary narrow:** a runner takes a policy (what may be read, written, listed, reached)
   and runs one command or a terminal under it; everything in the second layer stays above that
   boundary. A backend such as srt should be pluggable there without touching grants, notes, the
   canary or the doctor.
3. **Send what is measured upstream** rather than keep it as a local workaround: a listing of one
   folder alone, which no MXC issue asks for yet ([draft](../../scripts/probes/upstream/mxc-enumerate-one-folder.md)), the volume
   root microsoft/mxc#1461 describes, and the rename gap for srt's MXC backend, which uses
   `deniedPaths` too.

## Revisit when

- srt's MXC backend builds a whitelist (or its deny-list fits the 0x80070005 limit) and confines on a
  domain-joined machine without administrator rights; or
- MXC lets a process open a volume root for its attributes (microsoft/mxc#1461) and offers a listing
  of one folder alone (no issue yet: [draft](../../scripts/probes/upstream/mxc-enumerate-one-folder.md)), which together remove most of
  pi-outpost's Windows policy code whoever builds the policy; or
- OpenShell's Windows backend is qualified and offers a library entry point, not only a gateway.

## Facts measured on the way (MXC on Windows 11)

- An absent path given as **read-only** is accepted and holds nothing; given as **denied**, its direct
  creation is refused (2026-11-29).
- **A rename onto a denied absent name can succeed:** `Rename-Item x.txt .envrc` and a folder renamed to
  `.vscode` both landed, with their content, on Windows 11 x64 (build 26100); CI's `windows-11-arm`
  runner, same SDK 1.1.0, refused both. A held path that exists — `.git`, an existing read-only
  `.gitmodules` — was neither replaced nor written into. OpenShell's MXC driver documents the same
  ("MXC does not check the target of a rename against `deniedPaths`").
- OpenShell sends `fallback.allowDaclMutation: false` with `deniedPaths`, so a host without native
  denied paths fails rather than having MXC change host files' ACLs. pi-outpost refuses such a host
  earlier (only tier `base-container` with `baseContainerSupportsDenyPaths`).
