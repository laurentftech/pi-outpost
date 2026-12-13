## Context

The benchmark must rank self-hosted models on pi-outpost's real use, built incrementally, run
from a Windows PC against endpoints on other machines.

## Decisions

### A trial is `pi-outpost -p --json`, not a separate harness

Print mode already starts the whole server (configuration, sandbox, tools, deferral behind
`tool_search`, system prompt) and streams every event as JSON. Running it as a child process
measures exactly what users get, and a pi-outpost change is measured without touching the
benchmark. The alternative, pi's RPC mode with pi-outpost's tools as an extension, would skip
pi-outpost's own server and diverge from real use.

The child is this same pi-outpost: `node <entry>` with node's own flags, where an `--import`
loader is made absolute because the child's working directory is the trial's workspace; or the
executable itself.

### Deployments are measured as they are

The person running the benchmark usually does not run the server. A server setting that hurts
(a context length below what pi plans with, tool calls returned as text) is a property of the
deployment and belongs in the result, not in a precondition. `check` and `run` therefore observe
the server (`/models`, one tool-call request) and record what they saw; they stop only when no
trial could run at all.

The model is best named by production's own declaration (`production.model`), so trials run with
the same `models.json` and `auth.json` users have — compat switches, headers, image limits,
gateway — rather than a declaration the benchmark makes up. The agent directory defaults to the
one the `--pi-config` configuration names.

### Declarative checks

Tasks are data (`task.json`, files, hidden tests). Office documents are read back with the same
extractors the agent has. Code is checked by hidden tests run on a copy of the workspace, so
neither the agent's files nor the hidden tests leak into one another.

### Comparability over time

- A task's fingerprint is a hash of all its files, line endings folded, so a checkout on Windows
  gives the same fingerprint. Results of another version of a task are reported as outdated.
- One results file per configuration: files measured on different machines are merged by copy.
- `run` tops up to `--trials` results per current task, so it resumes and extends.
- Skipped trials (missing toolchain) count for nothing.

### Statistics

Wilson intervals for rates (correct at small n and near 0 or 1). Paired comparison per task with
an exact two-sided sign test, which needs far fewer trials than comparing global rates.

## Risks

- A deployment that returns tool calls as text fails every agentic task. That is its result;
  the observation is recorded and shown beside the scores so it is not mistaken for the model.
- Toolchains differ between machines: the version used is recorded with each code result.
- On Windows a timed-out trial is killed, but a grandchild process may survive.
- A single executable carries no task files: it looks for `bench-tasks/` beside itself, or
  `--tasks-dir`.
