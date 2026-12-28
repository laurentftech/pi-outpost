# Tasks

## 1. The native package

- [x] 1.1 Create the package folder and its pack script, with skills and theme files; verify the archive's content with a check like `check:cli`
- [x] 1.2 Ship in the package what `build-exe` places beside the program; verify a terminal opens from an install with scripts blocked
- [x] 1.3 Load the native modules without the build machine's files; verify PDF, Word and slide rendering with the repository out of reach
- [x] 1.4 Verify installation by npm, `npx` and Bun, beside `pi-outpost`, with scripts blocked, from a local registry
- [x] 1.5 Make `update` recognise the native package; verify with `update` tests and one real update while a server runs
- [x] 1.6 Document installation, limits, antivirus and return to Node in `docs/getting-started.md` and `development.md`; verify links and commands

## 2. Integration

- [x] 2.1 Write `scenario-coverage.md`; verify with `npm run check:scenarios` and strict OpenSpec validation

## Workflow follow-up

- Archive the change once `release-native-packages` has published the package.
