# Proposal

## Why

Issue #616, after 0.70.0: in the agent's shell on Windows (MXC's process container), `git push` still
fails with exit 128. Git's credential helper is MSYS2's shell, which cannot start in the container, and
the relay of #617 covers only a host saved in Settings › Accounts › Git hosts — a list nothing in the
interface lets the user fill. More generally, some commands need what no sandbox gives: the user's own
credential manager, an SSH agent, a desktop session.

Codex answers this by escalation: the agent asks to run that one command outside the sandbox, the
user approves it, once or by a rule on a command prefix ("Commands are run outside the sandbox if they
are approved by the user, or match an existing rule that allows it to run unrestricted" —
`codex-rs/prompts/templates/permissions/approval_policy/on_request.md`). pi-outpost has no such way
out: `run_with_grant` widens the sandbox, it never leaves it.

## What Changes

- A tool, `run_outside_sandbox`: one command run by the user's shell with no sandbox at all — the
  server's own rights and environment — once the user approves it in the interface. Offered beside
  `run_with_grant` wherever the shell is confined and grants are on; `sandbox.grants: "never"` and
  `sandbox.outsideCommands: "never"` remove it.
- The request is the grant dialog's, said plainly: the command runs outside the sandbox, with the
  user's full rights. The answers are refuse, run once, or — for a simple command — "always for
  commands starting with" a prefix the agent proposes: a durable rule of the project, revocable from
  the shell's lock like the others. No session-wide approval.
- A rule matches only a simple command: no `;`, `|`, `&`, `<`, `>`, `$`, backtick, parentheses,
  braces or line break, so `git push; rm -rf …` is never covered by `git push`. A prefix has at
  least two words and never starts with an interpreter (`python`, `node`, `powershell`, `bash`, …).
  A command no rule can cover is asked about every time.
- Unanswered, expired, with nobody to ask, or refused: nothing runs, and the agent is told not to ask
  again within the same request.

## Capabilities

### Modified Capabilities

- `sandbox-approved-grants`: `ACommandMayRunOutsideTheSandbox`, `NothingRunsOutsideWithoutTheUser`, `TheToolCanBeTurnedOff`, `ARuleCoversASimpleCommandOnly`, `OnlyANarrowPrefixIsOffered`.

## Impact

- `shared/src/protocol.ts`: the request's `outside` kind and its `prefix`; the `command` rule.
- `server/src/sandboxOutsideTool.ts` (new), `sandboxGrantBroker.ts`, `sandboxRules.ts`,
  `sandbox.ts` (wiring), `config.ts` (`sandbox.outsideCommands`).
- `ui/src/components/SandboxGrantDialog.tsx`, `SandboxRulesPanel.tsx`.
- `docs/sandboxing.md`, `docs/configuration.md`.
