## Why

People at the office are asked which local models can do agentic work with pi-outpost:
Gemma 4 31B, Qwen 3.8 27B and Inkling mini 2 now, and more later, up to Mistral Large 4.
Public benchmarks do not measure what matters here: reading Word, PowerPoint and mail, writing
them, comparing plannings and offers, driving pi-outpost's own tools, and coding in Python,
JavaScript, Java, C++ and Fortran. The models will not all be available at once, nor in every
quantization, nor on one machine (the reference A100 80GB cannot serve the largest). The
results must therefore accumulate over months and stay comparable.

## What Changes

- New CLI subcommand `pi-outpost bench` with `list`, `check`, `run`, `report` and `compare`.
- A *configuration* (model + quantization + deployment) is a JSON file. It names either a model
  production already declares to pi (`production: { model: "<provider>/<id>" }`), whose trials
  run with a copy of production's `models.json` and `auth.json`, or an OpenAI-compatible endpoint
  for a model nobody has declared yet. Whoever benchmarks does not control the server, so nothing
  is required of it: its context length and whether it returns structured tool calls are observed
  and recorded with each result, and shown in the report.
- Each trial is a real `pi-outpost -p --json` turn: the same server, tools and sandbox as in use.
  It runs in a fresh temporary workspace holding the task's files, with grants refused and no
  network catalogue fetch. Its transcript is kept.
- 15 tasks over six criteria: C1 Document reading, C2 Office output, C3 Structuring and
  synthesis, C4 Agentic conduct, C5 Code (one task per language, with hidden tests), C6
  Reliability. Each task has a level N1 to N3. Checks are declarative (answer phrases and
  numbers, files, Word and PowerPoint read with pi-outpost's extractors, tool calls, hidden
  programs), so the published package needs no task code.
- Results are append-only JSON lines, one file per configuration, without the endpoint's address
  or key. Each line carries the task's fingerprint and the pi-outpost version. A changed task
  makes older results *outdated*; a missing toolchain makes a trial *skipped*.
- `report` ranks configurations per criterion and per language with Wilson 95 % intervals;
  `compare` pairs two configurations task by task with an exact sign test.
- The tasks ship in the npm package (`dist/bench-tasks`); reference solutions stay in the
  repository, where tests prove each hidden test fails on the given files and passes on a
  correct answer.

## Impact

- New: `server/src/bench/*`, `bench/tasks/*`, `bench/references/*`, `server/test/bench.test.ts`,
  `docs/local-model-bench.md`.
- Changed: `server/src/index.ts` (dispatch before option parsing), `server/src/cli.ts` (help line,
  `starterConfig` exported), `cli/scripts/build.mjs` and `scripts/check-cli-package.mjs`
  (ship and gate the tasks), `docs/command-line.md`, `README.md`.
- No change to the server's behaviour when `bench` is not the first argument.
