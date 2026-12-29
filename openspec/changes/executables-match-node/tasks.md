# Tasks

## 1. Every executable

- [x] 1.1 Detect a Bun executable as standalone (`standalone.ts`); verify with `standalone.test.ts` and a `sandbox doctor` reporting verified
- [x] 1.2 Carry the RPC extensions in the bundle; verify the RPC wire tests on both executables
- [x] 1.3 Refuse native imports from disk in the bundled jiti; verify `seaInlineAssets.test.mjs` and the sub-agent confinement test on both executables
- [x] 1.4 Carry the SDK's theme files; verify `codemodeNestedCallsWire.test.mjs` on both executables
- [x] 1.5 Find why six tests of sub-agents in separate processes, and one dictation settings test, fail on both executables; fix the program or the test, or document the limit
- [x] 1.6 Name the refused connection's cause in the native program's dictation error; verify `TheSpeechServerIsUnreachable`
- [x] 1.7 Keep the harness option that runs wire tests on an executable, and document it in `docs/development.md`; verify by running one file on each
- [x] 1.8 Bring built executables level with Node: skills, terminal, document pictures, Mermaid, local dictation, benchmark tasks; verify each on both executables built outside the checkout

## 2. Local compilation

- [x] 2.1 Find Bun (`--bun`, installed package, `PATH`) and check its version; verify with unit tests for missing, wrong version and refused platform
- [x] 2.2 Compile, place the files, run the result; verify `CompilingFromTheInstalledPackage` from a packed `pi-outpost`
- [x] 2.3 Document `build-exe --native` in `docs/command-line.md` and `docs/sea-packaging.md`; verify the commands run as written
- [x] 2.4 Accept `--native` on every system a native program is published for; verify with unit tests, and by running the command in `release.yml`

## 3. Integration

- [x] 3.1 Run every wire test on both executables, built outside the checkout
- [x] 3.2 Write `scenario-coverage.md`; verify with `npm run check:scenarios` and strict OpenSpec validation

## Workflow follow-up

- Archive the change once released.
