# Pi Outpost next to pi, OpenCode and Kilo Code

Checked on **2026-12-20** with **Pi Outpost 0.82.0** and the **pi 1.10.0** it bundles,
**OpenCode 1.19.6** and **Kilo Code 7.10.0**. The features of the other tools come from their
documentation; the context figures come from one run on one Windows machine, described
[below](#how-the-figures-were-produced). These tools move fast: check what matters to you.

This is not a scoreboard. pi is a small agent you shape yourself. OpenCode and Kilo Code are made
first for writing code, from a terminal, an editor or an app. Pi Outpost puts pi in a browser,
confines it, and adds what work on documents, diagrams and plans needs.

## What is included

"—" means we found nothing about it in the tool's documentation, not that an extension cannot add it.

| | pi | Pi Outpost | OpenCode | Kilo Code |
|---|---|---|---|---|
| Interface | terminal | browser, installable as an app, with a phone layout | terminal, web, desktop app | terminal, VS Code and JetBrains extensions, desktop app, iOS and Android |
| From another machine | through your own terminal connection | your server over HTTPS, an SSH tunnel or Tailscale; a phone joins by QR code, with its own token | password-protected server, opened in a browser; optional public relay | headless server; local sessions from its cloud interface, with a Kilo account |
| Several projects | one directory per session | several open at once, each with its own agent, sandbox and history | one server holds many directories | Agent Manager: parallel sessions in worktrees |
| Permissions | none by default; project trust decides what is loaded | read, write and shell rights per project; asks you before a command goes beyond them | allow, ask or deny, per action and resource | allow, ask or deny, per tool |
| Shell confined by the system | none built in; containers are documented | on by default: MXC on Windows, landstrip or MXC on Linux, Seatbelt or MXC on macOS, with a list of allowed hosts | — (its documentation says the shell runs with your account's rights) | optional, off by default: Seatbelt on macOS, Bubblewrap on Linux, none on Windows; limits writes and network, not reads |
| Files and git | through its tools | file tree, viewer and editor, search, diffs, history and branch map, several repositories | per-file diffs of a turn, revert | through the editor or its desktop app; diff viewer, checkpoints, undo |
| Reading documents | — | PDF (Windows reads scans too), Word, Excel, PowerPoint and Outlook or `.eml` messages, without a shell | — | CSV and Parquet tables in its desktop app, which does not preview PDFs |
| Writing documents | — | Word and PowerPoint in your own template, rendered and checked by the agent; posters | — | — |
| Diagrams | — | Mermaid, draw.io and BPMN drawn in the conversation; draw.io and BPMN edited in place and checked by the agent | — | Mermaid in its desktop app |
| Structured results | — | graphs, sequences, tables and planning timelines a tool returns are drawn, filtered and exported | — | — |
| An extension's own interface | terminal components | an interactive page in the conversation, that talks to its extension ([how](integrations.md#an-interactive-page-of-your-own)) | desktop plugins, experimental | MCP Apps in its mobile app |
| Work plans | — | dependencies, evidence and review states | to-do list | to-do list |
| MCP servers | yes | yes; a project's own start only once you allow them | yes | yes |
| Sub-agents | through a package | through a package; you follow, read and stop them, and they are confined like the agent | yes | yes |
| Language server diagnostics | — | — | yes, off by default | yes |
| Local or gateway models | any OpenAI-compatible endpoint | the same, declared from the browser; a benchmark ranks those you serve | yes | yes |
| Sharing a session | link to an uploaded session | anyone with access to the server sees the same conversation; export to one HTML file | — | link to an uploaded session |
| In another application | TypeScript SDK, RPC | a widget for any page (`@pi-outpost/embed`); its document tools as [MCP servers](integrations.md) | SDK | — |
| Without Node.js | its installer sets Node.js up | one executable per platform | one executable per platform | one executable per platform |

pi is the agent underneath Pi Outpost: the second column is the first plus what Pi Outpost adds.

### When another one suits you better

- **You live in the terminal, or want the smallest agent to build on:** pi.
- **You write code in an editor and want the agent there:** Kilo Code, or OpenCode.
- **You want type errors fed back to the agent as it edits:** OpenCode or Kilo Code. Pi Outpost has no
  language server support.
- **Several people need separate accounts on one server:** not Pi Outpost. It is single-tenant:
  everyone connected shares the same projects and conversations.

## What a session costs before you say anything

The system prompt and the tool definitions go with every request. They are the floor of every
conversation, and the first thing to look at when a context window feels small.

| | system prompt | tools | baseline |
|---|---|---|---|
| pi, default tools | 2 398 chars | 8 tools, 8 227 chars | **~2.7k tokens** |
| **Pi Outpost** | 6 749 chars | 11 tools, 16 926 chars | **~5.9k tokens** |
| OpenCode, default agent | 9 601 chars | 10 tools, 21 660 chars | **~7.8k tokens** |
| Kilo Code, default agent | 13 717 chars | 23 tools, 51 564 chars | **~16.3k tokens** |

Pi Outpost stays there because most of its tools are not declared until they are needed. The document
tools appear when a document is in play, and leave five turns after their last use. The agent finds the
diagram, poster and structured-data tools with `tool_search`. While a Work Plan is open, a second tool of
about 1.2k tokens joins, for about 7k in all.

The largest definitions of each, in characters as sent:

| Pi Outpost | | OpenCode | | Kilo Code | |
|---|---|---|---|---|---|
| `work_plan` | 4 428 | `bash` | 6 123 | `bash` | 6 979 |
| `present_structure` | 3 528 | `task` | 3 856 | `task` | 6 353 |
| `edit` | 1 541 | `todowrite` | 2 686 | `background_process` | 5 565 |
| `powershell` | 1 263 | `edit` | 1 958 | `cron_create` | 3 659 |
| `bash` | 1 245 | `read` | 1 734 | `todowrite` | 3 028 |

Since the first version of this page, in September, Kilo Code's prompt has halved and its tools have gone from
12 to 23. OpenCode has barely moved. Pi Outpost, then at about 10.7k tokens, now declares most of its tools on demand.

## How the figures were produced

- **pi and Pi Outpost:** `npx tsx server/scripts/probe-context-baseline.mts` builds real sessions, and
  reads their system prompt and active tools.
- **OpenCode and Kilo Code:** each was pointed at a local OpenAI-compatible endpoint that logged the
  request, with `--pure`, a clean home directory and an empty working directory. The figures are the
  `system` messages and the `tools` array it sent.
- **Tokens are characters ÷ 4:** an order of magnitude, not a bill. The real count depends on the
  tokenizer, and a JSON schema costs more than prose.

What this leaves out:

- **Skills, extensions and project instructions.** They come on top, in every tool. OpenCode also looked
  in the parent folders and added 27 skills from the test machine, about 5k tokens: they are subtracted
  above. A skill each tool ships itself is counted.
- **The Work Plan figure is an estimate:** the resting session plus the second tool's definition as
  measured in October. The probe's own "Work Plan open" line currently leaves that tool out.
- **The sandbox.** It replaces the built-in tools with confined ones of much the same size.
- **Windows.** pi declares both `bash` and `powershell` there; on Linux and macOS the figure may differ.

## Sources

- pi: the documentation shipped with [version 1.10.0](https://www.npmjs.com/package/@earendil-works/pi-coding-agent).
- OpenCode: [overview](https://opencode.ai/docs/), [web](https://opencode.ai/docs/web/),
  [permissions](https://opencode.ai/docs/permissions/), [language servers](https://opencode.ai/docs/lsp/),
  [providers](https://opencode.ai/docs/providers/), [SDK](https://opencode.ai/docs/build/sdk/),
  [desktop plugins](https://opencode.ai/docs/build/plugins/gui/), and the program's own `--help`.
- Kilo Code: [CLI](https://kilo.ai/docs/code-with-ai/platforms/cli), [desktop](https://kilo.ai/docs/desktop),
  [mobile](https://kilo.ai/docs/code-with-ai/platforms/mobile),
  [sandboxing](https://kilo.ai/docs/getting-started/settings/sandboxing),
  [Agent Manager](https://kilo.ai/docs/automate/agent-manager),
  [checkpoints](https://kilo.ai/docs/code-with-ai/features/checkpoints),
  [custom models](https://kilo.ai/docs/code-with-ai/agents/custom-models).
