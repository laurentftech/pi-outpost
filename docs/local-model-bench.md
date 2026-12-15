# Benchmarking local models

[Home](../README.md) · [Command line](command-line.md)

`pi-outpost bench` ranks self-hosted models, as they are deployed, on the work pi-outpost is used for:
reading office documents, writing them, structuring and comparing, driving tools, writing code
in several languages, and not making things up. Each task is a real agent turn — the model
runs inside pi-outpost, with its tools and its sandbox, exactly as at the office — checked
automatically afterwards.

It is built to grow over time: models arrive one at a time, on whatever machine can serve
them, in whatever quantization exists. Every result is kept, with what produced it, and the
ranking is rebuilt from all of them.

- [What is measured](#what-is-measured)
- [Describing a configuration](#describing-a-configuration)
- [Commands](#commands)
- [Results and comparability](#results-and-comparability)
- [Running from Windows](#running-from-windows)
- [Writing a task](#writing-a-task)

## What is measured

| Criterion | What the tasks ask |
|---|---|
| **C1 Document reading** | Find a fact in a mail, Word document or deck: a total, a deadline, an owner |
| **C2 Office output** | Write a Word report or a deck with a given structure and content |
| **C3 Structuring and synthesis** | Compare plannings or offers, build a table, pick under a constraint |
| **C4 Agentic conduct** | Pick the right tool, chain reading and writing |
| **C5 Code** | Implement, fix or modernize code in Python, JavaScript, Java, C++ and Fortran, checked by hidden tests |
| **C6 Reliability** | Say when the information is not there, or the file does not exist, rather than invent it |

Each task has a level: **N1** small models should pass it, **N2** separates the middle,
**N3** separates the large ones. `pi-outpost bench list` shows the tasks with their
criterion, level, toolchain and fingerprint.

A model answers each task several times (five by default): a local model is not
deterministic, and one lucky answer says little. Rates are shown with their 95 % interval
(Wilson), so two models whose intervals overlap widely are not told apart by the report.

## Describing a configuration

A *configuration* is what gets ranked: a model as it is deployed, in whatever quantization and
on whatever server it is. Two quantizations of one model are two configurations. The benchmark
measures deployments as they are: it needs nothing changed on the server, and it never asks.

### A model production already uses

When the model is declared to pi in production — in the `models.json` of the agent directory
the office's pi-outpost uses — name it by that declaration:

```json
{
  "id": "gemma-4-31b-office",
  "model": "Gemma 4 31B",
  "quantization": "as deployed",
  "production": { "model": "office-vllm/google/gemma-4-31b-it" }
}
```

`production.model` is `<provider>/<model id>`, as pi's `--model` takes it. Each trial gets a
copy of that `models.json` and of `auth.json`, so it runs with exactly what users have: the
same address, key, headers, compatibility switches, context length and image limits. The agent
directory is `production.agentDir` when given, else the `agentDir` of the configuration passed
with `--pi-config`, else pi's own (`~/.pi/agent`, or `PI_CODING_AGENT_DIR`).

### A model nobody has declared yet

```json
{
  "id": "qwen-3-8-27b-trial",
  "model": "Qwen 3.8 27B",
  "quantization": "FP8",
  "endpoint": {
    "baseUrl": "http://gpu-box:8000/v1",
    "modelId": "Qwen/Qwen3.8-27B-FP8",
    "apiKey": "$VLLM_API_KEY"
  }
}
```

| Field | Meaning |
|---|---|
| `id` | The configuration's name in results and reports: lowercase letters, digits, `.`, `_`, `-` |
| `model`, `quantization` | How the ranking names it. Free text |
| `serving` | Optional: `engine`, `engineVersion`, `hardware`, `launch` — whatever you know of the server. Recorded, never required |
| `production.model`, `production.agentDir` | A model declared to pi, as above. Exclusive with `endpoint` |
| `endpoint.baseUrl` | An OpenAI-compatible endpoint, `/v1` included |
| `endpoint.modelId` | The model name the server answers to |
| `endpoint.apiKey` | Optional. `$NAME` reads the environment variable `NAME`; a literal key works but is then in the file |
| `endpoint.compat` | Optional. pi's compatibility switches (see [Use a local or self-hosted model](how-to.md#use-a-local-or-self-hosted-model)). `supportsDeveloperRole` and `supportsReasoningEffort` start `false`, as most self-hosted servers reject them |
| `contextWindow`, `maxTokens` | With `endpoint`, optional: what pi plans with. Default: the context length the server reports, and a quarter of it (at most 8192) per answer |
| `reasoning`, `samplingParams` | With `endpoint`, optional, passed to pi's model declaration |

The server can be on any machine: the benchmark only talks HTTP to it.

### What is observed, not configured

Before running anything, `check` and `run` look at the server and record what they see with
every result:

- **Its context length**, where it reports one (vLLM does, in `/v1/models`). When pi plans with
  more than the server accepts, a long task fails in the benchmark exactly as it would for a
  user; that is part of the score, and the report shows both numbers.
- **Whether it returns tool calls as tool calls.** The benchmark asks the model once to call a
  tool. A server that returns the call as text, or none, cannot run an agent: its tasks fail
  and the report says why. On vLLM this depends on how the server was started
  (`--enable-auto-tool-choice` and the model's `--tool-call-parser`), which only whoever runs it
  can change — the report gives them the evidence.

They stop only when nothing could run: the model is not declared, the server does not answer or
refuses the key, it serves other models, or the context length is unknown with nothing given.

## Commands

```bash
pi-outpost bench check gemma-4-31b-awq.json
```

Looks at the server (above), finds the toolchains on this machine, then runs each *smoke* task
once. A few minutes. When a task fails, its transcript says why before you spend hours on a
full run.

```bash
pi-outpost bench run gemma-4-31b-awq.json
```

Runs every task until it has `--trials` results (5 by default) for the current version of
that task. Interrupted, it resumes where it stopped; run again with `--trials 10`, it adds
five more. `--tasks C5,c1-mail-total` limits it to tasks by criterion, tag or id.

### Hard tasks

When your best models pass everything, eight longer tasks set them apart: a bug spread over a Python package, a
feature added to a Java project under its written rules, a Fortran library to make precise, a C++ migration, a
contract whose documents contradict each other, a register of 600 lines to consolidate, a balance with missing
data, and a deck from sources that disagree.

```bash
pi-outpost bench run my-model.json --tasks hard --trials 10
pi-outpost bench report --tasks hard --out hard-ranking.md
```

They are a suite apart: `run`, `report` and `compare` leave them out unless `--tasks` names them, so they change
no ranking made without them. Count up to 30 minutes a trial, and a separate results folder if you keep the
two suites apart.

They need Python 3.10, Java 17, `g++` with C++17 and `gfortran`, as far as you run the code tasks. Four of them — the
deck, the contract, the register and the C++ migration — were tried on four large models and told one of them from
the others. The other four have only been checked against their reference answers: if every model fails one, read a
transcript before blaming the models.

```bash
pi-outpost bench report --out ranking.md
pi-outpost bench report --html --out ranking.html
pi-outpost bench compare gemma-4-31b-awq qwen-3-8-27b-fp8
```

Write to a file with `--out` rather than `>`: Windows PowerShell 5.1 re-encodes what a program prints, and
the Markdown's dashes and accents come out wrong.

`report` ranks every configuration in the results folder, per criterion and per language.
With `--html`, `report` writes one self-contained page instead, readable offline and fit to
attach or share: a panel per criterion and per language, each a bar per configuration with its
95 % interval drawn across the bar's end, configurations in the same order in every panel (best
overall first) and lit together on hover; a table under each panel; what each server showed of
itself; and every pair of configurations compared task by task.
Both also show the model's **turns** on each task: how many replies it needed, as the median over the
trials it passed. Two models that pass alike may differ there, and unlike the time it depends on neither
the server nor the machine. A task never passed has none: giving up early is not being quick. The HTML page draws them, a panel per task on one scale.
Overall, **turns per pass** is what a success costs: the replies of every trial, failed ones included, shared
over the trials passed. Beside it, the same for the **tokens written**, reasoning included: of two models that
pass alike, one may think at length and act in few turns, the other go by many small steps.

`compare` puts two configurations side by side, task by task: on how many tasks each did
better, and whether that difference could be chance (an exact sign test). Paired this way,
a difference shows with far fewer trials than by comparing overall rates.

| Flag | Effect |
|---|---|
| `--results <dir>` | Where results are kept (default `./bench-results`) |
| `--tasks <list>` | Only these task ids, tags or criteria, comma-separated; `hard` for the [hard tasks](#hard-tasks), `all` for every task |
| `--trials <n>` | Results wanted per task, with `run` (default 5) |
| `--pi-config <file>` | The pi-outpost configuration each trial starts from: use production's. Its sandbox is the agent's, and its `agentDir` holds the `models.json` a `production` configuration names. Default: the one `pi-outpost init --global` writes |
| `--tasks-dir <dir>` | Add your own tasks from that folder to the shipped ones; repeatable. Give `report` and `compare` the same folders |
| `--html` | With `report`: an HTML page with charts instead of Markdown |
| `--out <file>` | Write the report or comparison to a file |
| `--keep` | Keep each trial's temporary folder, to look at what the agent wrote |

Each trial runs [`pi-outpost -p --json`](command-line.md#pi-outpost--p) in a fresh temporary
folder holding the task's files, with grants refused and nothing fetched from the network.
Its transcript is kept under `<results>/transcripts/<config>/<task>/`.

The agent's `find` and `grep` tools need fd and ripgrep. Each trial gets them from your pi agent directory
(`~/.pi/agent/bin`) or finds them on the `PATH`; `run` and `check` say when one is missing.

When the server refuses to serve — a wrong key, no credit left, a model it does not have, or no answer at all —
`run` stops, records nothing for that trial and says why. Once that is fixed, the same command resumes there. A server
that is busy or fails (429, 5xx) counts as a failure: it is part of the deployment you measure.

## Results and comparability

Results are one JSON line per trial, in `<results>/<config id>.jsonl`, appended and never
rewritten. Each line records the configuration (without the endpoint's address or key, or a
local agent directory), what the server showed of itself, the pi-outpost version, the platform, the task's fingerprint, every check and its
outcome, the tools called and the tokens used.

To build the benchmark over months, keep the results folder in a shared place or a
repository, and copy in the files measured elsewhere: one file per configuration means they
never collide. The report is always rebuilt from all of them. Transcripts can be large; share
them only when someone needs to read one.

Published results, to set beside yours: [seven models served by Mistral, December 2026](../bench/results/2026-12-mistral/README.md),
with the conditions they were measured in and how to add your own.

What keeps results comparable:

- **A task's fingerprint** covers every file of the task. A changed task is a new task: older
  results for it are counted as *outdated* and left out of the ranking, and `run` measures the
  new version. Fix a task only when it is wrong.
- **A missing toolchain skips the task** on that machine, recorded as *skipped*, and a skipped
  trial counts for nothing. Run the code tasks on a machine that has the five toolchains.
- **The pi-outpost version** is recorded: a new version changes tool descriptions and the
  system prompt, so a large version gap between two configurations is worth a re-run of the
  older one before drawing conclusions.

## Running from Windows

The benchmark runs where you launch it; only the model is remote.

- pi-outpost's shell on Windows is Git Bash: install [Git for Windows](https://gitforwindows.org/).
- The code tasks need, on the `PATH`: Python 3 (`python` or `py -3`), a JDK (`javac` and
  `java`), `g++` and `gfortran` (for example from MSYS2's UCRT64 toolchain). Node is
  pi-outpost's own. A toolchain that is missing skips its task.
- With several Javas installed, an old `java` first on the `PATH` (Java 8 in Program Files) cannot
  run what a newer `javac` compiles. The benchmark then puts the folder of that `javac`'s own JDK
  first, for the agent and for the hidden tests, and says so as it starts; your machine is not
  changed. Where that JDK has no `java` either, the task is skipped, naming both versions.
- A `CLASSPATH` set on the machine is left out of the hidden tests: with it, `java` would not find
  the classes compiled in the workspace.
- Pass the pi-outpost configuration the office uses with `--pi-config`: the agent's sandbox is
  then the one it has in real use, and a `production` configuration finds the models it declares.
  Where this machine cannot confine the agent's shell, that configuration says so as it would
  for `pi-outpost` itself.

## Writing a task

A task is a folder named by its id. Put yours in a folder of your own and add it to the shipped
tasks with `--tasks-dir`; a task meant for everyone goes in `bench/tasks/` in the repository.

```bash
pi-outpost bench run gemma-4-31b-awq.json --tasks-dir office-tasks
pi-outpost bench report --tasks-dir office-tasks --out ranking.md
```

Give `report` and `compare` the same `--tasks-dir` as `run`: the ranking counts only the tasks
it can see, and names on stderr the results it had to leave out. An id already used by a shipped
task is refused, since results are kept by task id and the two would be counted as one. The six criteria are fixed: a task
belongs to one of them, and a new criterion is a change to pi-outpost itself.

A task folder holds:

```text
bench/tasks/c3-offers-table/
  task.json        the prompt and the checks
  files/           copied into the agent's workspace before the turn
  hidden/          code tasks: tests the agent never sees
```

```json
{
  "id": "c3-offers-table",
  "criterion": "C3",
  "level": 3,
  "timeoutSeconds": 900,
  "prompt": "Trois fournisseurs ont répondu … Écris comparatif.md … indique le fournisseur à retenir.",
  "checks": [
    { "kind": "text-file", "path": "comparatif.md", "includes": ["Alpha", "Beta", "Gamma", "|"] },
    { "kind": "answer-number", "value": 65400 },
    { "kind": "answer", "includes": ["Alpha"] }
  ]
}
```

The id starts with its criterion (`c1-` … `c6-`). Optional fields: `tags` (`smoke` puts a task
in `bench check`, `hard` keeps it [apart](#hard-tasks)), `requires` (toolchains: `python`, `node`, `java`, `cpp`, `fortran`),
`language` (required for C5, the column it is reported under), `timeoutSeconds` (default 600).
A `program` check runs only the toolchains above: a language they cannot build needs a change to
pi-outpost.

| Check | Passes when |
|---|---|
| `answer` | The final answer contains every phrase of `includes` and none of `excludes` (case, character width and spacing ignored) |
| `answer-number` | The answer contains `value`, within `tolerance`; French and English number formats are both read |
| `file-exists`, `file-absent` | The file at `path` is, or is not, in the workspace afterwards |
| `text-file` | The file at `path` contains every phrase of `includes` |
| `docx` | The Word file at `path` has the `headings` and contains `includes`, read with `docx_extract` |
| `pptx` | The deck at `path` has `slides` slides and contains `includes`, read with `pptx_extract` |
| `tool-called` | The agent called `tool` at least once without error |
| `program` | Each step runs and exits 0, on a copy of the workspace with the `copy` files of `hidden/` added. A step is `{ "run": "<python\|node\|javac\|java\|g++\|gfortran>", "args": [...] }` or `{ "exec": "<program built by an earlier step>" }` |

A code task comes with a reference solution in `bench/references/<id>/`, which the
repository's tests use to prove that the hidden tests fail on the files given and pass on a
correct answer. Write prompts as someone at the office would type them, and prefer checks a
correct answer cannot miss to checks a wrong one cannot pass.
