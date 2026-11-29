# Design

## Context

`heldReadOnlyInside` (`server/src/terminalSandbox.ts`) returns the paths inside the writable zone a
confined command may read and not write: today `<writable root>/.git`, when it exists, unless
`sandbox.gitWritable` or a write grant covers it. Every runner's policy builder takes that list as
`readOnlyInside` (landstrip `denyWrite`, MXC Windows `readonlyPaths` inside a `readwritePaths`,
Bubblewrap and Seatbelt their own forms). `sandboxGrants.ts` uses the same list to decide that a
write grant on such a path is asked rather than already given. The file tools refuse `.pi`
outright (`piConfigWriteRefusal`, `AgentWritesStayOutOfPiConfiguration`); the shell does not hold
`.pi`.

## Goals / Non-Goals

**Goals:**
- One list of held automation paths, used by every runner, the grant broker, the file tools, the
  canary and the doctor.
- Plumbing stays possible, with the user's say: a grant, or a configuration key.

**Non-Goals:**
- Nested projects: a `.vscode` deeper than the writable root is not held, as a nested `.git` is
  not. A multi-project workspace holds each open project's root.
- The user's home (`~/.bashrc`, `~/.gitconfig`): outside the writable zone already, not writable.
- `.pi`: the agent may write an extension there (`approve-project-extensions`: what loads is what the
  user allowed, by content), and the file tools keep their absolute refusal of `.pi`.

## Decisions

### Held, not forbidden

Read-only by default; a write grant (`run_with_grant`, once or for the session) or
`sandbox.automationWritable: true` opens it. That is the `.git` model the user already knows,
and the plumbing the agent is asked for (a VS Code task, a devcontainer, a hook) goes through one
approval. Alternative: forbid outright, as sandbox-runtime does. Rejected: the user would have to
do the plumbing by hand, or turn the sandbox off. Alternative: allow, and warn after the fact.
Rejected: the program that runs the file runs it before anyone reads a warning.

### The list

`.vscode`, `.idea`, `.devcontainer`, `.claude`, `.husky` (directories, whole), `.gitmodules`,
`.mcp.json`, `.envrc` (files), at the writable root only. Each names something run as the user
outside the sandbox, by an editor, a tool or a shell hook. `.claude` whole rather than
`commands`/`agents`: its `settings.json` holds hooks, which run commands. Not held: `package.json`
(its scripts run only when the user asks npm to), `Makefile`, sources — a project's code is the
agent's work; what is held is what runs without being asked.

### `.pi` is not held

A first version held `.pi` too; CI showed it under Seatbelt breaking an existing requirement
(`approve-project-extensions`): the agent may write an extension, and what protects the user is
that an extension loads only once its exact content is allowed. Holding `.pi` would make that
plumbing impossible to grant (a grant naming `.pi` is refused). So `.pi` keeps the rules it had:
writable to the shell, refused to the file tools.

### One key, not one per path

`sandbox.automationWritable: true` opens the whole list, as `gitWritable` opens `.git`. A finer
key per path was considered; a grant already gives per-path control for the moment it is needed.

### Absent paths

`.git` absent is not held, so `git init` works. An automation path absent is the likelier attack
(`.vscode/tasks.json` created in a project that has none), so it is held where the runner can
hold a path that does not exist. A runner that cannot is named in `sandbox doctor` and the docs;
the file tools refuse the path whether or not it exists.

Measured (Windows 11, MXC ProcessContainer, `held-probe`): a held path that exists refuses a
write in it, its rename and its deletion. An absent path given as read-only is accepted and holds
nothing — `.vscode` and `.envrc` were created. Given as denied, its creation is refused, the
container starts, and the rest of the root is written; there is nothing in it to read, and once it
exists (made by the user) the next command holds it read-only. So MXC on Windows denies the absent
ones. Seatbelt (`sandbox-exec` and pi-outpost's own profile) and landstrip take a deny-write rule on
a path whether or not it exists. Bubblewrap — MXC on Linux, and MXC's Seatbelt request on macOS,
built from the same read-only list — will not start on a missing read-only path (measured for
`.git`), and pi-outpost does not control its arguments to bind a placeholder there: those runners
hold what exists only (`holdsAbsentPaths`). The CI suites run `projectAutomationHeldRunners.test.ts`
under every runner CI has, and pin the outcome each one is declared to have.

### The grant dialog

A write grant on a held automation path is asked (as on `.git`), and the dialog says the grant
lets the command change what an editor or tool runs, naming the path. "For this session" covers
the session's writes there, as for commits.

## Risks / Trade-offs

- [A runner that cannot hold an absent path leaves creation open] → named by the doctor and the
  docs; the file tools still refuse; measured per runner before the requirement is called covered.
- [A workflow that writes `.vscode` routinely now asks] → "for this session", or the key.
- [MXC Windows: more `readonlyPaths` entries] → nine at most, inside the root: far from the ~556
  entries Windows refuses past (#593).
- [A held directory that a command deletes and recreates] → the parent is the writable root, so a
  rename of the held directory itself must be refused by the runner as well; checked per runner.

## Addendum (2026-11-29): a rename gets past a denied absent path

Measured on MXC on Windows (SDK 1.1.0, Windows 11 x64 build 26100): `Rename-Item x.txt .envrc`, and a
folder renamed to `.vscode`, both land with their content, though the two names are denied — while CI's
`windows-11-arm` runner, same SDK, refuses both: it depends on the host; a held path that exists (`.git`, a read-only
`.gitmodules`) is neither replaced nor written into. NVIDIA OpenShell's MXC driver documents the
same ("MXC does not check the target of a rename against `deniedPaths`"). So a runner that refuses
an absent path at creation does not hold it. What holds it, on every runner, is a check when the
command ends: an automation path absent at its start and present at its end, with no grant, is moved
to `<agentDir>/outpost-held-quarantine/` (kept, out of every command's reach) and the agent told. An
editor or tool runs these when the folder is opened, not the moment the file appears; the window is
the rest of the command.
