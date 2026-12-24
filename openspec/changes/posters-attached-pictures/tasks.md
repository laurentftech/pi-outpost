# Tasks

## 1. The tool
- [x] 1.1 `server/src/attachedPicturesTool.ts`: read the branch, number, list, show. Verify in `server/test/attachedPicturesTool.test.ts`, on real session files (compaction, abandoned branch).
- [x] 1.2 Saving: type from the bytes, extension, no overwrite, `assertWritableDestination`, one answer per picture. Verify in the same file, links and read-only included, with paths built for Windows.
- [x] 1.3 Registration in the SDK, sandbox and RPC runtimes and in `DEFERRED_TOOLS`. Verify in `deferredTools.test.ts`, `piOutpostTools.test.ts`, `sandbox-tools.test.ts`.

## 2. The poster
- [x] 2.1 Pictures filled on opening sized to their frame in `posters/src/editor.ts`. Verify in the poster editor's e2e.
- [x] 2.2 Measure the 24-photo border and correct design 6 if the figure is wrong.
- [x] 2.3 The posters skill: attached pictures, a finished poster, empty frames only for the rest.

## 3. Proof in the running app
- [x] 3.1 e2e: attach pictures in the composer, have the tool save them, open the poster, save it, read the files back.
- [x] 3.2 A pass meant to break it: pictures attached while the agent works, a file deleted before the poster opens, the same picture saved twice, the page reloaded in between. Changing project meanwhile was not tried: the tool holds the folder of its own session.

## 4. Real use
- [x] 4.1 `scenario-coverage.md`, `npm run check:scenarios`, strict validation.
- [x] 4.2 A live model, several runs: a new poster, a finished one, a screenshot that must leave no file. Recorded in `live-run.md`.

## 5. Documentation
- [x] 5.1 `docs/features.md` and `CHANGELOG.md`.
