# Tasks

## 1. Measure

- [ ] 1.1 Per runner (landstrip, MXC Windows, Bubblewrap, Seatbelt), measure whether a read-only path that does not exist can be held, and whether a held directory can be renamed or deleted from its writable parent; record the results in design.md. MXC on Windows measured (design.md); landstrip, Bubblewrap and Seatbelt confirmed by `projectAutomationHeldRunners.test.ts` in CI.

## 2. The held list

- [x] 2.1 `server/src/terminalSandbox.ts`: one exported list of automation paths; `heldReadOnlyInside` returns `.git` (as today) plus each automation path, existing or (where the runner can) absent, unless `automationWritable` or a write grant covers it.
- [x] 2.2 `server/src/config.ts`: `sandbox.automationWritable` (boolean, validated like `gitWritable`), carried to the shell, the grant broker and the file tools.
- [x] 2.3 Each runner's builder: absent paths held in the runner's own form, or left out and reported to the doctor.

## 3. Grants, file tools, canary, doctor

- [x] 3.1 `server/src/sandboxGrants.ts`: a write grant on a held automation path is asked, and its dialog text names what an editor or tool runs.
- [x] 3.2 `server/src/sandbox.ts`: the file tools refuse a write to a held automation path (symlinks resolved), with a reason naming `run_with_grant`; `.pi` keeps its own refusal.
- [x] 3.3 `server/src/confinementStatus.ts`: the canary writes one held automation path and fails the verdict when the write gets through.
- [x] 3.4 `server/src/sandboxDoctor.ts`: the held paths, and a runner that cannot hold an absent one.

## 4. Tests and docs

- [x] 4.1 Unit tests: the list, the key, grants, absent paths, the file-tool refusal and its reason.
- [ ] 4.2 Real-runner tests for every scenario of the two spec deltas, under each runner CI has (landstrip, MXC Windows, Bubblewrap, Seatbelt); `scenario-coverage.md`.
- [x] 4.3 `docs/sandboxing.md` (*Not write* row, grants), the configuration reference for `sandbox.automationWritable`; `npm run lint`, `tsc`, `openspec validate --strict`, `npm run check:scenarios`.

## 5. A rename past the hold

- [x] 5.1 Measure a rename onto a denied absent name under MXC on Windows (it lands) and onto held existing paths (refused); `design.md` addendum.
- [x] 5.2 `server/src/confinedBash.ts`: `quarantineAppeared` after every command, `appearedNote`; `sandbox doctor` says refused at creation, and moved out after.
- [x] 5.3 Tests: `heldAutomationQuarantine.test.ts`; `projectAutomationHeldRunners.test.ts` renames onto `.envrc` and `.vscode` under each runner (fails on MXC on Windows without 5.2).
