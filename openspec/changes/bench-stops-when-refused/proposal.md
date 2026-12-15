# The benchmark stops when the server refuses

## Why

When an account ran out of credit, the benchmark recorded each refusal as a failure of the model, some sixteen in a
few minutes, and went on to the end. Read afterwards, they look like a model that fails the last tasks.

## What Changes

- A trial that ends on a refusal — no key, no credit, no right, no such model, no server — is not recorded.
- `run` and `check` stop there, say why, and exit 1. The same command resumes at that trial.
- A busy or failing server (429, 5xx) is recorded as before: that is how the deployment serves.

## Impact

- `server/src/bench/trial.ts`, `server/src/bench/command.ts`, `docs/local-model-bench.md`
