# Benchmarking local models

[Home](../README.md) · [Command line](command-line.md)

`pi-outpost bench` ranks the models you serve yourself on the work pi-outpost is used for:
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

A *configuration* is what gets ranked: a model, in a quantization, served by an engine. Two
quantizations of one model are two configurations. Describe each in a JSON file:

```json
{
  "id": "gemma-4-31b-awq",
  "model": "Gemma 4 31B",
  "quantization": "AWQ int4",
  "serving": {
    "engine": "vllm",
    "engineVersion": "0.14.1",
    "hardware": "A100 80GB",
    "launch": "vllm serve … --enable-auto-tool-choice --tool-call-parser … --max-model-len 65536"
  },
  "endpoint": {
    "baseUrl": "http://gpu-box:8000/v1",
    "modelId": "google/gemma-4-31b-it",
    "apiKey": "$VLLM_API_KEY"
  },
  "contextWindow": 65536,
  "maxTokens": 8192
}
```

| Field | Meaning |
|---|---|
| `id` | The configuration's name in results and reports: lowercase letters, digits, `.`, `_`, `-` |
| `model`, `quantization`, `serving` | What is served and how. Recorded with every result; `serving.engineVersion` and `serving.launch` are optional |
| `endpoint.baseUrl` | The OpenAI-compatible endpoint, `/v1` included |
| `endpoint.modelId` | The model name the server serves (vLLM's `--served-model-name`, or the model path) |
| `endpoint.apiKey` | Optional. `$NAME` reads the environment variable `NAME`; a literal key works but is then in the file |
| `endpoint.compat` | Optional. pi's compatibility switches for this server (see [Use a local or self-hosted model](how-to.md#use-a-local-or-self-hosted-model)). `supportsDeveloperRole` and `supportsReasoningEffort` start `false`, as most self-hosted servers reject them |
| `contextWindow`, `maxTokens` | The context the agent plans with, and the most it asks for in one answer |
| `reasoning`, `samplingParams` | Optional, passed to pi's model declaration |

The endpoint can be any machine: the benchmark only talks HTTP to it. Models too large for
one GPU run where they fit, and their results join the others.

**vLLM.** An agent needs tool calls, so start vLLM with `--enable-auto-tool-choice` and the
`--tool-call-parser` the model's card names. Without the right parser the model writes its
tool calls as text, nothing runs, and every task fails for a reason that has nothing to do
with the model. `--max-model-len` must be at least `contextWindow`: `bench check` reads it
from the server and stops if it is smaller.

## Commands

```bash
pi-outpost bench check gemma-4-31b-awq.json
```

Checks that the endpoint answers and serves the model, finds the toolchains on this machine,
then runs each *smoke* task once. A few minutes. When it fails, read the transcript it names
before spending hours on a full run.

```bash
pi-outpost bench run gemma-4-31b-awq.json
```

Runs every task until it has `--trials` results (5 by default) for the current version of
that task. Interrupted, it resumes where it stopped; run again with `--trials 10`, it adds
five more. `--tasks C5,c1-mail-total` limits it to tasks by criterion, tag or id.

```bash
pi-outpost bench report --out ranking.md
pi-outpost bench compare gemma-4-31b-awq qwen-3-8-27b-fp8
```

`report` ranks every configuration in the results folder, per criterion and per language.
`compare` puts two configurations side by side, task by task: on how many tasks each did
better, and whether that difference could be chance (an exact sign test). Paired this way,
a difference shows with far fewer trials than by comparing overall rates.

| Flag | Effect |
|---|---|
| `--results <dir>` | Where results are kept (default `./bench-results`) |
| `--tasks <list>` | Only these task ids, tags or criteria, comma-separated |
| `--trials <n>` | Results wanted per task, with `run` (default 5) |
| `--pi-config <file>` | The pi-outpost configuration each trial starts from. Default: the one `pi-outpost init --global` writes |
| `--tasks-dir <dir>` | Read the tasks from there instead of the shipped ones |
| `--out <file>` | Write the report or comparison to a file |
| `--keep` | Keep each trial's temporary folder, to look at what the agent wrote |

Each trial runs [`pi-outpost -p --json`](command-line.md#pi-outpost--p) in a fresh temporary
folder holding the task's files, with grants refused and nothing fetched from the network.
Its transcript is kept under `<results>/transcripts/<config>/<task>/`.

## Results and comparability

Results are one JSON line per trial, in `<results>/<config id>.jsonl`, appended and never
rewritten. Each line records the configuration as served (without the endpoint's address or
key), the pi-outpost version, the platform, the task's fingerprint, every check and its
outcome, the tools called and the tokens used.

To build the benchmark over months, keep the results folder in a shared place or a
repository, and copy in the files measured elsewhere: one file per configuration means they
never collide. The report is always rebuilt from all of them. Transcripts can be large; share
them only when someone needs to read one.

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
- Pass the configuration the office uses with `--pi-config`, so that the agent's sandbox is
  the one it will have in real use. Where this machine cannot confine the agent's shell, that
  configuration says so as it would for `pi-outpost` itself.

## Writing a task

A task is a folder under `bench/tasks/`, named by its id:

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
in `bench check`), `requires` (toolchains: `python`, `node`, `java`, `cpp`, `fortran`),
`language` (required for C5, the column it is reported under), `timeoutSeconds` (default 600).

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
