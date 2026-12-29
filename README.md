# Pi Outpost

[![CI](https://github.com/laurentftech/pi-outpost/actions/workflows/ci.yml/badge.svg)](https://github.com/laurentftech/pi-outpost/actions/workflows/ci.yml)
[![Coverage](https://raw.githubusercontent.com/laurentftech/pi-outpost/gh-pages/badges/coverage.svg)](https://github.com/laurentftech/pi-outpost/actions/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/laurentftech/pi-outpost/badge)](https://scorecard.dev/viewer/?uri=github.com/laurentftech/pi-outpost)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/16423/badge)](https://www.bestpractices.dev/projects/16423)
[![OpenSSF Baseline](https://www.bestpractices.dev/projects/16423/baseline)](https://www.bestpractices.dev/en/projects/16423/baseline-1)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A524-brightgreen)](https://nodejs.org)

**A self-hosted web interface for the [pi coding agent](https://github.com/earendil-works/pi).** Run it on your machine or server, install it as a desktop app, or embed it in another web application.

One Node process runs the agent and serves the interface. Work across projects with streaming chat, a file browser and editor, Git integration, and PDF and Office document tools.

**System-level sandboxing by default:** the agent’s shell runs in the OS sandbox: MXC on Windows and Linux, Seatbelt on macOS. The default sandbox confines file access to the project and checks shell confinement before running commands; if the checks fail, commands are refused. See [sandboxing](docs/sandboxing.md) for platform requirements and explicit configuration options.

<p align="center">
  <a href="https://laurentftech.github.io/pi-outpost/"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/demo/demo-dark.gif">
    <img src="docs/demo/demo-light.gif" width="960" alt="Pi Outpost draws a diagram, asks before reading a folder outside the project, is refused another, and continues on a phone">
  </picture></a>
</p>

<table>
  <tr>
    <td width="50%"><picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/demo/drawio-dark.png">
      <img src="docs/demo/drawio-light.png" alt="A draw.io diagram being touched up in the file viewer">
    </picture><br>draw.io diagrams, touched up in place</td>
    <td width="50%"><picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/demo/plan-dark.png">
      <img src="docs/demo/plan-light.png" alt="A schedule compared with its previous version">
    </picture><br>Schedules, compared with the previous plan</td>
  </tr>
  <tr>
    <td colspan="2"><a href="https://laurentftech.github.io/pi-outpost/#requirements"><picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/demo/demo-requirements-dark.gif">
      <img src="docs/demo/demo-requirements-light.gif" alt="Notes from a meeting become requirements in a table, each linked to a step of a BPMN process, which is then corrected by hand">
    </picture></a><br>Requirements and a BPMN process written from meeting notes, and corrected in place</td>
  </tr>
</table>

## Start in 5 minutes

You need **Node.js 26.8+ (or 24.21+) and npm 12.2.3** and a model provider account or API key. The pi SDK is bundled; no separate pi installation is needed.

In the project you want the agent to work on:

```bash
cd ~/projects/my-app
npx --allow-scripts=node-pty,koffi pi-outpost init
npx --allow-scripts=node-pty,koffi pi-outpost
```

The script permissions enable the native terminal (`node-pty`) and sandbox FFI (`koffi`);
other dependency install scripts remain blocked.

If the interface does not open automatically, open the address the server prints (`http://127.0.0.1:3141/?token=…`: it carries the [access token](docs/getting-started.md) pi-outpost generated, which the browser then keeps). Pick a provider and sign in or enter an API key, then ask **“What does this project do?”** You can also configure a local or OpenAI-compatible model from the setup screen.

The starter configuration lets the agent **read and write this directory, with a sandboxed shell**. Use the gear menu to adjust permissions. See [getting started](docs/getting-started.md) for the configuration, launch options, and security boundaries.

## Native program: no Node.js to install

The same pi-outpost, compiled ahead of time to machine code. Same interface, configuration, sessions and sandbox.

| npm package on Node 26 → native program | Windows 11 PC | Linux | macOS, Apple silicon |
|---|---:|---:|---:|
| Ready to use | 2.8 s → **0.8 s** · 3.6× sooner | 1.2 s → **0.1 s** · 11× | 1.6 s → **0.2 s** · 6.9× |
| Memory at rest | 310 → **75 MB** · 4.1× less | 318 → **118 MB** · 2.7× | 356 → **84 MB** · 4.2× |
| Memory after 40 prompts | 450 → **87 MB** · 5.2× less | 498 → **140 MB** · 3.6× | 573 → **115 MB** · 5× |
| CPU per prompt | 170 → **116 ms** · 1.5× less | 52 → **20 ms** · 2.6× | 71 → **39 ms** · 1.8× |

<sub>Medians of 5 rounds, both programs built from the same sources just before 0.90.0. Windows: a desktop PC with an Intel Core i5-7500. Linux x64 and macOS arm64: GitHub's virtual machines. [How it is measured](docs/development.md#the-native-program-against-node).</sub>

**With npm**, install the package for your system, then run `pi-outpost init` and `pi-outpost` in the project you want to work on (`pi-outpost-native` in 0.90.0; [details](docs/getting-started.md#a-precompiled-program)):

| System | Installation |
|---|---|
| Windows x64 | `npm install -g @pi-outpost/native-windows-x64` |
| Linux x64 (glibc) | `npm install -g @pi-outpost/native-linux-x64` |
| macOS, Apple silicon | `npm install -g @pi-outpost/native-macos-arm64` |
| macOS, Intel (after 0.90.0) | `npm install -g @pi-outpost/native-macos-x64` |

If the `pi-outpost` package is already installed, `pi-outpost update --native` exchanges it for this one ([how](docs/getting-started.md#a-precompiled-program)).

On Linux, npm package or archive, the agent's sandboxed shell also needs `sudo apt install bubblewrap slirp4netns iptables iproute2` ([details](docs/sandboxing.md#the-default)).

**Without Node.js**, download the archive for your system from the [latest release](https://github.com/laurentftech/pi-outpost/releases/latest), unpack it, and in the project you want to work on, run the `pi-outpost` it holds:

| System | Archive | Start |
|---|---|---|
| Windows x64 | `pi-outpost-<version>-windows-x64.zip` | `…\pi-outpost.exe init`, then `…\pi-outpost.exe` |
| Linux x64 | `pi-outpost-<version>-linux-x64.tar.gz` | `…/pi-outpost init`, then `…/pi-outpost` |
| macOS, Apple silicon | `pi-outpost-<version>-macos-arm64.tar.gz` | the same, after `xattr -dr com.apple.quarantine <folder>` |
| macOS, Intel (after 0.90.0) | `pi-outpost-<version>-macos-x64.tar.gz` | the same |

Keep the files of the archive together. The program is not signed: Windows SmartScreen asks once (**More info**, then **Run anyway**), and macOS blocks it until the command above. [Verify a download](docs/sea-packaging.md#verify-a-download), or [compile it yourself](docs/sea-packaging.md#build-it-with-bun).

> The server listens on loopback by default. Network deployments require an auth token, encrypted transport (native HTTPS/WSS, a TLS proxy or an SSH tunnel) and a suitable sandbox. Remote HTTP refuses startup by default. Everyone connected shares the same projects and conversations: this is a single-tenant application. Read the [HTTPS/SSH guide](docs/deployment.md#remote-transport-https-or-ssh), the [private Tailscale guide](docs/deployment.md#private-access-with-tailscale), [deployment recipes](docs/how-to.md#lock-down-a-shared-deployment) and [sandboxing guide](docs/sandboxing.md) before exposing it.

## What you get

- **Sandboxing:** OS-enforced shell isolation: MXC on Windows and Linux, Seatbelt on macOS, selected automatically by the default sandbox.
- **Chat:** streaming Markdown, thinking blocks, diagrams, live tool output, model selection, and session history.
- **Workspace:** multiple projects, a file browser and editor, search, Git diffs and history, and an optional terminal.
- **Documents:** read PDFs, Office files, and email; create and revise Word documents and PowerPoint decks from templates.
- **Graphs and diagrams:** structured graphs with automatic layout, selectable viewpoints, and layouts preserved across revisions; edit BPMN 2.0 and draw.io diagrams, check agent-written files and export to SVG.
- **Posters:** create posters, worksheets, and slides with the agent, then edit text, pictures, and diagrams visually and export to PDF, Word or PowerPoint.
- **Review:** agent-owned Work Plans, recorded verification evidence, and a workspace Outcome view.
- **Your setup:** per-project permissions, bundled or external pi runtimes, an embeddable widget, and extension support.

See the [feature guide](docs/features.md) for details.

## Documentation

| Guide | Covers |
|---|---|
| [Getting started](docs/getting-started.md) | First run, credentials, starter configuration, security |
| [How-to](docs/how-to.md) | Recipes for common tasks and troubleshooting |
| [Configuration](docs/configuration.md) | Credentials, projects, browser settings, every configuration key |
| [Command line](docs/command-line.md) | Commands, flags, headless prompts, diagnostics |
| [Benchmarking local models](docs/local-model-bench.md) | Rank self-hosted models on office and code tasks |
| [Features](docs/features.md) | Chat, files, documents, terminal, Work Plans, Outcome |
| [Sandboxing](docs/sandboxing.md) | File and shell confinement, platform setup, network grants |
| [Deployment and updates](docs/deployment.md) | Updates, service installation, desktop app |
| [Docker with Python](docs/docker.md) | Full app, integrated terminal, persistent projects and landstrip confinement |
| [Integrations](docs/integrations.md) | Embedding, extension UI, tool progress, Open WebUI, Claude Desktop, opencode |
| [Development](docs/development.md) | Repository layout, local development, testing, releases |
| [Contributing](CONTRIBUTING.md) | Bug reports, development workflow, tests and pull requests |
| [Security policy](SECURITY.md) | Private vulnerability reporting, supported versions and trust boundaries |
| [Code quality](docs/quality.md) | Enforced checks, coverage scope, known debt and merge rules |
| [Product roadmap](docs/roadmap.md) | Direction through 2027, priorities and scope; no delivery commitments |
| [OpenSSF status and plan](docs/openssf.md) | Best Practices and Security Baseline badges, evidence and remaining work |

[Compare with other tools](docs/comparison.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
