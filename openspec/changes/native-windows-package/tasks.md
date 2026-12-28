# Tasks

## 1. The native package

- [ ] 1.1 Create the package folder and its pack script, with skills and theme files; verify the archive's content with a check like `check:cli`
- [ ] 1.2 Ship in the package what `build-exe` places beside the program; verify a terminal opens from an install with scripts blocked
- [ ] 1.3 Load the canvas and SVG renderers without the build machine's files; verify PDF, Word and slide rendering with the repository out of reach
- [ ] 1.4 Verify installation by npm, `npx` and Bun, beside `pi-outpost`, with scripts blocked, from a local registry
- [ ] 1.5 Make `update` recognise the native package; verify with `update` tests and one real update while a server runs
- [ ] 1.6 Document installation, limits, antivirus and return to Node in `docs/getting-started.md`, `deployment.md` and `sandboxing.md`; verify links and commands

## 2. Release

- [ ] 2.1 Add the Windows job to `release.yml`, gating `publish`; verify with a manual run that publishes nothing
- [ ] 2.2 Make the job fail on unverified confinement or another version; verify by breaking each once
- [ ] 2.3 Publish the archive with the same channel and version; verify `scripts/ci-workflow.test.mjs` and document the first manual publication in `docs/development.md`
- [ ] 2.4 Attach to releases an archive holding each executable with the files beside it, and have `update` point to it; verify every feature from a downloaded archive

## 3. Linux and macOS

- [ ] 3.1 Build and check the program on Linux x64 and macOS arm64 in the job's matrix, without publishing; verify `sandbox doctor` and the wire tests there
- [ ] 3.2 Try the Linux program on the oldest supported distribution, and the macOS one after a download; document both
- [ ] 3.3 Publish each system's package once 3.1 and 3.2 pass for it; verify an installation with scripts blocked

## 4. Integration

- [ ] 4.1 Run every wire test on the native program, and explain or fix each difference from Node
- [ ] 4.2 Exercise the interface in the running native program with Playwright: chat, files, documents, terminal, sub-agents, restart, then a second pass meant to break it
- [ ] 4.3 Repeat the start and memory measurements against Node; record them in `docs/sea-packaging.md`
- [ ] 4.4 Write `scenario-coverage.md`; verify with `npm run check:scenarios` and strict OpenSpec validation

## Workflow follow-up

- Try the beta on a second Windows machine with its usual antivirus.
- Archive the change once the package is on `latest`.
