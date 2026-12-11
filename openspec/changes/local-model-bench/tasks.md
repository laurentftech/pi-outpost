# Tasks

## 1. Configuration and endpoint

- [x] 1.1 `server/src/bench/config.ts`: parse and validate a configuration, build pi's `models.json` under the `bench` provider. Verify: `server/test/bench.test.ts`, "bench configuration".
- [x] 1.2 `server/src/bench/target.ts`: resolve `production` from pi's models.json, observe the server without requiring anything of it. Verify: "bench endpoint and machine".

## 2. Tasks

- [x] 2.1 `server/src/bench/tasks.ts`: task spec, declarative checks, fingerprint, loading and filters. Verify: "bench tasks".
- [x] 2.2 15 tasks under `bench/tasks/`, reference solutions under `bench/references/`. Verify: "every shipped task loads…" and "the C5 hidden tests fail on the shipped code and pass on a reference solution".

## 3. Trials and grading

- [x] 3.1 `server/src/bench/trial.ts`: run `pi-outpost -p --json` in a fresh workspace, read its stream, keep the transcript. Verify: "a trial is a real pi-outpost turn…".
- [x] 3.2 `server/src/bench/grading.ts`: every check kind. Verify: "bench grading".
- [x] 3.3 `server/src/bench/toolchains.ts`: find the five toolchains. Verify: "toolchains are found in order, and Java needs both javac and java".

## 4. Results and reports

- [x] 4.1 Append-only results per configuration, without the endpoint. Verify: "results keep neither the endpoint's address nor its key", "results are appended per configuration…".
- [x] 4.2 Report and comparison. Verify: "bench statistics and report", "report and compare are rebuilt from a results folder".

## 5. CLI, packaging and documentation

- [x] 5.1 `pi-outpost bench` dispatch, help, usage errors. Verify: "bench command".
- [x] 5.2 Ship `bench/tasks` as `dist/bench-tasks`, gated by `check-cli-package`.
- [x] 5.3 `docs/local-model-bench.md`, linked from `docs/command-line.md` and `README.md`.
