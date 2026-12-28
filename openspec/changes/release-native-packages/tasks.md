# Tasks

## 1. Release

- [ ] 1.1 Add the Windows job to `release.yml`, gating `publish`; verify with a manual run that publishes nothing
- [ ] 1.2 Make the job fail on unverified confinement or another version; verify by breaking each once
- [ ] 1.3 Publish the archive with the same channel and version; verify `scripts/ci-workflow.test.mjs` and document the first manual publication in `docs/development.md`
- [ ] 1.4 Attach to releases an archive per system holding the program with the files beside it, in place of the single files built on Node; verify the features that need those files from the unpacked archive

## 2. Linux and macOS

- [ ] 2.1 Build and check the program on Linux x64 and macOS arm64 in the job's matrix, without publishing; verify `sandbox doctor` and the wire tests there
- [ ] 2.2 Try the Linux program on the oldest supported distribution, and the macOS one after a download; document both
- [ ] 2.3 Publish each system's package once 2.1 and 2.2 pass for it; verify an installation with scripts blocked

## 3. Integration

- [ ] 3.1 Run every wire test on the native program, and explain or fix each difference from Node
- [ ] 3.2 Exercise the interface in the running native program with Playwright: chat, files, documents, terminal, sub-agents, restart, then a second pass meant to break it
- [ ] 3.3 Repeat the start and memory measurements against Node; record them in `docs/sea-packaging.md`, and remove "Not published yet" from `docs/getting-started.md`
- [ ] 3.4 Write `scenario-coverage.md`; verify with `npm run check:scenarios` and strict OpenSpec validation

## Workflow follow-up

- Try the beta on a second Windows machine with its usual antivirus.
- Archive the change once the package is on `latest`.
